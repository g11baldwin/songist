import { JobNotFoundError } from "./lastJob";
import type { CompareSnapshot } from "./compareSnapshot";
import type { AnalysisJob } from "./types";

async function readError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) {
      return body.detail.map((item: { msg?: string }) => item.msg ?? JSON.stringify(item)).join("; ");
    }
    return JSON.stringify(body);
  } catch {
    return res.statusText || "Request failed";
  }
}

export async function createJob(file: File): Promise<AnalysisJob> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/jobs", { method: "POST", body: form });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function getJob(id: string): Promise<AnalysisJob> {
  const res = await fetch(`/api/jobs/${id}`, { cache: "no-store" });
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
  dataPath: string;
  jobs: JobSummary[];
};

export async function listJobs(): Promise<JobLibrary> {
  const res = await fetch("/api/jobs", { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteJob(id: string): Promise<void> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (res.status === 404) throw new JobNotFoundError(id);
  if (!res.ok) throw new Error(await readError(res));
}

export function audioUrl(id: string): string {
  return `/api/jobs/${id}/audio`;
}

export function spectrogramUrl(id: string, stem?: string | null): string {
  if (stem) return `/api/jobs/${id}/stems/${encodeURIComponent(stem)}/spectrogram.png`;
  return `/api/jobs/${id}/spectrogram.png`;
}

export function surfaceUrl(id: string, start: number, end: number, stem?: string | null): string {
  const query = new URLSearchParams({ start: String(start), end: String(end) });
  if (stem) query.set("stem", stem);
  return `/api/jobs/${id}/surface?${query.toString()}`;
}

export function analysisJsonUrl(id: string): string {
  return `/api/jobs/${id}/analysis.json`;
}

export function stemUrl(id: string, name: string): string {
  return `/api/jobs/${id}/stems/${name}.wav`;
}

export type BouncePreview = {
  width: number | null;
  lrBalance: number | null;
  phaseCorrelation: number | null;
  widthGain: number;
  appliedLrBalance: number;
  peakScaled: boolean;
  peak: number;
};

export type BounceSettings = {
  widthGain: number;
  lrBalance: number;
};

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      return star[1];
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : fallback;
}

export async function previewMixBounce(id: string, body: BounceSettings): Promise<BouncePreview> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/bounce/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function downloadMixBounce(
  id: string,
  body: BounceSettings,
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/bounce`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  const blob = await res.blob();
  const filename = filenameFromDisposition(res.headers.get("content-disposition"), "bounce.wav");
  return { blob, filename };
}

export async function startStems(id: string, model: "htdemucs" | "htdemucs_6s" = "htdemucs"): Promise<AnalysisJob> {
  const query = `?model=${encodeURIComponent(model)}`;
  const res = await fetch(`/api/jobs/${id}/stems/start${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function skipStems(id: string): Promise<AnalysisJob> {
  const res = await fetch(`/api/jobs/${id}/stems/skip`, { method: "POST" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function startStemTab(id: string, name: string): Promise<AnalysisJob> {
  const res = await fetch(`/api/jobs/${id}/stems/${name}/tab`, { method: "POST" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function startLyrics(id: string): Promise<AnalysisJob> {
  const res = await fetch(`/api/jobs/${id}/lyrics/start`, { method: "POST" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export type InboxTrack = {
  filename: string;
  bytes: number;
  mtime: number;
};

export type Inbox = {
  dropPath: string;
  inboxPath: string;
  dataPath?: string;
  tracks: InboxTrack[];
};

export type Health = {
  ok: boolean;
  engine: string;
  version: string;
  stems: {
    available: boolean;
    device: string;
    model: string;
    cpuSlow: boolean;
    warning: string | null;
    warning6?: string | null;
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
  const res = await fetch("/api/inbox");
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function getHealth(): Promise<Health> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function createJobFromInbox(filename: string): Promise<AnalysisJob> {
  const res = await fetch("/api/jobs/from-inbox", {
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
  const res = await fetch("/api/compare-library", { cache: "no-store" });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function pinCompareRef(body: {
  snapshot: CompareSnapshot;
  name?: string | null;
  sourceJobId?: string | null;
}): Promise<SavedCompareRef> {
  const res = await fetch("/api/compare-library/refs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function renameCompareRef(id: string, name: string): Promise<SavedCompareRef> {
  const res = await fetch(`/api/compare-library/refs/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function deleteCompareRef(id: string): Promise<void> {
  const res = await fetch(`/api/compare-library/refs/${encodeURIComponent(id)}`, { method: "DELETE" });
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

export async function getDrumPocket(id: string): Promise<DrumPocketResult> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/drum-pocket`, { cache: "no-store" });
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
  },
): Promise<CoachReply> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/coach`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export async function setCompareOn(jobId: string, refIds: string[]): Promise<CompareLibrary> {
  const res = await fetch(`/api/compare-library/on/${encodeURIComponent(jobId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refIds }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}
