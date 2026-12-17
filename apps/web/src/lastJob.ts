import type { AnalysisJob } from "./types";

export const LAST_JOB_ID_KEY = "songist.lastJobId";
export const LAST_JOB_SNAPSHOT_KEY = "songist.lastJob";
export const MISSING_JOB_MESSAGE =
  "That analysis is no longer on this machine. Open a file or pick a past analysis from the list. A new checkout or restarted API with an empty jobs folder does not keep the old id.";

export class JobNotFoundError extends Error {
  readonly status = 404;
  readonly jobId: string;
  constructor(jobId: string) {
    super("Job not found");
    this.name = "JobNotFoundError";
    this.jobId = jobId;
  }
}

export function isMissingJobError(err: unknown): boolean {
  if (err instanceof JobNotFoundError) return true;
  if (err && typeof err === "object" && "status" in err && (err as { status: unknown }).status === 404) {
    return true;
  }
  return false;
}

export function jobIdOnThisMachine(id: string, jobs: Array<{ id: string }> | null | undefined): boolean {
  if (!id || !jobs) return false;
  return jobs.some((row) => row.id === id);
}

/** Jobs list loaded and does not include this id — stale lastJob / ?job=, skip GET /jobs/{id}. */
export function shouldDropStaleRestore(id: string, jobs: Array<{ id: string }> | null | undefined): boolean {
  if (!id) return true;
  if (!jobs) return false;
  return !jobIdOnThisMachine(id, jobs);
}

/** Open this id if it is still listed; otherwise the newest Past row. Always GET that id. */
export function pickRestoreJobId(
  requestedId: string,
  jobs: Array<{ id: string }> | null | undefined,
): string {
  if (jobs && jobs.some((row) => row.id === requestedId)) return requestedId;
  const newest = jobs?.[0]?.id;
  if (newest) return newest;
  return requestedId;
}

export function jobIdFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get("job");
  const id = raw?.trim() ?? "";
  return id || null;
}

export function readLastJobId(): string | null {
  try {
    const id = window.localStorage.getItem(LAST_JOB_ID_KEY)?.trim() ?? "";
    return id || null;
  } catch {
    return null;
  }
}

export function readLastJobSnapshot(): AnalysisJob | null {
  try {
    const raw = window.localStorage.getItem(LAST_JOB_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnalysisJob;
    if (!parsed || typeof parsed !== "object" || typeof parsed.id !== "string" || !parsed.id) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function rememberJob(job: AnalysisJob): void {
  try {
    window.localStorage.setItem(LAST_JOB_ID_KEY, job.id);
  } catch {
    /* private mode / blocked storage */
  }
  try {
    window.localStorage.setItem(LAST_JOB_SNAPSHOT_KEY, JSON.stringify(job));
  } catch {
    /* quota — the id is enough to refetch from the API */
  }
}

export function forgetLastJob(): void {
  try {
    window.localStorage.removeItem(LAST_JOB_ID_KEY);
    window.localStorage.removeItem(LAST_JOB_SNAPSHOT_KEY);
  } catch {
    /* ignore */
  }
}

export function resolveRestoreJobId(): string | null {
  return jobIdFromSearch(window.location.search) ?? readLastJobId();
}

export function syncJobUrl(id: string | null): void {
  const url = new URL(window.location.href);
  const current = url.searchParams.get("job");
  if (id) {
    if (current === id) return;
    url.searchParams.set("job", id);
  } else if (!current) {
    return;
  } else {
    url.searchParams.delete("job");
  }
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}
