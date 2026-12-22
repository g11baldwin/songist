import { useEffect, useRef, useState } from "react";
import StemStaff, { GUTTER_WIDTH, StaffGutter } from "./StemStaff";
import {
  cageVariants,
  chordVoicingsInWindow,
  diagramStringX,
  parseCageId,
  resolveCageId,
  uniqueSongChords,
  type CageId,
  type CageVariant,
  type SheetVoicings,
} from "./chordDiagrams";
import { displayChordLabel, keyTonic, type ChordNotation } from "./nashville";
import {
  alignedBarTimes,
  barsInWindow,
  chordsInWindow,
  firstMeasureNumber,
  lyricTokens,
  notesInWindow,
  shiftNotes,
  snapNotesToLyrics,
  systemWindowsFromBars,
  tokensInWindow,
} from "./sheetLayout";
import DurationLegend from "./DurationLegend";
import {
  draftSheetMeta,
  PRO_OPTIONS,
  sheetCreditParts,
  type SheetMeta,
} from "./sheetMeta";
import { barTimesSec, buildStaffModel, clefForTab, timeTicks } from "./stemNotation";
import type { ChordSegment, LyricLine, TabNote, TabString } from "./types";

const SHEET_WIDTH = 720;
const TAB_LINE_GAP = 10;
const SHEET_TAB_KEY = "songist.sheetTab";
const SHEET_OPEN_KEY = "songist.sheetOpen";

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "0" || raw === "false") return false;
    if (raw === "1" || raw === "true") return true;
  } catch {
    /* private mode */
  }
  return fallback;
}

function writeFlag(key: string, on: boolean) {
  try {
    window.localStorage.setItem(key, on ? "1" : "0");
  } catch {
    /* private mode */
  }
}

const DEFAULT_GUITAR: TabString[] = [
  { label: "e", openMidi: 64 },
  { label: "B", openMidi: 59 },
  { label: "G", openMidi: 55 },
  { label: "D", openMidi: 50 },
  { label: "A", openMidi: 45 },
  { label: "E", openMidi: 40 },
];

type Props = {
  title: string;
  durationSec: number;
  bpm?: number | null;
  beatTimesSec?: number[] | null;
  concertKey?: { key: string; scale: string } | null;
  chordNotation?: ChordNotation;
  chords: ChordSegment[];
  /** Every analyzed chord, including short ones hidden by Less detail. */
  allChords?: ChordSegment[];
  lyrics: LyricLine[];
  vocalNotes?: TabNote[];
  guitarStrings?: TabString[];
  melodyStatus?: "ready" | "running" | "needs-stems" | "needs-tab";
  onFillMelody?: () => void;
  sheetMeta?: SheetMeta | null;
  createdAt?: string | null;
  onSaveMeta?: (meta: SheetMeta) => Promise<void>;
  sheetVoicings?: SheetVoicings | null;
  onSaveVoicings?: (voicings: SheetVoicings) => Promise<void>;
  currentTime: number;
  onSeek: (time: number) => void;
};

function ChordDiagram({
  label,
  frets,
  cageId,
  variants,
  onCage,
}: {
  label: string;
  frets: number[];
  cageId: CageId;
  variants: CageVariant[];
  onCage: (id: CageId) => void;
}) {
  const hasOpen = frets.includes(0);
  const played = frets.filter((fret) => fret > 0);
  const minFret = played.length ? Math.min(...played) : 0;
  const base = hasOpen ? 1 : Math.max(1, minFret);
  const nut = hasOpen;
  const barreAt = played.filter((fret) => fret === minFret).length >= 3 && minFret > 0 ? minFret : 0;
  return (
    <figure className="sheet-diagram">
      <svg viewBox="0 0 50 66" width="72" height="95" aria-label={`${label} chord, low E left, high e right`}>
        {!nut && minFret > 1 ? (
          <text x="3" y="18" fontSize="7" fill="currentColor">
            {base}
          </text>
        ) : null}
        {[0, 1, 2, 3, 4].map((fret) => (
          <line
            key={`f${fret}`}
            x1="10"
            x2="42"
            y1={10 + fret * 10}
            y2={10 + fret * 10}
            stroke="currentColor"
            strokeWidth={fret === 0 && nut ? 2.2 : 1}
          />
        ))}
        {frets.map((_, string) => {
          const x = diagramStringX(string, frets.length);
          return (
            <line
              key={`s${string}`}
              x1={x}
              x2={x}
              y1="10"
              y2="50"
              stroke="currentColor"
              strokeWidth="1"
            />
          );
        })}
        {barreAt ? (
          <rect
            x="8"
            y={10 + (barreAt - base) * 10 + 2}
            width="36"
            height="6"
            rx="3"
            fill="currentColor"
            opacity="0.85"
          />
        ) : null}
        {frets.map((fret, string) => {
          const x = diagramStringX(string, frets.length);
          if (fret < 0) {
            return (
              <text key={string} x={x} y="8" textAnchor="middle" fontSize="6">
                x
              </text>
            );
          }
          if (fret === 0) {
            return <circle key={string} cx={x} cy="6" r="2" fill="none" stroke="currentColor" />;
          }
          if (barreAt && fret === barreAt) return null;
          const y = 10 + (fret - base + 0.5) * 10;
          return <circle key={string} cx={x} cy={Math.min(45, y)} r="2.4" fill="currentColor" />;
        })}
        {["e", "B", "G", "D", "A", "E"].map((name, string) => (
          <text
            key={`n${name}`}
            x={diagramStringX(string, frets.length)}
            y="57"
            textAnchor="middle"
            fontSize="7"
            fill="currentColor"
          >
            {name}
          </text>
        ))}
      </svg>
      <figcaption>
        <span>{label}</span>
        <select
          className="sheet-cage"
          aria-label={`${label} CAGED shape`}
          value={cageId}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => {
            const next = parseCageId(event.target.value);
            if (next) onCage(next);
          }}
        >
          {variants.map((row) => (
            <option key={row.id} value={row.id}>
              {row.option}
            </option>
          ))}
        </select>
      </figcaption>
    </figure>
  );
}

export default function TabSheet({
  title,
  durationSec,
  bpm,
  beatTimesSec,
  concertKey,
  chordNotation = "concert",
  chords,
  allChords,
  lyrics,
  vocalNotes,
  guitarStrings = DEFAULT_GUITAR,
  melodyStatus,
  onFillMelody,
  sheetMeta,
  createdAt,
  onSaveMeta,
  sheetVoicings,
  onSaveVoicings,
  currentTime,
  onSeek,
}: Props) {
  const pageRef = useRef<HTMLDivElement>(null);
  const [inner, setInner] = useState(SHEET_WIDTH - GUTTER_WIDTH);
  const [pageOpen, setPageOpen] = useState(() => readFlag(SHEET_OPEN_KEY, true));
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const update = () => setInner(Math.max(280, el.clientWidth - GUTTER_WIDTH));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageOpen]);
  const songBars = alignedBarTimes(barTimesSec(beatTimesSec, bpm, durationSec), durationSec);
  const windows = systemWindowsFromBars(songBars, durationSec, 4);
  const tonic = keyTonic(concertKey);
  const [voicings, setVoicings] = useState<SheetVoicings>(() => sheetVoicings ?? {});
  useEffect(() => {
    setVoicings(sheetVoicings ?? {});
  }, [sheetVoicings]);

  const pickCage = (key: string, cage: CageId) => {
    const next = { ...voicings, [key]: cage };
    setVoicings(next);
    void onSaveVoicings?.(next);
  };

  const diagrams = uniqueSongChords(allChords?.length ? allChords : chords).map(({ key, sample }) => {
    const parsed = key.split("|");
    const root = parsed[0];
    const family = parsed[1] === "min" ? "min" : "maj";
    const cage = resolveCageId(root, family, voicings[key]);
    const variants = cageVariants(root, family);
    const chosen = variants.find((row) => row.id === cage) ?? variants[0];
    return {
      key,
      caption: displayChordLabel(sample, chordNotation, tonic),
      cage,
      variants,
      frets: chosen.frets,
    };
  });
  const staffNotes = vocalNotes ?? [];
  const [showTab, setShowTab] = useState(() => readFlag(SHEET_TAB_KEY, true));
  const [editingMeta, setEditingMeta] = useState(false);
  const [draftMeta, setDraftMeta] = useState(() => draftSheetMeta(sheetMeta, createdAt));
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const credits = sheetCreditParts(sheetMeta);

  useEffect(() => {
    if (editingMeta) return;
    setDraftMeta(draftSheetMeta(sheetMeta, createdAt));
  }, [sheetMeta, createdAt, editingMeta]);

  const toggleTab = () => {
    setShowTab((on) => {
      const next = !on;
      writeFlag(SHEET_TAB_KEY, next);
      return next;
    });
  };

  const togglePage = () => {
    setPageOpen((on) => {
      const next = !on;
      writeFlag(SHEET_OPEN_KEY, next);
      return next;
    });
  };

  const printSheet = () => {
    const prev = document.title;
    const name = title.replace(/\.[^.]+$/, "") || "lead-sheet";
    document.title = `${name} lead sheet`;
    window.print();
    window.setTimeout(() => {
      document.title = prev;
    }, 500);
  };

  const saveMeta = async () => {
    if (!onSaveMeta) return;
    setSavingMeta(true);
    setMetaError(null);
    try {
      await onSaveMeta(draftMeta);
      setEditingMeta(false);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : "Could not save metadata");
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <article className={`card sheet-card${pageOpen ? "" : " sheet-collapsed"}`}>
      <div className="mix-head">
        <h3>Lead sheet</h3>
        <div className="sheet-tools">
          <button
            type="button"
            className={pageOpen ? "chip on" : "chip"}
            aria-pressed={pageOpen}
            aria-controls="sheet-scroll"
            onClick={togglePage}
          >
            {pageOpen ? "Title only" : "Full page"}
          </button>
          <button
            type="button"
            className={`chip sheet-tab-chip${showTab ? " on" : ""}`}
            aria-pressed={showTab}
            onClick={toggleTab}
          >
            {showTab ? "Hide TAB" : "Show TAB"}
          </button>
          <button
            type="button"
            className={editingMeta ? "chip on" : "chip"}
            aria-pressed={editingMeta}
            onClick={() => {
              setEditingMeta((open) => !open);
              setMetaError(null);
            }}
          >
            Metadata
          </button>
          <button type="button" className="chip" onClick={printSheet}>
            Export / Print
          </button>
        </div>
      </div>
      <p className="hint">
        Estimated from this mix — not a licensed transcription. Chord names follow Concert key /
        Nashville from the chord lane. Treble is the lead vocal melody, lined up with the sung
        words. TAB shows open-position chord voicings at each change.
      </p>
      {melodyStatus === "running" ? <p className="hint">Calculating vocal melody…</p> : null}
      {melodyStatus === "needs-tab" && onFillMelody ? (
        <p className="hint">
          <button type="button" className="chip" onClick={onFillMelody}>
            Fill vocal melody
          </button>{" "}
          Runs pitch tracking on the vocals stem.
        </p>
      ) : null}
      {melodyStatus === "needs-stems" ? (
        <p className="hint">Separate stems, then fill vocal melody on the Vocals row.</p>
      ) : null}
      {editingMeta ? (
        <form
          className="sheet-meta-form"
          onSubmit={(event) => {
            event.preventDefault();
            void saveMeta();
          }}
        >
          <label>
            Author(s)
            <input
              type="text"
              value={draftMeta.authors}
              autoComplete="name"
              placeholder="Writer names"
              onChange={(event) => setDraftMeta({ ...draftMeta, authors: event.target.value })}
            />
          </label>
          <label>
            Date created
            <input
              type="date"
              value={draftMeta.dateCreated}
              onChange={(event) => setDraftMeta({ ...draftMeta, dateCreated: event.target.value })}
            />
          </label>
          <label className="sheet-meta-check">
            <input
              type="checkbox"
              checked={draftMeta.copyrighted}
              onChange={(event) => setDraftMeta({ ...draftMeta, copyrighted: event.target.checked })}
            />
            Copyrighted (prints ©)
          </label>
          <label>
            Performing rights org
            <select
              value={draftMeta.pro}
              onChange={(event) =>
                setDraftMeta({ ...draftMeta, pro: event.target.value as SheetMeta["pro"] })
              }
            >
              {PRO_OPTIONS.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
          {draftMeta.pro === "other" ? (
            <label>
              PRO name
              <input
                type="text"
                value={draftMeta.proName ?? ""}
                placeholder="e.g. GEMA"
                onChange={(event) => setDraftMeta({ ...draftMeta, proName: event.target.value })}
              />
            </label>
          ) : null}
          <div className="sheet-meta-actions">
            <button type="button" className="chip" onClick={() => setEditingMeta(false)}>
              Cancel
            </button>
            <button type="submit" className="chip on" disabled={savingMeta || !onSaveMeta}>
              {savingMeta ? "Saving…" : "Save"}
            </button>
          </div>
          {metaError ? <p className="hint">{metaError}</p> : null}
        </form>
      ) : null}
      <div className="sheet-page" ref={pageRef}>
        <header
          className="sheet-title"
          role="button"
          tabIndex={0}
          aria-expanded={pageOpen}
          aria-controls="sheet-scroll"
          onClick={togglePage}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              togglePage();
            }
          }}
        >
          <span className="sheet-fold" aria-hidden="true">
            {pageOpen ? "▾" : "▸"}
          </span>
          <h2>
            {title.replace(/\.[^.]+$/, "") || "Untitled"}
            {sheetMeta?.copyrighted ? (
              <span className="sheet-copy-mark" title="Copyrighted">
                {" "}
                ©
              </span>
            ) : null}
          </h2>
          {concertKey ? (
            <p>
              {chordNotation === "nashville" && tonic
                ? `Nashville from ${concertKey.key} ${concertKey.scale}`
                : `${concertKey.key} ${concertKey.scale}`}
              {bpm ? ` · ${Math.round(bpm)} BPM` : ""}
            </p>
          ) : null}
          {credits.length ? (
            <p className="sheet-credits">{credits.join(" · ")}</p>
          ) : null}
        </header>
        <div className="sheet-scroll" id="sheet-scroll">
          <DurationLegend className="sheet-duration-legend" />
        {diagrams.length ? (
          <div className="sheet-diagrams">
            {diagrams.map((row) => (
              <ChordDiagram
                key={row.key}
                label={row.caption}
                frets={row.frets}
                cageId={row.cage}
                variants={row.variants}
                onCage={(id) => pickCage(row.key, id)}
              />
            ))}
          </div>
        ) : null}
        <div className="sheet-body">
        {windows.map((win) => {
          const span = Math.max(0.5, win.endSec - win.startSec);
          const pxPerSec = inner / span;
          const winTokens = tokensInWindow(lyricTokens(lyrics), win.startSec, win.endSec);
          const vNotes = snapNotesToLyrics(
            notesInWindow(staffNotes, win.startSec, win.endSec),
            winTokens,
          );
          const winChords = chordsInWindow(chords, win.startSec, win.endSec);
          const tabVoicings = chordVoicingsInWindow(chords, win.startSec, win.endSec, voicings);
          const localBars = barsInWindow(songBars, win.startSec, win.endSec);
          const startMeasure = firstMeasureNumber(songBars, win.startSec);
          const shifted = shiftNotes(vNotes, win.startSec);
          const localBeats = localBars.flatMap((t) => [t, t, t, t]);
          const model = buildStaffModel(shifted, {
            durationSec: span,
            bpm,
            beatTimesSec: localBeats,
            key: concertKey,
            clef: clefForTab({ instrument: "voice", stem: "vocals" }),
          });
          const tabH = 14 + guitarStrings.length * TAB_LINE_GAP;
          const ticks = timeTicks(span, pxPerSec);
          const seek = (event: { currentTarget: { getBoundingClientRect: () => DOMRect }; clientX: number }) => {
            const box = event.currentTarget.getBoundingClientRect();
            const x = event.clientX - box.left;
            onSeek(win.startSec + (x / Math.max(1, box.width)) * span);
          };
          return (
            <section key={`${win.startSec}`} className="sheet-system">
              <div className="sheet-measures" style={{ marginLeft: GUTTER_WIDTH, width: inner }}>
                {localBars.map((t, i) =>
                  t >= span - 0.04 ? null : (
                    <span key={`m-${t}`} style={{ left: `${(t / span) * 100}%` }}>
                      {startMeasure + i}
                    </span>
                  ),
                )}
              </div>
              <div className="sheet-chords" style={{ marginLeft: GUTTER_WIDTH, width: inner }}>
                {winChords.map((seg) => (
                  <span
                    key={`${seg.startSec}-${seg.label}`}
                    style={{
                      left: `${Math.max(0, ((seg.startSec - win.startSec) / span) * 100)}%`,
                    }}
                  >
                    {displayChordLabel(seg, chordNotation, tonic)}
                  </span>
                ))}
              </div>
              <div className="sheet-staves">
                <div className="sheet-staff">
                  <div className="sheet-staff-row">
                    <StaffGutter model={model} />
                    <StemStaff
                      model={model}
                      widthPx={inner}
                      pxPerSec={pxPerSec}
                      durationSec={span}
                      playheadX={(currentTime - win.startSec) * pxPerSec}
                      ticks={ticks}
                      nowStartSec={
                        currentTime >= win.startSec && currentTime < win.endSec
                          ? currentTime - win.startSec
                          : null
                      }
                      fmt={() => ""}
                      onSeekClick={seek}
                    />
                  </div>
                </div>
                {showTab ? (
                <div className="sheet-tab-row">
                  <div className="sheet-tab-gutter" aria-hidden>
                    TAB
                  </div>
                  <svg
                    className="sheet-tab"
                    width={inner}
                    height={tabH}
                    aria-label="Guitar tab"
                    onClick={seek}
                  >
                    {guitarStrings.map((string, index) => (
                      <g key={string.label}>
                        <line
                          x1="0"
                          x2={inner}
                          y1={8 + index * TAB_LINE_GAP}
                          y2={8 + index * TAB_LINE_GAP}
                          stroke="currentColor"
                          strokeOpacity="0.9"
                        />
                        <text x="-10" y={11 + index * TAB_LINE_GAP} fontSize="9" fill="currentColor" textAnchor="end">
                          {string.label}
                        </text>
                      </g>
                    ))}
                    {tabVoicings.map((col, i) => {
                      const x = Math.min(inner - 12, ((col.startSec - win.startSec) / span) * inner + 6);
                      return col.frets.map((fret, string) => {
                        const y = 11 + string * TAB_LINE_GAP;
                        const glyph = fret < 0 ? "x" : String(fret);
                        return (
                          <g key={`${col.startSec}-${string}-${i}`}>
                            <rect x={x - 3} y={y - 8} width={glyph.length > 1 ? 12 : 9} height={10} fill="#f6f1e6" />
                            <text x={x} y={y} fontSize="10" fill="currentColor">
                              {glyph}
                            </text>
                          </g>
                        );
                      });
                    })}
                  </svg>
                </div>
                ) : null}
                <div className="sheet-bar-overlay" style={{ left: GUTTER_WIDTH, width: inner }} aria-hidden>
                  {localBars.map((t) => (
                    <span key={`ov-${t}`} className="sheet-bar-line" style={{ left: t * pxPerSec }} />
                  ))}
                  <span className="sheet-bar-line sheet-bar-end" style={{ left: inner - 1 }} />
                </div>
              </div>
              <div className="sheet-lyrics" style={{ marginLeft: GUTTER_WIDTH, width: inner }}>
                {winTokens.map((tok, i) => (
                  <span
                    key={`${tok.startSec}-${tok.text}-${i}`}
                    style={{ left: `${Math.max(0, ((tok.startSec - win.startSec) / span) * 100)}%` }}
                  >
                    {tok.text}
                  </span>
                ))}
              </div>
            </section>
          );
        })}
        </div>
        </div>
      </div>
    </article>
  );
}
