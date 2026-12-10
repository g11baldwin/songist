import { sixStemError, sixStemOutcome } from "./sixStem.ts";
import type { AnalysisJob } from "./types.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(sixStemOutcome({ status: "running" }), "started", "running is started");
assertEqual(
  sixStemOutcome({ status: "complete", payload: { model: "htdemucs_6s" } }),
  "started",
  "complete 6-stem",
);
assertEqual(
  sixStemOutcome({ status: "pending", requestedModel: "htdemucs_6s" }),
  "started",
  "requested 6-stem",
);
assertEqual(
  sixStemOutcome({ status: "failed", error: "Demucs is not installed" }),
  "failed",
  "missing demucs is failed not ignored",
);
assertEqual(
  sixStemOutcome({ status: "complete", payload: { model: "htdemucs" } }),
  "ignored",
  "still on four-stem",
);

const failedJob = {
  analyses: {
    stems: { status: "failed", error: "Demucs is not installed, so 4-stem and 6-stem cannot run" },
  },
} as unknown as AnalysisJob;

assertEqual(
  sixStemError(failedJob).includes("Demucs is not installed"),
  true,
  "failed 6-stem shows install error not restart API",
);
assertEqual(sixStemOutcome(failedJob.analyses.stems), "failed", "UI can keep the error on the stems card");
assertEqual(
  sixStemError(failedJob).includes("Restart the analyze API"),
  false,
  "do not blame an old API when Demucs is missing",
);

console.log("sixStem tests ok");
