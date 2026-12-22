import type { ChordSegment } from "./types";

/** Open-position guitar shapes, strings high e → low E. -1 mute, 0 open. */

export type ChordShape = {
  label: string;
  frets: number[];
};

export type ChordVoicing = {
  startSec: number;
  frets: number[];
};

const SHAPES: Record<string, number[]> = {
  C: [0, 1, 0, 2, 3, -1],
  G: [3, 0, 0, 0, 2, 3],
  Am: [0, 1, 2, 2, 0, -1],
  A: [0, 2, 2, 2, 0, -1],
  D: [2, 3, 2, 0, -1, -1],
  Dm: [1, 3, 2, 0, -1, -1],
  E: [0, 0, 1, 2, 2, 0],
  Em: [0, 0, 0, 2, 2, 0],
  F: [1, 1, 2, 3, 3, 1],
  Bm: [2, 3, 4, 4, 2, -1],
};

function triadKey(key: string): string | null {
  if (SHAPES[key]) return key;
  if (key.endsWith("maj") && SHAPES[key.slice(0, -3)]) return key.slice(0, -3);
  if (key.endsWith("maj7") && SHAPES[key.slice(0, -4)]) return key.slice(0, -4);
  if (key.endsWith("min7") && SHAPES[`${key.slice(0, -4)}m`]) return `${key.slice(0, -4)}m`;
  if (key.endsWith("m7") && SHAPES[key.slice(0, -1)]) return key.slice(0, -1);
  if (key.endsWith("7") && SHAPES[key.slice(0, -1)]) return key.slice(0, -1);
  return null;
}

export function chordShape(label: string): ChordShape | null {
  const key = (label || "").replace(/\s+/g, "");
  const triad = triadKey(key);
  if (!triad) return null;
  return { label: triad, frets: SHAPES[triad] };
}

/** Open-position shapes at each chord change — voicings, not a strum pattern. */
export function chordVoicingsInWindow(
  segments: ChordSegment[] | undefined,
  startSec: number,
  endSec: number,
): ChordVoicing[] {
  if (!segments?.length) return [];
  const out: ChordVoicing[] = [];
  for (const seg of segments) {
    if (seg.quality === "none" || seg.startSec >= endSec || seg.endSec <= startSec) continue;
    const shape = chordShape(seg.label);
    if (!shape) continue;
    out.push({ startSec: Math.max(seg.startSec, startSec), frets: shape.frets });
  }
  return out;
}

export function uniqueChordLabels(labels: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of labels) {
    const label = raw.trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out;
}
