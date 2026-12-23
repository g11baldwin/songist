import { useEffect, useMemo, useRef, useState } from "react";
import { getStemSound, stemUrl } from "./api";
import {
  EQ_HZ,
  HARM_N,
  defaultParams,
  eqLabel,
  harmonicBarLevel,
  lookupAtTime,
  readHarmonicProfiles,
  saveHarmonicProfile,
  type HarmonicProfile,
  type StemSoundParams,
  type StemSoundPayload,
} from "./stemSound.ts";
import { StemSoundListen } from "./stemSoundListen.ts";
import type { AnalysisJob, StemName } from "./types";
import { stemNamesOf } from "./types";

type Props = {
  job: AnalysisJob;
  currentTime: number;
  durationSec: number;
  onTakeover: () => void;
};

function PitchPlot({
  payload,
  playhead,
}: {
  payload: StemSoundPayload | null;
  playhead: number;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#14161a";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#2a2e36";
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    const win = payload?.window;
    if (!win?.timesSec.length) return;
    const t0 = win.startSec;
    const span = Math.max(0.001, win.endSec - win.startSec);
    ctx.beginPath();
    ctx.strokeStyle = "#d4a24a";
    let started = false;
    for (let i = 0; i < win.timesSec.length; i += 1) {
      const cents = win.cents[i];
      if (cents == null || !win.voiced[i]) {
        started = false;
        continue;
      }
      const x = ((win.timesSec[i] - t0) / span) * w;
      const y = h / 2 - (Math.max(-50, Math.min(50, cents)) / 50) * (h / 2 - 4);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const px = ((playhead - t0) / span) * w;
    if (px >= 0 && px <= w) {
      ctx.strokeStyle = "#e8e6e1";
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }
  }, [payload, playhead]);
  return <canvas ref={ref} className="stem-sound-plot" width={640} height={88} />;
}

export default function StemSoundPanel({ job, currentTime, durationSec, onTakeover }: Props) {
  const stemsReady = job.analyses.stems?.status === "complete";
  const names = stemsReady ? stemNamesOf(job) : [];
  const [stem, setStem] = useState<StemName>("vocals");
  const [payload, setPayload] = useState<StemSoundPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [params, setParams] = useState<StemSoundParams>(defaultParams);
  const [profiles, setProfiles] = useState<HarmonicProfile[]>(() =>
    typeof localStorage === "undefined" ? [] : readHarmonicProfiles(),
  );
  const [compareId, setCompareId] = useState("");
  const [listening, setListening] = useState<"off" | "solo" | "song">("off");
  const [playhead, setPlayhead] = useState(currentTime);
  const listenRef = useRef<StemSoundListen | null>(null);
  const fetchAt = useRef(0);
  const lastWin = useRef<{ job: string; stem: string; start: number; end: number } | null>(null);

  useEffect(() => {
    if (names.length && !names.includes(stem)) setStem(names[0]);
  }, [names, stem]);

  useEffect(() => {
    if (!stemsReady) return;
    const t = listening === "off" ? currentTime : playhead;
    const prev = lastWin.current;
    const inside =
      prev &&
      prev.job === job.id &&
      prev.stem === stem &&
      t >= prev.start &&
      t <= prev.end - 0.35;
    if (inside) return;
    const start = Math.max(0, t - 0.25);
    const end = Math.min(durationSec || start + 8, start + 8);
    lastWin.current = { job: job.id, stem, start, end };
    const token = ++fetchAt.current;
    setLoading(true);
    setError(null);
    void getStemSound(job.id, stem, start, end)
      .then((next) => {
        if (token !== fetchAt.current) return;
        setPayload(next);
        listenRef.current?.setPayload(next);
      })
      .catch((err) => {
        if (token !== fetchAt.current) return;
        setPayload(null);
        setError(err instanceof Error ? err.message : "Could not analyze stem");
      })
      .finally(() => {
        if (token === fetchAt.current) setLoading(false);
      });
  }, [job.id, stem, stemsReady, currentTime, playhead, listening, durationSec]);

  useEffect(() => {
    listenRef.current?.setParams(params);
  }, [params]);

  useEffect(() => {
    setListening("off");
    lastWin.current = null;
    return () => {
      listenRef.current?.stop();
      listenRef.current = null;
    };
  }, [job.id, stem]);

  const compare = useMemo(
    () => profiles.find((row) => row.id === compareId) ?? null,
    [profiles, compareId],
  );
  const look = lookupAtTime(payload?.window, listening === "off" ? currentTime : playhead);
  const displayed = (payload?.harmonics ?? Array.from({ length: HARM_N }, () => 0)).map((here, i) =>
    harmonicBarLevel(here, params.harmonicDb[i] ?? 0),
  );
  const maxHarm = Math.max(0.08, ...displayed, ...(compare?.harmonics ?? []));

  const stopListen = () => {
    listenRef.current?.stop();
    listenRef.current = null;
    setListening("off");
  };

  const startListen = async (mode: "solo" | "song") => {
    onTakeover();
    stopListen();
    const engine = new StemSoundListen({
      stemUrl: stemUrl(job.id, stem),
      otherStemUrls: names
        .filter((name) => name !== stem)
        .map((name) => ({ name, url: stemUrl(job.id, name) })),
      onFrame: (info) => setPlayhead(info.time),
    });
    if (payload) engine.setPayload(payload);
    engine.setParams(params);
    listenRef.current = engine;
    setListening(mode);
    setPlayhead(currentTime);
    try {
      await engine.start(mode === "song", currentTime);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not play stem");
      stopListen();
    }
  };

  const setHarm = (i: number, db: number) => {
    setParams((prev) => {
      const harmonicDb = prev.harmonicDb.slice();
      harmonicDb[i] = db;
      return { ...prev, harmonicDb };
    });
  };
  const setEq = (i: number, db: number) => {
    setParams((prev) => {
      const eqDb = prev.eqDb.slice();
      eqDb[i] = db;
      return { ...prev, eqDb };
    });
  };

  if (!stemsReady) {
    return (
      <article className="card stem-sound-panel">
        <h3>Stem sound</h3>
        <p className="hint">Separate stems first. Harmonics, pitch, and EQ run on one isolated file, not the mix spectrogram.</p>
      </article>
    );
  }

  return (
    <article className="card stem-sound-panel">
      <div className="mix-head">
        <h3>Stem sound</h3>
        <p className="mix-kicker">Hear a change · not a bounce</p>
      </div>
      <p className="hint">
        FFT, pitch, and EQ for one isolated stem — not the mix spectrogram. Preview first. Not a
        licensed copy of another singer.
      </p>
      <div className="audition-row">
        <label>
          Stem
          <select value={stem} onChange={(event) => setStem(event.target.value as StemName)}>
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="audition-play" onClick={() => void (listening === "solo" ? stopListen() : startListen("solo"))}>
          {listening === "solo" ? "Stop solo" : "Hear solo"}
        </button>
        <button type="button" className="chip" onClick={() => void (listening === "song" ? stopListen() : startListen("song"))}>
          {listening === "song" ? "Stop in song" : "Hear in song"}
        </button>
        <button type="button" className="chip" onClick={() => setParams(defaultParams())}>
          Reset tweaks
        </button>
      </div>
      {error && <p className="hint">{error}</p>}
      {payload && (
        <p className="hint">
          {payload.pitched
            ? `${payload.note ?? "—"} · ${payload.f0Hz?.toFixed(1) ?? "—"} Hz · ${payload.meanAbsCents ?? 0} ¢ off · vibrato ${payload.vibrato.rateHz ?? "—"} Hz / ${payload.vibrato.extentCents} ¢`
            : "Unpitched stem — EQ only."}{" "}
          {loading ? "Updating window…" : payload.disclaimer}
        </p>
      )}

      <h4>Harmonics</h4>
      <p className="hint">
        Gold bars follow the sliders. Each slider turns that overtone up or down in this stem — it
        does not mix in a new tone.
      </p>
      <div className="stem-sound-harms">
        {Array.from({ length: HARM_N }, (_, i) => {
          const here = payload?.harmonics[i] ?? 0;
          const tweaked = displayed[i] ?? here;
          const other = compare?.harmonics[i] ?? 0;
          return (
            <div key={i} className="stem-sound-harm">
              <div className="stem-sound-harm-bars">
                <span className="measured" style={{ height: `${(here / maxHarm) * 100}%` }} />
                <span style={{ height: `${(tweaked / maxHarm) * 100}%` }} />
                {compare && <span className="compare" style={{ height: `${(other / maxHarm) * 100}%` }} />}
              </div>
              {payload?.pitched !== false && (
                <label>
                  {i + 1}
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={params.harmonicDb[i] ?? 0}
                    onChange={(event) => setHarm(i, Number(event.target.value))}
                  />
                  {params.harmonicDb[i]?.toFixed(1)} dB
                </label>
              )}
            </div>
          );
        })}
      </div>
      <div className="audition-row">
        <button
          type="button"
          className="chip"
          disabled={!payload}
          onClick={() => {
            if (!payload) return;
            const next = saveHarmonicProfile({
              id: `${job.id}:${stem}:${Date.now()}`,
              label: `${job.audio.filename} · ${stem}`,
              stem,
              f0Hz: payload.f0Hz,
              harmonics: payload.harmonics.slice(),
              savedAt: new Date().toISOString(),
            });
            setProfiles(next);
          }}
        >
          Save this harmonic profile
        </button>
        <label>
          Compare
          <select value={compareId} onChange={(event) => setCompareId(event.target.value)}>
            <option value="">None</option>
            {profiles.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {payload?.pitched !== false && (
        <>
          <h4>Pitch &amp; vibrato</h4>
          <PitchPlot payload={payload} playhead={listening === "off" ? currentTime : playhead} />
          <p className="hint">
            {look.cents == null ? "Unvoiced here." : `${look.cents.toFixed(1)} ¢ at playhead`} · ±50 ¢
            view, ~1 ms samples.
          </p>
          <div className="audition-sliders">
            <label>
              Intonation {params.cents.toFixed(0)} ¢
              <input
                type="range"
                min={-50}
                max={50}
                step={1}
                value={params.cents}
                onChange={(event) => setParams((prev) => ({ ...prev, cents: Number(event.target.value) }))}
              />
            </label>
            <label>
              Vibrato {params.vibratoAmount.toFixed(2)}×
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={params.vibratoAmount}
                onChange={(event) =>
                  setParams((prev) => ({ ...prev, vibratoAmount: Number(event.target.value) }))
                }
              />
            </label>
          </div>
        </>
      )}

      <h4>EQ</h4>
      <div className="stem-sound-eq">
        {EQ_HZ.map((hz, i) => (
          <label key={hz}>
            {eqLabel(hz)}
            <input
              type="range"
              min={-12}
              max={12}
              step={0.5}
              value={params.eqDb[i] ?? 0}
              onChange={(event) => setEq(i, Number(event.target.value))}
            />
            {(params.eqDb[i] ?? 0).toFixed(1)} dB
          </label>
        ))}
      </div>
    </article>
  );
}
