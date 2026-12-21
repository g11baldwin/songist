import { tempoHalfWidth, tempoRangeLabel } from "./tempoRange.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

const tight = tempoHalfWidth({ bpm: 83, confidence: 0.92, tempoStd: 1.2 });
assert(tight <= 2.5, `high confidence stays tight, got ${tight}`);
assert(tight >= 0.5, "half-width has a floor");

const loose = tempoHalfWidth({ bpm: 83, confidence: 0.35, tempoStd: 2 });
assert(loose > tight, "low confidence widens the interval");

const wander = tempoHalfWidth({ bpm: 120, confidence: 0.9, tempoStd: 14 });
assert(wander >= 6, "tempoStd widens an unstable estimate");

assertEqual(tempoRangeLabel(83, 2), "81–85", "integer bounds");
assertEqual(tempoRangeLabel(90, 1.5), "88.5–91.5", "half-BPM bounds");
assertEqual(tempoRangeLabel(0, 2), "", "no range without a BPM");

console.log("tempoRange.test.ts ok");
