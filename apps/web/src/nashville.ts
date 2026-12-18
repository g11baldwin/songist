import type { ChordQuality, ChordSegment } from "./types";

export type ChordNotation = "concert" | "nashville";

export const PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Chromatic map from the tonic: 1, b2, 2, … 7. Qualities append (57, 4m). */
const DEGREE_FROM_SEMITONE = ["1", "b2", "2", "b3", "3", "4", "#4", "5", "b6", "6", "b7", "7"];

export function qualitySuffix(quality: ChordQuality): string {
  if (quality === "maj" || quality === "none") return "";
  if (quality === "min") return "m";
  if (quality === "7") return "7";
  if (quality === "min7") return "m7";
  if (quality === "maj7") return "maj7";
  if (quality === "dim") return "dim";
  return "";
}

export function pitchClassIndex(pc: string | null | undefined): number | null {
  if (!pc) return null;
  const i = PITCH_CLASSES.indexOf(pc);
  return i >= 0 ? i : null;
}

export function keyTonic(
  key: { key?: string | null; scale?: string | null } | null | undefined,
): string | null {
  return pitchClassIndex(key?.key ?? null) == null ? null : (key?.key ?? null);
}

export function nashvilleDegree(root: string | null | undefined, tonic: string): string | null {
  const r = pitchClassIndex(root);
  const t = pitchClassIndex(tonic);
  if (r == null || t == null) return null;
  return DEGREE_FROM_SEMITONE[(r - t + 12) % 12];
}

/** Concert G7 → 17 in C; D7 → 57 in G. N.C. and unknown tonic stay concert. */
export function nashvilleLabel(
  seg: Pick<ChordSegment, "label" | "root" | "quality">,
  tonic: string | null | undefined,
): string {
  if (seg.quality === "none" || !seg.root) return seg.label;
  if (!tonic) return seg.label;
  const degree = nashvilleDegree(seg.root, tonic);
  if (!degree) return seg.label;
  return `${degree}${qualitySuffix(seg.quality)}`;
}

export function displayChordLabel(
  seg: Pick<ChordSegment, "label" | "root" | "quality">,
  notation: ChordNotation,
  tonic: string | null | undefined,
): string {
  if (notation !== "nashville") return seg.label;
  return nashvilleLabel(seg, tonic);
}

export const CHORD_NOTATION_KEY = "songist.chordNotation";

export function parseChordNotation(raw: string | null | undefined): ChordNotation {
  return raw === "nashville" ? "nashville" : "concert";
}

export function readChordNotation(): ChordNotation {
  try {
    return parseChordNotation(window.localStorage.getItem(CHORD_NOTATION_KEY));
  } catch {
    return "concert";
  }
}

export function rememberChordNotation(notation: ChordNotation): void {
  try {
    window.localStorage.setItem(CHORD_NOTATION_KEY, notation);
  } catch {
    /* private mode / blocked storage */
  }
}
