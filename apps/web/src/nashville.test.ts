import {
  displayChordLabel,
  keyTonic,
  nashvilleDegree,
  nashvilleLabel,
  parseChordNotation,
  qualitySuffix,
} from "./nashville.ts";
import type { ChordSegment } from "./types.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function seg(
  label: string,
  root: string | null,
  quality: ChordSegment["quality"],
): Pick<ChordSegment, "label" | "root" | "quality"> {
  return { label, root, quality };
}

assertEqual(qualitySuffix("maj"), "", "maj has no suffix");
assertEqual(qualitySuffix("min"), "m", "min");
assertEqual(qualitySuffix("7"), "7", "dom7");
assertEqual(qualitySuffix("min7"), "m7", "min7");
assertEqual(qualitySuffix("maj7"), "maj7", "maj7");
assertEqual(qualitySuffix("dim"), "dim", "dim");

assertEqual(nashvilleDegree("G", "G"), "1", "tonic is 1");
assertEqual(nashvilleDegree("D", "G"), "5", "D in G is 5");
assertEqual(nashvilleDegree("C", "G"), "4", "C in G is 4");
assertEqual(nashvilleDegree("A", "G"), "2", "A in G is 2");
assertEqual(nashvilleDegree("F", "G"), "b7", "F in G is b7");
assertEqual(nashvilleDegree("C#", "C"), "b2", "C# in C is b2");
assertEqual(nashvilleDegree("F#", "C"), "#4", "F# in C is #4");
assertEqual(nashvilleDegree("C", "A"), "b3", "C in A minor tonic is b3");

assertEqual(nashvilleLabel(seg("G7", "G", "7"), "C"), "57", "G7 in C is 57");
assertEqual(nashvilleLabel(seg("Gm7", "G", "min7"), "G"), "1m7", "Gm7 in G is 1m7");
assertEqual(nashvilleLabel(seg("Cm", "C", "min"), "G"), "4m", "Cm in G is 4m");
assertEqual(nashvilleLabel(seg("D7", "D", "7"), "G"), "57", "D7 in G is 57");
assertEqual(nashvilleLabel(seg("G", "G", "maj"), "G"), "1", "G in G is 1");
assertEqual(nashvilleLabel(seg("Gmaj7", "G", "maj7"), "G"), "1maj7", "Gmaj7 in G is 1maj7");
assertEqual(nashvilleLabel(seg("F#dim", "F#", "dim"), "G"), "7dim", "F#dim in G is 7dim");
assertEqual(nashvilleLabel(seg("N.C.", null, "none"), "G"), "N.C.", "N.C. stays");
assertEqual(nashvilleLabel(seg("G7", "G", "7"), null), "G7", "no tonic stays concert");

assertEqual(displayChordLabel(seg("G7", "G", "7"), "concert", "C"), "G7", "concert keeps G7");
assertEqual(displayChordLabel(seg("G7", "G", "7"), "nashville", "C"), "57", "nashville G7 in C");
assertEqual(parseChordNotation("nashville"), "nashville", "parse nashville");
assertEqual(parseChordNotation("concert"), "concert", "parse concert");
assertEqual(parseChordNotation("nope"), "concert", "unknown defaults concert");
assertEqual(parseChordNotation(null), "concert", "null defaults concert");

assertEqual(keyTonic({ key: "G", scale: "major" }), "G", "tonic G");
assertEqual(keyTonic({ key: "X" }), null, "unknown tonic");
assertEqual(keyTonic(null), null, "missing key");
assertEqual(nashvilleLabel(seg("A#7", "A#", "7"), "C"), "b77", "Bb7 as A# in C is b77");

console.log("nashville.test.ts ok");
