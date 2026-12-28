import type { KeyPayload, StemName, TabNote } from "./types";

export const STEM_NOTATION_KEY = "songist.stemNotation";

export type StemNotationMode = "labels" | "staff";
export type Clef = "treble" | "bass";
export type Accidental = "sharp" | "flat" | "natural";
export type DurationName =
  | "whole"
  | "dottedHalf"
  | "half"
  | "dottedQuarter"
  | "quarter"
  | "dottedEighth"
  | "eighth"
  | "dottedSixteenth"
  | "sixteenth"
  | "thirtySecond";

export type StaffGlyph = {
  kind: "note" | "rest";
  startSec: number;
  endSec: number;
  duration: DurationName;
  dotted: boolean;
  midi?: number;
  name?: string;
  accidental: Accidental | null;
  /** Diatonic steps from C0 (C0=0, D0=1, …). Written pitch for bass. */
  staffStep: number;
  tiedToNext: boolean;
};

export type StaffModel = {
  clef: Clef;
  glyphs: StaffGlyph[];
  barTimesSec: number[];
  keyFifths: number;
};

const DURATION_UNITS: { name: DurationName; units: number; dotted: boolean }[] = [
  { name: "whole", units: 32, dotted: false },
  { name: "dottedHalf", units: 24, dotted: true },
  { name: "half", units: 16, dotted: false },
  { name: "dottedQuarter", units: 12, dotted: true },
  { name: "quarter", units: 8, dotted: false },
  { name: "dottedEighth", units: 6, dotted: true },
  { name: "eighth", units: 4, dotted: false },
  { name: "dottedSixteenth", units: 3, dotted: true },
  { name: "sixteenth", units: 2, dotted: false },
  { name: "thirtySecond", units: 1, dotted: false },
];

const PC_TO_STEP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const SHARP_PC = new Set([1, 3, 6, 8, 10]);
const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];

const MAJOR_FIFTHS: Record<string, number> = {
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  "F#": 6,
  "C#": 7,
  F: -1,
  Bb: -2,
  Eb: -3,
  Ab: -4,
  Db: -5,
  Gb: -6,
  Cb: -7,
};

const MINOR_FIFTHS: Record<string, number> = {
  A: 0,
  E: 1,
  B: 2,
  "F#": 3,
  "C#": 4,
  "G#": 5,
  "D#": 6,
  D: -1,
  G: -2,
  C: -3,
  F: -4,
  Bb: -5,
  Eb: -6,
  Ab: -7,
};

const SHARP_ORDER_PC = [5, 0, 7, 2, 9, 4, 11]; // F C G D A E B
const FLAT_ORDER_PC = [11, 4, 9, 2, 7, 0, 5]; // B E A D G C F

/** Treble bottom line is E4 (step 30). Bass bottom line is G2 (step 18). */
export const TREBLE_BOTTOM_STEP = 30;
export const BASS_BOTTOM_STEP = 18;

export function defaultStemNotation(): StemNotationMode {
  return "labels";
}

export function parseStemNotation(raw: string | null | undefined): StemNotationMode {
  return raw === "staff" ? "staff" : "labels";
}

export function readStemNotation(): StemNotationMode {
  try {
    if (typeof window === "undefined") return defaultStemNotation();
    return parseStemNotation(window.localStorage.getItem(STEM_NOTATION_KEY));
  } catch {
    return defaultStemNotation();
  }
}

export function rememberStemNotation(mode: StemNotationMode): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STEM_NOTATION_KEY, mode);
  } catch {
    /* private mode */
  }
}

export function clefForTab(tab: { instrument: string | null; stem: StemName | string }): Clef {
  return tab.instrument === "bass" || tab.stem === "bass" ? "bass" : "treble";
}

/** Bass guitar is written an octave above sounding pitch. */
export function writtenMidi(midi: number, clef: Clef): number {
  return clef === "bass" ? midi + 12 : midi;
}

export function beatSec(bpm: number | null | undefined): number {
  return bpm && bpm > 20 && bpm < 300 ? 60 / bpm : 0.5;
}

export function bottomStep(clef: Clef): number {
  return clef === "bass" ? BASS_BOTTOM_STEP : TREBLE_BOTTOM_STEP;
}

export function staffHalfLines(step: number, clef: Clef): number {
  return step - bottomStep(clef);
}

/** Even half-line indices that need ledger lines (0 = bottom staff line, 8 = top). */
export function ledgerHalfLines(halfLines: number): number[] {
  const out: number[] = [];
  if (halfLines < 0) {
    const minEven = halfLines % 2 === 0 ? halfLines : halfLines + 1;
    for (let h = -2; h >= minEven; h -= 2) out.push(h);
  } else if (halfLines > 8) {
    const maxEven = halfLines % 2 === 0 ? halfLines : halfLines - 1;
    for (let h = 10; h <= maxEven; h += 2) out.push(h);
  }
  return out;
}

export function diatonicFromMidi(
  midi: number,
  preferFlats = false,
): { step: number; accidental: Accidental | null; letter: string } {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  const octave = Math.floor(Math.round(midi) / 12) - 1;
  if (preferFlats && SHARP_PC.has(pc)) {
    const letterIndex = PC_TO_STEP[pc] + 1;
    return {
      step: octave * 7 + letterIndex,
      accidental: "flat",
      letter: LETTERS[letterIndex],
    };
  }
  const letterIndex = PC_TO_STEP[pc];
  return {
    step: octave * 7 + letterIndex,
    accidental: SHARP_PC.has(pc) ? "sharp" : null,
    letter: LETTERS[letterIndex],
  };
}

function expectedAccidental(letter: string, fifths: number): Accidental | null {
  if (fifths > 0 && ["F", "C", "G", "D", "A", "E", "B"].slice(0, fifths).includes(letter)) return "sharp";
  if (fifths < 0 && ["B", "E", "A", "D", "G", "C", "F"].slice(0, -fifths).includes(letter)) return "flat";
  return null;
}

export function fifthsForKey(key: { key: string; scale: string } | KeyPayload | null | undefined): number {
  if (!key?.key) return 0;
  const tonic = key.key.trim();
  const scale = (key.scale ?? "major").toLowerCase();
  if (scale.startsWith("min")) return MINOR_FIFTHS[tonic] ?? 0;
  return MAJOR_FIFTHS[tonic] ?? 0;
}

/** Pitch classes altered by the key signature (sharps or flats). */
export function keySignaturePitchClasses(fifths: number): { kind: Accidental; pcs: number[] } {
  if (fifths > 0) return { kind: "sharp", pcs: SHARP_ORDER_PC.slice(0, Math.min(7, fifths)) };
  if (fifths < 0) return { kind: "flat", pcs: FLAT_ORDER_PC.slice(0, Math.min(7, -fifths)) };
  return { kind: "sharp", pcs: [] };
}

const TREBLE_SHARP_STEPS = [38, 35, 39, 36, 33, 37, 34]; // F5 C5 G5 D5 A4 E5 B4
const BASS_SHARP_STEPS = [24, 21, 25, 22, 19, 23, 20];
const TREBLE_FLAT_STEPS = [34, 37, 33, 36, 32, 35, 31]; // B4 E5 A4 D5 G4 C5 F4
const BASS_FLAT_STEPS = [20, 23, 19, 22, 18, 21, 17];

export type KeySignatureMark = {
  key: string;
  kind: Accidental;
  pc: number;
  step: number;
  x: number;
};

/** Accidental list for the staff gutter. Keys are unique per child. */
export function keySignatureMarks(fifths: number, clef: Clef, x = 0): KeySignatureMark[] {
  const sig = keySignaturePitchClasses(fifths);
  if (!sig.pcs.length) return [];
  const steps =
    sig.kind === "sharp"
      ? clef === "bass"
        ? BASS_SHARP_STEPS
        : TREBLE_SHARP_STEPS
      : clef === "bass"
        ? BASS_FLAT_STEPS
        : TREBLE_FLAT_STEPS;
  return sig.pcs.map((pc, i) => ({
    key: `ks-${sig.kind}-${pc}-${steps[i]}-${i}`,
    kind: sig.kind,
    pc,
    step: steps[i],
    x: x + i * 8,
  }));
}

export function durationMeta(name: DurationName): {
  units: number;
  dotted: boolean;
  filled: boolean;
  stem: boolean;
  flags: number;
} {
  const row = DURATION_UNITS.find((item) => item.name === name) ?? DURATION_UNITS[4];
  const flags = name === "thirtySecond" ? 3 : name === "sixteenth" || name === "dottedSixteenth" ? 2 : name === "eighth" || name === "dottedEighth" ? 1 : 0;
  const whole = name === "whole";
  const halfish = name === "half" || name === "dottedHalf";
  return {
    units: row.units,
    dotted: row.dotted,
    filled: !whole && !halfish,
    stem: !whole,
    flags,
  };
}

/** Solid 8th / 16th / 32nd flags stay distinct at a glance. */
export function flagTint(name: DurationName): string | null {
  const flags = durationMeta(name).flags;
  if (flags === 1) return "#e0b35c";
  if (flags === 2) return "#5eb0d6";
  if (flags === 3) return "#c084fc";
  return null;
}

/** Keep flags a stable size so zoom spreads notes instead of growing flags into neighbors. */
export function flagScale(pxPerSec: number): number {
  if (!(pxPerSec > 0)) return 1;
  return Math.min(1.15, Math.max(1, pxPerSec / 160));
}

export function unitsFromSec(sec: number, bpm: number | null | undefined): number {
  const unit = beatSec(bpm) / 8;
  if (sec <= 0 || unit <= 0) return 0;
  return Math.max(1, Math.round(sec / unit));
}

export function packDurationUnits(units: number): DurationName[] {
  if (units <= 0) return [];
  const out: DurationName[] = [];
  let left = units;
  while (left >= 32) {
    out.push("whole");
    left -= 32;
  }
  if (left <= 0) return out;
  let best = DURATION_UNITS[DURATION_UNITS.length - 1];
  let bestErr = Math.abs(best.units - left);
  for (const row of DURATION_UNITS) {
    const err = Math.abs(row.units - left);
    if (err < bestErr || (err === bestErr && row.units > best.units)) {
      best = row;
      bestErr = err;
    }
  }
  out.push(best.name);
  return out;
}

function barTimesFromBeats(beats: number[], durationSec: number): number[] {
  const bars: number[] = [];
  for (let i = 0; i < beats.length; i += 4) {
    const t = beats[i];
    if (t >= 0 && t <= durationSec + 1e-6) bars.push(t);
  }
  return bars;
}

function barTimesFromBpm(bpm: number | null | undefined, durationSec: number): number[] {
  const bar = beatSec(bpm) * 4;
  const bars: number[] = [];
  for (let t = 0; t <= durationSec + 1e-6; t += bar) bars.push(t);
  return bars;
}

/** Ruler marks. Guards Infinity/NaN so a missing audio duration cannot hang the tab. */
export function timeTicks(durationSec: number, every: number): number[] {
  if (!Number.isFinite(durationSec) || durationSec < 0 || !Number.isFinite(every) || every <= 0) {
    return [0];
  }
  const cap = Math.min(durationSec, 3600);
  const out: number[] = [];
  for (let t = 0; t <= cap + 1e-6; t += every) {
    out.push(t);
    if (out.length > 4000) break;
  }
  return out.length ? out : [0];
}

export function finiteDurationSec(durationSec: number): number {
  return Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
}

export function barTimesSec(
  beatTimes: number[] | null | undefined,
  bpm: number | null | undefined,
  durationSec: number,
): number[] {
  if (beatTimes && beatTimes.length >= 2) return barTimesFromBeats(beatTimes, durationSec);
  return barTimesFromBpm(bpm, durationSec);
}

function measureOf(time: number, bars: number[]): number {
  let i = 0;
  while (i + 1 < bars.length && bars[i + 1] <= time + 1e-9) i += 1;
  return i;
}

function accidentalForWritten(
  midi: number,
  fifths: number,
  measureSeen: Map<number, Accidental | null>,
): { accidental: Accidental | null; step: number } {
  const spelled = diatonicFromMidi(midi, fifths < 0);
  const expected = expectedAccidental(spelled.letter, fifths);
  let needed: Accidental | null = spelled.accidental;
  if (expected && spelled.accidental === expected) needed = null;
  else if (expected && spelled.accidental === null) needed = "natural";
  else if (!expected && spelled.accidental) needed = spelled.accidental;

  const prev = measureSeen.get(spelled.step);
  if (prev === undefined) {
    measureSeen.set(spelled.step, needed);
    return { accidental: needed, step: spelled.step };
  }
  if (prev === needed) return { accidental: null, step: spelled.step };
  measureSeen.set(spelled.step, needed);
  return { accidental: needed ?? "natural", step: spelled.step };
}

function restGlyphs(
  startSec: number,
  endSec: number,
  bpm: number | null | undefined,
  maxUnits: number,
  clef: Clef,
): StaffGlyph[] {
  const gap = endSec - startSec;
  if (gap < beatSec(bpm) / 8 - 1e-6) return [];
  const units = unitsFromSec(gap, bpm);
  if (units > maxUnits) return [];
  const names = packDurationUnits(units);
  const unitSec = beatSec(bpm) / 8;
  const out: StaffGlyph[] = [];
  let t = startSec;
  for (const name of names) {
    const meta = durationMeta(name);
    const dur = meta.units * unitSec;
    out.push({
      kind: "rest",
      startSec: t,
      endSec: t + dur,
      duration: name,
      dotted: meta.dotted,
      accidental: null,
      staffStep: bottomStep(clef) + 4,
      tiedToNext: false,
    });
    t += dur;
  }
  return out;
}

export function buildStaffModel(
  notes: TabNote[],
  opts: {
    durationSec: number;
    bpm?: number | null;
    beatTimesSec?: number[] | null;
    key?: { key: string; scale: string } | KeyPayload | null;
    clef: Clef;
  },
): StaffModel {
  const bpm = opts.bpm ?? null;
  const fifths = fifthsForKey(opts.key ?? null);
  const bars = barTimesSec(opts.beatTimesSec, bpm, opts.durationSec);
  const unitSec = beatSec(bpm) / 8;
  const maxRestUnits = 64;
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec);
  const glyphs: StaffGlyph[] = [];
  let cursor = sorted[0]?.startSec ?? 0;
  const lead = restGlyphs(0, cursor, bpm, maxRestUnits, opts.clef);
  glyphs.push(...lead);
  if (lead.length) cursor = lead[lead.length - 1]?.endSec ?? cursor;

  let measure = -1;
  let seen = new Map<number, Accidental | null>();

  for (const note of sorted) {
    if (note.startSec > cursor + 1e-3) {
      glyphs.push(...restGlyphs(cursor, note.startSec, bpm, maxRestUnits, opts.clef));
    }
    const written = writtenMidi(note.midi, opts.clef);
    const names = packDurationUnits(unitsFromSec(Math.max(0, note.endSec - note.startSec), bpm));
    const noteMeasure = measureOf(note.startSec, bars);
    if (noteMeasure !== measure) {
      measure = noteMeasure;
      seen = new Map();
    }
    const spelled = accidentalForWritten(written, fifths, seen);
    let t = note.startSec;
    names.forEach((name, index) => {
      const meta = durationMeta(name);
      const dur = meta.units * unitSec;
      glyphs.push({
        kind: "note",
        startSec: index === 0 ? note.startSec : t,
        endSec: index === names.length - 1 ? note.endSec : t + dur,
        duration: name,
        dotted: meta.dotted,
        midi: written,
        name: note.name,
        accidental: index === 0 ? spelled.accidental : null,
        staffStep: spelled.step,
        tiedToNext: index < names.length - 1,
      });
      t += dur;
    });
    cursor = Math.max(cursor, note.endSec);
  }

  return { clef: opts.clef, glyphs, barTimesSec: bars, keyFifths: fifths };
}
