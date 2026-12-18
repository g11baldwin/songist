import { analysisProgress } from "./analysisProgressModel.ts";
import type { AnalysisJob, ModuleStatus } from "./types.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (JSON.stringify(got) !== JSON.stringify(expected)) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

function blank(status: ModuleStatus = "pending") {
  return { status, confidence: null, engine: null, payload: null };
}

function job(partial: {
  status?: AnalysisJob["status"];
  decode?: ModuleStatus;
  durationSec?: number | null;
  freq?: ModuleStatus;
  tempo?: ModuleStatus;
  stems?: ModuleStatus;
  lyrics?: ModuleStatus;
  stemsProgress?: string;
}): AnalysisJob {
  return {
    id: "job_x",
    createdAt: "2026-12-17T00:00:00Z",
    status: partial.status ?? "running",
    error: null,
    audio: {
      filename: "mix.wav",
      durationSec: partial.durationSec ?? null,
      sampleRate: partial.durationSec ? 44100 : null,
      channels: partial.durationSec ? 2 : null,
      format: "wav",
      checksumSha256: null,
    },
    engine: { version: "0.2.0", modules: [], stemsAvailable: true },
    analyses: {
      decode: { ...blank(partial.decode ?? "pending") },
      frequencyTimeline: { ...blank(partial.freq ?? "pending") },
      tempo: { ...blank(partial.tempo ?? "pending") },
      key: blank(),
      stereo: blank(),
      loudness: blank(),
      chords: blank(),
      stems: {
        ...blank(partial.stems ?? "pending"),
        progress: partial.stemsProgress,
        requestedModel: "htdemucs",
        engine: { name: "htdemucs", version: "0.2.0", device: "cpu" },
      },
      instrumentation: blank(),
      vocals: blank(),
      lyrics: blank(partial.lyrics ?? "pending"),
      tabs: blank(),
    },
  };
}

const uploading = analysisProgress({
  wait: { kind: "upload", filename: "Lost_5-short.wav", fraction: 0.4 },
  job: null,
});
assert(uploading.visible, "upload wait is visible");
assertEqual(uploading.showSong, false, "no song during upload");
assert(uploading.headline.includes("Uploading"), "upload headline");
assertEqual(uploading.stages[0].status, "running", "upload still running at 40%");
assertEqual(uploading.doneCount, 0, "no completed stages while uploading");
assertEqual(uploading.ratio, 0, "bar stays empty until a stage completes");
assert(
  uploading.stages.some((s) => s.id === "stems" && s.status === "pending"),
  "pipeline listed during upload",
);

const sent = analysisProgress({
  wait: { kind: "upload", filename: "Lost_5-short.wav", fraction: 1 },
  job: null,
});
assertEqual(sent.stages[0].status, "running", "100% bytes still waiting for POST");
assert(sent.headline.includes("waiting"), "does not finish early after bytes");

const decodeRun = analysisProgress({ job: job({ decode: "running", durationSec: null }) });
assertEqual(decodeRun.showSong, false, "hide song during decode");
assertEqual(
  decodeRun.stages.find((s) => s.id === "decode")?.status,
  "running",
  "decode running",
);
assert(decodeRun.headline.toLowerCase().includes("decod"), "decode headline");

const betweenStages = analysisProgress({
  job: job({
    status: "running",
    decode: "complete",
    durationSec: 12,
    freq: "complete",
    tempo: "pending",
  }),
});
assert(!betweenStages.headline.toLowerCase().includes("queued"), "gap between modules is not queued");
assert(betweenStages.headline.toLowerCase().includes("tempo"), "gap names the next fast stage");

const tempoRun = analysisProgress({
  job: job({
    decode: "complete",
    durationSec: 12,
    freq: "complete",
    tempo: "running",
  }),
});
assertEqual(tempoRun.stages.find((s) => s.id === "tempo")?.status, "running", "tempo running");
assert(tempoRun.doneCount >= 2, "completed decode+upload+spectrogram count");
assert(tempoRun.ratio < 1, "bar not full while tempo runs");
assertEqual(tempoRun.showSong, false, "hide song until fast analysis completes");

const demucs = analysisProgress({
  job: job({
    status: "complete",
    decode: "complete",
    durationSec: 12,
    freq: "complete",
    tempo: "complete",
    stems: "running",
    stemsProgress: "Separating 4 stems with htdemucs…",
  }),
});
assertEqual(demucs.showSong, true, "song visible while Demucs runs after fast pass");
assertEqual(demucs.visible, true, "Demucs wait stays on screen");
assertEqual(demucs.stages.find((s) => s.id === "stems")?.detail, "Separating 4 stems with htdemucs…", "honest Demucs label");
assert(demucs.headline.includes("htdemucs"), "Demucs headline");
assert(demucs.ratio < 1, "Demucs does not complete the bar early");

const whisper = analysisProgress({
  job: job({
    status: "complete",
    decode: "complete",
    durationSec: 12,
    freq: "complete",
    tempo: "complete",
    stems: "complete",
    lyrics: "running",
  }),
});
assertEqual(whisper.visible, true, "Whisper wait visible");
assert(whisper.headline.toLowerCase().includes("whisper") || whisper.headline.toLowerCase().includes("transcrib"), "Whisper headline");

const idle = analysisProgress({
  job: job({
    status: "complete",
    decode: "complete",
    durationSec: 12,
    freq: "complete",
    tempo: "complete",
    stems: "complete",
    lyrics: "complete",
  }),
});
assertEqual(idle.visible, false, "hide checklist when idle");
assertEqual(idle.showSong, true, "song stays up when idle");

const oldJob = job({ status: "running", durationSec: 8 });
oldJob.analyses.decode = undefined;
const inferred = analysisProgress({ job: oldJob });
assertEqual(inferred.stages.find((s) => s.id === "decode")?.status, "complete", "old jobs infer decode from duration");

console.log("analysisProgress tests ok");
