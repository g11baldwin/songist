import type { AnalysisJob, ChordSegment } from "./types.ts";
import {
  canMerge,
  formatChordLabel,
  mergeAdjacentBubbles,
  mergeChordSnapshot,
  parseChordLabel,
  relabelRange,
  rootSpellingFromLabel,
  sameChordSegments,
  splitAtSec,
  splitRange,
} from "./chordEdit.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

function seg(
  startSec: number,
  endSec: number,
  label: string,
  root: string | null,
  quality: ChordSegment["quality"],
): ChordSegment {
  return { startSec, endSec, label, root, quality, confidence: 0.6 };
}

const g = seg(0, 2, "G", "G", "maj");
const c = seg(2, 4, "C", "C", "maj");
const d = seg(4, 6, "D", "D", "maj");
const raw = [g, c, d];

assertEqual(parseChordLabel("G")?.label ?? null, "G", "G triad");
assertEqual(parseChordLabel("Gm")?.quality ?? null, "min", "Gm");
assertEqual(parseChordLabel("G7")?.label ?? null, "G7", "G7");
assertEqual(parseChordLabel("Gm7")?.label ?? null, "Gm7", "Gm7");
assertEqual(parseChordLabel("Gmaj7")?.label ?? null, "Gmaj7", "Gmaj7");
assertEqual(parseChordLabel("Bb7")?.label ?? null, "Bb7", "Bb7 spelling");
assertEqual(parseChordLabel("Bb7")?.root ?? null, "A#", "Bb7 color root");
assertEqual(parseChordLabel("N.C.")?.quality ?? null, "none", "N.C.");
assertEqual(parseChordLabel("nc")?.label ?? null, "N.C.", "nc");
assertEqual(parseChordLabel("Gadd9"), null, "unknown quality");
assertEqual(formatChordLabel("G", "min7"), "Gm7", "format min7");
assertEqual(rootSpellingFromLabel("Gmaj7"), "G", "spelling Gmaj7");
assertEqual(rootSpellingFromLabel("Bb7"), "Bb", "spelling Bb7");

const relabeled = relabelRange(raw, 2, 4, parseChordLabel("G7")!);
assertEqual(relabeled[1]?.label ?? "", "G7", "relabel middle to G7");
assertEqual(relabeled[1]?.quality ?? "", "7", "relabel quality");
assertEqual(relabeled.length, 3, "relabel keeps three spans");

const merged = mergeAdjacentBubbles(raw, raw, 1, "prev", parseChordLabel("G")!);
assertEqual(merged.length, 2, "merge G+C into one");
assertEqual(merged[0]?.label ?? "", "G", "merged label G");
assertEqual(merged[0]?.endSec ?? 0, 4, "merged through 4s");
assertEqual(canMerge(raw, 0, "prev"), false, "no previous");
assertEqual(canMerge(raw, 0, "next"), true, "has next");

const split = splitRange(raw, 0, 2, 1, parseChordLabel("G")!, parseChordLabel("G7")!);
assertEqual(split.length, 4, "split first bubble");
assertEqual(split[0]?.label ?? "", "G", "left G");
assertEqual(split[0]?.endSec ?? 0, 1, "left ends at cut");
assertEqual(split[1]?.label ?? "", "G7", "right G7");
assertEqual(split[1]?.startSec ?? 0, 1, "right starts at cut");

assertEqual(splitAtSec(g, 1), 1, "playhead inside");
assertEqual(splitAtSec(g, 0), 1, "playhead at start uses midpoint");
assertEqual(splitAtSec(g, 8), 1, "playhead outside uses midpoint");

const displayedLess = [seg(0, 6, "G", "G", "maj")];
const absorbed = mergeAdjacentBubbles(
  [g, seg(2, 2.2, "Am", "A", "min"), d],
  displayedLess,
  0,
  "next",
  parseChordLabel("G7")!,
);
assertEqual(canMerge(displayedLess, 0, "next"), false, "one displayed bubble");
assert(
  relabelRange([g, seg(2, 2.2, "Am", "A", "min"), d], 0, 6, parseChordLabel("G7")!).every((s) => s.label === "G7"),
  "less-detail span relabels absorbed grace chords too",
);
assertEqual(absorbed.length, 3, "merge next with no neighbor is a no-op copy");

const job = {
  id: "job_a",
  analyses: {
    chords: {
      status: "complete",
      confidence: 1,
      engine: null,
      payload: { disclaimer: "", beatSynchronous: true, segments: raw },
    },
  },
} as AnalysisJob;
const snap = {
  ...job,
  analyses: {
    ...job.analyses,
    chords: {
      ...job.analyses.chords,
      payload: {
        ...job.analyses.chords.payload!,
        segments: relabelRange(raw, 0, 2, parseChordLabel("G7")!),
      },
    },
  },
} as AnalysisJob;
assertEqual(mergeChordSnapshot(job, snap).analyses.chords?.payload?.segments[0]?.label ?? "", "G7", "snapshot overlay");
assertEqual(sameChordSegments(raw, raw), true, "same segs");
assertEqual(sameChordSegments(raw, snap.analyses.chords?.payload?.segments), false, "edited segs differ");

console.log("chordEdit.test.ts ok");
