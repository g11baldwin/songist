import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { skipStems, startStemTab, startStems, stemUrl, type Health } from "./api";
import StemTab from "./StemTab";
import type { AnalysisJob, StemName } from "./types";
import { STEM_NAMES, stemNamesOf } from "./types";

export type StemTransport = {
  play: () => void;
  pause: () => void;
  seek: (time: number) => void;
};

export const STEM_COLOR: Record<StemName, string> = {
  vocals: "#d4a45a",
  drums: "#e07a6c",
  bass: "#6ea0c8",
  guitar: "#c9895a",
  piano: "#d6c48a",
  other: "#8fba7a",
};

function muteMap(names: StemName[]): Record<StemName, boolean> {
  const next = { vocals: false, drums: false, bass: false, guitar: false, piano: false, other: false };
  for (const name of names) next[name] = false;
  return next;
}

function audible(name: StemName, muted: Record<StemName, boolean>, solos: StemName[]): boolean {
  if (solos.length > 0) return solos.includes(name);
  return !muted[name];
}

let sharedAudioCtx: AudioContext | null = null;

async function unlockAudio(): Promise<void> {
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  if (!sharedAudioCtx) sharedAudioCtx = new AC();
  if (sharedAudioCtx.state === "suspended") await sharedAudioCtx.resume();
}

type Props = {
  job: AnalysisJob;
  health?: Health | null;
  ready: boolean;
  playing: boolean;
  currentTime: number;
  durationSec: number;
  listenStem: StemName | null;
  graphStems: StemName[];
  onJob: (job: AnalysisJob) => void;
  onError: (message: string | null) => void;
  onPlayStem: (name: StemName) => void;
  onHearMix: () => void;
  onStemClock: (event: { playing?: boolean; time?: number }) => void;
  onSeek: (time: number) => void;
  onToggleGraph: (name: StemName) => void;
  onStackAll: () => void;
  onClearGraph: () => void;
};

const StemsPanel = forwardRef<StemTransport, Props>(function StemsPanel(
  { job, health, ready, playing, currentTime, durationSec, listenStem, graphStems, onJob, onError, onPlayStem, onHearMix, onStemClock, onSeek, onToggleGraph, onStackAll, onClearGraph },
  ref,
) {
  const stems = job.analyses.stems;
  const instrumentation = job.analyses.instrumentation;
  const vocals = job.analyses.vocals;
  const names = stemNamesOf(job);
  const sixStem = stems?.payload?.model === "htdemucs_6s";
  const [muted, setMuted] = useState<Record<StemName, boolean>>(() => muteMap(STEM_NAMES));
  const [solos, setSolos] = useState<StemName[]>([]);
  const [busy, setBusy] = useState(false);
  const [tabBusy, setTabBusy] = useState<StemName | null>(null);
  const audioRefs = useRef<Partial<Record<StemName, HTMLAudioElement | null>>>({});
  const listenStemLocal = useRef<StemName | null>(null);
  listenStemLocal.current = listenStem;

  const items = instrumentation?.payload?.present ?? [];
  const panById = useMemo(() => {
    const map: Partial<Record<StemName, number>> = {};
    for (const item of items) map[item.id] = item.pan;
    return map;
  }, [items]);

  const applyVolumes = () => {
    for (const name of names) {
      const el = audioRefs.current[name];
      if (!el) continue;
      el.muted = false;
      const live = !el.paused && !el.ended;
      if (!live) {
        el.volume = 1;
        continue;
      }
      const hear = listenStem ? listenStem === name : audible(name, muted, solos);
      el.volume = hear && !muted[name] ? 1 : 0;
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
        for (const name of names) {
          const el = audioRefs.current[name];
          if (el) void el.play().catch(() => undefined);
        }
      },
      pause: () => {
        for (const name of names) {
          audioRefs.current[name]?.pause();
        }
      },
      seek: (time: number) => {
        for (const name of names) {
          const el = audioRefs.current[name];
          if (el && Number.isFinite(time)) el.currentTime = time;
        }
      },
    }),
    [muted, solos, names],
  );

  const hearStem = (name: StemName) => {
    onPlayStem(name);
    listenStemLocal.current = name;
    for (const other of names) {
      if (other !== name) audioRefs.current[other]?.pause();
    }
    const el = audioRefs.current[name];
    if (!el) {
      onError(`Stem player for ${name} is not ready`);
      return;
    }
    el.muted = false;
    el.volume = 1;
    if (el.ended) el.currentTime = 0;
    const started = el.play();
    void (async () => {
      try {
        await started;
        await unlockAudio();
        if (el.paused) await el.play();
        onError(null);
      } catch (err) {
        onError(
          `Could not play ${name}: ${err instanceof Error ? err.message : "the browser blocked playback"}. Use the stem player below.`,
        );
      }
    })();
  };

  const toggleMute = (name: StemName) => {
    const nextMuted = !muted[name];
    setMuted((prev) => ({ ...prev, [name]: nextMuted }));
    if (nextMuted && listenStem === name) onHearMix();
  };

  const toggleSolo = (name: StemName) => {
    if (solos.includes(name)) {
      const next = solos.filter((item) => item !== name);
      setSolos(next);
      if (next.length === 1) hearStem(next[0]);
      else if (next.length === 0) onHearMix();
    } else {
      setSolos([...solos, name]);
      hearStem(name);
    }
  };

  const calculateTab = async (name: StemName) => {
    setTabBusy(name);
    onError(null);
    try {
      const next = await startStemTab(job.id, name);
      onJob(next);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Tab request failed");
    } finally {
      setTabBusy(null);
    }
  };

  const playStem = (name: StemName) => {
    setSolos([name]);
    setMuted(muteMap(names));
    hearStem(name);
  };

  const run = async (kind: "start" | "skip" | "six") => {
    setBusy(true);
    onError(null);
    try {
      const next =
        kind === "skip" ? await skipStems(job.id) : await startStems(job.id, kind === "six" ? "htdemucs_6s" : "htdemucs");
      onJob(next);
      if (kind === "six") {
        const stemsNext = next.analyses.stems;
        const started =
          stemsNext?.status === "running" || stemsNext?.payload?.model === "htdemucs_6s";
        if (!started) {
          throw new Error(
            "6-stem did not start. Restart the analyze API (the Python uvicorn process) on this branch and press 6 stems again.",
          );
        }
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Stem request failed");
    } finally {
      setBusy(false);
    }
  };

  const status = stems?.status ?? "pending";
  const available = health?.stems.available ?? stems?.available ?? job.engine.stemsAvailable;
  const missing = available === false;
  const cpuSlow = !missing && Boolean(stems?.cpuSlow ?? job.engine.stemsCpuSlow);
  const warning = missing
    ? (health?.stems.warning ??
      stems?.warning ??
      "Demucs is not installed. pip install -r requirements-stems.txt, then restart the analyze API.")
    : stems?.warning;

  return (
    <article className="card stems-card">
      <h3>Stems · L–R stage</h3>
      <p className="hint">
        Hybrid Demucs estimates (vocals / drums / bass / other), not isolated masters. Leakage is
        normal. Four-stem labels the leftover <em>other</em> row. Six-stem splits guitar and piano
        on request.
      </p>

      {vocals?.status === "complete" && vocals.payload && (
        <p className={`vocal-flag ${vocals.payload.present ? "yes" : "no"}`}>
          {vocals.payload.present ? "Vocal present" : "Instrumental"}
          <span> · {Math.round((vocals.confidence ?? 0) * 100)}% from vocal-stem energy</span>
        </p>
      )}

      {status === "pending" && (
        <div className="stem-cta">
          {missing && <p className="warn">{warning}</p>}
          {!missing && cpuSlow && <p className="warn">{warning}</p>}
          {!missing && !cpuSlow && (
            <p className="hint">GPU path — stem separation usually finishes in a short wait.</p>
          )}
          <div className="stem-actions">
            <button className="upload" type="button" disabled={busy || !ready} onClick={() => void run("start")}>
              {cpuSlow ? "Separate stems (slow on CPU)" : "Separate stems"}
            </button>
            <button className="ghost" type="button" disabled={busy || !ready} onClick={() => void run("six")}>
              {cpuSlow ? "6 stems · guitar + piano (slower)" : "6 stems · guitar + piano"}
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
          <button className="ghost" type="button" disabled={busy || !ready} onClick={() => void run("six")}>
            6 stems · guitar + piano
          </button>
        </div>
      )}

      {status === "failed" && (
        <div className="stem-cta">
          <p className="warn">{stems?.error ?? "Stem separation failed"}</p>
          <button className="upload" type="button" disabled={busy || !ready} onClick={() => void run("start")}>
            Retry
          </button>
          <button className="ghost" type="button" disabled={busy || !ready} onClick={() => void run("six")}>
            Retry 6 stems
          </button>
        </div>
      )}

      {status === "complete" && stems?.payload && (
        <>
          <div className={`lr-stage${names.length > 4 ? " tall" : ""}`} aria-label="Left to right stem stage">
            <span className="lr-label left">L</span>
            <span className="lr-label right">R</span>
            <div className="lr-line" />
            {names.map((name, index) => {
              const pan = panById[name] ?? 0;
              const left = ((pan + 1) / 2) * 100;
              const top = 14 + index * (names.length > 4 ? 22 : 18);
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
            {names.map((name) => {
              const item = items.find((entry) => entry.id === name);
              const isSolo = solos.includes(name);
              const tab = job.analyses.tabs?.payload?.stems?.[name];
              const tabRunning = tabBusy === name || tab?.status === "running";
              const labels = name === "other" && !sixStem ? item?.labels ?? [] : [];
              return (
                <li key={name}>
                  <span className="swatch" style={{ background: STEM_COLOR[name] }} />
                  <strong>{name}</strong>
                  {labels.length > 0 && (
                    <span className="stem-labels" title={instrumentation?.payload?.otherDisclaimer}>
                      {labels.map((label) => label.label).join(" · ")}
                    </span>
                  )}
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
                    <button
                      type="button"
                      className={listenStem === name ? "chip on" : "chip"}
                      onClick={() => playStem(name)}
                    >
                      {listenStem === name && playing ? "Playing" : "Play"}
                    </button>
                    <button
                      type="button"
                      className={graphStems.includes(name) ? "chip on" : "chip"}
                      onClick={() => onToggleGraph(name)}
                    >
                      Graph
                    </button>
                    <button
                      type="button"
                      className={tab?.status === "complete" ? "chip on" : "chip"}
                      disabled={tabRunning || !ready}
                      onClick={() => void calculateTab(name)}
                    >
                      {tabRunning ? "Calculating…" : tab?.status === "complete" ? "Recalculate tab" : "Calculate tab"}
                    </button>
                  </span>
                  <audio
                    className="stem-native"
                    controls
                    preload="auto"
                    src={stemUrl(job.id, name)}
                    ref={(el) => {
                      audioRefs.current[name] = el;
                    }}
                    onPlay={() => {
                      const el = audioRefs.current[name];
                      if (el) {
                        el.muted = false;
                        el.volume = 1;
                      }
                      for (const other of names) {
                        if (other !== name) audioRefs.current[other]?.pause();
                      }
                      listenStemLocal.current = name;
                      onPlayStem(name);
                      onStemClock({ playing: true, time: el?.currentTime });
                    }}
                    onPause={() => {
                      if (listenStemLocal.current === name) onStemClock({ playing: false });
                    }}
                    onEnded={() => {
                      if (listenStemLocal.current === name) onStemClock({ playing: false });
                    }}
                    onTimeUpdate={(event) => {
                      if (listenStemLocal.current === name) {
                        onStemClock({ time: (event.currentTarget as HTMLAudioElement).currentTime });
                      }
                    }}
                    onError={() => onError(`Could not load the ${name} stem`)}
                  />
                  {tab && (
                    <StemTab
                      tab={tab}
                      durationSec={durationSec}
                      currentTime={currentTime}
                      playing={playing}
                      onSeek={onSeek}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <p className="hint">
            {listenStem
              ? `Hearing the ${listenStem} stem. Use the player on that row, or tap Full mix to hear the original.`
              : stems.payload.disclaimer +
                (instrumentation?.payload?.otherDisclaimer ? ` ${instrumentation.payload.otherDisclaimer}` : "") +
                " Pan is where the stem’s energy sits, not a 3D mix. Calculate tab: vocals are sung note names; bass, guitar, and other stay on frets; piano is pitched notes. Sensitivity is per stem."}
            {" "}
            Graph on two or more rows stacks those spectrograms as an ensemble.
          </p>
          {job.analyses.tabs?.payload?.disclaimer &&
            Object.values(job.analyses.tabs.payload.stems ?? {}).some((stem) => stem?.status === "complete") && (
              <p className="hint">{job.analyses.tabs.payload.disclaimer}</p>
            )}
          <div className="stem-actions">
            {listenStem && (
              <button className="ghost" type="button" onClick={() => { setSolos([]); onHearMix(); }}>
                Full mix
              </button>
            )}
            {!sixStem && (
              <button className="ghost" type="button" disabled={busy || !ready} onClick={() => void run("six")}>
                {cpuSlow ? "6 stems · guitar + piano (slower)" : "6 stems · guitar + piano"}
              </button>
            )}
            {graphStems.length < names.length && (
              <button className="ghost" type="button" onClick={onStackAll}>
                Stack all
              </button>
            )}
            {graphStems.length > 0 && (
              <button className="ghost" type="button" onClick={onClearGraph}>
                Mix graph
              </button>
            )}
          </div>
        </>
      )}
    </article>
  );
});

export default StemsPanel;
