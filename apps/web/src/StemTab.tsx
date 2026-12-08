import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { defaultTabSensitivity, filterTabNotes, type TabSensitivity } from "./tabSensitivity";
import type { TabNote, StemTabResult } from "./types";

const PX_MIN = 40;
const PX_MAX = 160;
const PX_STEP = 20;
const DEFAULT_PX = 80;
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MAX_PITCH_SPAN = 28;

type Props = {
  tab: StemTabResult;
  durationSec: number;
  currentTime: number;
  playing: boolean;
  onSeek: (time: number) => void;
};

function fmt(sec: number): string {
  const m = Math.floor(Math.max(0, sec) / 60);
  const s = Math.floor(Math.max(0, sec) % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function midiLabel(midi: number): string {
  const n = ((Math.round(midi) % 12) + 12) % 12;
  return `${NOTE_NAMES[n]}${Math.floor(Math.round(midi) / 12) - 1}`;
}

function pitchRows(notes: TabNote[]): number[] {
  if (!notes.length) return [];
  const midis = notes.map((note) => note.midi);
  const lo = Math.min(...midis);
  const hi = Math.max(...midis);
  if (hi - lo <= MAX_PITCH_SPAN) {
    const rows: number[] = [];
    for (let midi = hi; midi >= lo; midi -= 1) rows.push(midi);
    return rows;
  }
  return [...new Set(midis)].sort((a, b) => b - a);
}

export default function StemTab({ tab, durationSec, currentTime, playing, onSeek }: Props) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const autoScroll = useRef(false);
  const [pxPerSec, setPxPerSec] = useState(DEFAULT_PX);
  const [follow, setFollow] = useState(true);
  const [sensitivity, setSensitivity] = useState<TabSensitivity>(defaultTabSensitivity);
  const playheadX = currentTime * pxPerSec;
  const captured = tab.notes ?? [];
  const notes = useMemo(() => filterTabNotes(captured, sensitivity), [captured, sensitivity]);
  const isVoice = tab.instrument === "voice" || tab.instrument === "piano" || tab.stem === "vocals";
  const rows = useMemo(() => (isVoice ? pitchRows(notes) : []), [isVoice, notes]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY;
      setFollow(false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [tab.status]);

  useEffect(() => {
    if (!follow || tab.status !== "complete") return;
    const el = scrollerRef.current;
    if (!el) return;
    autoScroll.current = true;
    el.scrollLeft = Math.max(0, playheadX - el.clientWidth * 0.28);
    const id = window.requestAnimationFrame(() => {
      autoScroll.current = false;
    });
    return () => window.cancelAnimationFrame(id);
  }, [playheadX, follow, playing, tab.status]);

  if (tab.status === "running") {
    return <p className="hint tab-msg">Estimating tab from this stem’s pitch…</p>;
  }
  if (tab.status === "skipped" || tab.status === "failed") {
    return <p className="hint tab-msg">{tab.error ?? "No tab for this stem"}</p>;
  }

  const strings = tab.strings ?? [];
  const widthPx = Math.max(durationSec * pxPerSec, 120);
  const now = notes.find((n) => currentTime >= n.startSec && currentTime < n.endSec);
  const tickEvery = pxPerSec >= 70 ? 1 : 2;
  const ticks: number[] = [];
  for (let t = 0; t <= durationSec + 0.01; t += tickEvery) ticks.push(t);
  const nowTitle = now
    ? isVoice
      ? now.name
      : `${now.name} · fret ${now.fret ?? "—"}`
    : "No note";
  const lineLabels = isVoice ? rows.map((midi) => midiLabel(midi)) : strings.map((string) => string.label);

  const seekFromClick = (event: MouseEvent<HTMLDivElement>) => {
    const canvas = event.currentTarget;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    const time = Math.min(durationSec, Math.max(0, x / pxPerSec));
    onSeek(time);
    setFollow(true);
  };

  const renderNote = (note: TabNote, i: number, label: string, active: boolean) => {
    const left = note.startSec * pxPerSec;
    const width = Math.max((note.endSec - note.startSec) * pxPerSec, 16);
    const text = isVoice ? note.name : String(note.fret ?? "");
    return (
      <span
        key={`${note.startSec}-${note.midi}-${i}`}
        className={`tab-fret${active ? " active" : ""}`}
        style={{ left: `${left}px`, width: `${width}px` }}
        title={`${note.name} · ${label} · ${fmt(note.startSec)}`}
      >
        {text}
      </span>
    );
  };

  return (
    <div className={`tab-block${isVoice ? " voice" : ""}`}>
      <div className="tab-now" title={nowTitle}>
        {now ? now.name : "—"}
      </div>
      <div className="tab-staff" aria-label={`${tab.stem} ${isVoice ? "sung pitch" : `${tab.instrument ?? ""} tab`}`}>
        <div className="tab-names">
          <span className="tab-ruler-spacer" />
          {lineLabels.map((label, index) => (
            <span key={`${label}-${index}`}>{label}</span>
          ))}
        </div>
        <div
          className="tab-scroll"
          ref={scrollerRef}
          onScroll={() => {
            if (!autoScroll.current) setFollow(false);
          }}
        >
          <div className="tab-canvas" style={{ width: `${widthPx}px` }} onClick={seekFromClick}>
            <div className="tab-ruler">
              {ticks.map((t) => (
                <span key={t} className="tab-tick" style={{ left: `${t * pxPerSec}px` }}>
                  {fmt(t)}
                </span>
              ))}
            </div>
            {isVoice
              ? rows.map((midi) => (
                  <div
                    className={`tab-string-line${midi % 12 === 0 ? " tab-c" : ""}`}
                    key={midi}
                  >
                    {notes
                      .filter((note) => note.midi === midi)
                      .map((note, i) => renderNote(note, i, midiLabel(midi), now === note))}
                  </div>
                ))
              : strings.map((string, index) => (
                  <div className="tab-string-line" key={`${string.label}-${index}`}>
                    {notes
                      .filter((note) => note.string === index)
                      .map((note, i) => renderNote(note, i, `${string.label} string`, now === note))}
                  </div>
                ))}
            <div className="playhead" style={{ left: `${playheadX}px` }} />
          </div>
        </div>
      </div>
      <div className="tab-tools">
        <button type="button" className={follow ? "chip on" : "chip"} onClick={() => setFollow(true)}>
          Follow
        </button>
        <button
          type="button"
          className="chip"
          disabled={pxPerSec <= PX_MIN}
          onClick={() => setPxPerSec((px) => Math.max(PX_MIN, px - PX_STEP))}
        >
          −
        </button>
        <button
          type="button"
          className="chip"
          disabled={pxPerSec >= PX_MAX}
          onClick={() => setPxPerSec((px) => Math.min(PX_MAX, px + PX_STEP))}
        >
          +
        </button>
        <span className="hint">
          {isVoice ? "Sung pitches · " : ""}
          {notes.length === captured.length
            ? `${notes.length} notes · ${fmt(currentTime)}`
            : `${notes.length} of ${captured.length} notes · ${fmt(currentTime)}`}
        </span>
        <div className="tab-sense" role="group" aria-label={`${tab.stem} tab sensitivity`}>
          {(["more", "default", "less"] as const).map((level) => (
            <button
              key={level}
              type="button"
              className={sensitivity === level ? "chip on" : "chip"}
              onClick={() => setSensitivity(level)}
            >
              {level === "more" ? "More sensitive" : level === "less" ? "Less sensitive" : "Default"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
