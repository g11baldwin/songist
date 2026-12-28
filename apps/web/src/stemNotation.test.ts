import type { TabNote } from "./types.ts";
import {
  barTimesSec,
  beatSec,
  finiteDurationSec,
  buildStaffModel,
  clefForTab,
  defaultStemNotation,
  diatonicFromMidi,
  durationMeta,
  flagScale,
  flagTint,
  fifthsForKey,
  keySignatureMarks,
  ledgerHalfLines,
  packDurationUnits,
  parseStemNotation,
  staffHalfLines,
  timeTicks,
  unitsFromSec,
  writtenMidi,
} from "./stemNotation.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

function note(startSec: number, endSec: number, midi: number, name: string): TabNote {
  return { startSec, endSec, midi, name, voiced: 0.8, rmsDb: -20 };
}

assertEqual(defaultStemNotation(), "labels", "default labels");
assertEqual(parseStemNotation(null), "labels", "null storage");
assertEqual(parseStemNotation("staff"), "staff", "staff storage");
assertEqual(parseStemNotation("nope"), "labels", "unknown storage");

assertEqual(clefForTab({ instrument: "bass", stem: "bass" }), "bass", "bass clef");
assertEqual(clefForTab({ instrument: "voice", stem: "vocals" }), "treble", "vocal treble");
assertEqual(clefForTab({ instrument: "guitar", stem: "other" }), "treble", "guitar treble");
assertEqual(clefForTab({ instrument: "piano", stem: "piano" }), "treble", "piano treble");
assertEqual(writtenMidi(28, "bass"), 40, "bass E1 written E2");
assertEqual(writtenMidi(67, "treble"), 67, "treble unchanged");

assertEqual(beatSec(120), 0.5, "120 bpm beat");
assertEqual(beatSec(83), 60 / 83, "83 bpm beat");
assertEqual(unitsFromSec(0.5, 120), 8, "quarter at 120");
assertEqual(packDurationUnits(8).join(","), "quarter", "pack quarter");
assertEqual(packDurationUnits(6).join(","), "dottedEighth", "pack dotted 8th");
assertEqual(packDurationUnits(16).join(","), "half", "pack half");
assertEqual(packDurationUnits(32).join(","), "whole", "pack whole");
assertEqual(packDurationUnits(40).join(","), "whole,quarter", "pack whole+quarter");
assertEqual(durationMeta("quarter").filled, true, "quarter filled");
assertEqual(durationMeta("half").filled, false, "half open");
assertEqual(durationMeta("whole").stem, false, "whole no stem");
assertEqual(durationMeta("eighth").flags, 1, "eighth flag");
assertEqual(durationMeta("sixteenth").flags, 2, "16th flags");
assertEqual(flagTint("eighth"), "#e0b35c", "eighth flag color");
assertEqual(flagTint("dottedEighth"), "#e0b35c", "dotted eighth same color");
assertEqual(flagTint("sixteenth"), "#5eb0d6", "sixteenth flag color");
assertEqual(flagTint("thirtySecond"), "#c084fc", "32nd flag color");
assertEqual(flagTint("quarter"), null, "quarter has no flag tint");
assertEqual(flagScale(40), 1, "zoom-out flags stay readable size");
assert(flagScale(280) >= flagScale(80), "high zoom does not shrink flags");
assert(flagScale(280) <= 1.15, "high zoom does not grow flags into neighbors");

assertEqual(diatonicFromMidi(60).letter, "C", "C4 letter");
assertEqual(diatonicFromMidi(60).step, 28, "C4 step");
assertEqual(diatonicFromMidi(64).step, 30, "E4 treble bottom");
assertEqual(diatonicFromMidi(43).step, 18, "G2 bass bottom");
assertEqual(diatonicFromMidi(61).accidental, "sharp", "C# sharp");
assertEqual(diatonicFromMidi(70, true).letter, "B", "A# as Bb");
assertEqual(diatonicFromMidi(70, true).accidental, "flat", "A# spelled flat");

assertEqual(staffHalfLines(30, "treble"), 0, "E4 on bottom line");
assertEqual(staffHalfLines(34, "treble"), 4, "B4 middle line");
assertEqual(staffHalfLines(18, "bass"), 0, "G2 bass bottom");
assertEqual(ledgerHalfLines(-2).join(","), "-2", "middle C ledger");
assertEqual(ledgerHalfLines(-1).join(","), "", "D4 no ledger");
assertEqual(ledgerHalfLines(9).join(","), "", "G5 no ledger");
assertEqual(ledgerHalfLines(10).join(","), "10", "A5 ledger");

assertEqual(fifthsForKey({ key: "G", scale: "major" }), 1, "G major");
assertEqual(fifthsForKey({ key: "F", scale: "major" }), -1, "F major");
assertEqual(fifthsForKey({ key: "A", scale: "minor" }), 0, "A minor");
assertEqual(fifthsForKey(null), 0, "no key");

function uniqueKeys(marks: { key: string }[]): boolean {
  return new Set(marks.map((mark) => mark.key)).size === marks.length;
}
const sevenSharpsTreble = keySignatureMarks(7, "treble");
const sevenFlatsBass = keySignatureMarks(-7, "bass");
assertEqual(sevenSharpsTreble.length, 7, "C# major seven sharps");
assertEqual(sevenFlatsBass.length, 7, "Cb major seven flats");
assert(uniqueKeys(sevenSharpsTreble), "treble sharp KeySignature children have unique keys");
assert(uniqueKeys(sevenFlatsBass), "bass flat KeySignature children have unique keys");
assert(uniqueKeys(keySignatureMarks(2, "treble")), "D major two sharps unique keys");
assertEqual(keySignatureMarks(0, "treble").length, 0, "C major has no accidentals");
assertEqual(parseStemNotation("staff"), "staff", "staff is a display mode");
assertEqual(parseStemNotation("labels"), "labels", "labels is a display mode");

const g4 = note(0.5, 1.0, 67, "G4");
const a4 = note(1.5, 2.0, 69, "A4");
const treble = buildStaffModel([g4, a4], {
  durationSec: 4,
  bpm: 120,
  clef: "treble",
  key: { key: "C", scale: "major" },
});
assertEqual(treble.clef, "treble", "model treble");
const notes = treble.glyphs.filter((g) => g.kind === "note");
const rests = treble.glyphs.filter((g) => g.kind === "rest");
assertEqual(notes.length, 2, "two notes");
assertEqual(notes[0]?.duration, "quarter", "G4 quarter");
assertEqual(notes[1]?.duration, "quarter", "A4 quarter");
assert(rests.some((r) => r.startSec < 0.51 && r.duration === "quarter"), "opening quarter rest");
assert(rests.some((r) => r.startSec >= 0.99 && r.startSec < 1.51), "rest between notes");
assertEqual(notes[0]?.accidental, null, "G natural no accidental");

const fSharp = buildStaffModel([note(0, 0.5, 66, "F#4")], {
  durationSec: 2,
  bpm: 120,
  clef: "treble",
  key: { key: "G", scale: "major" },
});
assertEqual(fSharp.glyphs.find((g) => g.kind === "note")?.accidental ?? null, null, "F# in G major from key sig");

const cSharp = buildStaffModel([note(0, 0.5, 61, "C#4")], {
  durationSec: 2,
  bpm: 120,
  clef: "treble",
  key: { key: "C", scale: "major" },
});
assertEqual(cSharp.glyphs.find((g) => g.kind === "note")?.accidental, "sharp", "C# needs sharp in C");

const bassE = buildStaffModel([note(0, 0.5, 28, "E1")], {
  durationSec: 2,
  bpm: 120,
  clef: "bass",
});
const bassNote = bassE.glyphs.find((g) => g.kind === "note");
assertEqual(bassE.clef, "bass", "bass model");
assertEqual(bassNote?.midi, 40, "written E2 midi");
assertEqual(staffHalfLines(diatonicFromMidi(40).step, "bass"), -2, "written E2 ledger below bass");
assertEqual(bassNote?.staffStep, diatonicFromMidi(40).step, "bass step matches written E2");

const longHold = buildStaffModel([note(0, 2.5, 67, "G4")], {
  durationSec: 3,
  bpm: 120,
  clef: "treble",
});
const holdNotes = longHold.glyphs.filter((g) => g.kind === "note");
assert(holdNotes.length >= 2, "long hold splits");
assertEqual(holdNotes[0]?.tiedToNext, true, "tie to next value");

const sparse = buildStaffModel([note(0, 0.5, 67, "G4"), note(8, 8.5, 69, "A4")], {
  durationSec: 10,
  bpm: 120,
  clef: "treble",
});
const midRests = sparse.glyphs.filter((g) => g.kind === "rest" && g.startSec >= 0.5 && g.startSec < 8);
assertEqual(midRests.length, 0, "long gap has no rest spam");

const bars = barTimesSec([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], 120, 4);
assertEqual(bars[0], 0, "bar 1");
assertEqual(bars[1], 2, "bar 2 every 4 beats");

assertEqual(timeTicks(Number.POSITIVE_INFINITY, 1).join(","), "0", "infinite duration");
assertEqual(timeTicks(Number.NaN, 1).join(","), "0", "nan duration");
assertEqual(timeTicks(4, 1).join(","), "0,1,2,3,4", "four seconds");
assertEqual(finiteDurationSec(Number.POSITIVE_INFINITY), 0, "finite duration drops inf");

console.log("stemNotation tests ok");
