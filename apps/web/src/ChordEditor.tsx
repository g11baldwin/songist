import { useEffect, useMemo, useState } from "react";
import {
  QUALITY_CHIPS,
  canMerge,
  labelWithQuality,
  neighborForMerge,
  parseChordLabel,
  rootSpellingFromLabel,
  splitAtSec,
  type MergeDirection,
  type ParsedChord,
} from "./chordEdit";
import type { ChordSegment } from "./types";

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1);
  const whole = Math.floor(sec % 60)
    .toString()
    .padStart(2, "0");
  const tenth = s.includes(".") ? s.slice(-1) : "0";
  return `${m}:${whole}.${tenth}`;
}

type Props = {
  displayed: ChordSegment[];
  selectedIndex: number | null;
  currentTime: number;
  busy?: boolean;
  notationLabel?: string | null;
  onRelabel: (parsed: ParsedChord) => void;
  onMerge: (direction: MergeDirection, parsed: ParsedChord) => void;
  onSplit: (atSec: number, left: ParsedChord, right: ParsedChord) => void;
  onClear: () => void;
};

export default function ChordEditor({
  displayed,
  selectedIndex,
  currentTime,
  busy,
  notationLabel,
  onRelabel,
  onMerge,
  onSplit,
  onClear,
}: Props) {
  const selected = selectedIndex != null ? displayed[selectedIndex] : null;
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mergeDir, setMergeDir] = useState<MergeDirection | null>(null);
  const [mergeDraft, setMergeDraft] = useState("");
  const [splitOpen, setSplitOpen] = useState(false);
  const [leftDraft, setLeftDraft] = useState("");
  const [rightDraft, setRightDraft] = useState("");

  useEffect(() => {
    setDraft(selected?.label ?? "");
    setError(null);
    setMergeDir(null);
    setSplitOpen(false);
    if (selected) {
      setLeftDraft(selected.label);
      setRightDraft(selected.label);
    }
  }, [selected?.startSec, selected?.endSec, selected?.label]);

  const parsedDraft = useMemo(() => parseChordLabel(draft), [draft]);
  const cut = selected ? splitAtSec(selected, currentTime) : 0;
  const cutIsPlayhead = Boolean(selected && Math.abs(cut - currentTime) < 1e-6);
  const neighbor = selectedIndex != null && mergeDir ? neighborForMerge(displayed, selectedIndex, mergeDir) : null;
  const rootSpelling = selected ? rootSpellingFromLabel(selected.label) ?? selected.root : null;

  const applyLabel = (raw: string) => {
    const parsed = parseChordLabel(raw);
    if (!parsed) {
      setError("Use a chart label like G, Gm, G7, Gm7, Gmaj7, Bb7, or N.C.");
      return;
    }
    setError(null);
    onRelabel(parsed);
  };

  const startMerge = (direction: MergeDirection) => {
    if (selectedIndex == null || !selected) return;
    const other = neighborForMerge(displayed, selectedIndex, direction);
    if (!other) return;
    setSplitOpen(false);
    setMergeDir(direction);
    const longer = other.endSec - other.startSec > selected.endSec - selected.startSec ? other : selected;
    setMergeDraft(longer.label);
    setError(null);
  };

  const confirmMerge = (raw: string) => {
    const parsed = parseChordLabel(raw);
    if (!parsed || !mergeDir) {
      setError("Pick a label for the merged bubble.");
      return;
    }
    setError(null);
    onMerge(mergeDir, parsed);
    setMergeDir(null);
  };

  const confirmSplit = () => {
    if (!selected) return;
    const left = parseChordLabel(leftDraft);
    const right = parseChordLabel(rightDraft);
    if (!left || !right) {
      setError("Label each half with a chart chord (G7, Gm7, …).");
      return;
    }
    setError(null);
    onSplit(cut, left, right);
    setSplitOpen(false);
  };

  if (!selected || selectedIndex == null) {
    return (
      <div className="chord-edit">
        <p className="chord-edit-hint">Click a chord bubble to change, merge, or split it.</p>
      </div>
    );
  }

  return (
    <div className="chord-edit" aria-label="Edit selected chord">
      <div className="chord-edit-row">
        <span className="chord-edit-kicker">
          Edit {selected.label}
          {notationLabel && notationLabel !== selected.label ? ` · ${notationLabel}` : ""}
          <small>
            {fmt(selected.startSec)}–{fmt(selected.endSec)}
          </small>
        </span>
        <input
          className="chord-edit-input"
          value={draft}
          aria-label="Chord label"
          spellCheck={false}
          disabled={busy}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") applyLabel(draft);
            if (event.key === "Escape") onClear();
          }}
        />
        <button type="button" className="chip" disabled={busy || !parsedDraft} onClick={() => applyLabel(draft)}>
          Apply
        </button>
        {QUALITY_CHIPS.map((chip) => {
          const next = labelWithQuality(rootSpelling, chip.quality);
          const on = selected.quality === chip.quality && chip.quality !== "none";
          return (
            <button
              key={chip.quality}
              type="button"
              className={on ? "chip on" : "chip"}
              disabled={busy || !next}
              title={chip.hint}
              onClick={() => next && onRelabel(next)}
            >
              {chip.suffix || "maj"}
            </button>
          );
        })}
        <button
          type="button"
          className="chip"
          disabled={busy}
          onClick={() => onRelabel({ label: "N.C.", root: null, quality: "none" })}
        >
          N.C.
        </button>
        <button
          type="button"
          className={mergeDir === "prev" ? "chip on" : "chip"}
          disabled={busy || !canMerge(displayed, selectedIndex, "prev")}
          onClick={() => startMerge("prev")}
        >
          Merge previous
        </button>
        <button
          type="button"
          className={mergeDir === "next" ? "chip on" : "chip"}
          disabled={busy || !canMerge(displayed, selectedIndex, "next")}
          onClick={() => startMerge("next")}
        >
          Merge next
        </button>
        <button
          type="button"
          className={splitOpen ? "chip on" : "chip"}
          disabled={busy}
          onClick={() => {
            setMergeDir(null);
            setSplitOpen((open) => !open);
            setLeftDraft(selected.label);
            setRightDraft(selected.label);
            setError(null);
          }}
        >
          Split
        </button>
        <button type="button" className="chip" disabled={busy} onClick={onClear}>
          Done
        </button>
      </div>
      {mergeDir && neighbor && (
        <div className="chord-edit-row">
          <span className="chord-edit-kicker">
            Merge into one · keep a label
          </span>
          {[selected, neighbor]
            .filter((seg, i, all) => all.findIndex((other) => other.label === seg.label) === i)
            .map((seg) => (
              <button
                key={seg.label}
                type="button"
                className={mergeDraft === seg.label ? "chip on" : "chip"}
                disabled={busy}
                onClick={() => confirmMerge(seg.label)}
              >
                {seg.label}
              </button>
            ))}
          <input
            className="chord-edit-input"
            value={mergeDraft}
            aria-label="Merged chord label"
            spellCheck={false}
            disabled={busy}
            onChange={(event) => setMergeDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") confirmMerge(mergeDraft);
            }}
          />
          <button type="button" className="chip on" disabled={busy} onClick={() => confirmMerge(mergeDraft)}>
            Merge
          </button>
        </div>
      )}
      {splitOpen && (
        <div className="chord-edit-row">
          <span className="chord-edit-kicker">
            Split at {fmt(cut)}
            <small>
              {cutIsPlayhead ? "playhead is in this bubble" : "midpoint — move now into the bubble to choose the cut"}
            </small>
          </span>
          <label className="chord-edit-half">
            Left
            <input
              className="chord-edit-input"
              value={leftDraft}
              spellCheck={false}
              disabled={busy}
              onChange={(event) => setLeftDraft(event.target.value)}
            />
          </label>
          <label className="chord-edit-half">
            Right
            <input
              className="chord-edit-input"
              value={rightDraft}
              spellCheck={false}
              disabled={busy}
              onChange={(event) => setRightDraft(event.target.value)}
            />
          </label>
          <button type="button" className="chip on" disabled={busy} onClick={confirmSplit}>
            Split here
          </button>
        </div>
      )}
      {error && <p className="chord-edit-error">{error}</p>}
    </div>
  );
}
