import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import StemStaff, { StaffGutter } from "./StemStaff";
import {
  buildStaffModel,
  clefForTab,
  finiteDurationSec,
  timeTicks,
  type StemNotationMode,
} from "./stemNotation";
import { followScrollLeft, isUserTabScroll } from "./tabScroll";
import { defaultTabSensitivity, filterTabNotes, type TabSensitivity } from "./tabSensitivity";
import type { KeyPayload, TabNote, StemTabResult } from "./types";

const PX_MIN = 32;
const PX_MAX = 400;
const PX_STEP = 20;
const DEFAULT_PX = 80;
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MAX_PITCH_SPAN = 28;

type Props = {
  tab: StemTabResult;
  durationSec: number;
  currentTime: number;
  playing: boolean;
  followNonce?: number;
  onSeek: (time: number) => void;
  notation: StemNotationMode;
  onNotation: (mode: StemNotationMode) => void;
  bpm?: number | null;
  beatTimesSec?: number[] | null;
  concertKey?: KeyPayload | { key: string; scale: string } | null;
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

export default function StemTab({
  tab,
  durationSec,
  currentTime,
  playing,
  followNonce = 0,
  onSeek,
  notation,
  onNotation,
  bpm,
  beatTimesSec,
  concertKey,
}: Props) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const autoScroll = useRef(false);
  const playheadXRef = useRef(0);
  const [pxPerSec, setPxPerSec] = useState(DEFAULT_PX);
  const [follow, setFollow] = useState(true);
  const [sensitivity, setSensitivity] = useState<TabSensitivity>(defaultTabSensitivity);
  const playheadX = currentTime * pxPerSec;
  playheadXRef.current = playheadX;
  const captured = tab.notes ?? [];
  const notes = useMemo(() => filterTabNotes(captured, sensitivity), [captured, sensitivity]);
  const isVoice = tab.instrument === "voice" || tab.instrument === "piano" || tab.stem === "vocals";
  const rows = useMemo(() => (isVoice ? pitchRows(notes) : []), [isVoice, notes]);
  const staff = notation === "staff";
  const spanSec = finiteDurationSec(durationSec);
  const staffModel = useMemo(
    () =>
      buildStaffModel(notes, {
        durationSec: spanSec,
        bpm,
        beatTimesSec,
        key: concertKey,
        clef: clefForTab(tab),
      }),
    [notes, spanSec, bpm, beatTimesSec, concertKey, tab.instrument, tab.stem],
  );

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const dir = event.deltaY > 0 ? -1 : 1;
        setPxPerSec((px) => Math.min(PX_MAX, Math.max(PX_MIN, px + dir * PX_STEP)));
        return;
      }
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY;
      setFollow(false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [tab.status]);

  useEffect(() => {
    if (playing) setFollow(true);
  }, [playing, followNonce]);

  useEffect(() => {
    if (!follow || tab.status !== "complete") return;
    const el = scrollerRef.current;
    if (!el) return;
    autoScroll.current = true;
    el.scrollLeft = followScrollLeft(playheadX, el.clientWidth);
    let cleared = false;
    const clear = () => {
      if (cleared) return;
      cleared = true;
      autoScroll.current = false;
    };
    const raf = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(clear);
    });
    const t = window.setTimeout(clear, 120);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
      clear();
    };
  }, [playheadX, follow, playing, tab.status]);

  if (tab.status === "running") {
    return <p className="hint tab-msg">Estimating tab from this stem’s pitch…</p>;
  }
  if (tab.status === "skipped" || tab.status === "failed") {
    return <p className="hint tab-msg">{tab.error ?? "No tab for this stem"}</p>;
  }

  const strings = tab.strings ?? [];
  const widthPx = Math.max(spanSec * pxPerSec, 120);
  const now = notes.find((n) => currentTime >= n.startSec && currentTime < n.endSec);
  const tickEvery = pxPerSec >= 70 ? 1 : 2;
  const ticks = timeTicks(spanSec, tickEvery);
  const nowTitle = now
    ? isVoice
      ? now.name
      : `${now.name} · fret ${now.fret ?? "—"}`
    : "No note";
  const lineLabels = isVoice ? rows.map((midi) => midiLabel(midi)) : strings.map((string) => string.label);

  const seekFromClick = (event: MouseEvent<HTMLDivElement>) => {
    const canvas = event.currentTarget;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    const time = Math.min(spanSec, Math.max(0, x / pxPerSec));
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
    <div className={`tab-block${isVoice && !staff ? " voice" : ""}${staff ? " score" : ""}`}>
      <div className="tab-now" title={nowTitle}>
        {now ? now.name : staff ? "" : "—"}
      </div>
      <div
        className="tab-staff"
        aria-label={`${tab.stem} ${staff ? `${staffModel.clef} staff` : isVoice ? "sung pitch" : `${tab.instrument ?? ""} tab`}`}
      >
        {staff ? (
          <StaffGutter model={staffModel} />
        ) : (
          <div className="tab-names">
            <span className="tab-ruler-spacer" />
            {lineLabels.map((label, index) => (
              <span key={`${label}-${index}`}>{label}</span>
            ))}
          </div>
        )}
        <div
          className="tab-scroll"
          ref={scrollerRef}
          onScroll={() => {
            if (autoScroll.current) return;
            const el = scrollerRef.current;
            if (!el) return;
            if (!isUserTabScroll(el.scrollLeft, playheadXRef.current, el.clientWidth)) return;
            setFollow(false);
          }}
        >
          {staff ? (
            <StemStaff
              model={staffModel}
              widthPx={widthPx}
              pxPerSec={pxPerSec}
              durationSec={spanSec}
              playheadX={playheadX}
              ticks={ticks}
              nowStartSec={now?.startSec ?? null}
              fmt={fmt}
              onSeekClick={seekFromClick}
            />
          ) : (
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
          )}
        </div>
      </div>
      <div className="tab-tools">
        <button type="button" className={follow ? "chip on" : "chip"} onClick={() => setFollow(true)}>
          Follow
        </button>
        <span className="tab-zoom" role="group" aria-label={`${tab.stem} tab zoom`}>
          <span className="tab-tool-kicker">Zoom</span>
          <button
            type="button"
            className="chip"
            disabled={pxPerSec <= PX_MIN}
            title="Zoom tab out"
            onClick={() => setPxPerSec((px) => Math.max(PX_MIN, px - PX_STEP))}
          >
            −
          </button>
          <button
            type="button"
            className="chip"
            disabled={pxPerSec >= PX_MAX}
            title="Zoom tab in"
            onClick={() => setPxPerSec((px) => Math.min(PX_MAX, px + PX_STEP))}
          >
            +
          </button>
          <span className="tab-zoom-readout">{pxPerSec}px/s</span>
        </span>
        <span className="tab-notation" role="group" aria-label={`${tab.stem} note format`}>
          <button
            type="button"
            className={notation === "labels" ? "chip on" : "chip"}
            onClick={() => onNotation("labels")}
          >
            Note labels
          </button>
          <button
            type="button"
            className={notation === "staff" ? "chip on" : "chip"}
            onClick={() => onNotation("staff")}
          >
            Staff
          </button>
        </span>
        {staff ? (
          <span className="tab-flag-legend" aria-hidden>
            <span className="flag-swatch eighth" />
            8th
            <span className="flag-swatch sixteenth" />
            16th
            <span className="flag-swatch thirty" />
            32nd
          </span>
        ) : null}
        <span className="hint">
          {staff
            ? `${staffModel.clef === "bass" ? "Bass clef · written 8va · " : "Treble clef · "}durations from tempo · Ctrl+wheel zooms · `
            : isVoice
              ? "Sung pitches · Ctrl+wheel zooms · "
              : "Ctrl+wheel zooms · "}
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
