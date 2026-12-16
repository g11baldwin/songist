import { mergeAdjacent } from "./chordDetail.ts";
import type { AnalysisJob, ChordQuality, ChordSegment } from "./types";

export type ParsedChord = {
  label: string;
  root: string | null;
  quality: ChordQuality;
};

export type MergeDirection = "prev" | "next";

export const QUALITY_CHIPS: { quality: ChordQuality; suffix: string; hint: string }[] = [
  { quality: "maj", suffix: "", hint: "maj" },
  { quality: "min", suffix: "m", hint: "m" },
  { quality: "7", suffix: "7", hint: "7" },
  { quality: "min7", suffix: "m7", hint: "m7" },
  { quality: "maj7", suffix: "maj7", hint: "maj7" },
  { quality: "dim", suffix: "dim", hint: "dim" },
];

const PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const TO_SHARP: Record<string, string> = {
  Cb: "B",
  "B#": "C",
  Fb: "E",
  "E#": "F",
  Db: "C#",
  Eb: "D#",
  Gb: "F#",
  Ab: "G#",
  Bb: "A#",
};

function withLabel(seg: ChordSegment, parsed: ParsedChord): ChordSegment {
  return {
    ...seg,
    label: parsed.label,
    root: parsed.root,
    quality: parsed.quality,
    confidence: 1,
  };
}

export function formatChordLabel(rootSpelling: string, quality: ChordQuality): string {
  if (quality === "none") return "N.C.";
  if (quality === "maj") return rootSpelling;
  if (quality === "min") return `${rootSpelling}m`;
  if (quality === "7") return `${rootSpelling}7`;
  if (quality === "min7") return `${rootSpelling}m7`;
  if (quality === "maj7") return `${rootSpelling}maj7`;
  if (quality === "dim") return `${rootSpelling}dim`;
  return rootSpelling;
}

export function colorRoot(spelling: string): string | null {
  const sharp = TO_SHARP[spelling] ?? spelling;
  return PITCH_CLASSES.includes(sharp) ? sharp : null;
}

function parseQualityToken(raw: string): ChordQuality | null {
  const s = raw.trim();
  if (!s || /^maj$/i.test(s) || s === "M") return "maj";
  if (/^(maj7|ma7|Δ7?)$/i.test(s) || s === "M7") return "maj7";
  if (/^(m7|min7|mi7|-7)$/i.test(s)) return "min7";
  if (/^(7|dom7)$/i.test(s)) return "7";
  if (/^(dim|o|°)$/i.test(s)) return "dim";
  if (/^(m|min|minor|-)$/i.test(s)) return "min";
  return null;
}

export function parseChordLabel(raw: string): ParsedChord | null {
  const trimmed = raw.trim().replace(/\s+/g, "");
  if (!trimmed) return null;
  const folded = trimmed.toUpperCase().replace(/NC\.?$/i, "NC");
  if (folded === "N.C." || folded === "N.C" || folded === "NC" || folded === "NONE" || trimmed === "-") {
    return { label: "N.C.", root: null, quality: "none" };
  }
  const match = trimmed.match(/^([A-Ga-g])([#bB])?(.*)$/);
  if (!match) return null;
  const letter = match[1].toUpperCase();
  const acc = match[2] === "#" ? "#" : match[2] ? "b" : "";
  const spelling = `${letter}${acc}`;
  const quality = parseQualityToken(match[3] ?? "");
  if (!quality) return null;
  const root = colorRoot(spelling);
  if (!root && quality !== "none") return null;
  return { label: formatChordLabel(spelling, quality), root, quality };
}

export function rootSpellingFromLabel(label: string): string | null {
  const parsed = parseChordLabel(label);
  if (!parsed || parsed.quality === "none") return null;
  const formatted = parsed.label;
  if (parsed.quality === "maj7") return formatted.slice(0, -4);
  if (parsed.quality === "min7") return formatted.slice(0, -2);
  if (parsed.quality === "dim") return formatted.slice(0, -3);
  if (parsed.quality === "min" || parsed.quality === "7") return formatted.slice(0, -1);
  return formatted;
}

export function labelWithQuality(rootSpelling: string | null, quality: ChordQuality): ParsedChord | null {
  if (quality === "none") return { label: "N.C.", root: null, quality: "none" };
  if (!rootSpelling) return null;
  const parsed = parseChordLabel(formatChordLabel(rootSpelling, "maj"));
  if (!parsed?.root) return null;
  return { label: formatChordLabel(rootSpelling, quality), root: parsed.root, quality };
}

export function relabelRange(
  segments: ChordSegment[],
  startSec: number,
  endSec: number,
  parsed: ParsedChord,
): ChordSegment[] {
  const next = segments.map((seg) => {
    if (seg.endSec <= startSec || seg.startSec >= endSec) return { ...seg };
    return withLabel(seg, parsed);
  });
  return mergeAdjacent(next);
}

export function canMerge(displayed: ChordSegment[], index: number, direction: MergeDirection): boolean {
  if (index < 0 || index >= displayed.length) return false;
  return direction === "prev" ? index > 0 : index < displayed.length - 1;
}

export function neighborForMerge(
  displayed: ChordSegment[],
  index: number,
  direction: MergeDirection,
): ChordSegment | null {
  if (!canMerge(displayed, index, direction)) return null;
  return direction === "prev" ? displayed[index - 1] : displayed[index + 1];
}

export function mergeAdjacentBubbles(
  raw: ChordSegment[],
  displayed: ChordSegment[],
  index: number,
  direction: MergeDirection,
  parsed: ParsedChord,
): ChordSegment[] {
  const selected = displayed[index];
  const neighbor = neighborForMerge(displayed, index, direction);
  if (!selected || !neighbor) return raw.map((seg) => ({ ...seg }));
  const start = Math.min(selected.startSec, neighbor.startSec);
  const end = Math.max(selected.endSec, neighbor.endSec);
  return relabelRange(raw, start, end, parsed);
}

export function splitAtSec(seg: Pick<ChordSegment, "startSec" | "endSec">, currentTime: number): number {
  const pad = Math.min(0.05, Math.max(0, (seg.endSec - seg.startSec) / 4));
  if (currentTime > seg.startSec + pad && currentTime < seg.endSec - pad) return currentTime;
  return (seg.startSec + seg.endSec) / 2;
}

export function splitRange(
  segments: ChordSegment[],
  startSec: number,
  endSec: number,
  atSec: number,
  left: ParsedChord,
  right: ParsedChord,
): ChordSegment[] {
  const span = endSec - startSec;
  if (!(span > 1e-3)) return segments.map((seg) => ({ ...seg }));
  const at = Math.min(endSec - Math.min(0.02, span / 4), Math.max(startSec + Math.min(0.02, span / 4), atSec));
  const cut: ChordSegment[] = [];
  for (const seg of segments) {
    if (seg.endSec <= startSec || seg.startSec >= endSec) {
      cut.push({ ...seg });
      continue;
    }
    if (seg.startSec < at && seg.endSec > at) {
      cut.push({ ...seg, endSec: at });
      cut.push({ ...seg, startSec: at });
    } else {
      cut.push({ ...seg });
    }
  }
  const labeled = cut.map((seg) => {
    if (seg.endSec <= startSec || seg.startSec >= endSec) return seg;
    if (seg.endSec <= at + 1e-9) return withLabel(seg, left);
    return withLabel(seg, right);
  });
  return mergeAdjacent(labeled);
}

export function mergeChordSnapshot(job: AnalysisJob, snap: AnalysisJob | null): AnalysisJob {
  if (!snap || snap.id !== job.id) return job;
  const segs = snap.analyses?.chords?.payload?.segments;
  const payload = job.analyses.chords?.payload;
  if (!Array.isArray(segs) || !payload) return job;
  return {
    ...job,
    analyses: {
      ...job.analyses,
      chords: {
        ...job.analyses.chords,
        payload: { ...payload, segments: segs },
      },
    },
  };
}

export function sameChordSegments(a: ChordSegment[] | undefined, b: ChordSegment[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((seg, i) => {
    const other = b[i];
    return (
      seg.startSec === other.startSec &&
      seg.endSec === other.endSec &&
      seg.label === other.label &&
      seg.root === other.root &&
      seg.quality === other.quality
    );
  });
}
