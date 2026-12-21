import type { ChordSegment, LyricLine, TabNote } from "./types";

export type SheetWindow = {
  startSec: number;
  endSec: number;
};

export function systemWindows(durationSec: number, bpm?: number | null, bars = 4): SheetWindow[] {
  const span = durationSec > 0 ? durationSec : 0;
  if (!(span > 0)) return [];
  const barSec = bpm && bpm > 0 ? (60 / bpm) * 4 : 8;
  const win = Math.max(4, barSec * Math.max(1, bars));
  const out: SheetWindow[] = [];
  for (let t = 0; t < span; t += win) {
    out.push({ startSec: t, endSec: Math.min(span, t + win) });
  }
  return out;
}

export function notesInWindow(notes: TabNote[] | undefined, startSec: number, endSec: number): TabNote[] {
  if (!notes?.length) return [];
  return notes.filter((note) => note.startSec < endSec && note.endSec > startSec);
}

export function lyricsInWindow(lines: LyricLine[] | undefined, startSec: number, endSec: number): LyricLine[] {
  if (!lines?.length) return [];
  return lines.filter((line) => line.startSec < endSec && (line.endSec || line.startSec) > startSec);
}

export function chordsInWindow(segments: ChordSegment[] | undefined, startSec: number, endSec: number): ChordSegment[] {
  if (!segments?.length) return [];
  return segments.filter(
    (seg) => seg.quality !== "none" && seg.startSec < endSec && seg.endSec > startSec,
  );
}

export function shiftNotes(notes: TabNote[], originSec: number): TabNote[] {
  return notes.map((note) => ({
    ...note,
    startSec: Math.max(0, note.startSec - originSec),
    endSec: Math.max(0.04, note.endSec - originSec),
  }));
}

export function melodySummary(notes: TabNote[] | undefined): {
  noteCount: number;
  midiLow: number;
  midiHigh: number;
} | null {
  if (!notes?.length) return null;
  let lo = notes[0].midi;
  let hi = notes[0].midi;
  for (const note of notes) {
    if (note.midi < lo) lo = note.midi;
    if (note.midi > hi) hi = note.midi;
  }
  return { noteCount: notes.length, midiLow: lo, midiHigh: hi };
}
