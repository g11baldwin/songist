import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { skipStems, startStems, stemUrl } from "./api";
import type { AnalysisJob, StemName } from "./types";
import { STEM_NAMES } from "./types";

export type StemTransport = {
  play: () => void;
  pause: () => void;
  seek: (time: number) => void;
};

const STEM_COLOR: Record<StemName, string> = {
  vocals: "#d4a45a",
  drums: "#e07a6c",
  bass: "#6ea0c8",
  other: "#8fba7a",
};

function audible(name: StemName, muted: Record<StemName, boolean>, solos: StemName[]): boolean {
  if (solos.length > 0) return solos.includes(name);
  return !muted[name];
}

type Props = {
  job: AnalysisJob;
  ready: boolean;
  currentTime: number;
  playing: boolean;
  stemsDrive: boolean;
  onJob: (job: AnalysisJob) => void;
  onError: (message: string | null) => void;
  onRequestPlay: () => void;
};

const StemsPanel = forwardRef<StemTransport, Props>(function StemsPanel(
  { job, ready, currentTime, playing, stemsDrive, onJob, onError, onRequestPlay },
  ref,
) {
  const stems = job.analyses.stems;
  const instrumentation = job.analyses.instrumentation;
  const vocals = job.analyses.vocals;
  const [muted, setMuted] = useState<Record<StemName, boolean>>({
    vocals: false,
    drums: false,
    bass: false,
    other: false,
  });
  const [solos, setSolos] = useState<StemName[]>([]);
  const [busy, setBusy] = useState(false);
  const audioRefs = useRef<Record<StemName, HTMLAudioElement | null>>({
    vocals: null,
    drums: null,
    bass: null,
    other: null,
  });

  const items = instrumentation?.payload?.present ?? [];
  const panById = useMemo(() => {
    const map: Partial<Record<StemName, number>> = {};
    for (const item of items) map[item.id] = item.pan;
    return map;
  }, [items]);

  const applyVolumes = () => {
    for (const name of STEM_NAMES) {
      const el = audioRefs.current[name];
      if (!el) continue;
      el.volume = audible(name, muted, solos) ? 1 : 0;
    }
  };

  useEffect(() => {
    applyVolumes();
  });

  useImperativeHandle(
    ref,
    () => ({
      play: () => {
        applyVolumes();
        for (const name of STEM_NAMES) {
          const el = audioRefs.current[name];
          if (el) void el.play().catch(() => undefined);
        }
      },
      pause: () => {
        for (const name of STEM_NAMES) {
          audioRefs.current[name]?.pause();
        }
      },
      seek: (time: number) => {
        for (const name of STEM_NAMES) {
          const el = audioRefs.current[name];
          if (el && Number.isFinite(time)) el.currentTime = time;
        }
      },
    }),
    [muted, solos],
  );

  useEffect(() => {
    if (!stemsDrive) return;
    for (const name of STEM_NAMES) {
      const el = audioRefs.current[name];
      if (!el) continue;
      if (Math.abs(el.currentTime - currentTime) > 0.25) {
        el.currentTime = currentTime;
      }
    }
  }, [currentTime, stemsDrive]);

  useEffect(() => {
    if (!stemsDrive) return;
    for (const name of STEM_NAMES) {
      const el = audioRefs.current[name];
      if (!el) continue;
      if (playing && el.paused) void el.play().catch(() => undefined);
      if (!playing && !el.paused) el.pause();
    }
  }, [playing, stemsDrive]);

  const toggleMute = (name: StemName) => {
    setMuted((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const toggleSolo = (name: StemName) => {
    setSolos((prev) => (prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]));
  };

  const playStem = (name: StemName) => {
    setSolos([name]);
    setMuted({ vocals: false, drums: false, bass: false, other: false });
    for (const stem of STEM_NAMES) {
      const el = audioRefs.current[stem];
      if (!el) continue;
      el.volume = stem === name ? 1 : 0;
      void el.play().catch(() => undefined);
    }
    onRequestPlay();
  };

  const run = async (kind: "start" | "skip") => {
    setBusy(true);
    onError(null);
    try {
      const next = kind === "start" ? await startStems(job.id) : await skipStems(job.id);
      onJob(next);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Stem request failed");
    } finally {
      setBusy(false);
    }
  };

  const status = stems?.status ?? "pending";
  const cpuSlow = Boolean(stems?.cpuSlow ?? job.engine.stemsCpuSlow);
  const warning = stems?.warning;

  return (
    <article className="card stems-card">
      <h3>Stems · L–R stage</h3>
      <p className="hint">
        Hybrid Demucs estimates (vocals / drums / bass / other), not isolated masters. Leakage is normal.
      </p>

      {vocals?.status === "complete" && vocals.payload && (
        <p className={`vocal-flag ${vocals.payload.present ? "yes" : "no"}`}>
          {vocals.payload.present ? "Vocal present" : "Instrumental"}
          <span> · {Math.round((vocals.confidence ?? 0) * 100)}% from vocal-stem energy</span>
        </p>
      )}

      {status === "pending" && (
        <div className="stem-cta">
          {cpuSlow && <p className="warn">{warning}</p>}
          {!cpuSlow && <p className="hint">GPU path — stem separation usually finishes in a short wait.</p>}
          <div className="stem-actions">
            <button className="upload" type="button" disabled={busy || !ready} onClick={() => void run("start")}>
              {cpuSlow ? "Separate stems (slow on CPU)" : "Separate stems"}
            </button>
            <button className="ghost" type="button" disabled={busy} onClick={() => void run("skip")}>
              Skip
            </button>
          </div>
        </div>
      )}

      {status === "running" && (
        <p className="hint">Separating stems with {stems?.engine?.name ?? "htdemucs"} on {stems?.engine?.device ?? "cpu"}…</p>
      )}

      {status === "skipped" && (
        <div className="stem-cta">
          <p className="hint">Stems skipped. Fast analysis is unchanged.</p>
          <button className="upload" type="button" disabled={busy || !ready} onClick={() => void run("start")}>
            Run stems
          </button>
        </div>
      )}

      {status === "failed" && (
        <div className="stem-cta">
          <p className="warn">{stems?.error ?? "Stem separation failed"}</p>
          <button className="upload" type="button" disabled={busy || !ready} onClick={() => void run("start")}>
            Retry
          </button>
        </div>
      )}

      {status === "complete" && stems?.payload && (
        <>
          <div className="lr-stage" aria-label="Left to right stem stage">
            <span className="lr-label left">L</span>
            <span className="lr-label right">R</span>
            <div className="lr-line" />
            {STEM_NAMES.map((name, index) => {
              const pan = panById[name] ?? 0;
              const left = ((pan + 1) / 2) * 100;
              const top = 18 + index * 18;
              const present = items.find((item) => item.id === name)?.present ?? true;
              return (
                <button
                  key={name}
                  type="button"
                  className={`lr-dot ${present ? "" : "dim"}`}
                  style={{ left: `${left}%`, top: `${top}%`, background: STEM_COLOR[name] }}
                  title={`${name} pan ${pan.toFixed(2)}`}
                  onClick={() => playStem(name)}
                >
                  <span>{name[0]}</span>
                </button>
              );
            })}
          </div>
          <ul className="stem-list">
            {STEM_NAMES.map((name) => {
              const item = items.find((entry) => entry.id === name);
              const isSolo = solos.includes(name);
              return (
                <li key={name}>
                  <span className="swatch" style={{ background: STEM_COLOR[name] }} />
                  <strong>{name}</strong>
                  <span className="mono">
                    pan {(item?.pan ?? 0).toFixed(2)}
                    {item && !item.present ? " · quiet" : ""}
                  </span>
                  <span className="stem-row-actions">
                    <button type="button" className={muted[name] ? "chip on" : "chip"} onClick={() => toggleMute(name)}>
                      {muted[name] ? "Muted" : "Mute"}
                    </button>
                    <button type="button" className={isSolo ? "chip on" : "chip"} onClick={() => toggleSolo(name)}>
                      {isSolo ? "Soloing" : "Solo"}
                    </button>
                    <button type="button" className="chip" onClick={() => playStem(name)}>
                      Play
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="hint">{stems.payload.disclaimer} Pan is where the stem’s energy sits, not a 3D mix.</p>
        </>
      )}

      {STEM_NAMES.map((name) => (
        <audio
          key={`${job.id}-${name}`}
          ref={(el) => {
            audioRefs.current[name] = el;
          }}
          src={status === "complete" ? stemUrl(job.id, name) : undefined}
          preload={status === "complete" ? "auto" : "none"}
        />
      ))}
    </article>
  );
});

export default StemsPanel;
