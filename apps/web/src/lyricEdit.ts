import type { AnalysisJob, LyricLine, LyricsPayload } from "./types";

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
    const lines = payload.lines.map((line, i) => ({
      ...line,
      text: (texts[i] ?? line.text).replace(/\s+/g, " ").trim(),
    }));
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

/** Keep browser-saved Whisper fixes when GET /jobs/{id} returns the capture. */
export function overlayLyricEdits(job: AnalysisJob, snapshot: AnalysisJob | null): AnalysisJob {
  if (!snapshot || snapshot.id !== job.id) return job;
  if (job.analyses.lyrics?.payload?.edited) return job;
  const snap = snapshot.analyses.lyrics?.payload;
  const current = job.analyses.lyrics;
  if (!snap?.edited || current?.status !== "complete" || !current.payload) return job;
  return {
    ...job,
    analyses: {
      ...job.analyses,
      lyrics: {
        ...current,
        payload: {
          ...current.payload,
          lines: snap.lines,
          text: snap.text,
          edited: true,
        },
      },
    },
  };
}
