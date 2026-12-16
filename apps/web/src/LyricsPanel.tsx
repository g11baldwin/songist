import { useEffect, useState } from "react";
import { saveLyrics, startLyrics, type Health } from "./api";
import { applyLyricLineEdits, rememberLyricEdit } from "./lyricEdit";
import { lyricsWaitCopy } from "./lyricsWait";
import type { AnalysisJob, LyricLine } from "./types";

export function lineAtTime(lines: LyricLine[], time: number): LyricLine | null {
  if (!lines.length) return null;
  const hit = lines.find((line) => time >= line.startSec && time < line.endSec);
  if (hit) return hit;
  const previous = [...lines].reverse().find((line) => time >= line.startSec);
  if (previous && time < previous.endSec + 1.5) return previous;
  return null;
}

type Props = {
  job: AnalysisJob;
  health?: Health | null;
  onJob: (job: AnalysisJob) => void;
  onError: (message: string | null) => void;
};

export default function LyricsPanel({ job, health, onJob, onError }: Props) {
  const lyrics = job.analyses.lyrics;
  const vocals = job.analyses.vocals;
  const stems = job.analyses.stems;
  const singing = Boolean(vocals?.payload?.present);
  const stemsDone = stems?.status === "complete";
  const canCapture =
    stemsDone &&
    singing &&
    lyrics?.status !== "running" &&
    lyrics?.status !== "complete";
  const [busy, setBusy] = useState(false);

  const capture = async () => {
    setBusy(true);
    onError(null);
    try {
      onJob(await startLyrics(job.id));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not capture lyrics");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lyric-meta">
      <p className="lyric-disclaimer">{lyricsWaitCopy(job, health)}</p>
      {canCapture && (
        <button type="button" className="chip" disabled={busy} onClick={() => void capture()}>
          {busy ? "Starting…" : "Capture lyrics"}
        </button>
      )}
    </div>
  );
}

export function LyricsSheet({
  job,
  currentTime,
  onJob,
  onError,
}: {
  job: AnalysisJob;
  currentTime: number;
  onJob: (job: AnalysisJob) => void;
  onError?: (message: string | null) => void;
}) {
  const lyrics = job.analyses.lyrics;
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<string[]>([]);
  useEffect(() => {
    setEditing(false);
  }, [job.id]);
  if (lyrics?.status !== "complete" || !lyrics.payload) return null;
  const payload = lyrics.payload;
  const lines = payload.lines ?? [];
  const current = lineAtTime(lines, currentTime);

  const startEdit = () => {
    setDrafts(lines.length ? lines.map((line) => line.text) : [payload.text]);
    setEditing(true);
  };

  const save = () => {
    const next = applyLyricLineEdits(job, drafts);
    rememberLyricEdit(next);
    onJob(next);
    setEditing(false);
    const payload = next.analyses.lyrics?.payload;
    if (!payload) return;
    void saveLyrics(job.id, { lines: payload.lines, text: payload.text })
      .then(onJob)
      .catch((err) => {
        onError?.(err instanceof Error ? err.message : "Could not save lyric edits");
      });
  };

  return (
    <article className="card lyric-card">
      <div className="lyric-card-head">
        <h3>
          Lyrics
          {payload.language ? <small> · {payload.language}</small> : null}
          {payload.edited ? <small> · edited</small> : null}
        </h3>
        <div className="lyric-card-actions">
          {editing ? (
            <>
              <button type="button" className="chip" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="button" className="chip on" onClick={save}>
                Save
              </button>
            </>
          ) : (
            <button type="button" className="chip" onClick={startEdit}>
              Edit
            </button>
          )}
        </div>
      </div>
      <p className="hint">{payload.disclaimer}</p>
      <div className="lyric-sheet">
        {editing ? (
          lines.length ? (
            lines.map((line, i) => (
              <label key={`${line.startSec}-${i}`} className="lyric-line-edit">
                <span className="lyric-line-time">
                  {line.startSec.toFixed(1)}s
                </span>
                <input
                  type="text"
                  value={drafts[i] ?? ""}
                  aria-label={`Lyric line starting at ${line.startSec.toFixed(1)} seconds`}
                  onChange={(event) => {
                    const next = [...drafts];
                    next[i] = event.target.value;
                    setDrafts(next);
                  }}
                />
              </label>
            ))
          ) : (
            <textarea
              className="lyric-text-edit"
              rows={6}
              value={drafts[0] ?? ""}
              aria-label="Sung lyrics"
              onChange={(event) => setDrafts([event.target.value])}
            />
          )
        ) : lines.length ? (
          lines.map((line, i) => (
            <p key={`${line.startSec}-${i}`} className={current === line ? "on" : undefined}>
              {line.text}
            </p>
          ))
        ) : (
          <p>{payload.text || "—"}</p>
        )}
      </div>
    </article>
  );
}
