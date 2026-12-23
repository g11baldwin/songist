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
  patchChordSegments,
  saveSheetMeta,
  saveSheetVoicings,
  spectrogramUrl,
  startStemTab,
} from "./api";
import { mergeJobLibraries } from "./jobsPayload";
import type { Health, Inbox, JobLibrary, JobSummary } from "./api";
import AnalysisProgress from "./AnalysisProgress";
import { analysisProgress, type ClientWait } from "./analysisProgressModel";
import ChordEditor from "./ChordEditor";
import DashboardDock from "./DashboardDock";
import {
  inboxFolderLabel,
  libraryPathLabel,
  remoteUiMessage,
  shouldFetchInbox,
  shouldFetchPastJobs,
  shouldRefetchPastOnHealth,
  uniquePastJobs,
  visibleInboxTracks,
} from "./inboxSelect";
import { matchingJobIds, sameMix, summaryFromJob } from "./jobLibrary";
import LyricsPanel, { LyricsSheet } from "./LyricsPanel";
import ScoreLanes from "./ScoreLanes";
import StemsPanel from "./StemsPanel";
import type { StemTransport } from "./StemsPanel";
import { minChordDurationSec, simplifyChords } from "./chordDetail";
import type { ChordDetail } from "./chordDetail";
import { beatGrid } from "./measures";
import {
  displayChordLabel,
  keyTonic,
  readChordNotation,
  rememberChordNotation,
  type ChordNotation,
} from "./nashville";
import {
  mergeAdjacentBubbles,
  mergeChordSnapshot,
  relabelRange,
  sameChordSegments,
  splitRange,
  type MergeDirection,
  type ParsedChord,
} from "./chordEdit";
import FreqView from "./FreqView";
import MixViewer from "./MixViewer";
import ComparePanel from "./ComparePanel";
import TabSheet from "./TabSheet";
import AuditionPanel from "./AuditionPanel";
import StemSoundPanel from "./StemSoundPanel";
import { clampPan } from "./freqZoom";
import { tempoHalfWidth, tempoRangeLabel } from "./tempoRange";
import {
  forgetLastJob,
  isMissingJobError,
  MISSING_JOB_MESSAGE,
  pickRestoreJobId,
  readLastJobSnapshot,
  rememberJob,
  resolveRestoreJobId,
  syncJobUrl,
} from "./lastJob";
import { forgetLyricEditsFor, overlayLyricEdits, readLyricEdits, rememberLyricEdit } from "./lyricEdit";
import { applyPlaySpeed, formatPlaySpeed, listenLabel, PLAY_SPEEDS, wirePlaySpeed, type PlaySpeed } from "./playbackSpeed";
import { graphView, toggleGraphStem } from "./stemGraph";
import type { AnalysisJob, Band, ChordSegment, StemName } from "./types";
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

export default function App() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const stemsRef = useRef<StemTransport | null>(null);
  const listenStemsRef = useRef<StemName[]>([]);
  const [job, setJob] = useState<AnalysisJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [busy, setBusy] = useState(false);
  const [clientWait, setClientWait] = useState<ClientWait | null>(null);
  const [over, setOver] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [library, setLibrary] = useState<JobLibrary | null>(null);
  const healthComputerRef = useRef<boolean | undefined>(undefined);
  const [listenStems, setListenStems] = useState<StemName[]>([]);
  const [playSpeed, setPlaySpeed] = useState<PlaySpeed>(1);
  const playSpeedRef = useRef<PlaySpeed>(1);
  playSpeedRef.current = playSpeed;
  const [graphStems, setGraphStems] = useState<StemName[]>([]);
  const [followPlayGraph, setFollowPlayGraph] = useState(true);
  const [chordDetail, setChordDetail] = useState<ChordDetail>("less");
  const [chordNotation, setChordNotation] = useState<ChordNotation>(() =>
    typeof window === "undefined" ? "concert" : readChordNotation(),
  );
  const [showMeasures, setShowMeasures] = useState(true);
  const [selectedChordKey, setSelectedChordKey] = useState<{ startSec: number; endSec: number } | null>(null);
  const [chordBusy, setChordBusy] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(0);
  const [restoring, setRestoring] = useState(() => Boolean(resolveRestoreJobId()));
  const [freqHelp, setFreqHelp] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const discardJobRef = useRef(false);
  const jobRef = useRef<AnalysisJob | null>(null);
  const chordDirtyRef = useRef(false);
  const vocalTabRequestedRef = useRef<string | null>(null);
  jobRef.current = job;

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
    const merged = overlayLyricEdits(next, readLastJobSnapshot(), readLyricEdits());
    if (merged.analyses.lyrics?.payload?.edited) rememberLyricEdit(merged);
    setJob(merged);
    const row = summaryFromJob(merged);
    setLibrary((current) => {
      const origin = window.location.origin;
      const jobs = uniquePastJobs(
        {
          thisComputer: true,
          dataPath: current?.dataPath ?? null,
          jobs: [row, ...(current?.jobs ?? [])],
        },
        origin,
        { thisComputer: true },
      );
      return {
        thisComputer: true,
        dataPath: current?.dataPath ?? null,
        jobs,
      };
    });
  }, []);

  useEffect(() => {
    setZoom(1);
    setPan(0);
    setSelectedChordKey(null);
    chordDirtyRef.current = false;
    vocalTabRequestedRef.current = null;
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
  const vocalTab = job?.analyses.tabs?.payload?.stems?.vocals;
  const stemsSeparated = job?.analyses.stems?.status === "complete";
  const hasVocalStem = Boolean(job?.analyses.stems?.payload?.files?.vocals);
  const melodyStatus: "ready" | "running" | "needs-stems" | "needs-tab" = vocalTab?.status === "complete"
    ? "ready"
    : vocalTab?.status === "running" || job?.analyses.tabs?.status === "running"
      ? "running"
      : stemsSeparated && hasVocalStem
        ? "needs-tab"
        : "needs-stems";

  const fillVocalMelody = useCallback(async () => {
    const current = jobRef.current;
    if (!current) return;
    setError(null);
    try {
      keepJob(await startStemTab(current.id, "vocals"));
    } catch (err) {
      vocalTabRequestedRef.current = null;
      setError(err instanceof Error ? err.message : "Vocal melody failed");
    }
  }, [keepJob]);

  useEffect(() => {
    if (!job || melodyStatus !== "needs-tab") return;
    if (vocalTabRequestedRef.current === job.id) return;
    vocalTabRequestedRef.current = job.id;
    void fillVocalMelody();
  }, [job?.id, melodyStatus, fillVocalMelody]);
  const durationSec = duration || job?.audio.durationSec || 0;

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

  const refreshLibrary = useCallback(async (mode: "merge" | "replace" = "merge") => {
    const origin = window.location.origin;
    if (!shouldFetchPastJobs(origin, health)) {
      return;
    }
    const next = await listJobs();
    setLibrary((current) => mergeJobLibraries(current, next, mode));
  }, [health]);

  const beginJob = useCallback(
    async (runner: (onUpload?: (fraction: number) => void) => Promise<AnalysisJob>, wait: ClientWait) => {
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
      setClientWait(wait);
      setBusy(true);
      try {
        keepJob(
          await runner((fraction) => {
            setClientWait((current) => (current ? { ...current, fraction } : current));
          }),
        );
      } catch (err) {
        if (isMissingJobError(err)) {
          dropMissingJob();
        } else {
          setError(err instanceof Error ? err.message : "Upload failed");
        }
      } finally {
        setBusy(false);
        setClientWait(null);
        void refreshLibrary().catch(() => undefined);
      }
    },
    [keepJob, dropMissingJob, refreshLibrary],
  );

  const upload = useCallback(
    async (file: File) => {
      await beginJob(
        (onUpload) => createJob(file, onUpload),
        { kind: "upload", filename: file.name, fraction: 0 },
      );
    },
    [beginJob],
  );

  const pickInbox = useCallback(
    async (filename: string) => {
      await beginJob(() => createJobFromInbox(filename), { kind: "inbox", filename, fraction: null });
    },
    [beginJob],
  );

  const openPast = useCallback(
    async (id: string) => {
      setConfirmRemoveId(null);
      const filename = library?.jobs.find((row) => row.id === id)?.filename ?? id;
      await beginJob(() => getJob(id), { kind: "open", filename, fraction: null });
    },
    [beginJob, library?.jobs],
  );

  const viewingThisMix = useCallback(
    (row: JobSummary, deletedIds?: string[]) => {
      if (!job) return false;
      if (deletedIds?.includes(job.id) || job.id === row.id) return true;
      return sameMix(summaryFromJob(job), row);
    },
    [job],
  );

  const closeOpenJob = useCallback(() => {
    discardJobRef.current = true;
    forgetLastJob();
    syncJobUrl(null);
    audioRef.current?.pause();
    if (audioRef.current) audioRef.current.removeAttribute("src");
    stemsRef.current?.pause();
    setPlaying(false);
    setJob(null);
  }, []);

  const removePast = useCallback(
    async (row: JobSummary) => {
      setRemovingId(row.id);
      setError(null);
      try {
        const result = await deleteJob(row.id);
        setConfirmRemoveId(null);
        const deletedIds = result.deleted?.length ? result.deleted : matchingJobIds(library?.jobs ?? [], row);
        forgetLyricEditsFor(deletedIds);
        if (viewingThisMix(row, deletedIds)) {
          closeOpenJob();
        }
        await refreshLibrary("replace");
      } catch (err) {
        if (isMissingJobError(err)) {
          setConfirmRemoveId(null);
          forgetLyricEditsFor(matchingJobIds(library?.jobs ?? [], row));
          if (viewingThisMix(row)) {
            closeOpenJob();
          }
          await refreshLibrary("replace").catch(() => undefined);
          return;
        }
        setError(err instanceof Error ? err.message : "Could not remove that analysis");
      } finally {
        setRemovingId(null);
      }
    },
    [closeOpenJob, library?.jobs, refreshLibrary, viewingThisMix],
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
        const origin = window.location.origin;
        let nextHealth: Health | null = null;
        try {
          nextHealth = await getHealth();
          if (!cancelled) setHealth(nextHealth);
        } catch {
          nextHealth = null;
        }
        if (!shouldFetchPastJobs(origin, nextHealth)) {
          listed = { thisComputer: false, dataPath: null, jobs: [] };
          if (!cancelled) {
            setLibrary(listed);
            forgetLastJob();
            syncJobUrl(null);
            setJob(null);
          }
          return;
        } else {
          try {
            const next = await listJobs();
            listed = next;
            if (!cancelled) setLibrary((current) => mergeJobLibraries(current, next));
          } catch {
            listed = null;
          }
        }
        if (cancelled) return;
        const shown = listed?.jobs ?? [];
        const target = pickRestoreJobId(id, shown);
        try {
          const next = await getJob(target);
          if (cancelled) return;
          const snap = readLastJobSnapshot();
          const merged = mergeChordSnapshot(next, snap);
          keepJob(merged);
          const diskSegs = next.analyses.chords?.payload?.segments;
          const snapSegs = merged.analyses.chords?.payload?.segments;
          if (snapSegs && !sameChordSegments(diskSegs, snapSegs)) {
            void patchChordSegments(merged.id, snapSegs)
              .then((saved) => {
                if (!cancelled) keepJob(saved);
              })
              .catch(() => undefined);
          }
          setError(null);
        } catch (err) {
          if (cancelled) return;
          if (isMissingJobError(err) && shown.length && shown[0].id !== target) {
            const next = await getJob(shown[0].id);
            if (cancelled) return;
            keepJob(next);
            setError(null);
            return;
          }
          if (isMissingJobError(err)) {
            if (shown.length) {
              forgetLastJob();
              syncJobUrl(null);
              setJob(null);
              setError(null);
              return;
            }
            dropMissingJob();
            return;
          }
          setJob(null);
          setError(err instanceof Error ? err.message : "Could not load job");
        }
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
    rememberChordNotation(chordNotation);
  }, [job, chordNotation]);

  useEffect(() => {
    let cancelled = false;
    const origin = window.location.origin;
    const tick = async () => {
      let nextHealth: Health | null = null;
      try {
        nextHealth = await getHealth();
        if (!cancelled) setHealth(nextHealth);
      } catch {
        /* health is optional until the API is up */
      }
      if (shouldFetchInbox(origin, nextHealth)) {
        try {
          const next = await getInbox();
          if (!cancelled) setInbox(next);
        } catch {
          /* inbox is optional until the API is up */
        }
      } else if (!cancelled) {
        setInbox(null);
      }
      if (shouldFetchPastJobs(origin, nextHealth)) {
        try {
          const next = await listJobs();
          if (!cancelled) setLibrary((current) => mergeJobLibraries(current, next));
        } catch {
          /* keep whatever Past we already listed — do not wipe on a failed poll */
        }
      }
    };
    const onShow = () => {
      void tick();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") onShow();
    };
    void tick();
    const handle = window.setInterval(tick, 2000);
    window.addEventListener("focus", onShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(handle);
      window.removeEventListener("focus", onShow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    const previous = { thisComputer: healthComputerRef.current };
    healthComputerRef.current = health?.thisComputer;
    if (!shouldRefetchPastOnHealth(previous, health)) return;
    void refreshLibrary().catch(() => undefined);
  }, [health, refreshLibrary]);

  useEffect(() => {
    if (!job) return;
    const fastBusy = job.status === "queued" || job.status === "running";
    if (!fastBusy && !stemsBusy && !tabsBusy && !lyricsBusy) return;
    const id = job.id;
    let cancelled = false;
    const tick = async () => {
      try {
        let next = await getJob(id);
        if (cancelled) return;
        const local = jobRef.current;
        if (chordDirtyRef.current && local?.id === next.id && local.analyses.chords) {
          next = { ...next, analyses: { ...next.analyses, chords: local.analyses.chords } };
        }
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
    audio.src = audioUrl(job.id);
    applyPlaySpeed(audio, playSpeedRef.current);
    const fallbackDuration = job.audio.durationSec || 0;
    const onTime = () => {
      if (!listenStemsRef.current.length) setCurrentTime(audio.currentTime);
    };
    const onMeta = () => {
      const fromFile = audio.duration;
      setDuration(Number.isFinite(fromFile) && fromFile > 0 ? fromFile : fallbackDuration);
    };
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
  const tempoBpm = tempo?.payload?.bpm;
  const tempoHalf =
    tempoBpm != null
      ? tempoHalfWidth({
          bpm: tempoBpm,
          confidence: tempo?.confidence,
          tempoStd: tempo?.payload?.tempoStd,
        })
      : 0;
  const tempoRange = tempoBpm != null ? tempoRangeLabel(tempoBpm, tempoHalf) : "";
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
  const selectedChordIndex = useMemo(() => {
    if (!selectedChordKey) return null;
    const exact = chordSegments.findIndex(
      (seg) =>
        Math.abs(seg.startSec - selectedChordKey.startSec) < 1e-6 &&
        Math.abs(seg.endSec - selectedChordKey.endSec) < 1e-6,
    );
    if (exact >= 0) return exact;
    const covering = chordSegments.findIndex(
      (seg) => seg.startSec <= selectedChordKey.startSec + 1e-6 && seg.endSec >= selectedChordKey.startSec + 1e-6,
    );
    return covering >= 0 ? covering : null;
  }, [chordSegments, selectedChordKey]);
  const detectedBeats = tempo?.payload?.beatTimesSec ?? [];
  const beats = beatGrid(detectedBeats, tempo?.payload?.bpm, durationSec);
  const chordTonic = keyTonic(key?.payload) ?? keyTonic(chords?.payload?.keyHint ?? null);
  const chordDisclaimer = chords?.payload?.disclaimer ?? CHORD_DISCLAIMER;
  const selectedChord = selectedChordIndex != null ? chordSegments[selectedChordIndex] : null;
  const selectedNashville =
    selectedChord && chordNotation === "nashville"
      ? displayChordLabel(selectedChord, "nashville", chordTonic)
      : null;

  const progress = useMemo(
    () => analysisProgress({ wait: clientWait, job, health }),
    [clientWait, job, health],
  );
  const showSong = Boolean(progress.showSong && job);

  const commitChordSegments = useCallback(
    async (next: ChordSegment[], select: { startSec: number; endSec: number } | null) => {
      const current = jobRef.current;
      const payload = current?.analyses.chords?.payload;
      if (!current || !payload) return;
      chordDirtyRef.current = true;
      keepJob({
        ...current,
        analyses: {
          ...current.analyses,
          chords: {
            ...current.analyses.chords,
            payload: { ...payload, segments: next },
          },
        },
      });
      setSelectedChordKey(select);
      setChordBusy(true);
      try {
        const saved = await patchChordSegments(current.id, next);
        if (jobRef.current?.id !== current.id) return;
        chordDirtyRef.current = false;
        keepJob(saved);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save chord edits");
      } finally {
        setChordBusy(false);
      }
    },
    [keepJob],
  );

  const editRelabel = useCallback(
    (parsed: ParsedChord) => {
      const selected = selectedChordIndex != null ? chordSegments[selectedChordIndex] : null;
      const raw = rawChordSegments ?? [];
      if (!selected || !raw.length) return;
      void commitChordSegments(relabelRange(raw, selected.startSec, selected.endSec, parsed), {
        startSec: selected.startSec,
        endSec: selected.endSec,
      });
    },
    [chordSegments, commitChordSegments, rawChordSegments, selectedChordIndex],
  );

  const editMerge = useCallback(
    (direction: MergeDirection, parsed: ParsedChord) => {
      const selected = selectedChordIndex != null ? chordSegments[selectedChordIndex] : null;
      const raw = rawChordSegments ?? [];
      if (!selected || selectedChordIndex == null || !raw.length) return;
      const neighbor = direction === "prev" ? chordSegments[selectedChordIndex - 1] : chordSegments[selectedChordIndex + 1];
      if (!neighbor) return;
      const start = Math.min(selected.startSec, neighbor.startSec);
      const end = Math.max(selected.endSec, neighbor.endSec);
      void commitChordSegments(mergeAdjacentBubbles(raw, chordSegments, selectedChordIndex, direction, parsed), {
        startSec: start,
        endSec: end,
      });
    },
    [chordSegments, commitChordSegments, rawChordSegments, selectedChordIndex],
  );

  const editSplit = useCallback(
    (atSec: number, left: ParsedChord, right: ParsedChord) => {
      const selected = selectedChordIndex != null ? chordSegments[selectedChordIndex] : null;
      const raw = rawChordSegments ?? [];
      if (!selected || !raw.length) return;
      void commitChordSegments(splitRange(raw, selected.startSec, selected.endSec, atSec, left, right), {
        startSec: selected.startSec,
        endSec: atSec,
      });
    },
    [chordSegments, commitChordSegments, rawChordSegments, selectedChordIndex],
  );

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

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const inboxTracks = visibleInboxTracks(inbox, origin, health);
  const pastJobs = uniquePastJobs(library, origin, health);
  const remoteMessage = remoteUiMessage(origin, health);

  return (
    <div className="app">
      <DashboardDock
        fileRef={fileRef}
        busy={busy}
        blocked={analyzing || restoring || Boolean(clientWait)}
        over={over}
        onOver={setOver}
        onFile={(file) => void upload(file)}
        jobs={pastJobs}
        currentJobId={job?.id ?? null}
        confirmRemoveId={confirmRemoveId}
        removingId={removingId}
        onConfirmRemove={setConfirmRemoveId}
        onOpen={(id) => void openPast(id)}
        onRemove={(row) => void removePast(row)}
        inboxTracks={inboxTracks}
        inboxPath={inboxFolderLabel(inbox?.inboxPath ?? inbox?.inboxLabel)}
        libraryPath={libraryPathLabel(library?.dataPath ?? inbox?.dataPath)}
        remoteMessage={remoteMessage}
        onAnalyzeInbox={(filename) => void pickInbox(filename)}
      >
        <div>
          <h1 className="wordmark">
            Son<span>gist</span>
          </h1>
          <p className="tag">Upload a mix. Read the room it was mixed in.</p>
        </div>
      </DashboardDock>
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

      {error && <div className="error">{error}</div>}
      {progress.visible && <AnalysisProgress view={progress} />}
      {!progress.visible && restoring && !job && <div className="status">Restoring last analysis…</div>}
      {!progress.visible && job && <div className="status">{moduleLine}</div>}

      {showSong && job && (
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
            beats={detectedBeats}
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
            selectedStartSec={selectedChordIndex != null ? chordSegments[selectedChordIndex]?.startSec : null}
            selectedEndSec={selectedChordIndex != null ? chordSegments[selectedChordIndex]?.endSec : null}
            notation={chordNotation}
            tonic={chordTonic}
            showMeasures={showMeasures && beats.length > 0}
            beats={beats}
            onSelectChord={(seg) => setSelectedChordKey(seg ? { startSec: seg.startSec, endSec: seg.endSec } : null)}
            onSeek={seekTo}
            onZoomPan={handleZoomPan}
          >
            {ready && chords?.status === "complete" && (
              <ChordEditor
                displayed={chordSegments}
                selectedIndex={selectedChordIndex}
                currentTime={currentTime}
                busy={chordBusy}
                notationLabel={selectedNashville}
                onRelabel={editRelabel}
                onMerge={editMerge}
                onSplit={editSplit}
                onClear={() => setSelectedChordKey(null)}
              />
            )}
          </ScoreLanes>
          <div className="chord-meta">
            <p className="chord-disclaimer">
              {chordDisclaimer}
              {chordDetail === "less"
                ? " Less detail hides short passing chords."
                : " More detail shows brief transitions."}{" "}
              {chordNotation === "nashville"
                ? chordTonic
                  ? ` Nashville from ${chordTonic}${key?.payload?.scale ? ` ${key.payload.scale}` : ""} · 57 is five-seven, 4m is four-minor.`
                  : " Nashville needs a detected key — showing concert labels until one lands."
                : ""}{" "}
              Zoom follows the spectrogram time window so the chosen density stays readable.
            </p>
            <div className="chord-controls">
              <div className="chord-control" role="group" aria-label="Chord labels">
                <span className="chord-control-kicker">
                  Labels
                  <small>Chart vs numbers</small>
                </span>
                <div className="chord-detail">
                  <button
                    type="button"
                    className={chordNotation === "concert" ? "chip on" : "chip"}
                    onClick={() => {
                      setChordNotation("concert");
                      rememberChordNotation("concert");
                    }}
                  >
                    Concert key
                  </button>
                  <button
                    type="button"
                    className={chordNotation === "nashville" ? "chip on" : "chip"}
                    onClick={() => {
                      setChordNotation("nashville");
                      rememberChordNotation("nashville");
                    }}
                  >
                    Nashville
                  </button>
                </div>
              </div>
              <div className="chord-control" role="group" aria-label="Measure marks">
                <span className="chord-control-kicker">
                  Bars
                  <small>Beat grid</small>
                </span>
                <div className="chord-detail">
                  <button
                    type="button"
                    className={showMeasures ? "chip on" : "chip"}
                    disabled={beats.length < 2}
                    title={beats.length < 2 ? "Need beats or tempo from this analysis" : "Show measure numbers with the chords"}
                    onClick={() => setShowMeasures((on) => !on)}
                  >
                    Measures
                  </button>
                </div>
              </div>
              <div className="chord-control" role="group" aria-label="Chord timeline detail">
                <span className="chord-control-kicker">
                  Density
                  <small>Passing chords</small>
                </span>
                <div className="chord-detail">
                  <button
                    type="button"
                    className={chordDetail === "less" ? "chip on" : "chip"}
                    onClick={() => setChordDetail("less")}
                  >
                    Less
                  </button>
                  <button
                    type="button"
                    className={chordDetail === "more" ? "chip on" : "chip"}
                    onClick={() => setChordDetail("more")}
                  >
                    More
                  </button>
                </div>
              </div>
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

      <audio ref={audioRef} preload="metadata" />

      {showSong && job && (
        <div className="grid stats">
          <article className="card">
            <div className="stat-head">
              <h3>
                {view.mode === "stack"
                  ? `Frequency · ${view.stems.join(" + ")}`
                  : meterStem
                    ? `Frequency · ${meterStem}`
                    : "Frequency"}
              </h3>
              <button
                type="button"
                className="stat-help"
                aria-label="About frequency"
                aria-expanded={freqHelp}
                onClick={() => setFreqHelp((on) => !on)}
              >
                ?
              </button>
            </div>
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
            {freqHelp ? (
              <p className="hint stat-help-copy">
                {view.mode === "stack"
                  ? `Stacked spectrograms of ${view.stems.join(", ")}. 3D waterfall: Hz left–right, time recedes, amplitude up.`
                  : meterStem
                    ? `Waterfall of the ${meterStem} stem. Hz left–right, time into the distance, amplitude up.`
                    : "3D waterfall: frequency left–right, time recedes, amplitude is peak height. Hz chips crop the floor — 1 kHz spreads bass and low mids across it. FFT 2k–16k changes bin size on the view that’s showing; 1 kHz + 8k is the finest bass detail. Window is the visible time range, Song is the full mix."}
              </p>
            ) : null}
          </article>

          <article className="card">
            <h3>Tempo</h3>
            <div className="value">
              {tempoBpm ?? "—"}
              <small>BPM</small>
            </div>
            {tempoRange ? (
              <p className={`hint${tempo?.payload && !tempo.payload.constant ? " warn" : ""}`}>
                {tempoRange}
              </p>
            ) : (
              <p className="hint">—</p>
            )}
          </article>

          <article className="card">
            <h3>Key</h3>
            <div className="value">
              {key?.payload ? `${key.payload.key} ${key.payload.scale}` : "—"}
            </div>
            <p className="hint">
              {pct(key?.confidence)}
              {key?.payload?.alternate
                ? ` · ${key.payload.alternate.key} ${key.payload.alternate.scale}`
                : ""}
            </p>
          </article>

          <article className="card">
            <h3>Loudness</h3>
            <div className="value">
              {loudness?.payload?.integratedLufs ?? "—"}
              <small>LUFS</small>
            </div>
            <p className="hint">
              {loudness?.payload?.truePeakDbtp ?? "—"} dBTP
            </p>
          </article>
        </div>
      )}

      {showSong && job && (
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

      {showSong && job && (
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

      {showSong && job && <LyricsSheet job={job} currentTime={currentTime} onJob={keepJob} onError={setError} />}

      {showSong && job && (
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

      {showSong && job && ready && (
        <TabSheet
          title={job.audio.filename}
          durationSec={durationSec}
          bpm={tempo?.payload?.bpm ?? null}
          beatTimesSec={tempo?.payload?.beatTimesSec ?? []}
          concertKey={key?.payload ?? job.analyses.chords?.payload?.keyHint ?? null}
          chordNotation={chordNotation}
          chords={chordSegments}
          allChords={rawChordSegments}
          lyrics={job.analyses.lyrics?.payload?.lines ?? []}
          vocalNotes={job.analyses.tabs?.payload?.stems?.vocals?.notes}
          guitarStrings={
            job.analyses.tabs?.payload?.stems?.guitar?.strings ??
            job.analyses.tabs?.payload?.stems?.other?.strings
          }
          melodyStatus={melodyStatus}
          onFillMelody={() => void fillVocalMelody()}
          sheetMeta={job.sheetMeta}
          createdAt={job.createdAt}
          onSaveMeta={async (meta) => {
            setError(null);
            keepJob(await saveSheetMeta(job.id, meta));
          }}
          sheetVoicings={job.sheetVoicings}
          onSaveVoicings={async (next) => {
            setError(null);
            keepJob(await saveSheetVoicings(job.id, next));
          }}
          currentTime={currentTime}
          onSeek={seekTo}
        />
      )}

      {showSong && job && ready && (
        <ComparePanel
          job={job}
          libraryJobs={pastJobs}
          health={health}
          onError={setError}
          onLibraryRefresh={refreshLibrary}
        />
      )}

      {showSong && job && ready && (
        <StemSoundPanel
          job={job}
          currentTime={currentTime}
          durationSec={durationSec}
          onTakeover={pauseClock}
        />
      )}

      {showSong && job && ready && <AuditionPanel job={job} bpm={tempo?.payload?.bpm ?? null} />}

      {showSong && job && (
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

      {!job && !restoring && !clientWait && (
        <p className="idle-note">
          Fast analysis is CPU, including a chord timeline estimate. Four-stem Demucs is optional
          and skippable; six-stem guitar and piano is on request. Sung lyrics are captured from the
          vocal stem when singing is present.
        </p>
      )}
    </div>
  );
}
