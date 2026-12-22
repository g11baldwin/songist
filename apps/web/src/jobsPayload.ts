import type { JobLibrary, JobSummary } from "./api";
import { uniqueJobSummaries } from "./jobLibrary.ts";

/** uvicorn on this Mac (--host 127.0.0.1). Prefer this over Vite's /api proxy. */
export const LOCAL_ANALYZE = "http://127.0.0.1:8000";

/** Chrome `localhost` is often ::1; analyze JSON is always this IPv4 origin. */
export function originIsLoopback(origin: string): boolean {
  const raw = origin.trim();
  if (!raw) return false;
  try {
    const host = (raw.includes("://") ? new URL(raw) : new URL(`http://${raw}`)).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
  } catch {
    return false;
  }
}

export function pageOrigin(): string {
  if (typeof globalThis.location?.origin === "string") return globalThis.location.origin;
  return "";
}

/** LAN tabs may use Vite /api. Loopback Chrome must never GET /api/jobs (502 spam). */
export function shouldProxyJobs(origin = pageOrigin()): boolean {
  return !originIsLoopback(origin);
}

/** Loopback talks to uvicorn on IPv4 8000. LAN tabs still use Vite `/api`. */
export function analyzeApiBase(origin = pageOrigin()): string {
  return originIsLoopback(origin) ? LOCAL_ANALYZE : "/api";
}

export function analyzePath(path: string, origin = pageOrigin()): string {
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${analyzeApiBase(origin)}${suffix}`;
}

/**
 * Fetch order for JSON/mutations (including Past DELETE). Loopback Chrome
 * must hit 127.0.0.1:8000 only — leftover Vite `/api` on :5174 404s DELETE.
 * LAN still may fall back to `/api`.
 */
export function analyzeFetchUrls(path: string, origin = pageOrigin()): string[] {
  const suffix = path.startsWith("/") ? path : `/${path}`;
  const direct = `${LOCAL_ANALYZE}${suffix}`;
  if (shouldProxyJobs(origin)) return [direct, `/api${suffix}`];
  return [direct];
}

/** Mix <audio> on localhost talks to IPv4 8000 (leftover Vite `/api` 404s). */
export function audioUrl(id: string, origin = pageOrigin()): string {
  return analyzePath(`/jobs/${id}/audio`, origin);
}

/**
 * Stem WAVs on localhost also talk to 8000. Leftover Vite `/api` either 404s
 * or stops after the first buffer (~8s CORS, ~20s without Range).
 * `crossOrigin` stays off so Safari does not CORS-fetch the WAV.
 */
export function stemUrl(id: string, name: string, origin = pageOrigin()): string {
  return analyzePath(`/jobs/${id}/stems/${name}.wav`, origin);
}

/** Keep off so Safari does not CORS-fetch the WAV (truncated 8s/20s buffer). */
export const STEM_AUDIO_CROSS_ORIGIN: undefined = undefined;

/**
 * Staff / Note labels are display-only. Play always uses the stem WAV URL,
 * never a notation-specific src or a locked oscillator.
 */
export function stemPlaySrc(
  id: string,
  name: string,
  notation?: "labels" | "staff" | string,
  origin = pageOrigin(),
): string {
  void notation;
  return stemUrl(id, name, origin);
}

/** Past Remove. Loopback URL is 127.0.0.1:8000, never leftover Vite DELETE /api. */
export function deleteJobRequest(
  id: string,
  origin = pageOrigin(),
): { urls: string[]; method: "DELETE" } {
  return { urls: analyzeFetchUrls(`/jobs/${encodeURIComponent(id)}`, origin), method: "DELETE" };
}

function asJobSummary(row: unknown): JobSummary | null {
  if (!row || typeof row !== "object") return null;
  const rec = row as Record<string, unknown>;
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  if (!id) return null;
  const filename = typeof rec.filename === "string" && rec.filename.trim() ? rec.filename : id;
  const durationSec = typeof rec.durationSec === "number" && Number.isFinite(rec.durationSec) ? rec.durationSec : null;
  const checksumSha256 = typeof rec.checksumSha256 === "string" ? rec.checksumSha256 : null;
  const createdAt = typeof rec.createdAt === "string" ? rec.createdAt : null;
  const status = typeof rec.status === "string" ? rec.status : "queued";
  return { id, filename, status, createdAt, durationSec, checksumSha256 };
}

/** Vite SPA fallback for GET /api/jobs is index.html, not JSON. */
export function looksLikeHtml(text: string): boolean {
  const head = text.trimStart().slice(0, 64).toLowerCase();
  return head.startsWith("<!doctype") || head.startsWith("<html") || head.startsWith("<head");
}

function jobsArray(body: unknown): unknown[] | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const jobs = (body as { jobs?: unknown }).jobs;
  return Array.isArray(jobs) ? jobs : null;
}

/** Prefer a real Mac /jobs list over Vite HTML or a 404 JSON body. */
export function pickJobsPayload(candidates: unknown[]): unknown {
  const objects = candidates.filter((row) => row && typeof row === "object" && !Array.isArray(row));
  const withJobs = objects.filter((row) => jobsArray(row) != null);
  const nonempty = withJobs.filter((row) => (jobsArray(row) ?? []).length > 0);
  nonempty.sort((left, right) => (jobsArray(right)?.length ?? 0) - (jobsArray(left)?.length ?? 0));
  if (nonempty.length) return nonempty[0];
  if (withJobs.length) return withJobs[0];
  return null;
}

function parseJobsBody(text: string): unknown | null {
  if (!text || looksLikeHtml(text)) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function isProxyDead(status: number | undefined): boolean {
  return status === 502 || status === 503 || status === 504;
}

/** GET /jobs body. Missing thisComputer still counts as this Mac when dataPath is under /Users. */
export function normalizeJobsPayload(body: unknown): JobLibrary {
  if (!body || typeof body !== "object") {
    return { thisComputer: false, dataPath: null, jobs: [] };
  }
  const rec = body as Record<string, unknown>;
  const dataPath = typeof rec.dataPath === "string" && rec.dataPath.trim() ? rec.dataPath : null;
  const jobs = Array.isArray(rec.jobs)
    ? rec.jobs.map(asJobSummary).filter((row): row is JobSummary => Boolean(row))
    : [];
  const posix = (dataPath ?? "").replace(/\\/g, "/");
  const macHome = posix.startsWith("/Users/") || posix.includes("/Songist-Data/");
  const thisComputer = rec.thisComputer === true || (rec.thisComputer !== false && macHome && jobs.length > 0);
  return { thisComputer, dataPath, jobs };
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

type ReadResult = { text: string; status: number } | null;

const JOBS_JSON_ERROR = "GET /jobs did not return JSON — analyze API at 127.0.0.1:8000 is not reachable";

async function readUrl(fetchFn: FetchLike, url: string, bust = false): Promise<ReadResult> {
  const href = bust ? `${url}${url.includes("?") ? "&" : "?"}_=${Date.now()}` : url;
  try {
    const res = await fetchFn(href, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    return { text: await res.text(), status: res.status };
  } catch {
    return null;
  }
}

function libraryFromText(text: string | undefined): JobLibrary | null {
  const parsed = parseJobsBody(text ?? "");
  if (jobsArray(parsed) == null) return null;
  return normalizeJobsPayload(parsed);
}

/**
 * Load GET /jobs from http://127.0.0.1:8000. On localhost / 127.0.0.1 / ::1,
 * never GET Vite /api/jobs — that path 502s in Chrome when leftover Vite still
 * proxies IPv6 localhost, even while uvicorn on 8000 is healthy. /api is only
 * a fallback for LAN tabs that cannot open this Mac's 127.0.0.1.
 */
async function loadJobsPayloadOnce(
  fetchFn: FetchLike,
  bust: boolean,
  useProxy: boolean,
): Promise<{ library: JobLibrary; proxyStatus?: number }> {
  const direct = await readUrl(fetchFn, `${LOCAL_ANALYZE}/jobs`, bust);
  const fromDirect = libraryFromText(direct?.text);
  if (fromDirect) return { library: fromDirect };

  if (!useProxy) {
    throw new Error(JOBS_JSON_ERROR);
  }

  const proxied = await readUrl(fetchFn, "/api/jobs", bust);
  const fromProxy = libraryFromText(proxied?.text);
  if (fromProxy) return { library: fromProxy, proxyStatus: proxied?.status };

  const err = new Error(JOBS_JSON_ERROR) as Error & { proxyStatus?: number };
  err.proxyStatus = proxied?.status;
  throw err;
}

export async function loadJobsPayload(
  fetchFn: FetchLike = fetch,
  options?: {
    attempts?: number;
    delayMs?: number;
    sleep?: (ms: number) => Promise<void>;
    origin?: string;
  },
): Promise<JobLibrary> {
  const attempts = Math.max(1, options?.attempts ?? 3);
  const delayMs = options?.delayMs ?? 120;
  const sleep = options?.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  let lastError: Error | null = null;
  let useProxy = shouldProxyJobs(options?.origin ?? pageOrigin());
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const loaded = await loadJobsPayloadOnce(fetchFn, attempt > 0, useProxy);
      if (isProxyDead(loaded.proxyStatus)) useProxy = false;
      if (loaded.library.jobs.length > 0 || attempt === attempts - 1) return loaded.library;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const status = (err as { proxyStatus?: number }).proxyStatus;
      if (isProxyDead(status)) useProxy = false;
    }
    if (attempt < attempts - 1) await sleep(delayMs * (attempt + 1));
  }
  throw lastError ?? new Error(JOBS_JSON_ERROR);
}

/** Keep listed mixes across a late /jobs JSON. Never replace two uploads with one empty HTML body. */
export function mergeJobLibraries(
  current: JobLibrary | null | undefined,
  next: JobLibrary,
  mode: "merge" | "replace" = "merge",
): JobLibrary {
  if (mode === "replace") return next;
  if (current?.jobs?.length && next.jobs.length === 0) return current;
  const jobs = uniqueJobSummaries([...(next.jobs ?? []), ...(current?.jobs ?? [])]);
  const dataPath = next.dataPath ?? current?.dataPath ?? null;
  const posix = (dataPath ?? "").replace(/\\/g, "/");
  const macHome = posix.startsWith("/Users/") || posix.includes("/Songist-Data/");
  const thisComputer =
    next.thisComputer === true || current?.thisComputer === true || (macHome && jobs.length > 0);
  return { thisComputer, dataPath, jobs };
}
