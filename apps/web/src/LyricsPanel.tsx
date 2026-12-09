import { useState } from "react";
import { startLyrics } from "./api";
import type { AnalysisJob, LyricLine } from "./types";

function lineAtTime(lines: LyricLine[], time: number): LyricLine | null {
  if (!lines.length) return null;
  const hit = lines.find((line) => time >= line.startSec && time < line.endSec);
  if (hit) return hit;
  const previous = [...lines].reverse().find((line) => time >= line.startSec);
  if (previous && time < previous.endSec + 1.5) return previous;
  return null;
}

type Props = {
  job: AnalysisJob;
  ready: boolean;
  currentTime: number;
  durationSec: number;
  playheadPct: number;
  onSeekFrom: (el: HTMLElement, clientX: number) => void;
  onJob: (job: AnalysisJob) => void;
  onError: (message: string | null) => void;
};

export default function LyricsPanel({
  job,
  ready,
  currentTime,
  durationSec,
  playheadPct,
  onSeekFrom,
  onJob,
  onError,
}: Props) {
  const lyrics = job.analyses.lyrics;
  const vocals = job.analyses.vocals;
  const stems = job.analyses.stems;
  const lines = lyrics?.payload?.lines ?? [];
  const current = lineAtTime(lines, currentTime);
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

  const nowText =
    lyrics?.status === "running"
      ? "…"
      : lyrics?.status === "skipped"
        ? "—"
        : current?.text ?? (lyrics?.status === "complete" ? "—" : "…");

  return (
    <>
      <div className="lyric-wrap">
        <div className="lyric-now" title={current?.text ?? ""}>
          <span>{nowText}</span>
        </div>
        <div className="lyric-lane" onClick={(e) => onSeekFrom(e.currentTarget, e.clientX)}>
          {ready &&
            lines.map((line, i) => {
              const start = Math.max(0, line.startSec);
              const end = Math.max(start, Math.min(line.endSec, durationSec || line.endSec));
              const widthPct = durationSec > 0 ? ((end - start) / durationSec) * 100 : 0;
              const leftPct = durationSec > 0 ? (start / durationSec) * 100 : 0;
              const active = current === line;
              return (
                <div
                  key={`${line.startSec}-${line.text}-${i}`}
                  className={`lyric-seg${active ? " active" : ""}`}
                  title={`${line.text} · ${line.startSec.toFixed(1)}s–${line.endSec.toFixed(1)}s`}
                  style={{
                    left: `${leftPct}%`,
                    width: `${Math.max(widthPct, 0.6)}%`,
                  }}
                >
                  {widthPct > 6 ? line.text : ""}
                </div>
              );
            })}
          <div className="playhead" style={{ left: `${playheadPct}%` }} />
        </div>
      </div>
      <div className="lyric-meta">
        <p className="lyric-disclaimer">
          {lyrics?.payload?.disclaimer ??
            (lyrics?.status === "skipped"
              ? lyrics.error ?? "No singing on this mix."
              : lyrics?.status === "failed"
                ? lyrics.error ?? "Lyrics failed."
                : lyrics?.status === "running"
                  ? "Transcribing the vocal stem…"
                  : singing
                    ? "Sung words from the vocal stem, not a licensed lyric sheet."
                    : stemsDone
                      ? "No singing detected on the vocal stem."
                      : "Lyrics wait until the vocal stem is separated.")}
        </p>
        {canCapture && (
          <button type="button" className="chip" disabled={busy} onClick={() => void capture()}>
            {busy ? "Starting…" : "Capture lyrics"}
          </button>
        )}
      </div>
    </>
  );
}

export function LyricsSheet({
  job,
  currentTime,
}: {
  job: AnalysisJob;
  currentTime: number;
}) {
  const lyrics = job.analyses.lyrics;
  if (lyrics?.status !== "complete" || !lyrics.payload) return null;
  const lines = lyrics.payload.lines ?? [];
  const current = lineAtTime(lines, currentTime);
  return (
    <article className="card lyric-card">
      <h3>
        Lyrics
        {lyrics.payload.language ? <small> · {lyrics.payload.language}</small> : null}
      </h3>
      <p className="hint">{lyrics.payload.disclaimer}</p>
      <div className="lyric-sheet">
        {lines.length ? (
          lines.map((line, i) => (
            <p key={`${line.startSec}-${i}`} className={current === line ? "on" : undefined}>
              {line.text}
            </p>
          ))
        ) : (
          <p>{lyrics.payload.text || "—"}</p>
        )}
      </div>
    </article>
  );
}
