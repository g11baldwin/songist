import { useEffect, useRef, useState } from "react";
import StemStaff, { GUTTER_WIDTH, StaffGutter } from "./StemStaff";
import { chordShape, uniqueChordLabels } from "./chordDiagrams";
import {
  alignedBarTimes,
  asTabNotes,
  barsInWindow,
  chordsInWindow,
  firstMeasureNumber,
  lyricsInWindow,
  notesInWindow,
  shiftNotes,
  systemWindowsFromBars,
} from "./tabSheet";
import { barTimesSec, buildStaffModel, clefForTab, timeTicks } from "./stemNotation";
import type { ChordSegment, LyricLine, TabNote, TabString } from "./types";

const SHEET_WIDTH = 720;
const TAB_LINE_GAP = 10;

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
  chords: ChordSegment[];
  lyrics: LyricLine[];
  vocalNotes?: TabNote[];
  guitarNotes?: TabNote[];
  guitarStrings?: TabString[];
  currentTime: number;
  onSeek: (time: number) => void;
};

function ChordDiagram({ label, frets }: { label: string; frets: number[] }) {
  const played = frets.filter((f) => f > 0);
  const base = played.length ? Math.max(1, Math.min(...played)) : 1;
  return (
    <figure className="sheet-diagram">
      <svg viewBox="0 0 44 58" width="44" height="58" aria-hidden>
        {[0, 1, 2, 3, 4].map((fret) => (
          <line
            key={`f${fret}`}
            x1="6"
            x2="38"
            y1={10 + fret * 10}
            y2={10 + fret * 10}
            stroke="currentColor"
            strokeWidth={fret === 0 ? 2.2 : 1}
          />
        ))}
        {frets.map((_, string) => (
          <line
            key={`s${string}`}
            x1={6 + string * 6.4}
            x2={6 + string * 6.4}
            y1="10"
            y2="50"
            stroke="currentColor"
            strokeWidth="1"
          />
        ))}
        {frets.map((fret, string) => {
          const x = 6 + string * 6.4;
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
          const y = 10 + (fret - base + 0.5) * 10;
          return <circle key={string} cx={x} cy={Math.min(45, y)} r="2.4" fill="currentColor" />;
        })}
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

export default function TabSheet({
  title,
  durationSec,
  bpm,
  beatTimesSec,
  concertKey,
  chords,
  lyrics,
  vocalNotes,
  guitarNotes,
  guitarStrings = DEFAULT_GUITAR,
  currentTime,
  onSeek,
}: Props) {
  const pageRef = useRef<HTMLDivElement>(null);
  const [inner, setInner] = useState(SHEET_WIDTH - GUTTER_WIDTH);
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const update = () => setInner(Math.max(280, el.clientWidth - GUTTER_WIDTH));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const songBars = alignedBarTimes(barTimesSec(beatTimesSec, bpm, durationSec), durationSec);
  const windows = systemWindowsFromBars(songBars, durationSec, 4);
  const diagrams = uniqueChordLabels(chords.map((seg) => seg.label))
    .map((label) => ({ label, shape: chordShape(label) }))
    .filter((row) => row.shape);
  const staffNotes = vocalNotes?.length ? vocalNotes : guitarNotes;
  const tabSource = guitarNotes?.length ? guitarNotes : vocalNotes;

  const print = () => window.print();

  return (
    <article className="card sheet-card">
      <div className="mix-head">
        <h3>Lead sheet</h3>
        <button type="button" className="chip" onClick={print}>
          Print
        </button>
      </div>
      <p className="hint">
        Estimated chords, sung pitches, and guitar frets from this mix — not a licensed transcription.
        Each system is measure-by-measure: chords and melody on treble, the same line as guitar TAB
        underneath. Bar lines run through both translations.
      </p>
      <div className="sheet-page">
        <header className="sheet-title">
          <h2>{title.replace(/\.[^.]+$/, "") || "Untitled"}</h2>
          {concertKey ? (
            <p>
              {concertKey.key} {concertKey.scale}
              {bpm ? ` · ${Math.round(bpm)} BPM` : ""}
            </p>
          ) : null}
        </header>
        {diagrams.length ? (
          <div className="sheet-diagrams">
            {diagrams.map((row) =>
              row.shape ? <ChordDiagram key={row.label} label={row.label} frets={row.shape.frets} /> : null,
            )}
          </div>
        ) : null}
        <div className="sheet-body" ref={pageRef}>
        {windows.map((win) => {
          const span = Math.max(0.5, win.endSec - win.startSec);
          const pxPerSec = inner / span;
          const vNotes = notesInWindow(staffNotes, win.startSec, win.endSec);
          const gNotes = asTabNotes(notesInWindow(tabSource, win.startSec, win.endSec));
          const winChords = chordsInWindow(chords, win.startSec, win.endSec);
          const winLyrics = lyricsInWindow(lyrics, win.startSec, win.endSec);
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
                    {seg.label}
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
                    {gNotes.map((note, i) => {
                      if (note.string == null || note.fret == null) return null;
                      const x = ((note.startSec - win.startSec) / span) * inner;
                      const y = 11 + note.string * TAB_LINE_GAP;
                      return (
                        <text key={`${note.startSec}-${i}`} x={x} y={y} fontSize="10" fill="currentColor">
                          {note.fret}
                        </text>
                      );
                    })}
                  </svg>
                </div>
                <div className="sheet-bar-overlay" style={{ left: GUTTER_WIDTH, width: inner }} aria-hidden>
                  {localBars.map((t) => (
                    <span key={`ov-${t}`} className="sheet-bar-line" style={{ left: t * pxPerSec }} />
                  ))}
                  <span className="sheet-bar-line sheet-bar-end" style={{ left: inner - 1 }} />
                </div>
              </div>
              <div className="sheet-lyrics" style={{ marginLeft: GUTTER_WIDTH, width: inner }}>
                {winLyrics.map((line) => (
                  <span
                    key={`${line.startSec}-${line.text}`}
                    style={{ left: `${((line.startSec - win.startSec) / span) * 100}%` }}
                  >
                    {line.text}
                  </span>
                ))}
              </div>
            </section>
          );
        })}
        </div>
      </div>
    </article>
  );
}
