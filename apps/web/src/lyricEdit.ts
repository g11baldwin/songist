import type { AnalysisJob, LyricLine, LyricsPayload } from "./types";

export const LYRIC_EDITS_KEY = "songist.lyricEdits";

export type StoredLyricEdit = {
  jobId: string;
  checksumSha256?: string | null;
  payload: LyricsPayload;
};

export function joinLyricText(lines: LyricLine[], fallback = ""): string {
  const joined = lines.map((line) => line.text.trim()).filter(Boolean).join(" ").trim();
  return joined || fallback;
}

export function applyLyricLineEdits(job: AnalysisJob, texts: string[]): AnalysisJob {
  const lyrics = job.analyses.lyrics;
  if (!lyrics?.payload || lyrics.status !== "complete") return job;
  const payload = lyrics.payload;
  let nextPayload: LyricsPayload;
  if (payload.lines.length) {
    const lines = payload.lines.map((line, i) => {
      const text = (texts[i] ?? line.text).replace(/\s+/g, " ").trim();
      const next = { ...line, text };
      if (text !== line.text.trim()) delete next.words;
      return next;
    });
    nextPayload = {
      ...payload,
      lines,
      text: joinLyricText(lines, payload.text),
      edited: true,
    };
  } else {
    const text = (texts[0] ?? payload.text).replace(/\s+/g, " ").trim();
    nextPayload = { ...payload, text, edited: true };
  }
  return {
    ...job,
    analyses: {
      ...job.analyses,
      lyrics: { ...lyrics, payload: nextPayload },
    },
  };
}

export function lyricEditKeys(job: {
  id: string;
  audio?: { checksumSha256?: string | null };
}): string[] {
  const keys = [job.id];
  const sha = job.audio?.checksumSha256?.trim();
  if (sha) keys.push(`sha:${sha}`);
  return keys;
}

export function readLyricEdits(): Record<string, StoredLyricEdit> {
  try {
    const raw = window.localStorage.getItem(LYRIC_EDITS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredLyricEdit>;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}

export function rememberLyricEdit(job: AnalysisJob): void {
  const payload = job.analyses.lyrics?.payload;
  if (!payload?.edited || job.analyses.lyrics?.status !== "complete") return;
  const entry: StoredLyricEdit = {
    jobId: job.id,
    checksumSha256: job.audio.checksumSha256,
    payload,
  };
  const next = { ...readLyricEdits() };
  for (const key of lyricEditKeys(job)) next[key] = entry;
  try {
    window.localStorage.setItem(LYRIC_EDITS_KEY, JSON.stringify(next));
  } catch {
    /* quota / private mode */
  }
}

export function forgetLyricEditsFor(ids: string[]): void {
  if (!ids.length) return;
  const drop = new Set(ids);
  const current = readLyricEdits();
  let changed = false;
  for (const [key, entry] of Object.entries(current)) {
    if (drop.has(key) || drop.has(entry.jobId)) {
      delete current[key];
      changed = true;
    }
  }
  if (!changed) return;
  try {
    window.localStorage.setItem(LYRIC_EDITS_KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
}

function storedEditFor(
  job: AnalysisJob,
  stored: Record<string, StoredLyricEdit>,
): StoredLyricEdit | null {
  for (const key of lyricEditKeys(job)) {
    const hit = stored[key];
    if (hit?.payload?.edited) return hit;
  }
  return null;
}

function applyStoredPayload(job: AnalysisJob, payload: LyricsPayload): AnalysisJob {
  const current = job.analyses.lyrics;
  if (current?.status !== "complete" || !current.payload) return job;
  return {
    ...job,
    analyses: {
      ...job.analyses,
      lyrics: {
        ...current,
        payload: {
          ...current.payload,
          lines: payload.lines,
          text: payload.text,
          edited: true,
        },
      },
    },
  };
}

/** Keep saved Whisper fixes when GET /jobs/{id} returns the capture, including after another song was opened. */
export function overlayLyricEdits(
  job: AnalysisJob,
  snapshot: AnalysisJob | null,
  stored: Record<string, StoredLyricEdit> = {},
): AnalysisJob {
  if (job.analyses.lyrics?.payload?.edited) return job;
  const fromStore = storedEditFor(job, stored);
  if (fromStore) return applyStoredPayload(job, fromStore.payload);
  if (!snapshot || snapshot.id !== job.id) return job;
  const snap = snapshot.analyses.lyrics?.payload;
  if (!snap?.edited) return job;
  return applyStoredPayload(job, snap);
}
