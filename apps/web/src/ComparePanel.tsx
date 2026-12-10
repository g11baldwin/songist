import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createJob, getJob } from "./api";
import type { JobSummary } from "./api";
import { compareLessons } from "./compareLessons";
import {
  COMPARE_GENRES,
  GENRE_ENVELOPES,
  keyLabel,
  snapshotFromJob,
  type CompareGenre,
  type CompareSnapshot,
} from "./compareSnapshot";
import type { AnalysisJob } from "./types";

const ACCEPT = ".wav,.flac,.mp3,.m4a,.ogg,.aac,audio/wav,audio/flac,audio/mpeg,audio/mp4,audio/ogg,audio/aac";

type Props = {
  job: AnalysisJob;
  libraryJobs: JobSummary[];
  onError: (message: string | null) => void;
  onLibraryRefresh: () => Promise<void> | void;
};

function fmtNum(value: number | null | undefined, digits = 1, suffix = ""): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}${suffix}`;
}

function pct(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${Math.round(value * 100)}%`;
}

export default function ComparePanel({ job, libraryJobs, onError, onLibraryRefresh }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [genre, setGenre] = useState<CompareGenre>("unspecified");
  const [refIds, setRefIds] = useState<string[]>([]);
  const [refs, setRefs] = useState<CompareSnapshot[]>([]);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const yours = useMemo(() => snapshotFromJob(job), [job]);
  const lessons = useMemo(() => compareLessons(yours, refs, genre), [yours, refs, genre]);
  const others = libraryJobs.filter((row) => row.id !== job.id);

  const loadRef = useCallback(
    async (id: string) => {
      setLoadingId(id);
      onError(null);
      try {
        const next = await getJob(id);
        const snap = snapshotFromJob(next);
        setRefs((current) => {
          const rest = current.filter((row) => row.jobId !== snap.jobId);
          return [...rest, snap];
        });
        setRefIds((current) => (current.includes(id) ? current : [...current, id]));
      } catch (err) {
        onError(err instanceof Error ? err.message : "Could not load that reference");
      } finally {
        setLoadingId(null);
      }
    },
    [onError],
  );

  useEffect(() => {
    setRefs((current) => current.filter((row) => row.jobId !== job.id));
    setRefIds((current) => current.filter((id) => id !== job.id));
  }, [job.id]);

  const removeRef = (id: string) => {
    setRefIds((current) => current.filter((row) => row !== id));
    setRefs((current) => current.filter((row) => row.jobId !== id));
  };

  const uploadReference = async (file: File) => {
    setLoadingId("upload");
    onError(null);
    try {
      let next = await createJob(file);
      for (let i = 0; i < 90; i += 1) {
        if (next.status === "complete" || next.status === "failed") break;
        await new Promise((r) => window.setTimeout(r, 1000));
        next = await getJob(next.id);
      }
      if (next.status !== "complete") {
        onError(next.error || "Reference analysis did not finish");
        return;
      }
      const snap = snapshotFromJob(next);
      setRefs((current) => [...current.filter((row) => row.jobId !== snap.jobId), snap]);
      setRefIds((current) => (current.includes(next.id) ? current : [...current, next.id]));
      await onLibraryRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not analyze that reference");
    } finally {
      setLoadingId(null);
    }
  };

  const columns = [yours, ...refs];
  const envelope = GENRE_ENVELOPES[genre];

  return (
    <article className="card compare-panel">
      <div className="mix-head">
        <h3>Compare</h3>
        <p className="mix-kicker">Assistance · not a hit-score</p>
      </div>
      <p className="hint">
        Songist does not include Billboard or Spotify recordings. Compare this mix to a widely heard
        record you have as a file, or to another song you already analyzed. Genre chips are typical
        commercial ranges — they do not name a chart hit. Story value and vocal “star quality” are
        not numbers we can measure yet.
      </p>

      <div className="compare-toolbar">
        <label className="compare-genre">
          <span>Lane</span>
          <select value={genre} onChange={(event) => setGenre(event.target.value as CompareGenre)}>
            {COMPARE_GENRES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="compare-refs">
          {others.slice(0, 8).map((row) => {
            const on = refIds.includes(row.id);
            return (
              <button
                key={row.id}
                type="button"
                className={on ? "chip on" : "chip"}
                disabled={loadingId != null}
                onClick={() => (on ? removeRef(row.id) : void loadRef(row.id))}
              >
                {on ? "Reference · " : "Add · "}
                {row.filename}
              </button>
            );
          })}
          <button type="button" className="chip" disabled={loadingId != null} onClick={() => fileRef.current?.click()}>
            {loadingId === "upload" ? "Analyzing reference…" : "Open a reference mix"}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void uploadReference(file);
            }}
          />
        </div>
      </div>

      <div className="compare-table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th>Point</th>
              {columns.map((col) => (
                <th key={col.jobId}>{col.jobId === yours.jobId ? "Yours" : col.filename}</th>
              ))}
              <th>Typical {genre === "unspecified" ? "commercial" : genre}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Tempo</td>
              {columns.map((col) => (
                <td key={col.jobId}>{fmtNum(col.bpm, 1, " BPM")}</td>
              ))}
              <td>
                {envelope.bpm[0]}–{envelope.bpm[1]} BPM
              </td>
            </tr>
            <tr>
              <td>Key</td>
              {columns.map((col) => (
                <td key={col.jobId}>{keyLabel(col)}</td>
              ))}
              <td>—</td>
            </tr>
            <tr>
              <td>Loudness</td>
              {columns.map((col) => (
                <td key={col.jobId}>{fmtNum(col.lufs, 1, " LUFS")}</td>
              ))}
              <td>
                {envelope.lufs[0]} to {envelope.lufs[1]} LUFS
              </td>
            </tr>
            <tr>
              <td>Width / phase</td>
              {columns.map((col) => (
                <td key={col.jobId}>
                  {pct(col.width)} side · {fmtNum(col.phase, 2)}
                </td>
              ))}
              <td>Small side, high phase</td>
            </tr>
            <tr>
              <td>Chords</td>
              {columns.map((col) => (
                <td key={col.jobId}>{col.chordLabels.slice(0, 6).join(" · ") || "—"}</td>
              ))}
              <td>Triads; 7 / m7 when the record uses them</td>
            </tr>
            <tr>
              <td>Sung lines</td>
              {columns.map((col) => (
                <td key={col.jobId}>{col.lyricLines == null ? "—" : String(col.lyricLines)}</td>
              ))}
              <td>Not a story score</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mix-attrs">
        <h4>What this suggests</h4>
        <div className="mix-attr-grid">
          {lessons.map((item) => (
            <div key={item.id} className={`mix-attr ${item.kind}`}>
              <header>
                <h4>{item.title}</h4>
                <span>{item.kind === "strength" ? "Lean in" : item.kind === "watch" ? "Check" : "Note"}</span>
              </header>
              <p className="mix-attr-verdict">{item.verdict}</p>
              <p className="hint">{item.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}
