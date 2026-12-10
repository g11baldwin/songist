import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  analysisJsonUrl,
  audioUrl,
  createJob,
  createJobFromInbox,
  deleteJob,
  getHealth,
  getInbox,
  getJob,
  listJobs,
  spectrogramUrl,
} from "./api";
import type { Health, Inbox, JobLibrary } from "./api";
import { uniqueJobSummaries } from "./jobLibrary";
import {
  analyzeInboxLabel,
  inboxFolderLabel,
  inboxPickAfterTracks,
  isCloudInbox,
  libraryPathLabel,
  remoteUiMessage,
  shouldFetchInbox,
  visibleInboxTracks,
} from "./inboxSelect";
import LyricsPanel, { LyricsSheet } from "./LyricsPanel";
import ScoreLanes from "./ScoreLanes";
import StemsPanel from "./StemsPanel";
import type { StemTransport } from "./StemsPanel";
import { minChordDurationSec, simplifyChords } from "./chordDetail";
import type { ChordDetail } from "./chordDetail";
import FreqView from "./FreqView";
import MixViewer from "./MixViewer";
import ComparePanel from "./ComparePanel";
import AuditionPanel from "./AuditionPanel";
import { clampPan } from "./freqZoom";
import {
  forgetLastJob,
  isMissingJobError,
  MISSING_JOB_MESSAGE,
  rememberJob,
  resolveRestoreJobId,
  shouldDropStaleRestore,
  syncJobUrl,
} from "./lastJob";
import { applyPlaySpeed, formatPlaySpeed, listenLabel, PLAY_SPEEDS, wirePlaySpeed, type PlaySpeed } from "./playbackSpeed";
import { graphView, toggleGraphStem } from "./stemGraph";
import type { AnalysisJob, Band, StemName } from "./types";
import { stemNamesOf } from "./types";

const CHORD_DISCLAIMER =
  "Estimated from chroma. Relatives, inversions, and dense mixes will be wrong sometimes. Sevenths (G7, Gm7) show when the 7th is clear in the spectrum; otherwise the triad is kept.";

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

function signedFixed(value: number, digits = 2): string {
  const abs = Math.abs(value).toFixed(digits);
  if (value > 0) return `+${abs}`;
  if (value < 0) return `−${abs}`;
  return abs;
}

function sideToMidDb(width: number): string {
  if (width <= 0) return "−∞";
  if (width >= 1) return "+∞";
  return signedFixed(10 * Math.log10(width / (1 - width)), 1);
}

function stereoWidthCopy(width: number): string {
  if (width < 0.005) return "Dual-mono — left and right are the same";
  if (width < 0.15) return "Typical centered mix — most energy is in the mid";
  if (width < 0.35) return "Wide mix";
  if (width < 0.55) return "Very wide — left and right barely share energy";
  return "More side than mid — possible out-of-phase content";
}

function stereoBalanceCopy(balance: number): string {
  if (Math.abs(balance) < 0.05) return "Even L/R";
  if (balance < 0) return "Louder on the left";
  return "Louder on the right";
}

function stereoPhaseCopy(corr: number): string {
  if (corr > 0.8) return "L and R move together";
  if (corr > 0.3) return "Mostly the same motion";
  if (corr > -0.3) return "L and R are unrelated";
  return "One side is flipped";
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
  const fileRef = useRef<HTMLInputElement | null>(null);
  const stemsRef = useRef<StemTransport | null>(null);
  const listenStemsRef = useRef<StemName[]>([]);
  const [job, setJob] = useState<AnalysisJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [inboxPick, setInboxPick] = useState<string | null>(null);
  const [library, setLibrary] = useState<JobLibrary | null>(null);
  const [listenStems, setListenStems] = useState<StemName[]>([]);
  const [playSpeed, setPlaySpeed] = useState<PlaySpeed>(1);
  const playSpeedRef = useRef<PlaySpeed>(1);
  playSpeedRef.current = playSpeed;
  const [graphStems, setGraphStems] = useState<StemName[]>([]);
  const [followPlayGraph, setFollowPlayGraph] = useState(true);
  const [chordDetail, setChordDetail] = useState<ChordDetail>("less");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(0);
  const [restoring, setRestoring] = useState(() => Boolean(resolveRestoreJobId()));
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const discardJobRef = useRef(false);

  const dropMissingJob = useCallback(() => {
    discardJobRef.current = true;
    forgetLastJob();
    syncJobUrl(null);
    setJob(null);
    setRestoring(false);
    setError(MISSING_JOB_MESSAGE);
  }, []);

  const keepJob = useCallback((next: AnalysisJob) => {
    discardJobRef.current = false;
    setJob(next);
  }, []);

  useEffect(() => {
    setZoom(1);
    setPan(0);
  }, [job?.id]);

  const ready = job?.status === "complete";
  const analyzing = job?.status === "queued" || job?.status === "running";
  const stemsBusy = Boolean(
    job &&
      ["stems", "instrumentation", "vocals"].some((name) => {
        const module = job.analyses[name as "stems" | "instrumentation" | "vocals"];
        return module != null && module.status === "running";
      }),
  );
  const tabsBusy = Boolean(
    job?.analyses.tabs?.status === "running" ||
      Object.values(job?.analyses.tabs?.payload?.stems ?? {}).some((stem) => stem?.status === "running"),
  );
  const lyricsBusy = Boolean(
    job?.analyses.lyrics?.status === "running" ||
      (job?.analyses.lyrics?.status === "pending" && job.analyses.stems?.status === "complete"),
  );
  const durationSec = duration || job?.audio.durationSec || 0;
  const pageOrigin = typeof window !== "undefined" ? window.location.origin : "";
  const localMacInbox = shouldFetchInbox(pageOrigin, health);
  const remoteHint = remoteUiMessage(pageOrigin, health);
  const inboxTracks = visibleInboxTracks(inbox, pageOrigin, health);
  const inboxFolder = inboxFolderLabel(inbox?.inboxLabel ?? inbox?.inboxPath);

  const startClock = () => {
    const audio = audioRef.current;
    if (!audio || !ready) return;
    listenStemsRef.current = [];
    setListenStems([]);
    audio.muted = false;
    audio.volume = 1;
    applyPlaySpeed(audio, playSpeed);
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

  const handlePlayStems = (names: StemName[]) => {
    listenStemsRef.current = names;
    setListenStems(names);
    setFollowPlayGraph(true);
    audioRef.current?.pause();
  };

  const handleHearMix = () => {
    const wasPlaying = listenStemsRef.current.length > 0 || !(audioRef.current?.paused ?? true);
    const resumeAt = currentTime;
    listenStemsRef.current = [];
    setListenStems([]);
    stemsRef.current?.pause();
    const audio = audioRef.current;
    if (!audio || !job) return;
    audio.muted = false;
    audio.volume = 1;
    applyPlaySpeed(audio, playSpeed);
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
    discardJobRef.current = false;
    setError(null);
    setJob(null);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    listenStemsRef.current = [];
    setListenStems([]);
    setGraphStems([]);
    setFollowPlayGraph(true);
    setZoom(1);
    setPan(0);
    setBusy(true);
    try {
      keepJob(await runner());
    } catch (err) {
      if (isMissingJobError(err)) {
        dropMissingJob();
      } else {
        setError(err instanceof Error ? err.message : "Upload failed");
      }
    } finally {
      setBusy(false);
      if (shouldFetchInbox(window.location.origin, health)) {
        void listJobs()
          .then((next) => setLibrary({ ...next, jobs: uniqueJobSummaries(next.jobs ?? []) }))
          .catch(() => undefined);
      }
    }
  }, [keepJob, dropMissingJob, health]);

  const upload = useCallback(
    async (file: File) => {
      await beginJob(() => createJob(file));
    },
    [beginJob],
  );

  const pickInbox = useCallback(
    async (filename: string) => {
      if (!shouldFetchInbox(window.location.origin, health)) return;
      await beginJob(() => createJobFromInbox(filename));
    },
    [beginJob, health],
  );

  const openPast = useCallback(
    async (id: string) => {
      setConfirmRemoveId(null);
      void getHealth()
        .then(setHealth)
        .catch(() => undefined);
      await beginJob(() => getJob(id));
    },
    [beginJob],
  );

  const refreshLibrary = useCallback(async () => {
    if (!shouldFetchInbox(window.location.origin, health)) {
      setLibrary(null);
      return;
    }
    const next = await listJobs();
    setLibrary({ ...next, jobs: uniqueJobSummaries(next.jobs ?? []) });
  }, [health]);

  const removePast = useCallback(
    async (id: string) => {
      setRemovingId(id);
      setError(null);
      try {
        await deleteJob(id);
        setConfirmRemoveId(null);
        if (job?.id === id) {
          discardJobRef.current = true;
          forgetLastJob();
          syncJobUrl(null);
          audioRef.current?.pause();
          if (audioRef.current) audioRef.current.removeAttribute("src");
          stemsRef.current?.pause();
          setPlaying(false);
          setJob(null);
        }
        await refreshLibrary();
      } catch (err) {
        if (isMissingJobError(err)) {
          setConfirmRemoveId(null);
          if (job?.id === id) {
            discardJobRef.current = true;
            forgetLastJob();
            syncJobUrl(null);
            setJob(null);
          }
          await refreshLibrary().catch(() => undefined);
          return;
        }
        setError(err instanceof Error ? err.message : "Could not remove that analysis");
      } finally {
        setRemovingId(null);
      }
    },
    [job?.id, refreshLibrary],
  );

  useEffect(() => {
    const id = resolveRestoreJobId();
    if (!id) {
      setRestoring(false);
      return;
    }
    let cancelled = false;
    setRestoring(true);
    void (async () => {
      try {
        let listed: JobLibrary | null = null;
        try {
          const healthNow = await getHealth();
          if (!cancelled) setHealth(healthNow);
          if (!shouldFetchInbox(window.location.origin, healthNow)) {
            if (!cancelled) setLibrary(null);
            listed = { jobs: [] };
          } else {
            const next = await listJobs();
            listed = { ...next, jobs: uniqueJobSummaries(next.jobs ?? []) };
            if (!cancelled) setLibrary(listed);
          }
        } catch {
          listed = null;
        }
        if (cancelled) return;
        if (shouldDropStaleRestore(id, listed?.jobs ?? null)) {
          dropMissingJob();
          return;
        }
        const next = await getJob(id);
        if (cancelled) return;
        keepJob(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        if (isMissingJobError(err)) {
          dropMissingJob();
          return;
        }
        setJob(null);
        setError(err instanceof Error ? err.message : "Could not load job");
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dropMissingJob, keepJob]);

  useEffect(() => {
    if (discardJobRef.current) {
      forgetLastJob();
      syncJobUrl(null);
      return;
    }
    if (!job) return;
    rememberJob(job);
    syncJobUrl(job.id);
  }, [job]);

  useEffect(() => {
    setInboxPick((current) =>
      inboxPickAfterTracks(visibleInboxTracks(inbox, window.location.origin, health), current),
    );
  }, [inbox, health]);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      let healthNext: Health | null = null;
      try {
        healthNext = await getHealth();
        if (!cancelled) setHealth(healthNext);
      } catch {
        /* health is optional until the API is up */
      }
      if (shouldFetchInbox(window.location.origin, healthNext)) {
        try {
          const next = await getInbox();
          if (!cancelled) setInbox(isCloudInbox(next) ? null : next);
        } catch {
          /* inbox is optional until the API is up */
        }
        try {
          const next = await listJobs();
          if (!cancelled) setLibrary({ ...next, jobs: uniqueJobSummaries(next.jobs ?? []) });
        } catch {
          /* library is optional until the API is up */
        }
      } else if (!cancelled) {
        setInbox(null);
        setLibrary(null);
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
    if (!fastBusy && !stemsBusy && !tabsBusy && !lyricsBusy) return;
    const id = job.id;
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getJob(id);
        if (cancelled) return;
        keepJob(next);
        if (next.status === "failed") {
          setError(next.error ?? "Analysis failed");
        }
      } catch (err) {
        if (cancelled) return;
        if (isMissingJobError(err)) {
          dropMissingJob();
          return;
        }
        setError(err instanceof Error ? err.message : "Polling failed");
      }
    };
    const handle = window.setInterval(tick, fastBusy ? 700 : 1500);
    void tick();
    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, [job?.id, job?.status, stemsBusy, tabsBusy, lyricsBusy]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !ready || !job || restoring) return;
    audio.muted = false;
    audio.crossOrigin = "anonymous";
    audio.src = audioUrl(job.id);
    applyPlaySpeed(audio, playSpeedRef.current);
    const fallbackDuration = job.audio.durationSec || 0;
    const onTime = () => {
      if (!listenStemsRef.current.length) setCurrentTime(audio.currentTime);
    };
    const onMeta = () => setDuration(audio.duration || fallbackDuration);
    const onPlay = () => setPlaying(true);
    const onPause = () => {
      if (!listenStemsRef.current.length) setPlaying(false);
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onPause);
    const unwireSpeed = wirePlaySpeed(audio, () => playSpeedRef.current);
    return () => {
      unwireSpeed();
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onPause);
    };
  }, [ready, job?.id, restoring]);

  useEffect(() => {
    if (audioRef.current) applyPlaySpeed(audioRef.current, playSpeed);
  }, [playSpeed]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
      event.preventDefault();
      if (!ready) return;
      if (playing) pauseClock();
      else if (listenStemsRef.current.length) stemsRef.current?.play();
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

  const handleZoomPan = useCallback((next: { zoom: number; pan: number }) => {
    setZoom(next.zoom);
    setPan(clampPan(next.zoom, next.pan));
  }, []);

  const tempo = job?.analyses.tempo;
  const key = job?.analyses.key;
  const stereo = job?.analyses.stereo;
  const loudness = job?.analyses.loudness;
  const freq = job?.analyses.frequencyTimeline;
  const stemsReady = job?.analyses.stems?.status === "complete";
  const view = graphView(graphStems, listenStems, Boolean(stemsReady), followPlayGraph);
  const meterStem =
    view.mode === "mix"
      ? null
      : view.mode === "stack" && listenStems[0] && view.stems.includes(listenStems[0])
        ? listenStems[0]
        : view.stems[0] ?? null;
  const stemFreq = meterStem ? freq?.payload?.stems?.[meterStem] : undefined;
  const freqView = stemFreq ?? freq?.payload;
  const chords = job?.analyses.chords;
  const rawChordSegments = chords?.payload?.segments;
  const chordSegments = useMemo(() => {
    const minSec = minChordDurationSec(chordDetail, tempo?.payload?.bpm);
    return simplifyChords(rawChordSegments ?? [], minSec);
  }, [rawChordSegments, chordDetail, tempo?.payload?.bpm]);
  const beats = tempo?.payload?.beatTimesSec ?? [];
  const chordDisclaimer = chords?.payload?.disclaimer ?? CHORD_DISCLAIMER;

  const moduleLine = useMemo(() => {
    if (!job) return "";
    if (job.status === "failed") return job.error ?? "Failed";
    const running = job.engine.modules.find((m) => m.status === "running");
    const pending = job.engine.modules.filter((m) => m.status === "pending").length;
    if (running) return `Running ${running.name} · ${pending} left`;
    if (job.status === "complete" && job.analyses.stems?.status === "pending") {
      const stemsOk = health?.stems.available ?? job.engine.stemsAvailable;
      if (stemsOk === false) return "Fast analysis complete · install Demucs to separate stems";
      return job.engine.stemsCpuSlow
        ? "Fast analysis complete · stems waiting (CPU is slow — skip or run)"
        : "Fast analysis complete · stems queued";
    }
    if (job.analyses.stems?.status === "failed") return "Fast analysis complete · stems failed";
    if (job.analyses.stems?.status === "running") return "Fast analysis complete · separating stems…";
    if (job.analyses.tabs?.status === "running") return "Estimating stem tab…";
    if (job.analyses.lyrics?.status === "running") return "Transcribing sung lyrics…";
    if (job.analyses.lyrics?.status === "failed") return "Fast analysis complete · lyrics failed";
    if (job.status === "complete") return "Analysis complete";
    return "Queued…";
  }, [health, job]);

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1 className="wordmark">
            Son<span>gist</span>
          </h1>
          <p className="tag">Upload a mix. Read the room it was mixed in.</p>
        </div>
        <button
          className="upload"
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy || analyzing || restoring}
        >
          Open from this Mac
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

      {remoteHint && (
        <p className="warn remote-mac-hint" role="status">
          {remoteHint}
        </p>
      )}

      {!(restoring && !job) && (
        <div
          className={`drop ${over ? "over" : ""}${job ? " compact" : ""}`}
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
          <h2>Drop a mix from this Mac</h2>
          <p>wav · flac · mp3 · m4a · ogg · aac · up to 8 minutes · click or drag-and-drop</p>
        </div>
      )}

      {localMacInbox && (
      <section className="inbox library">
        <header>
          <h3>Past analyses on this computer</h3>
          {library?.dataPath && <span className="path">{libraryPathLabel(library.dataPath)}</span>}
        </header>
        {(library?.jobs ?? []).length === 0 ? (
          <p className="hint">
            None on this machine yet. Songist used to keep only the last job in the browser. Analyses
            live in <code>{libraryPathLabel(library?.dataPath ?? inbox?.dataPath)}</code>{" "}
            on the computer that ran the API. Songs you opened on Try Live or another computer stayed
            there — they do not follow you here.
          </p>
        ) : (
          <div className="library-scroll" role="region" aria-label="Past analyses">
            <ul>
              {uniqueJobSummaries(library?.jobs ?? []).map((row) => (
                <li key={row.id}>
                  <div>
                    <strong>{row.filename}</strong>
                    <span>
                      {confirmRemoveId === row.id
                        ? "Remove from this computer?"
                        : `${row.status}${row.durationSec != null ? ` · ${fmtTime(row.durationSec)}` : ""}`}
                    </span>
                  </div>
                  <div className="library-actions">
                    {confirmRemoveId === row.id ? (
                      <>
                        <button
                          type="button"
                          className="upload ghost"
                          disabled={removingId === row.id}
                          onClick={() => setConfirmRemoveId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="upload danger"
                          disabled={removingId === row.id}
                          onClick={() => void removePast(row.id)}
                        >
                          {removingId === row.id ? "Removing…" : "Remove"}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="upload"
                          disabled={busy || analyzing || restoring || job?.id === row.id}
                          onClick={() => void openPast(row.id)}
                        >
                          {job?.id === row.id ? "This one" : "Open"}
                        </button>
                        <button
                          type="button"
                          className="upload ghost"
                          disabled={busy || analyzing || restoring || removingId != null}
                          onClick={() => setConfirmRemoveId(row.id)}
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {(library?.jobs ?? []).length > 0 && (
          <p className="hint">
            Remove deletes that analysis folder on this computer, after you confirm. Cancel leaves
            the row.             The list still shows the newest five, then scrolls.
          </p>
        )}
      </section>
      )}

      {localMacInbox && inboxTracks.length > 0 && (
        <section className="inbox">
          <header>
            <h3>Files ready to analyze</h3>
            {inbox && <span className="path">{inboxFolder}</span>}
          </header>
          <p className="hint">
            These are audio files in <code>{inboxFolder}</code> on this Mac, not past jobs.
            Analyze copies them into the jobs folder here. Open from this Mac also picks a mix from
            this machine.
          </p>
          <ul>
            {inboxTracks.map((track) => (
              <li
                key={track.filename}
                className={inboxPick === track.filename ? "selected" : ""}
                onClick={() => setInboxPick(track.filename)}
              >
                <div>
                  <strong>{track.filename}</strong>
                  <span>{fmtBytes(track.bytes)}</span>
                </div>
                <button
                  type="button"
                  className="upload analyze-name"
                  disabled={busy || analyzing || restoring}
                  onClick={(event) => {
                    event.stopPropagation();
                    setInboxPick(track.filename);
                    void pickInbox(track.filename);
                  }}
                >
                  {analyzeInboxLabel(track.filename)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && <div className="error">{error}</div>}
      {restoring && !job && <div className="status">Restoring last analysis…</div>}
      {job && <div className="status">{moduleLine}</div>}

      {job && (
        <section className="stage">
          <FreqView
            jobId={job.id}
            ready={ready && !restoring && freq?.status === "complete"}
            view={view}
            freq={freq?.payload}
            srcFor={(stem) => spectrogramUrl(job.id, stem)}
            durationSec={durationSec}
            currentTime={currentTime}
            playing={playing}
            beats={beats}
            listenStems={listenStems}
            zoom={zoom}
            pan={pan}
            onZoomPan={handleZoomPan}
            onSeek={seekTo}
            onNeedJob={() => {
              if (listenStems.some((name) => !freq?.payload?.stems?.[name])) {
                void getJob(job.id).then(keepJob).catch(() => undefined);
              }
            }}
          />
          <ScoreLanes
            chords={chordSegments}
            lyrics={job.analyses.lyrics?.payload?.lines ?? []}
            lyricsStatus={job.analyses.lyrics?.status}
            stemsMissing={
              (health?.stems.available ?? job.engine.stemsAvailable) === false &&
              job.analyses.stems?.status !== "complete"
            }
            ready={ready}
            durationSec={durationSec}
            currentTime={currentTime}
            zoom={zoom}
            pan={pan}
            onSeek={seekTo}
            onZoomPan={handleZoomPan}
          />
          <div className="chord-meta">
            <p className="chord-disclaimer">
              {chordDisclaimer}
              {chordDetail === "less"
                ? " Less detail hides short passing chords."
                : " More detail shows brief transitions."}{" "}
              Zoom follows the spectrogram time window so the chosen density stays readable.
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
          <LyricsPanel job={job} health={health} onJob={keepJob} onError={setError} />
          <div className="transport">
            <button
              className="play"
              type="button"
              disabled={!ready}
              onClick={() => {
                if (playing) pauseClock();
                else if (listenStems.length) stemsRef.current?.play();
                else startClock();
              }}
            >
              {playing ? "❚❚" : "▶"}
            </button>
            <div className="time">
              {fmtTime(currentTime)} / {fmtTime(durationSec)}
            </div>
            <div
              className="speed"
              role="group"
              aria-label="Playback speed, pitch held"
              title="Slow down or speed up without changing pitch"
            >
              {PLAY_SPEEDS.map((speed) => (
                <button
                  key={speed}
                  type="button"
                  className={playSpeed === speed ? "chip on" : "chip"}
                  onClick={() => setPlaySpeed(speed)}
                >
                  {formatPlaySpeed(speed)}
                </button>
              ))}
              <span className="speed-hint">pitch held</span>
            </div>
            <div className="filename">
              {listenLabel(listenStems, job.audio.filename)}
            </div>
            <div className="meta">
              {job.audio.sampleRate ? `${job.audio.sampleRate} Hz` : ""}{" "}
              {job.audio.channels ? `· ${job.audio.channels} ch` : ""}
            </div>
          </div>
        </section>
      )}

      <audio ref={audioRef} preload="metadata" crossOrigin="anonymous" />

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
                ? `Stacked spectrograms of ${view.stems.join(", ")}. 3D waterfall: Hz left–right, time recedes, amplitude up.`
                : meterStem
                  ? `Waterfall of the ${meterStem} stem. Hz left–right, time into the distance, amplitude up.`
                  : "3D waterfall: frequency left–right, time recedes, amplitude is peak height."}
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
                  <span>Width · side energy</span>
                  <span>
                    {pct(stereo.payload.width)} side · S/M {sideToMidDb(stereo.payload.width)} dB
                  </span>
                </div>
                <div className="track">
                  <div className="typical-span left" title="Typical mix, about 2–15% side" />
                  <div className="fill" style={{ width: `${stereo.payload.width * 100}%` }} />
                  <div className="mid-tick" />
                </div>
                <div className="meter-scale">
                  <span>mono</span>
                  <span className="tick-typical">typical</span>
                  <span className="tick-wide">wide</span>
                  <span className="end">anti-phase</span>
                </div>
                <p className="hint">
                  {stereoWidthCopy(stereo.payload.width)}. 0% is identical L/R; 50% is uncorrelated;
                  100% is L = −R. Centered mixes correctly sit near the left.
                </p>
              </div>
              <div className="meter">
                <div className="meter-label">
                  <span>L/R · loudness balance</span>
                  <span>
                    {stereoBalanceCopy(stereo.payload.lrBalance ?? 0)} ·{" "}
                    {signedFixed(stereo.payload.lrBalance ?? 0)}
                  </span>
                </div>
                <div className="track">
                  <div className="typical-span center" title="Typical mix, near even L/R" />
                  <div
                    className="needle"
                    style={{ left: `${((stereo.payload.lrBalance ?? 0) + 1) * 50}%` }}
                  />
                </div>
                <div className="meter-scale">
                  <span>all L −1</span>
                  <span className="tick-wide">even 0</span>
                  <span className="end">+1 all R</span>
                </div>
                <p className="hint">
                  Which speaker is louder, from −1 (only left) to +1 (only right). Typical mixes
                  sit near 0. This is overall loudness, not where each instrument is panned.
                </p>
              </div>
              <div className="meter">
                <div className="meter-label">
                  <span>Phase · L/R together</span>
                  <span>
                    {stereoPhaseCopy(stereo.payload.phaseCorrelation ?? 0)} ·{" "}
                    {signedFixed(stereo.payload.phaseCorrelation ?? 0)}
                  </span>
                </div>
                <div className="phase">
                  <div className="typical-span right" title="Typical mix, L and R in phase" />
                  <div
                    className="needle"
                    style={{ left: `${((stereo.payload.phaseCorrelation ?? 0) + 1) * 50}%` }}
                  />
                </div>
                <div className="meter-scale">
                  <span>flipped −1</span>
                  <span className="tick-wide">unrelated 0</span>
                  <span className="end">+1 same</span>
                </div>
                <p className="hint">
                  Whether the two speakers move together: +1 same waveform, 0 unrelated, −1 one is
                  inverted. Typical mixes are +0.8 to +1. High phase and low width usually go
                  together.
                </p>
              </div>
              <p className="hint">
                These three numbers describe the uploaded mix. They are not faders — Songist does
                not rewrite or export a new stereo file from them. After stems, you can pan rows
                for listening; that does not change this card or the file.
              </p>
            </>
          )}
        </article>
      )}

      {job && (
        <MixViewer
          job={job}
          currentTime={currentTime}
          durationSec={durationSec}
          playing={playing}
          listenStems={listenStems}
          audioRef={audioRef}
          onSeek={seekTo}
        />
      )}

      {job && <LyricsSheet job={job} currentTime={currentTime} />}

      {job && (
        <StemsPanel
          ref={stemsRef}
          job={job}
          health={health}
          ready={ready}
          playing={playing}
          currentTime={currentTime}
          durationSec={durationSec}
          playSpeed={playSpeed}
          onJob={keepJob}
          onError={setError}
          listenStems={listenStems}
          graphStems={graphStems}
          onPlayStems={handlePlayStems}
          onHearMix={handleHearMix}
          onStemClock={handleStemClock}
          onSeek={seekTo}
          onToggleGraph={(name) => setGraphStems((current) => toggleGraphStem(current, name))}
          onStackAll={() => setGraphStems(stemNamesOf(job))}
          onClearGraph={() => {
            setGraphStems([]);
            setFollowPlayGraph(false);
          }}
        />
      )}

      {job && ready && (
        <ComparePanel
          job={job}
          libraryJobs={library?.jobs ?? []}
          health={health}
          onError={setError}
          onLibraryRefresh={refreshLibrary}
        />
      )}

      {job && ready && <AuditionPanel job={job} bpm={tempo?.payload?.bpm ?? null} />}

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

      {!job && !restoring && (
        <p className="idle-note">
          Fast analysis is CPU, including a chord timeline estimate. Four-stem Demucs is optional
          and skippable; six-stem guitar and piano is on request. Sung lyrics are captured from the
          vocal stem when singing is present.
        </p>
      )}
    </div>
  );
}
