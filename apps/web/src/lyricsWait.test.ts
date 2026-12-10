import { lyricsWaitCopy } from "./lyricsWait.ts";
import type { AnalysisJob, ModuleStatus } from "./types.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function job(partial: {
  stemsStatus?: ModuleStatus;
  stemsAvailable?: boolean;
  lyricsStatus?: ModuleStatus;
}): AnalysisJob {
  const blank = { status: "pending" as ModuleStatus, confidence: null, engine: null, payload: null };
  return {
    id: "job_x",
    createdAt: "2026-12-10T00:00:00Z",
    status: "complete",
    error: null,
    audio: {
      filename: "mix.wav",
      durationSec: 10,
      sampleRate: 44100,
      channels: 2,
      format: "wav",
      checksumSha256: null,
    },
    engine: {
      version: "0.2.0",
      stemsAvailable: partial.stemsAvailable,
      modules: [],
    },
    analyses: {
      frequencyTimeline: { ...blank, status: "complete" },
      tempo: { ...blank, status: "complete" },
      key: { ...blank, status: "complete" },
      stereo: { ...blank, status: "complete" },
      loudness: { ...blank, status: "complete" },
      chords: { ...blank, status: "complete" },
      stems: { ...blank, status: partial.stemsStatus ?? "pending" },
      instrumentation: blank,
      vocals: blank,
      lyrics: { ...blank, status: partial.lyricsStatus ?? "pending" },
      tabs: blank,
    },
  };
}

assertEqual(
  lyricsWaitCopy(job({ stemsAvailable: false }), null).includes("Demucs is not installed"),
  true,
  "missing demucs explains empty lyric lane",
);

assertEqual(
  lyricsWaitCopy(job({ stemsStatus: "failed" }), null).includes("retry 4-stem or 6-stem"),
  true,
  "failed stems point at the stems card",
);

assertEqual(
  lyricsWaitCopy(job({ stemsStatus: "skipped" }), null).includes("skipped"),
  true,
  "skipped stems",
);

assertEqual(
  lyricsWaitCopy(job({ stemsStatus: "pending", stemsAvailable: true }), null),
  "Lyrics wait until the vocal stem is separated.",
  "waiting on stems",
);

console.log("lyricsWait tests ok");
