import { uniqueJobSummaries } from "./jobLibrary.ts";
import type { JobSummary } from "./api.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (JSON.stringify(got) !== JSON.stringify(expected)) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

const mix = (partial: Partial<JobSummary> & Pick<JobSummary, "id" | "filename">): JobSummary => ({
  status: "complete",
  createdAt: "2026-12-09T00:00:00Z",
  durationSec: 12.5,
  ...partial,
});

assertEqual(
  uniqueJobSummaries([
    mix({ id: "job_new", filename: "Lost_5-short.wav", createdAt: "2026-12-09T12:00:00Z" }),
    mix({ id: "job_old", filename: "Lost_5-short.wav", createdAt: "2026-12-01T00:00:00Z" }),
  ]).map((row) => row.id),
  ["job_new"],
  "same name+duration keeps newest",
);

assertEqual(
  uniqueJobSummaries([
    mix({ id: "job_a", filename: "Lost_5-short.wav" }),
    mix({ id: "job_a", filename: "Lost_5-short.wav" }),
  ]).map((row) => row.id),
  ["job_a"],
  "same job id once",
);

assertEqual(
  uniqueJobSummaries([
    mix({ id: "job_a", filename: "a.wav", durationSec: 10 }),
    mix({ id: "job_b", filename: "b.wav", durationSec: 10 }),
  ]).map((row) => row.id),
  ["job_a", "job_b"],
  "different names stay",
);

assertEqual(
  uniqueJobSummaries([
    mix({ id: "job_new", filename: "mix.WAV", durationSec: 12.48 }),
    mix({ id: "job_old", filename: "mix.wav", durationSec: 12.51 }),
  ]).map((row) => row.id),
  ["job_new"],
  "case and 0.1s duration match",
);

assertEqual(
  uniqueJobSummaries([
    mix({ id: "job_new", filename: "Lost_5-short.wav", durationSec: 83.35 }),
    mix({ id: "job_old", filename: "Lost_5-short.wav", durationSec: 83.3 }),
  ]).map((row) => row.id),
  ["job_new"],
  "83.3 vs 83.35 is the same mix",
);
