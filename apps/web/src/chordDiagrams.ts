import { parseChordLabel } from "./chordEdit.ts";
import type { ChordQuality, ChordSegment } from "./types";

/** Voicings are stored high e → low E (TAB order). Chord boxes draw the reverse. -1 mute, 0 open. */

export type CageId = "C" | "A" | "G" | "E" | "D";

export type ChordShape = {
  label: string;
  frets: number[];
};

export type ChordVoicing = {
  startSec: number;
  frets: number[];
};

export type CageVariant = {
  id: CageId;
  family: "maj" | "min";
  frets: number[];
  position: number;
  option: string;
};

export type SheetVoicings = Record<string, CageId>;

export const CAGE_IDS: CageId[] = ["C", "A", "G", "E", "D"];

const PITCH: Record<string, number> = {
  C: 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
};

type Template = { openRoot: number; frets: number[] };

/** Home-position CAGED templates, high e → low E. */
const MAJOR: Record<CageId, Template> = {
  C: { openRoot: 0, frets: [0, 1, 0, 2, 3, -1] },
  A: { openRoot: 9, frets: [0, 2, 2, 2, 0, -1] },
  G: { openRoot: 7, frets: [3, 0, 0, 0, 2, 3] },
  E: { openRoot: 4, frets: [0, 0, 1, 2, 2, 0] },
  D: { openRoot: 2, frets: [2, 3, 2, 0, -1, -1] },
};

const MINOR: Record<CageId, Template> = {
  C: { openRoot: 0, frets: [3, 4, 5, 5, 3, -1] },
  A: { openRoot: 9, frets: [0, 1, 2, 2, 0, -1] },
  G: { openRoot: 7, frets: [3, 3, 3, 5, 5, 3] },
  E: { openRoot: 4, frets: [0, 0, 0, 2, 2, 0] },
  D: { openRoot: 2, frets: [1, 3, 2, 0, -1, -1] },
};

function pitchClass(root: string): number | null {
  return PITCH[root] ?? null;
}

function shiftFrets(frets: number[], semitones: number): number[] {
  const n = ((semitones % 12) + 12) % 12;
  return frets.map((fret) => (fret < 0 ? -1 : fret + n));
}

function positionOf(frets: number[]): number {
  const played = frets.filter((fret) => fret > 0);
  return played.length ? Math.min(...played) : 0;
}

const DIAGRAM_LEFT = 10;
const DIAGRAM_STRING_GAP = 6.4;

/** Chord-chart slot: low E on the left, high e on the right. `highEIndex` is 0 = high e. */
export function diagramStringX(highEIndex: number, count = 6): number {
  return DIAGRAM_LEFT + (count - 1 - highEIndex) * DIAGRAM_STRING_GAP;
}

export function qualityFamily(quality: ChordQuality | string | undefined): "maj" | "min" | null {
  if (quality === "min" || quality === "min7") return "min";
  if (quality === "maj" || quality === "7" || quality === "maj7") return "maj";
  return null;
}

export function voicingKey(seg: { label: string; quality?: ChordQuality | string | null }): string | null {
  const parsed = parseChordLabel(seg.label);
  if (!parsed?.root) return null;
  const family = qualityFamily(parsed.quality);
  if (!family) return null;
  return `${parsed.root}|${family}`;
}

export function parseVoicingKey(key: string): { root: string; family: "maj" | "min" } | null {
  const [root, family] = key.split("|");
  if (!root || (family !== "maj" && family !== "min")) return null;
  return { root, family };
}

export function cageFrets(root: string, family: "maj" | "min", cage: CageId): number[] {
  const pc = pitchClass(root);
  const template = (family === "min" ? MINOR : MAJOR)[cage];
  if (pc == null || !template) return [-1, -1, -1, -1, -1, -1];
  return shiftFrets(template.frets, pc - template.openRoot);
}

export function cageVariants(root: string, family: "maj" | "min"): CageVariant[] {
  return CAGE_IDS.map((id) => {
    const frets = cageFrets(root, family, id);
    const position = positionOf(frets);
    const open = frets.includes(0);
    return {
      id,
      family,
      frets,
      position,
      option: open ? `${id}-shape · open` : `${id}-shape · ${position} fr`,
    };
  });
}

/** Prefer an open/low shape so C/G/A/D/E stay in first position by default. */
export function defaultCageId(root: string, family: "maj" | "min"): CageId {
  const variants = cageVariants(root, family);
  const open = variants.find((row) => row.frets.includes(0));
  if (open) return open.id;
  return [...variants].sort((a, b) => a.position - b.position)[0]?.id ?? "E";
}

export function resolveCageId(root: string, family: "maj" | "min", preferred?: CageId | null): CageId {
  if (preferred && CAGE_IDS.includes(preferred)) return preferred;
  return defaultCageId(root, family);
}

export function chordShape(label: string, cage?: CageId | null): ChordShape | null {
  const parsed = parseChordLabel(label);
  if (!parsed?.root) return null;
  const family = qualityFamily(parsed.quality);
  if (!family) return null;
  const id = resolveCageId(parsed.root, family, cage);
  return { label: parsed.root + (family === "min" ? "m" : ""), frets: cageFrets(parsed.root, family, id) };
}

export function uniqueSongChords(segments: ChordSegment[] | undefined): { key: string; sample: ChordSegment }[] {
  if (!segments?.length) return [];
  const seen = new Set<string>();
  const out: { key: string; sample: ChordSegment }[] = [];
  for (const seg of segments) {
    const key = voicingKey(seg);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, sample: seg });
  }
  return out;
}

/** CAGED voicings at each chord change. */
export function chordVoicingsInWindow(
  segments: ChordSegment[] | undefined,
  startSec: number,
  endSec: number,
  voicings: SheetVoicings = {},
): ChordVoicing[] {
  if (!segments?.length) return [];
  const out: ChordVoicing[] = [];
  for (const seg of segments) {
    if (seg.quality === "none" || seg.startSec >= endSec || seg.endSec <= startSec) continue;
    const parsed = parseChordLabel(seg.label);
    const family = qualityFamily(parsed?.quality);
    if (!parsed?.root || !family) continue;
    const cage = resolveCageId(parsed.root, family, voicings[`${parsed.root}|${family}`]);
    out.push({
      startSec: Math.max(seg.startSec, startSec),
      frets: cageFrets(parsed.root, family, cage),
    });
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

export function parseCageId(raw: unknown): CageId | null {
  return typeof raw === "string" && CAGE_IDS.includes(raw as CageId) ? (raw as CageId) : null;
}

export function normalizeSheetVoicings(raw: unknown): SheetVoicings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: SheetVoicings = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!parseVoicingKey(key)) continue;
    const cage = parseCageId(value);
    if (!cage) continue;
    out[key] = cage;
  }
  return out;
}
