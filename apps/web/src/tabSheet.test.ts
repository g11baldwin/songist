import { melodySummary, systemWindows } from "./tabSheet.ts";

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

const wins = systemWindows(32, 120, 4);
assert(wins.length >= 2, "120 BPM 4-bar windows cover 32s");
assertEqual(wins[0].startSec, 0, "first window starts at 0");
assert(wins[0].endSec === 8, `4 bars at 120 is 8s, got ${wins[0].endSec}`);

const summary = melodySummary([
  { startSec: 0, endSec: 0.4, midi: 60, name: "C4" },
  { startSec: 0.4, endSec: 0.8, midi: 67, name: "G4" },
]);
assertEqual(summary?.noteCount, 2, "two notes");
assertEqual(summary?.midiLow, 60, "low C");
assertEqual(summary?.midiHigh, 67, "high G");
assert(melodySummary([]) == null, "empty melody");

console.log("tabSheet.test.ts ok");
