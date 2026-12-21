import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createJob,
  deleteCompareRef,
  getCompareLibrary,
  getJob,
  pinCompareRef,
  renameCompareRef,
  setCompareOn,
} from "./api";
import type { CompareLibrary, Health, JobSummary, SavedCompareRef } from "./api";
import CoachPanel from "./CoachPanel";
import { compareLessons } from "./compareLessons";
import {
  COMPARE_GENRES,
  GENRE_ENVELOPES,
  displayName,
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
  health?: Health | null;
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

function columnFromSaved(row: SavedCompareRef): CompareSnapshot {
  return {
    ...row.snapshot,
    jobId: row.id,
    name: row.name,
    filename: row.snapshot.filename || row.name,
  };
}

export default function ComparePanel({ job, libraryJobs, health, onError, onLibraryRefresh }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [genre, setGenre] = useState<CompareGenre>("unspecified");
  const [saved, setSaved] = useState<CompareLibrary>({ version: 1, refs: [], onFor: {} });
  const [onIds, setOnIds] = useState<string[]>([]);
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [showTypical, setShowTypical] = useState(false);
  const [openDetail, setOpenDetail] = useState<"instrumentation" | "melody" | "chords" | null>(null);
  const yours = useMemo(() => snapshotFromJob(job), [job]);
  const activeRefs = useMemo(() => {
    const rows = saved.refs.filter((row) => onIds.includes(row.id) && row.sourceJobId !== job.id);
    return rows.slice(0, 1).map(columnFromSaved);
  }, [saved.refs, onIds, job.id]);
  const chosen = activeRefs[0] ?? null;
  const lessons = useMemo(() => compareLessons(yours, activeRefs, genre), [yours, activeRefs, genre]);
  const pinnedSourceIds = useMemo(
    () => new Set(saved.refs.map((row) => row.sourceJobId).filter((id): id is string => Boolean(id))),
    [saved.refs],
  );
  const others = libraryJobs.filter((row) => row.id !== job.id && !pinnedSourceIds.has(row.id));
  const alreadyPinned = saved.refs.some((row) => row.sourceJobId === job.id);

  const applyLibrary = useCallback(
    (next: CompareLibrary, jobId: string) => {
      setSaved(next);
      const allowed = new Set(
        next.refs.filter((row) => row.sourceJobId !== jobId).map((row) => row.id),
      );
      setOnIds((next.onFor[jobId] ?? []).filter((id) => allowed.has(id)));
    },
    [],
  );

  const refreshSaved = useCallback(
    async (jobId: string) => {
      const next = await getCompareLibrary();
      applyLibrary(next, jobId);
      return next;
    },
    [applyLibrary],
  );

  useEffect(() => {
    let cancelled = false;
    onError(null);
    void getCompareLibrary()
      .then((next) => {
        if (!cancelled) applyLibrary(next, job.id);
      })
      .catch((err) => {
        if (!cancelled) onError(err instanceof Error ? err.message : "Could not load saved references");
      });
    return () => {
      cancelled = true;
    };
  }, [job.id, applyLibrary, onError]);

  const persistOn = async (ids: string[]) => {
    const next = await setCompareOn(job.id, ids);
    applyLibrary(next, job.id);
  };

  const toggleSaved = async (id: string) => {
    const row = saved.refs.find((item) => item.id === id);
    if (!row || row.sourceJobId === job.id) return;
    const next = onIds.includes(id) ? [] : [id];
    setOnIds(next);
    setLoadingId(id);
    onError(null);
    try {
      await persistOn(next);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update saved references");
      await refreshSaved(job.id).catch(() => undefined);
    } finally {
      setLoadingId(null);
    }
  };

  const pinSnapshot = async (analysis: AnalysisJob, turnOn: boolean, name?: string) => {
    const snap = snapshotFromJob(analysis);
    const row = await pinCompareRef({
      snapshot: snap,
      name: name ?? displayName(snap),
      sourceJobId: analysis.id,
    });
    const next = await getCompareLibrary();
    applyLibrary(next, job.id);
    if (turnOn && analysis.id !== job.id) {
      await persistOn([row.id]);
    }
    return row;
  };

  const pinCurrent = async () => {
    setLoadingId("pin-current");
    onError(null);
    try {
      await pinSnapshot(job, false);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save this mix as a reference");
    } finally {
      setLoadingId(null);
    }
  };

  const pinPast = async (id: string) => {
    setLoadingId(id);
    onError(null);
    try {
      const next = await getJob(id);
      await pinSnapshot(next, true);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save that reference");
    } finally {
      setLoadingId(null);
    }
  };

  const commitRename = async (id: string) => {
    const draft = draftNames[id];
    if (draft == null) return;
    const current = saved.refs.find((row) => row.id === id);
    setDraftNames((prev) => {
      const rest = { ...prev };
      delete rest[id];
      return rest;
    });
    if (!current || draft.trim() === current.name) return;
    setLoadingId(id);
    onError(null);
    try {
      await renameCompareRef(id, draft);
      await refreshSaved(job.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not rename that reference");
    } finally {
      setLoadingId(null);
    }
  };

  const unpin = async (id: string) => {
    setLoadingId(id);
    onError(null);
    try {
      await deleteCompareRef(id);
      await refreshSaved(job.id);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not remove that reference");
    } finally {
      setLoadingId(null);
    }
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
      await pinSnapshot(next, true);
      await onLibraryRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not analyze that reference");
    } finally {
      setLoadingId(null);
    }
  };

  const columns = [yours, ...activeRefs];
  const envelope = GENRE_ENVELOPES[genre];

  return (
    <article className="card compare-panel">
      <div className="mix-head">
        <h3>Compare</h3>
        <p className="mix-kicker">Assistance · not a hit-score</p>
      </div>
      <p className="hint">
        Start here with tempo, key, and loudness, then pick <strong>one song</strong> you have as a
        file — not a generic commercial average. The table expands to instrumentation and top-line
        melody when that mix is On. This computer keeps the numbers, not a second copy of the audio.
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
          <button
            type="button"
            className={showTypical ? "chip on" : "chip"}
            onClick={() => setShowTypical((on) => !on)}
          >
            Typical range
          </button>
          <button
            type="button"
            className="chip"
            disabled={loadingId != null}
            onClick={() => void pinCurrent()}
          >
            {loadingId === "pin-current"
              ? "Saving…"
              : alreadyPinned
                ? "Update saved numbers"
                : "Save this mix as a reference"}
          </button>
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

      <div className="compare-saved">
        <h4>Saved on this computer</h4>
        {saved.refs.length === 0 ? (
          <p className="hint">
            Nothing pinned yet. Open the specific song you want to compare against, or save this mix
            so later songs can use it as the reference.
          </p>
        ) : (
          <ul className="compare-saved-list">
            {saved.refs.map((row) => {
              const self = row.sourceJobId === job.id;
              const on = onIds.includes(row.id) && !self;
              return (
                <li key={row.id} className="compare-saved-row">
                  <button
                    type="button"
                    className={on ? "chip on" : "chip"}
                    disabled={loadingId != null || self}
                    onClick={() => void toggleSaved(row.id)}
                    title={self ? "Saved for other songs — you cannot compare a mix to itself" : undefined}
                  >
                    {self ? "This mix" : on ? "On" : "Off"}
                  </button>
                  <input
                    className="compare-rename"
                    value={draftNames[row.id] ?? row.name}
                    disabled={loadingId != null}
                    aria-label={`Name for ${row.name}`}
                    onChange={(event) =>
                      setDraftNames((prev) => ({ ...prev, [row.id]: event.target.value }))
                    }
                    onBlur={() => void commitRename(row.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.currentTarget.blur();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="linkish"
                    disabled={loadingId != null}
                    onClick={() => void unpin(row.id)}
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {saved.path ? <p className="hint compare-path">Numbers live in <code>{saved.path}</code></p> : null}
      </div>

      {others.length > 0 ? (
        <div className="compare-past">
          <h4>Other analyses</h4>
          <div className="compare-refs">
            {others.slice(0, 8).map((row) => (
              <button
                key={row.id}
                type="button"
                className="chip"
                disabled={loadingId != null}
                onClick={() => void pinPast(row.id)}
              >
                Save · {row.filename}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="compare-table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th>Point</th>
              {columns.map((col) => (
                <th key={col.jobId}>{col.jobId === yours.jobId ? "Yours" : displayName(col)}</th>
              ))}
              {showTypical ? <th>Typical {genre === "unspecified" ? "range" : genre}</th> : null}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Tempo</td>
              {columns.map((col) => (
                <td key={col.jobId}>{fmtNum(col.bpm, 1, " BPM")}</td>
              ))}
              {showTypical ? (
                <td>
                  {envelope.bpm[0]}–{envelope.bpm[1]} BPM
                </td>
              ) : null}
            </tr>
            <tr>
              <td>Key</td>
              {columns.map((col) => (
                <td key={col.jobId}>{keyLabel(col)}</td>
              ))}
              {showTypical ? <td>—</td> : null}
            </tr>
            <tr>
              <td>Loudness</td>
              {columns.map((col) => (
                <td key={col.jobId}>{fmtNum(col.lufs, 1, " LUFS")}</td>
              ))}
              {showTypical ? (
                <td>
                  {envelope.lufs[0]} to {envelope.lufs[1]} LUFS
                </td>
              ) : null}
            </tr>
            <tr>
              <td>Width / phase</td>
              {columns.map((col) => (
                <td key={col.jobId}>
                  {pct(col.width)} side · {fmtNum(col.phase, 2)}
                </td>
              ))}
              {showTypical ? <td>Small side, high phase</td> : null}
            </tr>
            <tr>
              <td>Chords</td>
              {columns.map((col) => (
                <td key={col.jobId}>{col.chordLabels.slice(0, 6).join(" · ") || "—"}</td>
              ))}
              {showTypical ? <td>Triads; 7 / m7 when the record uses them</td> : null}
            </tr>
            <tr>
              <td>Sung lines</td>
              {columns.map((col) => (
                <td key={col.jobId}>{col.lyricLines == null ? "—" : String(col.lyricLines)}</td>
              ))}
              {showTypical ? <td>Not a story score</td> : null}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="compare-expand" role="group" aria-label="Compare details">
        <button
          type="button"
          className={openDetail === "instrumentation" ? "chip on" : "chip"}
          onClick={() => setOpenDetail((cur) => (cur === "instrumentation" ? null : "instrumentation"))}
        >
          Instrumentation
        </button>
        <button
          type="button"
          className={openDetail === "melody" ? "chip on" : "chip"}
          onClick={() => setOpenDetail((cur) => (cur === "melody" ? null : "melody"))}
        >
          Top line
        </button>
        <button
          type="button"
          className={openDetail === "chords" ? "chip on" : "chip"}
          onClick={() => setOpenDetail((cur) => (cur === "chords" ? null : "chords"))}
        >
          Chord sequence
        </button>
      </div>
      {openDetail === "instrumentation" ? (
        <p className="hint">
          Yours: {yours.stemsPresent.filter((s) => s.present).map((s) => s.id).join(", ") || "none"}
          {chosen
            ? ` · ${displayName(chosen)}: ${chosen.stemsPresent.filter((s) => s.present).map((s) => s.id).join(", ") || "none"}`
            : " · turn a saved song On to compare arrangement"}
        </p>
      ) : null}
      {openDetail === "melody" ? (
        <p className="hint">
          {yours.melody
            ? `Yours ${yours.melody.stem}: ${yours.melody.noteCount} notes, ${yours.melody.midiHigh - yours.melody.midiLow} semitones`
            : "Calculate tab on this mix to capture the top line"}
          {chosen?.melody
            ? ` · ${displayName(chosen)} ${chosen.melody.stem}: ${chosen.melody.noteCount} notes, ${chosen.melody.midiHigh - chosen.melody.midiLow} semitones`
            : chosen
              ? ` · ${displayName(chosen)} has no tab yet — open that job and calculate tab, then update the saved numbers`
              : ""}
        </p>
      ) : null}
      {openDetail === "chords" ? (
        <p className="hint">
          Yours: {yours.chordLabels.join(" · ") || "—"}
          {chosen ? ` · ${displayName(chosen)}: ${chosen.chordLabels.join(" · ") || "—"}` : ""}
        </p>
      ) : null}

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

      <CoachPanel job={job} genre={genre} refs={activeRefs} health={health} onError={onError} />
    </article>
  );
}
