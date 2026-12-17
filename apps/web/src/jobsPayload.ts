import type { JobLibrary, JobSummary } from "./api";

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
