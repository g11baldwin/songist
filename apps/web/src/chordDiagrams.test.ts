import { chordShape, chordVoicingsInWindow, uniqueChordLabels } from "./chordDiagrams.ts";

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

assert(chordShape("C")?.frets[0] === 0, "C high e is open");
assert(chordShape("Am") != null, "Am shape");
assert(chordShape("Gmaj")?.frets.length === 6, "Gmaj uses G");
assert(chordShape("G7")?.label === "G", "G7 uses the G triad shape");
assert(chordShape("Am7")?.label === "Am", "Am7 uses Am");
assert(chordShape("C#dim7") == null, "unknown shape is null");
assert(uniqueChordLabels(["C", "G", "C", "Am"]).join() === "C,G,Am", "unique preserves order");
const voicings = chordVoicingsInWindow(
  [
    { startSec: 0, endSec: 2, label: "G", root: "G", quality: "maj", confidence: 1 },
    { startSec: 2, endSec: 4, label: "C", root: "C", quality: "maj", confidence: 1 },
  ],
  0,
  4,
);
assert(voicings.length === 2, "one voicing per chord");
assert(voicings[0].frets.length === 6, "six-string shape");
console.log("chordDiagrams.test.ts ok");
