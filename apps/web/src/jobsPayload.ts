import type { JobLibrary, JobSummary } from "./api";

/** uvicorn on this Mac. Used when Vite's /api proxy returns the SPA HTML. */
export const LOCAL_ANALYZE = "http://127.0.0.1:8000";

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

async function readUrl(fetchFn: FetchLike, url: string): Promise<string | null> {
  try {
    const res = await fetchFn(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    return await res.text();
  } catch {
    return null;
  }
}

/**
 * Load GET /jobs. Try uvicorn first: Vite GET /api/jobs often returns index.html
 * (SPA fallback) while POST /api/jobs still proxies.
 */
export async function loadJobsPayload(fetchFn: FetchLike = fetch): Promise<JobLibrary> {
  const texts = [
    await readUrl(fetchFn, `${LOCAL_ANALYZE}/jobs`),
    await readUrl(fetchFn, "/api/jobs"),
  ];
  const parsed = texts
    .filter((text): text is string => typeof text === "string")
    .map(parseJobsBody)
    .filter((row) => row != null);
  const picked = pickJobsPayload(parsed);
  if (jobsArray(picked) == null) {
    throw new Error("GET /jobs did not return JSON — Vite is not proxying to uvicorn");
  }
  return normalizeJobsPayload(picked);
}
