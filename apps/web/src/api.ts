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
  const res = await fetch(`/api/jobs/${id}`);
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export function audioUrl(id: string): string {
  return `/api/jobs/${id}/audio`;
}

export function spectrogramUrl(id: string): string {
  return `/api/jobs/${id}/spectrogram.png`;
}

export function analysisJsonUrl(id: string): string {
  return `/api/jobs/${id}/analysis.json`;
}

export type InboxTrack = {
  filename: string;
  bytes: number;
  mtime: number;
};

export type Inbox = {
  dropPath: string;
  inboxPath: string;
  tracks: InboxTrack[];
};

export async function getInbox(): Promise<Inbox> {
  const res = await fetch("/api/inbox");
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
