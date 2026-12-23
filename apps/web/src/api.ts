import { JobNotFoundError } from "./lastJob";
import {
  analyzeFetchUrls,
  analyzePath,
  audioUrl,
  deleteJobRequest,
  loadJobsPayload,
  looksLikeHtml,
  LOCAL_ANALYZE,
  stemPlaySrc,
  stemUrl,
  STEM_AUDIO_CROSS_ORIGIN,
} from "./jobsPayload";
import type { CompareSnapshot } from "./compareSnapshot";
import type { AnalysisJob, ChordSegment, SheetMeta, StemName } from "./types";
import type { SheetVoicings } from "./chordDiagrams";
import type { StemSoundPayload } from "./stemSound.ts";

export { audioUrl, LOCAL_ANALYZE, stemPlaySrc, stemUrl, STEM_AUDIO_CROSS_ORIGIN };

function isJsonResponse(res: Response): boolean {
  return (res.headers.get("content-type") || "").includes("json");
}

function jsonHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  return headers;
}

async function fetchAnalyze(path: string, init?: RequestInit): Promise<Response> {
  const opts: RequestInit = { cache: "no-store", ...init, headers: jsonHeaders(init) };
  const urls = analyzeFetchUrls(path);
  let fallback: Response | null = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, opts);
      if (res.status === 404) return res;
      if (res.ok && isJsonResponse(res)) return res;
      if (res.ok) {
        const text = await res.clone().text();
        if (!looksLikeHtml(text)) return res;
      }
      fallback = res;
    } catch {
      /* try the other URL */
    }
  }
  if (fallback) return fallback;
  throw new Error("Analyze API is not reachable at 127.0.0.1:8000");
}

function detailFromBody(body: unknown, fallback: string): string {
  if (!body || typeof body !== "object") return fallback;
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map((item: { msg?: string }) => item.msg ?? JSON.stringify(item)).join("; ");
  }
  try {
    return JSON.stringify(body);
  } catch {
    return fallback;
  }
}

async function readError(res: Response): Promise<string> {
  try {
    return detailFromBody(await res.json(), res.statusText || "Request failed");
  } catch {
    return res.statusText || "Request failed";
  }
}

function xhrError(xhr: XMLHttpRequest): string {
  const fallback = xhr.statusText || "Upload failed";
  try {
    const body =
      xhr.response && typeof xhr.response === "object"
        ? xhr.response
        : JSON.parse(xhr.responseText || "null");
    return detailFromBody(body, fallback);
  } catch {
    return fallback;
  }
}

export function createJob(file: File, onProgress?: (fraction: number) => void): Promise<AnalysisJob> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", analyzePath("/jobs"));
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => {
      if (!onProgress || !event.lengthComputable || event.total <= 0) return;
      onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.response as AnalysisJob);
        return;
      }
      reject(new Error(xhrError(xhr)));
    };
    xhr.onerror = () => reject(new Error("Upload failed"));
    xhr.onabort = () => reject(new Error("Upload cancelled"));
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

export async function getJob(id: string): Promise<AnalysisJob> {
  const res = await fetchAnalyze(`/jobs/${id}`);
  if (res.status === 404) throw new JobNotFoundError(id);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type JobSummary = {
  id: string;
  filename: string;
  status: string;
  createdAt?: string | null;
  durationSec?: number | null;
  checksumSha256?: string | null;
};

export type JobLibrary = {
  dataPath?: string | null;
  thisComputer?: boolean;
  jobs: JobSummary[];
};

export async function listJobs(): Promise<JobLibrary> {
  return loadJobsPayload();
}

export type DeleteJobResult = {
  ok: boolean;
  id: string;
  deleted?: string[];
};

export async function deleteJob(id: string): Promise<DeleteJobResult> {
  // Loopback must DELETE 127.0.0.1:8000. Leftover Vite `/api/jobs/...` 404s (Past list already uses 8000).
  const req = deleteJobRequest(id);
  const res = await fetchAnalyze(`/jobs/${encodeURIComponent(id)}`, { method: req.method });
  if (res.status === 404) throw new JobNotFoundError(id);
  if (!res.ok) throw new Error(await readError(res));
  try {
    const body = (await res.json()) as DeleteJobResult;
    const deleted = Array.isArray(body.deleted)
      ? body.deleted.filter((name): name is string => typeof name === "string" && Boolean(name))
      : [];
    return { ok: true, id: body.id || id, deleted: deleted.length ? deleted : [id] };
  } catch {
    return { ok: true, id, deleted: [id] };
  }
}

export function spectrogramUrl(id: string, stem?: string | null): string {
  if (stem) return analyzePath(`/jobs/${id}/stems/${encodeURIComponent(stem)}/spectrogram.png`);
  return analyzePath(`/jobs/${id}/spectrogram.png`);
}

export function surfaceUrl(
  id: string,
  start: number,
  end: number,
  stem?: string | null,
  maxHz?: number | null,
  nFft?: number | null,
): string {
  const query = new URLSearchParams({ start: String(start), end: String(end) });
  if (stem) query.set("stem", stem);
  if (maxHz != null && Number.isFinite(maxHz) && maxHz > 0) query.set("maxHz", String(Math.round(maxHz)));
  if (nFft != null && Number.isFinite(nFft) && nFft > 0) query.set("nFft", String(Math.round(nFft)));
  return analyzePath(`/jobs/${id}/surface?${query.toString()}`);
}

export function analysisJsonUrl(id: string): string {
  return analyzePath(`/jobs/${id}/analysis.json`);
}

export async function startStems(id: string, model: "htdemucs" | "htdemucs_6s" = "htdemucs"): Promise<AnalysisJob> {
  const query = `?model=${encodeURIComponent(model)}`;
  const res = await fetchAnalyze(`/jobs/${id}/stems/start${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function skipStems(id: string): Promise<AnalysisJob> {
  const res = await fetchAnalyze(`/jobs/${id}/stems/skip`, { method: "POST" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function startStemTab(id: string, name: string): Promise<AnalysisJob> {
  const res = await fetchAnalyze(`/jobs/${id}/stems/${name}/tab`, { method: "POST" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function startLyrics(id: string): Promise<AnalysisJob> {
  const res = await fetchAnalyze(`/jobs/${id}/lyrics/start`, { method: "POST" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function saveLyrics(
  id: string,
  payload: { lines: { startSec: number; endSec: number; text: string }[]; text: string },
): Promise<AnalysisJob> {
  const res = await fetchAnalyze(`/jobs/${id}/lyrics`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lines: payload.lines, text: payload.text }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function patchChordSegments(id: string, segments: ChordSegment[]): Promise<AnalysisJob> {
  const res = await fetchAnalyze(`/jobs/${encodeURIComponent(id)}/chords`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ segments }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function saveSheetVoicings(id: string, voicings: SheetVoicings): Promise<AnalysisJob> {
  const res = await fetchAnalyze(`/jobs/${encodeURIComponent(id)}/sheet-voicings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voicings }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function saveSheetMeta(id: string, meta: SheetMeta): Promise<AnalysisJob> {
  const res = await fetchAnalyze(`/jobs/${encodeURIComponent(id)}/sheet-meta`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(meta),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type InboxTrack = {
  filename: string;
  bytes: number;
  mtime: number;
};

export type Inbox = {
  thisComputer?: boolean;
  dropPath: string | null;
  inboxPath: string | null;
  inboxLabel?: string | null;
  dataPath?: string | null;
  tracks: InboxTrack[];
};

export type Health = {
  ok: boolean;
  engine: string;
  version: string;
  thisComputer?: boolean;
  python?: string | null;
  dataDir?: string | null;
  stems: {
    available: boolean;
    device: string;
    model: string;
    cpuSlow: boolean;
    warning: string | null;
    warning6?: string | null;
    demucsError?: string | null;
    torchError?: string | null;
    python?: string | null;
    sysPath?: string[];
  };
  lyrics?: {
    available: boolean;
    device: string;
    model: string;
    cacheDir?: string;
    weightsPath?: string | null;
    weightsReady?: boolean;
    warning: string | null;
  };
  coach?: {
    available: boolean;
    provider?: string;
    model?: string | null;
    warning: string | null;
  };
};

export async function getInbox(): Promise<Inbox> {
  const res = await fetchAnalyze("/inbox");
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function getHealth(): Promise<Health> {
  const res = await fetchAnalyze("/health");
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function createJobFromInbox(filename: string): Promise<AnalysisJob> {
  const res = await fetchAnalyze("/jobs/from-inbox", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type SavedCompareRef = {
  id: string;
  name: string;
  sourceJobId: string | null;
  createdAt?: string;
  updatedAt?: string;
  snapshot: CompareSnapshot;
};

export type CompareLibrary = {
  version: number;
  refs: SavedCompareRef[];
  onFor: Record<string, string[]>;
  path?: string;
};

export async function getCompareLibrary(): Promise<CompareLibrary> {
  const res = await fetchAnalyze("/compare-library");
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function pinCompareRef(body: {
  snapshot: CompareSnapshot;
  name?: string | null;
  sourceJobId?: string | null;
}): Promise<SavedCompareRef> {
  const res = await fetchAnalyze("/compare-library/refs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function renameCompareRef(id: string, name: string): Promise<SavedCompareRef> {
  const res = await fetchAnalyze(`/compare-library/refs/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteCompareRef(id: string): Promise<void> {
  const res = await fetchAnalyze(`/compare-library/refs/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await readError(res));
}

export type DrumPocketResult = {
  status: string;
  payload: {
    onsets: { timeSec: number; nearestBeatSec: number; offsetMs: number }[];
    meanAbsOffsetMs: number;
    beatCount: number;
    maxNudgeSec?: number;
    source?: "drums" | "mix";
    disclaimer: string;
  } | null;
  error?: string;
};

export async function getStemSound(
  id: string,
  name: StemName | string,
  start: number,
  end: number,
): Promise<StemSoundPayload> {
  const q = new URLSearchParams({ start: String(start), end: String(end) });
  const res = await fetchAnalyze(
    `/jobs/${encodeURIComponent(id)}/stems/${encodeURIComponent(name)}/sound?${q}`,
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function getDrumPocket(id: string): Promise<DrumPocketResult> {
  const res = await fetchAnalyze(`/jobs/${encodeURIComponent(id)}/drum-pocket`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type CoachReply = {
  reply: string;
  model?: string | null;
  usedLyricLines?: number;
};

export async function askCoach(
  id: string,
  body: {
    messages: { role: "user" | "assistant"; content: string }[];
    genre?: string | null;
    references?: CompareSnapshot[];
    mode?: "chat" | "critique" | "suggest" | null;
  },
): Promise<CoachReply> {
  const res = await fetchAnalyze(`/jobs/${encodeURIComponent(id)}/coach`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function setCompareOn(jobId: string, refIds: string[]): Promise<CompareLibrary> {
  const res = await fetchAnalyze(`/compare-library/on/${encodeURIComponent(jobId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refIds }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}
