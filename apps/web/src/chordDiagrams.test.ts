import { chordShape, uniqueChordLabels } from "./chordDiagrams.ts";

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

assert(chordShape("C")?.frets[0] === 0, "C high e is open");
assert(chordShape("Am") != null, "Am shape");
assert(chordShape("Gmaj")?.frets.length === 6, "Gmaj uses G");
assert(chordShape("C#dim7") == null, "unknown shape is null");
assert(uniqueChordLabels(["C", "G", "C", "Am"]).join() === "C,G,Am", "unique preserves order");
console.log("chordDiagrams.test.ts ok");
