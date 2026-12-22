import {
  cageFrets,
  cageVariants,
  chordShape,
  chordVoicingsInWindow,
  defaultCageId,
  diagramStringX,
  uniqueChordLabels,
  uniqueSongChords,
  voicingKey,
} from "./chordDiagrams.ts";
import type { ChordSegment } from "./types.ts";

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (JSON.stringify(got) !== JSON.stringify(expected)) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assert(chordShape("C")?.frets[0] === 0, "C high e is open");
assertEqual(diagramStringX(0), 42, "high e is the rightmost chord-box string");
assertEqual(diagramStringX(5), 10, "low E is the leftmost chord-box string");
assert(diagramStringX(5) < diagramStringX(0), "neck reads low E → high e left to right");
assert(chordShape("Am") != null, "Am shape");
assert(chordShape("Gmaj")?.frets.length === 6, "Gmaj uses G");
assert(chordShape("G7")?.label === "G", "G7 uses the G triad shape");
assert(chordShape("Am7")?.label === "Am", "Am7 uses Am");
assert(chordShape("C#dim7") == null, "unknown shape is null");
assert(chordShape("Bb") != null, "Bb gets a CAGED shape");
assert(chordShape("F#m") != null, "F#m gets a CAGED shape");
assertEqual(chordShape("G", "E")?.frets, [3, 3, 4, 5, 5, 3], "G E-shape barre at 3");
assertEqual(defaultCageId("G", "maj"), "G", "G defaults to open G-shape");
assertEqual(defaultCageId("F", "maj"), "E", "F defaults to E-shape");
assertEqual(voicingKey({ label: "G7" }), "G|maj", "G7 voicing key");
assertEqual(voicingKey({ label: "Am" }), "A|min", "Am voicing key");
assert(cageVariants("A", "maj").length === 5, "five CAGED options for A");
assert(
  cageVariants("A", "maj").some((row) => row.id === "E" && row.option.includes("fr")),
  "A E-shape is up the neck",
);
assertEqual(uniqueChordLabels(["C", "G", "C", "Am"]).join(), "C,G,Am", "unique preserves order");

const song: ChordSegment[] = [
  { startSec: 0, endSec: 1, label: "D", root: "D", quality: "maj", confidence: 1 },
  { startSec: 1, endSec: 2, label: "G", root: "G", quality: "maj", confidence: 1 },
  { startSec: 2, endSec: 3, label: "C", root: "C", quality: "maj", confidence: 1 },
  { startSec: 3, endSec: 4, label: "Em", root: "E", quality: "min", confidence: 1 },
  { startSec: 4, endSec: 5, label: "Bb", root: "A#", quality: "maj", confidence: 1 },
];
assertEqual(
  uniqueSongChords(song).map((row) => row.key).join(),
  "D|maj,G|maj,C|maj,E|min,A#|maj",
  "diagrams include every song chord, not only open triads",
);

const voicings = chordVoicingsInWindow(
  [
    { startSec: 0, endSec: 2, label: "G", root: "G", quality: "maj", confidence: 1 },
    { startSec: 2, endSec: 4, label: "C", root: "C", quality: "maj", confidence: 1 },
  ],
  0,
  4,
  { "G|maj": "E" },
);
assert(voicings.length === 2, "one voicing per chord");
assertEqual(voicings[0].frets, [3, 3, 4, 5, 5, 3], "TAB uses the chosen G E-shape");
assertEqual(cageFrets("G", "maj", "A"), [10, 12, 12, 12, 10, -1], "G A-shape at 10");
console.log("chordDiagrams.test.ts ok");
