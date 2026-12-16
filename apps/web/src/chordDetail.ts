import type { ChordSegment } from "./types";

export type ChordDetail = "less" | "more";

function durationSec(seg: ChordSegment): number {
  return Math.max(0, seg.endSec - seg.startSec);
}

export function mergeAdjacent(segments: ChordSegment[]): ChordSegment[] {
  const out: ChordSegment[] = [];
  for (const seg of segments) {
    const last = out[out.length - 1];
    if (last && last.label === seg.label) {
      const d0 = durationSec(last);
      const d1 = durationSec(seg);
      last.endSec = seg.endSec;
      last.confidence = (last.confidence * d0 + seg.confidence * d1) / Math.max(d0 + d1, 1e-6);
    } else {
      out.push({ ...seg });
    }
  }
  return out;
}

/** Less detail hides blips shorter than ~1.5 beats (passing / grace chords). */
export function minChordDurationSec(detail: ChordDetail, bpm: number | null | undefined): number {
  if (detail === "more") return 0;
  const beat = bpm && bpm > 20 && bpm < 300 ? 60 / bpm : 0.7;
  return beat * 1.5;
}

export function simplifyChords(segments: ChordSegment[], minSec: number): ChordSegment[] {
  if (segments.length <= 1 || minSec <= 0) return segments;
  let segs = mergeAdjacent(segments.map((seg) => ({ ...seg })));
  for (let guard = 0; guard < 400; guard += 1) {
    const i = segs.findIndex((seg) => durationSec(seg) + 1e-9 < minSec);
    if (i < 0 || segs.length === 1) break;
    if (i === 0) {
      segs[1] = { ...segs[1], startSec: segs[0].startSec };
      segs.splice(0, 1);
    } else if (i === segs.length - 1) {
      segs[i - 1] = { ...segs[i - 1], endSec: segs[i].endSec };
      segs.splice(i, 1);
    } else if (segs[i - 1].label === segs[i + 1].label || durationSec(segs[i - 1]) >= durationSec(segs[i + 1])) {
      segs[i - 1] = { ...segs[i - 1], endSec: segs[i].endSec };
      segs.splice(i, 1);
    } else {
      segs[i + 1] = { ...segs[i + 1], startSec: segs[i].startSec };
      segs.splice(i, 1);
    }
    segs = mergeAdjacent(segs);
  }
  return segs;
}
