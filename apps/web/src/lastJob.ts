import type { AnalysisJob } from "./types";

export const LAST_JOB_ID_KEY = "songist.lastJobId";
export const LAST_JOB_SNAPSHOT_KEY = "songist.lastJob";
export const MISSING_JOB_MESSAGE =
  "That analysis is no longer on this machine. If you opened it on Try Live, it stayed on that VM. Open a file here to analyze again.";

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
  return err instanceof JobNotFoundError;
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
