/** Lead-sheet layout helpers. Named apart from TabSheet.tsx so macOS can import both. */
import type { ChordSegment, LyricLine, LyricWord, TabNote } from "./types";

export type SheetWindow = {
  startSec: number;
  endSec: number;
};

const GUITAR_OPENS = [64, 59, 55, 50, 45, 40];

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

/** Snap a pickup downbeat to 0 so a short mix is not split into an extra system. */
export function alignedBarTimes(bars: number[], durationSec: number): number[] {
  const span = durationSec > 0 ? durationSec : 0;
  const marks = bars.filter((t) => t >= -1e-6 && t <= span + 1e-6);
  if (!marks.length) return span > 0 ? [0, span] : [0];
  if (marks[0] > 0.08 && marks[0] < 0.85) marks[0] = 0;
  else if (marks[0] > 0.08) marks.unshift(0);
  const last = marks[marks.length - 1];
  if (span - last > 0.4) marks.push(span);
  return marks;
}

/** Four-bar systems snapped to downbeats so bar lines line up on staff and TAB. */
export function systemWindowsFromBars(
  bars: number[],
  durationSec: number,
  per = 4,
): SheetWindow[] {
  const span = durationSec > 0 ? durationSec : 0;
  if (!(span > 0)) return [];
  const marks = alignedBarTimes(bars, span).filter((t) => t < span - 0.05);
  if (!marks.length || marks[0] > 0.08) marks.unshift(0);
  const out: SheetWindow[] = [];
  for (let i = 0; i < marks.length; i += per) {
    const start = Math.max(0, marks[i]);
    const end = i + per < marks.length ? marks[i + per] : span;
    if (end - start > 0.25) out.push({ startSec: start, endSec: Math.min(end, span) });
  }
  return out.length ? out : systemWindows(span, null, per);
}

export function barsInWindow(bars: number[], startSec: number, endSec: number): number[] {
  return bars.filter((t) => t >= startSec - 1e-6 && t <= endSec + 1e-6).map((t) => t - startSec);
}

export function firstMeasureNumber(bars: number[], startSec: number): number {
  let i = 0;
  while (i + 1 < bars.length && bars[i + 1] <= startSec + 1e-6) i += 1;
  return i + 1;
}

/** Guitar string 0 = high e. Prefer the lowest fret that still fits. */
export function placeOnNeck(midi: number, maxFret = 14): { string: number; fret: number } {
  let bestI = 5;
  let bestFret = midi - GUITAR_OPENS[5];
  for (let i = 0; i < GUITAR_OPENS.length; i += 1) {
    const fret = Math.round(midi) - GUITAR_OPENS[i];
    if (fret >= 0 && fret <= maxFret) {
      if (bestFret < 0 || fret < bestFret || (fret === bestFret && i > bestI)) {
        bestI = i;
        bestFret = fret;
      }
    }
  }
  return { string: bestI, fret: Math.max(0, bestFret) };
}

export function asTabNotes(notes: TabNote[]): TabNote[] {
  return notes.map((note) => {
    if (note.string != null && note.fret != null && note.string >= 0) return note;
    const placed = placeOnNeck(note.midi);
    return { ...note, string: placed.string, fret: placed.fret };
  });
}

export function notesInWindow(notes: TabNote[] | undefined, startSec: number, endSec: number): TabNote[] {
  if (!notes?.length) return [];
  return notes.filter((note) => note.startSec < endSec && note.endSec > startSec);
}

export function lyricsInWindow(lines: LyricLine[] | undefined, startSec: number, endSec: number): LyricLine[] {
  if (!lines?.length) return [];
  return lines.filter((line) => line.startSec < endSec && (line.endSec || line.startSec) > startSec);
}

/** Word times when Whisper has them; otherwise space tokens across the line. */
export function lyricTokens(lines: LyricLine[] | undefined): LyricWord[] {
  if (!lines?.length) return [];
  const out: LyricWord[] = [];
  for (const line of lines) {
    const timed = (line.words ?? []).filter((word) => word.text.trim());
    if (timed.length) {
      out.push(...timed.map((word) => ({ ...word, text: word.text.trim() })));
      continue;
    }
    const tokens = line.text.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const span = Math.max(0.08, (line.endSec || line.startSec) - line.startSec);
    tokens.forEach((text, i) => {
      const start = line.startSec + (i / tokens.length) * span;
      const end = line.startSec + ((i + 1) / tokens.length) * span;
      out.push({ startSec: start, endSec: end, text });
    });
  }
  return out;
}

export function tokensInWindow(tokens: LyricWord[], startSec: number, endSec: number): LyricWord[] {
  return tokens.filter((tok) => tok.startSec < endSec && tok.endSec > startSec);
}

/** Pull sung pitches onto the nearest lyric word when they already sit close. */
export function snapNotesToLyrics(
  notes: TabNote[],
  tokens: LyricWord[],
  maxShiftSec = 0.22,
): TabNote[] {
  if (!notes.length || !tokens.length) return notes;
  const used = new Set<number>();
  const startAt = new Map<number, number>();
  const syllables = [...tokens].sort((a, b) => a.startSec - b.startSec);
  for (const syl of syllables) {
    let bestI = -1;
    let bestD = maxShiftSec;
    notes.forEach((note, i) => {
      if (used.has(i)) return;
      const d = Math.abs(note.startSec - syl.startSec);
      if (d <= bestD) {
        bestD = d;
        bestI = i;
      }
    });
    if (bestI >= 0) {
      used.add(bestI);
      startAt.set(bestI, syl.startSec);
    }
  }
  return notes.map((note, i) => {
    const start = startAt.get(i);
    if (start == null) return note;
    const dur = Math.max(0.04, note.endSec - note.startSec);
    return { ...note, startSec: start, endSec: start + dur };
  });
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
