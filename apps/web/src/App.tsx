import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analysisJsonUrl, audioUrl, createJob, createJobFromInbox, getInbox, getJob, spectrogramUrl } from "./api";
import type { Inbox } from "./api";
import StemsPanel, { STEM_COLOR } from "./StemsPanel";
import type { StemTransport } from "./StemsPanel";
import { minChordDurationSec, simplifyChords } from "./chordDetail";
import type { ChordDetail } from "./chordDetail";
import { graphView, toggleGraphStem } from "./stemGraph";
import type { AnalysisJob, Band, ChordSegment, StemName } from "./types";
import { STEM_NAMES } from "./types";

const PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const CHORD_DISCLAIMER =
  "Estimated from chroma. Relatives, inversions, and dense mixes will be wrong sometimes.";

function chordFill(root: string | null, quality: string): string {
  if (!root || quality === "none") return "rgba(241, 235, 224, 0.08)";
  const i = Math.max(0, PITCH_CLASSES.indexOf(root));
  const hue = (i * 30 + (quality === "min" ? 14 : 0)) % 360;
  const sat = quality === "dim" ? 22 : quality === "min" ? 34 : 44;
  return `hsl(${hue} ${sat}% 32%)`;
}

function chordAtTime(segments: ChordSegment[], time: number): ChordSegment | null {
  if (!segments.length) return null;
  const hit = segments.find((seg) => time >= seg.startSec && time < seg.endSec);
  if (hit) return hit;
  return segments[segments.length - 1];
}

const ACCEPT = ".wav,.flac,.mp3,.m4a,.ogg,.aac,audio/wav,audio/flac,audio/mpeg,audio/mp4,audio/ogg,audio/aac";

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function pct(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${Math.round(value * 100)}%`;
}

function bandAtTime(band: Band, timeHopSec: number, currentTime: number): number {
  if (!band.dbOverTime.length) return -80;
  const idx = Math.min(
    band.dbOverTime.length - 1,
    Math.max(0, Math.round(currentTime / Math.max(timeHopSec, 0.001))),
  );
  return band.dbOverTime[idx];
}

function dbToHeight(db: number): number {
  const min = -70;
  const max = -5;
  return Math.max(6, Math.min(100, ((db - min) / (max - min)) * 100));
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function App() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const specRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const stemsRef = useRef<StemTransport | null>(null);
  const listenStemRef = useRef<StemName | null>(null);
  const [job, setJob] = useState<AnalysisJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [listenStem, setListenStem] = useState<StemName | null>(null);
  const [graphStems, setGraphStems] = useState<StemName[]>([]);
  const [followPlayGraph, setFollowPlayGraph] = useState(true);
  const [chordDetail, setChordDetail] = useState<ChordDetail>("less");

  const ready = job?.status === "complete";
  const analyzing = job?.status === "queued" || job?.status === "running";
  const stemsBusy = Boolean(
    job &&
      ["stems", "instrumentation", "vocals"].some((name) => {
        const module = job.analyses[name as "stems" | "instrumentation" | "vocals"];
        return module != null && (module.status === "pending" || module.status === "running");
      }),
  );
  const tabsBusy = Boolean(
    job?.analyses.tabs?.status === "running" ||
      Object.values(job?.analyses.tabs?.payload?.stems ?? {}).some((stem) => stem?.status === "running"),
  );
  const durationSec = duration || job?.audio.durationSec || 0;

  const startClock = () => {
    const audio = audioRef.current;
    if (!audio || !ready) return;
    listenStemRef.current = null;
    setListenStem(null);
    audio.muted = false;
    audio.volume = 1;
    if (audio.ended || (audio.duration && audio.currentTime >= audio.duration - 0.05)) {
      audio.currentTime = 0;
      setCurrentTime(0);
    }
    stemsRef.current?.pause();
    if (audio.paused) void audio.play().catch(() => undefined);
  };

  const pauseClock = () => {
    stemsRef.current?.pause();
    audioRef.current?.pause();
    setPlaying(false);
  };

  const handlePlayStem = (name: StemName) => {
    listenStemRef.current = name;
    setListenStem(name);
    setFollowPlayGraph(true);
    audioRef.current?.pause();
  };

  const handleHearMix = () => {
    const wasPlaying = Boolean(listenStemRef.current) || !(audioRef.current?.paused ?? true);
    const resumeAt = currentTime;
    listenStemRef.current = null;
    setListenStem(null);
    stemsRef.current?.pause();
    const audio = audioRef.current;
    if (!audio || !job) return;
    audio.muted = false;
    audio.volume = 1;
    if (Number.isFinite(resumeAt) && resumeAt > 0) {
      try {
        audio.currentTime = resumeAt;
      } catch {
        /* not seekable yet */
      }
    }
    if (wasPlaying && audio.paused) void audio.play().catch(() => undefined);
  };

  const handleStemClock = (event: { playing?: boolean; time?: number }) => {
    if (event.playing != null) setPlaying(event.playing);
    if (event.time != null) setCurrentTime(event.time);
  };

  const beginJob = useCallback(async (runner: () => Promise<AnalysisJob>) => {
    setError(null);
    setJob(null);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    listenStemRef.current = null;
    setListenStem(null);
    setGraphStems([]);
    setFollowPlayGraph(true);
    setBusy(true);
    try {
      setJob(await runner());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }, []);

  const upload = useCallback(
    async (file: File) => {
      await beginJob(() => createJob(file));
    },
    [beginJob],
  );

  const pickInbox = useCallback(
    async (filename: string) => {
      await beginJob(() => createJobFromInbox(filename));
    },
    [beginJob],
  );

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("job");
    if (!id) return;
    let cancelled = false;
    void getJob(id)
      .then((next) => {
        if (!cancelled) setJob(next);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load job");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getInbox();
        if (!cancelled) setInbox(next);
      } catch {
        /* inbox is optional until the API is up */
      }
    };
    void tick();
    const handle = window.setInterval(tick, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, []);

  useEffect(() => {
    if (!job) return;
    const fastBusy = job.status === "queued" || job.status === "running";
    if (!fastBusy && !stemsBusy && !tabsBusy) return;
    const id = job.id;
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getJob(id);
        if (!cancelled) setJob(next);
        if (next.status === "failed") {
          setError(next.error ?? "Analysis failed");
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Polling failed");
      }
    };
    const handle = window.setInterval(tick, fastBusy ? 700 : 1500);
    void tick();
    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, [job?.id, job?.status, stemsBusy, tabsBusy]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !ready || !job) return;
    audio.muted = false;
    audio.src = audioUrl(job.id);
    const fallbackDuration = job.audio.durationSec || 0;
    const onTime = () => {
      if (!listenStemRef.current) setCurrentTime(audio.currentTime);
    };
    const onMeta = () => setDuration(audio.duration || fallbackDuration);
    const onPlay = () => setPlaying(true);
    const onPause = () => {
      if (!listenStemRef.current) setPlaying(false);
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onPause);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onPause);
    };
  }, [ready, job?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      event.preventDefault();
      const audio = audioRef.current;
      if (!audio || !ready) return;
      if (playing) pauseClock();
      else startClock();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready, playing]);

  const seekTo = (time: number) => {
    if (!durationSec) return;
    const next = Math.min(durationSec, Math.max(0, time));
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.currentTime = next;
      } catch {
        /* not seekable yet */
      }
    }
    stemsRef.current?.seek(next);
    setCurrentTime(next);
  };

  const seekFrom = (el: HTMLElement | null, clientX: number) => {
    if (!el || !durationSec) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    seekTo(ratio * durationSec);
  };

  const tempo = job?.analyses.tempo;
  const key = job?.analyses.key;
  const stereo = job?.analyses.stereo;
  const loudness = job?.analyses.loudness;
  const freq = job?.analyses.frequencyTimeline;
  const stemsReady = job?.analyses.stems?.status === "complete";
  const view = graphView(graphStems, listenStem, Boolean(stemsReady), followPlayGraph);
  const meterStem =
    view.mode === "mix"
      ? null
      : view.mode === "stack" && listenStem && view.stems.includes(listenStem)
        ? listenStem
        : view.stems[0] ?? null;
  const stemFreq = meterStem ? freq?.payload?.stems?.[meterStem] : undefined;
  const freqView = stemFreq ?? freq?.payload;
  const chords = job?.analyses.chords;
  const rawChordSegments = chords?.payload?.segments;
  const chordSegments = useMemo(() => {
    const minSec = minChordDurationSec(chordDetail, tempo?.payload?.bpm);
    return simplifyChords(rawChordSegments ?? [], minSec);
  }, [rawChordSegments, chordDetail, tempo?.payload?.bpm]);
  const currentChord = chordAtTime(chordSegments, currentTime);
  const beats = tempo?.payload?.beatTimesSec ?? [];
  const playheadPct = durationSec > 0 ? (currentTime / durationSec) * 100 : 0;
  const chordDisclaimer = chords?.payload?.disclaimer ?? CHORD_DISCLAIMER;

  const moduleLine = useMemo(() => {
    if (!job) return "";
    if (job.status === "failed") return job.error ?? "Failed";
    const running = job.engine.modules.find((m) => m.status === "running");
    const pending = job.engine.modules.filter((m) => m.status === "pending").length;
    if (running) return `Running ${running.name} · ${pending} left`;
    if (job.status === "complete" && job.analyses.stems?.status === "pending") {
      return job.engine.stemsCpuSlow
        ? "Fast analysis complete · stems waiting (CPU is slow — skip or run)"
        : "Fast analysis complete · stems queued";
    }
    if (job.analyses.stems?.status === "running") return "Fast analysis complete · separating stems…";
    if (job.analyses.tabs?.status === "running") return "Estimating stem tab…";
    if (job.status === "complete") return "Analysis complete";
    return "Queued…";
  }, [job]);

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1 className="wordmark">
            Son<span>gist</span>
          </h1>
          <p className="tag">Upload a mix. Read the room it was mixed in.</p>
        </div>
        <button className="upload" type="button" onClick={() => fileRef.current?.click()} disabled={busy || analyzing}>
          Open file on this VM
        </button>
        <input
          ref={fileRef}
          className="file-input"
          type="file"
          accept={ACCEPT}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
            e.target.value = "";
          }}
        />
      </header>

      {!job && (
        <div
          className={`drop ${over ? "over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const file = e.dataTransfer.files[0];
            if (file) void upload(file);
          }}
          onClick={() => fileRef.current?.click()}
        >
          <h2>Open a file on this VM</h2>
          <p>wav · flac · mp3 · m4a · ogg · aac · up to 8 minutes · Try Live file picker</p>
        </div>
      )}

      <section className="inbox">
        <header>
          <h3>Tracks on this VM</h3>
          {inbox && <span className="path">{inbox.inboxPath}</span>}
        </header>
        <p className="hint">
          Drop a song into the Project folder{" "}
          <code>{inbox?.dropPath ?? "/cursor/stores/bc-644e54a2-d94c-4379-ae4f-cd8684fd374f/media/uploads"}</code>
          . It is copied here and listed below. Or use <strong>Open file on this VM</strong> and pick it from{" "}
          <code>{inbox?.inboxPath ?? "~/Songist-Uploads"}</code>.
        </p>
        {(inbox?.tracks ?? []).length === 0 ? (
          <p className="hint">No audio in the inbox yet.</p>
        ) : (
          <ul>
            {(inbox?.tracks ?? []).map((track) => (
              <li key={track.filename}>
                <div>
                  <strong>{track.filename}</strong>
                  <span>{fmtBytes(track.bytes)}</span>
                </div>
                <button
                  type="button"
                  className="upload"
                  disabled={busy || analyzing}
                  onClick={() => void pickInbox(track.filename)}
                >
                  Analyze
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && <div className="error">{error}</div>}
      {job && <div className="status">{moduleLine}</div>}

      {job && (
        <section className="stage">
          <div className={`spec-wrap${view.mode === "stack" ? " stacked" : ""}`}>
            {view.mode !== "stack" && (
              <div className="freq-axis">
                <span>20 kHz</span>
                <span>2 kHz</span>
                <span>200 Hz</span>
                <span>20 Hz</span>
              </div>
            )}
            {view.mode === "stack" ? (
              <div className="spec-stack">
                {view.stems.map((name) => (
                  <div
                    key={name}
                    className={`spec-lane${listenStem === name ? " live" : ""}`}
                  >
                    <div className="spec-lane-label">
                      <span className="spec-lane-hz">20 kHz</span>
                      <span className="spec-lane-name" style={{ color: STEM_COLOR[name] }}>
                        {name}
                      </span>
                      <span className="spec-lane-hz">20 Hz</span>
                    </div>
                    <div className="spec" onClick={(e) => seekFrom(e.currentTarget, e.clientX)}>
                      {ready && freq?.status === "complete" ? (
                        <img
                          src={spectrogramUrl(job.id, name)}
                          alt={`${name} log-frequency spectrogram`}
                          style={{ height: view.stems.length <= 2 ? 140 : 104 }}
                          onLoad={() => {
                            if (!freq?.payload?.stems?.[name]) {
                              void getJob(job.id).then(setJob).catch(() => undefined);
                            }
                          }}
                        />
                      ) : (
                        <div style={{ height: view.stems.length <= 2 ? 140 : 104 }} />
                      )}
                      {ready &&
                        beats.map((t, i) => (
                          <div
                            key={`${name}-${t}-${i}`}
                            className={`beat ${i % 4 === 0 ? "down" : ""}`}
                            style={{ left: `${(t / (durationSec || 1)) * 100}%` }}
                          />
                        ))}
                      <div className="playhead" style={{ left: `${playheadPct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                className="spec"
                ref={specRef}
                onClick={(e) => seekFrom(specRef.current, e.clientX)}
              >
                {ready && freq?.status === "complete" ? (
                  <img
                    key={view.stems[0] ?? "mix"}
                    src={spectrogramUrl(job.id, view.mode === "single" ? view.stems[0] : null)}
                    alt={
                      view.mode === "single"
                        ? `${view.stems[0]} log-frequency spectrogram`
                        : "Log-frequency spectrogram"
                    }
                    onLoad={() => {
                      const name = view.stems[0];
                      if (name && !freq?.payload?.stems?.[name]) {
                        void getJob(job.id).then(setJob).catch(() => undefined);
                      }
                    }}
                  />
                ) : (
                  <div style={{ height: 280 }} />
                )}
                {ready &&
                  beats.map((t, i) => (
                    <div
                      key={`${t}-${i}`}
                      className={`beat ${i % 4 === 0 ? "down" : ""}`}
                      style={{ left: `${(t / (durationSec || 1)) * 100}%` }}
                    />
                  ))}
                <div className="playhead" style={{ left: `${playheadPct}%` }} />
              </div>
            )}
          </div>
          <div className="chord-wrap">
            <div className="chord-now" title={currentChord?.label ?? "No chord"}>
              <span>{currentChord?.label ?? "—"}</span>
            </div>
            <div className="chord-lane" onClick={(e) => seekFrom(e.currentTarget, e.clientX)}>
              {ready &&
                chordSegments.map((seg, i) => {
                  const widthPct = durationSec > 0 ? ((seg.endSec - seg.startSec) / durationSec) * 100 : 0;
                  const leftPct = durationSec > 0 ? (seg.startSec / durationSec) * 100 : 0;
                  const active = currentChord === seg;
                  return (
                    <div
                      key={`${seg.startSec}-${seg.label}-${i}`}
                      className={`chord-seg${active ? " active" : ""}`}
                      title={`${seg.label} · ${seg.startSec.toFixed(1)}s–${seg.endSec.toFixed(1)}s · ${Math.round(seg.confidence * 100)}%`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${Math.max(widthPct, 0.4)}%`,
                        background: chordFill(seg.root, seg.quality),
                      }}
                    >
                      {widthPct > 4 ? seg.label : ""}
                    </div>
                  );
                })}
              <div className="playhead" style={{ left: `${playheadPct}%` }} />
            </div>
          </div>
          <div className="chord-meta">
            <p className="chord-disclaimer">
              {chordDisclaimer}
              {chordDetail === "less"
                ? " Less detail hides short passing chords."
                : " More detail shows brief transitions."}
            </p>
            <div className="chord-detail" role="group" aria-label="Chord timeline detail">
              <button
                type="button"
                className={chordDetail === "less" ? "chip on" : "chip"}
                onClick={() => setChordDetail("less")}
              >
                Less detail
              </button>
              <button
                type="button"
                className={chordDetail === "more" ? "chip on" : "chip"}
                onClick={() => setChordDetail("more")}
              >
                More detail
              </button>
            </div>
          </div>
          <div className="transport">
            <button
              className="play"
              type="button"
              disabled={!ready}
              onClick={() => {
                if (playing) pauseClock();
                else startClock();
              }}
            >
              {playing ? "❚❚" : "▶"}
            </button>
            <div className="time">
              {fmtTime(currentTime)} / {fmtTime(durationSec)}
            </div>
            <div className="filename">
              {listenStem ? `${listenStem} stem` : job.audio.filename}
            </div>
            <div className="meta">
              {job.audio.sampleRate ? `${job.audio.sampleRate} Hz` : ""}{" "}
              {job.audio.channels ? `· ${job.audio.channels} ch` : ""}
            </div>
          </div>
        </section>
      )}

      <audio ref={audioRef} preload="metadata" />

      {job && (
        <div className="grid">
          <article className="card">
            <h3>
              {view.mode === "stack"
                ? `Frequency · ${view.stems.join(" + ")}`
                : meterStem
                  ? `Frequency · ${meterStem}`
                  : "Frequency"}
            </h3>
            <div className="bands">
              {(freqView?.bands ?? []).map((band) => {
                const db = bandAtTime(band, freqView?.timeHopSec ?? 0.1, currentTime);
                return (
                  <div className="band" key={band.name}>
                    <div className="col">
                      <div className="fill" style={{ height: `${dbToHeight(db)}%` }} />
                    </div>
                    <span>{band.name}</span>
                  </div>
                );
              })}
            </div>
            <p className="hint">
              {view.mode === "stack"
                ? `Stacked log-frequency spectrograms of ${view.stems.join(", ")}.`
                : meterStem
                  ? `Log-frequency spectrogram of the ${meterStem} stem, not the full mix.`
                  : "Log-frequency spectrogram from the analysis engine, not a browser guess."}
            </p>
          </article>

          <article className="card">
            <h3>Tempo</h3>
            <div className="value">
              {tempo?.payload?.bpm ?? "—"}
              <small>BPM</small>
            </div>
            <p className="hint">
              {tempo?.payload?.source === "drums" ? "From the drums stem · " : "From the mix · "}
              confidence {pct(tempo?.confidence)}
            </p>
            {tempo?.payload && !tempo.payload.constant && (
              <p className="warn">Unstable tempo — showing a single BPM anyway.</p>
            )}
            {!!tempo?.payload?.octaveCandidates.length && (
              <p className="hint">
                2×/0.5× candidates: {tempo.payload.octaveCandidates.map((n) => `${n}`).join(" · ")}
              </p>
            )}
          </article>

          <article className="card">
            <h3>Key</h3>
            <div className="value">
              {key?.payload ? `${key.payload.key} ${key.payload.scale}` : "—"}
            </div>
            <p className="hint">Confidence {pct(key?.confidence)} · estimate, not a guarantee</p>
            {key?.payload?.alternate && (
              <p className="hint">
                Relative: {key.payload.alternate.key} {key.payload.alternate.scale}
              </p>
            )}
          </article>

          <article className="card">
            <h3>Loudness</h3>
            <div className="value">
              {loudness?.payload?.integratedLufs ?? "—"}
              <small>LUFS</small>
            </div>
            <p className="hint">
              True peak {loudness?.payload?.truePeakDbtp ?? "—"} dBTP · ITU-R BS.1770
            </p>
          </article>
        </div>
      )}

      {job && (
        <article className="card" style={{ marginTop: 12 }}>
          <h3>Stereo image</h3>
          {stereo?.payload?.width == null ? (
            <p className="hint">Mono source — width, balance, and phase are null.</p>
          ) : (
            <>
              <div className="meter">
                <div className="meter-label">
                  <span>Width</span>
                  <span>{stereo.payload.width.toFixed(2)}</span>
                </div>
                <div className="track">
                  <div className="fill" style={{ width: `${stereo.payload.width * 100}%` }} />
                </div>
              </div>
              <div className="meter">
                <div className="meter-label">
                  <span>L</span>
                  <span>R · {(stereo.payload.lrBalance ?? 0).toFixed(2)}</span>
                </div>
                <div className="track">
                  <div
                    className="needle"
                    style={{ left: `${((stereo.payload.lrBalance ?? 0) + 1) * 50}%` }}
                  />
                </div>
              </div>
              <div className="meter">
                <div className="meter-label">
                  <span>Phase −1</span>
                  <span>+1 · {(stereo.payload.phaseCorrelation ?? 0).toFixed(2)}</span>
                </div>
                <div className="phase">
                  <div
                    className="needle"
                    style={{ left: `${((stereo.payload.phaseCorrelation ?? 0) + 1) * 50}%` }}
                  />
                </div>
              </div>
            </>
          )}
        </article>
      )}

      {job && (
        <StemsPanel
          ref={stemsRef}
          job={job}
          ready={ready}
          playing={playing}
          currentTime={currentTime}
          durationSec={durationSec}
          onJob={setJob}
          onError={setError}
          listenStem={listenStem}
          graphStems={graphStems}
          onPlayStem={handlePlayStem}
          onHearMix={handleHearMix}
          onStemClock={handleStemClock}
          onSeek={seekTo}
          onToggleGraph={(name) => setGraphStems((current) => toggleGraphStem(current, name))}
          onStackAll={() => setGraphStems([...STEM_NAMES])}
          onClearGraph={() => {
            setGraphStems([]);
            setFollowPlayGraph(false);
          }}
        />
      )}

      {job && (
        <section className="json">
          <header>
            <h3>analysis.json · engine {job.engine.version}</h3>
            {ready && (
              <a href={analysisJsonUrl(job.id)} download={`${job.audio.filename}.analysis.json`}>
                Download
              </a>
            )}
          </header>
          <pre>{JSON.stringify(job, null, 2)}</pre>
        </section>
      )}

      {!job && (
        <p className="idle-note">
          Fast analysis is CPU, including a chord timeline estimate. Four-stem Demucs is optional and skippable.
        </p>
      )}
    </div>
  );
}
