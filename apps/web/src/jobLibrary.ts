import type { JobSummary } from "./api";
import type { AnalysisJob } from "./types";

const DURATION_TOLERANCE_SEC = 0.15;

/** Seed/demo rows Gary never opened. Do not invent more names. */
export const DEMO_FIXTURE_NAMES = new Set([
  "other.wav",
  "verse-take.wav",
  "chorus-ref.wav",
  "demo-mix.wav",
  "older-cut.wav",
  "c-major-120bpm.wav",
]);

function filenameKey(name: string): string {
  const slash = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  return name.slice(slash + 1).trim().toLowerCase();
}

export function isDemoFixture(filename: string | null | undefined): boolean {
  return DEMO_FIXTURE_NAMES.has(filenameKey(filename ?? ""));
}

function checksumKey(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? "";
}

export function sameMix(left: JobSummary, right: JobSummary): boolean {
  if (left.id && left.id === right.id) return true;
  const shaL = checksumKey(left.checksumSha256);
  const shaR = checksumKey(right.checksumSha256);
  if (shaL && shaR && shaL === shaR) return true;
  const nameL = filenameKey(left.filename ?? "");
  const nameR = filenameKey(right.filename ?? "");
  if (!nameL || nameL !== nameR) return false;
  const durL = left.durationSec;
  const durR = right.durationSec;
  if (durL == null || durR == null || !Number.isFinite(durL) || !Number.isFinite(durR)) {
    return durL == null && durR == null;
  }
  return Math.abs(durL - durR) <= DURATION_TOLERANCE_SEC;
}

export function uniqueJobSummaries(jobs: JobSummary[]): JobSummary[] {
  const unique: JobSummary[] = [];
  for (const row of jobs) {
    if (!row.id) continue;
    if (isDemoFixture(row.filename)) continue;
    if (unique.some((kept) => sameMix(row, kept))) continue;
    unique.push(row);
  }
  return unique;
}

export function summaryFromJob(job: AnalysisJob): JobSummary {
  return {
    id: job.id,
    filename: job.audio?.filename ?? job.id,
    status: job.status,
    createdAt: job.createdAt,
    durationSec: job.audio?.durationSec,
    checksumSha256: job.audio?.checksumSha256,
  };
}

/** Every stored job id that the past-analyses list treats as the same mix as target. */
export function matchingJobIds(jobs: JobSummary[], target: JobSummary): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const row of jobs) {
    if (!row.id || seen.has(row.id)) continue;
    if (!sameMix(row, target)) continue;
    seen.add(row.id);
    ids.push(row.id);
  }
  return ids;
}
