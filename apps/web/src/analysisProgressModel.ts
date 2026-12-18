import type { Health } from "./api";
import type { AnalysisJob, Module, ModuleStatus } from "./types";

export type ClientWait = {
  kind: "upload" | "inbox" | "open";
  filename: string;
  fraction: number | null;
};

export type ProgressStageId =
  | "upload"
  | "decode"
  | "frequencyTimeline"
  | "tempo"
  | "key"
  | "stereo"
  | "loudness"
  | "chords"
  | "stems"
  | "lyrics"
  | "tabs";

export type ProgressStage = {
  id: ProgressStageId;
  label: string;
  status: ModuleStatus;
  detail: string | null;
  fraction: number | null;
  startedAt: string | null;
};

export type AnalysisProgressView = {
  visible: boolean;
  showSong: boolean;
  headline: string;
  detail: string | null;
  doneCount: number;
  totalCount: number;
  ratio: number;
  stages: ProgressStage[];
};

const FAST_STAGES: { id: ProgressStageId; label: string }[] = [
  { id: "decode", label: "Decode mix" },
  { id: "frequencyTimeline", label: "Spectrogram" },
  { id: "tempo", label: "Tempo" },
  { id: "key", label: "Key" },
  { id: "stereo", label: "Stereo image" },
  { id: "loudness", label: "Loudness" },
  { id: "chords", label: "Chords" },
];
const FAST_IDS = new Set(FAST_STAGES.map((stage) => stage.id));

const DONE: ModuleStatus[] = ["complete", "skipped", "failed"];

function moduleOf(job: AnalysisJob, id: ProgressStageId): Module<unknown> | null | undefined {
  if (id === "upload") return null;
  return job.analyses[id as keyof AnalysisJob["analyses"]] as Module<unknown> | null | undefined;
}

function decodeStatus(job: AnalysisJob): ModuleStatus {
  const decode = job.analyses.decode;
  if (decode?.status) return decode.status;
  if (job.audio.durationSec != null) return "complete";
  if (job.status === "failed") return "failed";
  if (job.status === "running") return "running";
  return "pending";
}

function stemCount(job: AnalysisJob): 4 | 6 {
  const model = job.analyses.stems?.requestedModel ?? job.analyses.stems?.payload?.model ?? "htdemucs";
  return model === "htdemucs_6s" ? 6 : 4;
}

function stemModelName(job: AnalysisJob): string {
  return (
    job.analyses.stems?.engine?.name ??
    job.analyses.stems?.requestedModel ??
    job.analyses.stems?.payload?.model ??
    "htdemucs"
  );
}

function runningTab(job: AnalysisJob): string | null {
  const stems = job.analyses.tabs?.payload?.stems ?? {};
  for (const [name, tab] of Object.entries(stems)) {
    if (tab?.status === "running") return name;
  }
  return null;
}

function uploadStage(wait: ClientWait | null, job: AnalysisJob | null): ProgressStage {
  if (job) {
    return {
      id: "upload",
      label: wait?.kind === "inbox" ? "Open mix" : "Upload",
      status: "complete",
      detail: job.audio.filename,
      fraction: 1,
      startedAt: null,
    };
  }
  if (wait?.kind === "inbox") {
    return {
      id: "upload",
      label: "Open mix",
      status: "running",
      detail: wait.filename,
      fraction: null,
      startedAt: null,
    };
  }
  if (wait?.kind === "upload") {
    const bytesDone = wait.fraction != null && wait.fraction >= 1;
    const pct = wait.fraction != null ? `${Math.round(Math.min(wait.fraction, 1) * 100)}%` : null;
    let detail = wait.filename;
    if (bytesDone) detail = `${wait.filename} sent — waiting for the analyzer`;
    else if (pct) detail = `${wait.filename} · ${pct}`;
    return {
      id: "upload",
      label: "Upload",
      status: "running",
      detail,
      fraction: wait.fraction,
      startedAt: null,
    };
  }
  return {
    id: "upload",
    label: "Upload",
    status: "running",
    detail: wait?.filename ?? "mix",
    fraction: null,
    startedAt: null,
  };
}

function fastStage(job: AnalysisJob, id: ProgressStageId, label: string): ProgressStage {
  if (id === "decode") {
    const decode = job.analyses.decode;
    const status = decodeStatus(job);
    return {
      id,
      label,
      status,
      detail:
        decode?.progress ??
        (status === "running" ? "Decoding mix to PCM…" : decode?.error ?? null),
      fraction: null,
      startedAt: decode?.startedAt ?? null,
    };
  }
  const module = moduleOf(job, id);
  const status = module?.status ?? "pending";
  return {
    id,
    label,
    status,
    detail: module?.progress ?? module?.error ?? null,
    fraction: null,
    startedAt: module?.startedAt ?? null,
  };
}

function stemsStage(job: AnalysisJob, health: Health | null | undefined): ProgressStage {
  const stems = job.analyses.stems;
  const status = stems?.status ?? "pending";
  const n = stemCount(job);
  const model = stemModelName(job);
  const device = stems?.engine?.device ?? job.engine.stemsDevice ?? "cpu";
  let detail: string | null = stems?.progress ?? stems?.error ?? null;
  if (!detail && status === "running") {
    detail = `Separating ${n} stems with ${model} on ${device}…`;
  }
  if (!detail && status === "pending") {
    const stemsOk = health?.stems.available ?? stems?.available ?? job.engine.stemsAvailable;
    if (stemsOk === false) detail = "Install Demucs to separate stems";
    else if (job.engine.stemsCpuSlow || stems?.cpuSlow) detail = "4-stem htdemucs waiting (CPU is slow)";
    else detail = "4-stem htdemucs after fast analysis";
  }
  return {
    id: "stems",
    label: n === 6 ? "Stems · 6-stem htdemucs" : "Stems · 4-stem htdemucs",
    status,
    detail,
    fraction: null,
    startedAt: stems?.startedAt ?? null,
  };
}

function lyricsStage(job: AnalysisJob): ProgressStage {
  const lyrics = job.analyses.lyrics;
  const status = lyrics?.status ?? "pending";
  let detail = lyrics?.progress ?? lyrics?.error ?? null;
  if (!detail && status === "running") detail = "Transcribing sung lyrics with Whisper…";
  if (!detail && status === "pending") detail = "Whisper waits for the vocal stem";
  return {
    id: "lyrics",
    label: "Lyrics · Whisper",
    status,
    detail,
    fraction: null,
    startedAt: lyrics?.startedAt ?? null,
  };
}

function tabsStage(job: AnalysisJob): ProgressStage | null {
  const tabs = job.analyses.tabs;
  const running = runningTab(job);
  const anyDone = Object.values(tabs?.payload?.stems ?? {}).some(
    (stem) => stem && stem.status !== "pending",
  );
  if (!tabs || (tabs.status === "pending" && !running && !anyDone)) return null;
  const status: ModuleStatus = running ? "running" : (tabs.status ?? "pending");
  return {
    id: "tabs",
    label: "Stem tab",
    status,
    detail: tabs.progress ?? (running ? `Estimating ${running} tab…` : tabs.error ?? null),
    fraction: null,
    startedAt: tabs.startedAt ?? null,
  };
}

function lateBusy(job: AnalysisJob): boolean {
  if (job.analyses.stems?.status === "running") return true;
  if (job.analyses.instrumentation?.status === "running") return true;
  if (job.analyses.vocals?.status === "running") return true;
  if (job.analyses.lyrics?.status === "running") return true;
  if (job.analyses.tabs?.status === "running") return true;
  return Boolean(runningTab(job));
}

function pendingStage(id: ProgressStageId, label: string): ProgressStage {
  return { id, label, status: "pending", detail: null, fraction: null, startedAt: null };
}

export function analysisProgress(input: {
  wait?: ClientWait | null;
  job?: AnalysisJob | null;
  health?: Health | null;
}): AnalysisProgressView {
  const wait = input.wait ?? null;
  const job = input.job ?? null;
  const health = input.health;

  if (wait?.kind === "open" && !job) {
    return {
      visible: true,
      showSong: false,
      headline: `Opening ${wait.filename}…`,
      detail: null,
      doneCount: 0,
      totalCount: 1,
      ratio: 0,
      stages: [
        {
          id: "upload",
          label: "Open mix",
          status: "running",
          detail: wait.filename,
          fraction: null,
          startedAt: null,
        },
      ],
    };
  }

  const stages: ProgressStage[] = [];
  if (wait || job) stages.push(uploadStage(wait, job));

  if (job) {
    for (const spec of FAST_STAGES) stages.push(fastStage(job, spec.id, spec.label));
    stages.push(stemsStage(job, health));
    stages.push(lyricsStage(job));
    const tabs = tabsStage(job);
    if (tabs) stages.push(tabs);
  } else if (wait) {
    for (const spec of FAST_STAGES) stages.push(pendingStage(spec.id, spec.label));
    stages.push(
      pendingStage("stems", "Stems · 4-stem htdemucs"),
      pendingStage("lyrics", "Lyrics · Whisper"),
    );
  }

  const doneCount = stages.filter((stage) => DONE.includes(stage.status)).length;
  const totalCount = stages.length || 1;
  const running = stages.find((stage) => stage.status === "running") ?? null;
  const failed = stages.find((stage) => stage.status === "failed");
  const showSong = job?.status === "complete";
  const visible = Boolean(
    wait ||
      (job && (job.status === "queued" || job.status === "running" || job.status === "failed" || lateBusy(job))),
  );

  let headline = "Queued — waiting for the analyzer";
  let detail: string | null = null;
  if (!job && wait?.kind === "upload") {
    headline =
      wait.fraction != null && wait.fraction >= 1
        ? "Uploaded — waiting for the analyzer"
        : `Uploading ${wait.filename}…`;
    detail =
      wait.fraction != null && wait.fraction < 1
        ? `${Math.round(wait.fraction * 100)}% of the file sent`
        : "The mix is not on screen until this finishes.";
  } else if (!job && wait?.kind === "inbox") {
    headline = `Opening ${wait.filename}…`;
    detail = "Copying from this computer into a new analysis.";
  } else if (failed && !running) {
    headline = failed.detail || job?.error || `${failed.label} failed`;
  } else if (running) {
    headline = running.detail || `${running.label}…`;
    detail = running.id === "stems" ? "htdemucs has no percent — this stays until stems finish." : null;
  } else if (job?.status === "queued") {
    headline = "Queued — waiting for the analyzer";
  } else if (job?.status === "running") {
    const nextFast = stages.find((stage) => FAST_IDS.has(stage.id) && stage.status === "pending");
    headline = nextFast ? `Starting ${nextFast.label.toLowerCase()}…` : "Working…";
  } else if (showSong) {
    headline = "Analysis complete";
  }

  return {
    visible,
    showSong: Boolean(showSong),
    headline,
    detail,
    doneCount,
    totalCount,
    ratio: doneCount / totalCount,
    stages,
  };
}
