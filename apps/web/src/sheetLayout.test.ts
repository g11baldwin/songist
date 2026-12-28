import {
  alignedBarTimes,
  asTabNotes,
  firstMeasureNumber,
  lyricTokens,
  melodySummary,
  placeOnNeck,
  snapNotesToLyrics,
  systemWindows,
  systemWindowsFromBars,
} from "./sheetLayout.ts";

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

const eOpen = placeOnNeck(64);
assertEqual(eOpen.string, 0, "high E is string 0");
assertEqual(eOpen.fret, 0, "open high E");
const c4 = placeOnNeck(60);
assert(c4.fret >= 0 && c4.fret <= 5, `C4 sits on a low fret, got string ${c4.string} fret ${c4.fret}`);

const fromBars = systemWindowsFromBars([0, 2, 4, 6, 8, 10, 12, 14, 16], 16, 4);
assertEqual(fromBars.length, 2, "8 bars → 2 systems of 4");
assertEqual(fromBars[0].endSec, 8, "first system ends at bar 5 downbeat");
assertEqual(fromBars[1].startSec, 8, "second system starts at measure 5");

const pickup = alignedBarTimes([0.225, 3.1, 5.3, 8.8], 11.1);
assertEqual(pickup[0], 0, "snap short pickup to 0");
const oneSystem = systemWindowsFromBars(pickup, 11.1, 4);
assertEqual(oneSystem.length, 1, "11s mix stays on one 4-bar system");
assertEqual(firstMeasureNumber([0, 2, 4, 6, 8, 10], 8), 5, "window at 8s is measure 5");

const placed = asTabNotes([{ startSec: 0, endSec: 0.4, midi: 64, name: "E4" }]);
assertEqual(placed[0].string, 0, "open high E TAB string");
assertEqual(placed[0].fret, 0, "open high E TAB fret");

const spaced = lyricTokens([{ startSec: 0, endSec: 2, text: "hello darkness" }]);
assertEqual(spaced.length, 2, "two tokens from a phrase");
assertEqual(spaced[0].text, "hello", "first word");
assert(spaced[1].startSec > spaced[0].startSec, "second word later");

const worded = lyricTokens([
  {
    startSec: 0,
    endSec: 2,
    text: "hello darkness",
    words: [
      { startSec: 0.1, endSec: 0.5, text: "hello" },
      { startSec: 0.6, endSec: 1.1, text: "darkness" },
    ],
  },
]);
assertEqual(worded[0].startSec, 0.1, "uses Whisper word time");

const snapped = snapNotesToLyrics(
  [{ startSec: 0.18, endSec: 0.5, midi: 64, name: "E4" }],
  [{ startSec: 0.1, endSec: 0.5, text: "hello" }],
);
assertEqual(snapped[0].startSec, 0.1, "note snaps onto the sung word");

const far = snapNotesToLyrics(
  [{ startSec: 1.8, endSec: 2.1, midi: 64, name: "E4" }],
  [{ startSec: 0.1, endSec: 0.5, text: "hello" }],
);
assertEqual(far[0].startSec, 1.8, "far notes stay put");

console.log("sheetLayout.test.ts ok");
