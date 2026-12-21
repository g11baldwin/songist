import { beatGrid, beatMarks, measureMarks, showInnerBeats } from "./measures.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

const beats = [0.5, 1.2, 1.9, 2.6, 3.3, 4.0, 4.7, 5.4];
const measures = measureMarks(beats);
assertEqual(measures.length, 2, "eight beats are two bars");
assertEqual(measures[0]?.number ?? 0, 1, "first bar is 1");
assertEqual(measures[0]?.startSec ?? 0, 0.5, "bar 1 at first beat");
assertEqual(measures[1]?.number ?? 0, 2, "second bar is 2");
assertEqual(measures[1]?.startSec ?? 0, 3.3, "bar 2 at fifth beat");

const marks = beatMarks(beats);
assertEqual(marks[0]?.downbeat, true, "first beat is a downbeat");
assertEqual(marks[3]?.downbeat, false, "beat 4 is not a downbeat");
assertEqual(marks[4]?.downbeat, true, "fifth beat is downbeat 2");
assertEqual(marks[4]?.beatInBar, 1, "downbeat is beat 1 of the bar");
assertEqual(marks[5]?.measure, 2, "sixth beat is still bar 2");

const detected = beatGrid([0.4, 1.1, 1.8], 83, 10);
assertEqual(detected.join(","), "0.4,1.1,1.8", "detected beats win over BPM");

const fromBpm = beatGrid([], 120, 2);
assertEqual(fromBpm.join(","), "0,0.5,1,1.5", "120 BPM fills 2s at 0.5s");

assertEqual(beatGrid([], null, 10).length, 0, "no beats and no BPM");
assertEqual(beatGrid([0.2], 90, 4).join(","), "0,0.667,1.333,2,2.667,3.333", "one beat falls back to BPM");

assertEqual(showInnerBeats([0, 0.5, 1], 0, 2), true, "wide bars show inner beats");
assert(showInnerBeats([0, 0.5, 1], 0, 80) === false, "tiny bars hide inner beats");
assertEqual(measureMarks([]).length, 0, "no beats no measures");

const leftover = measureMarks([0, 0.5, 1, 1.5, 2]);
assertEqual(leftover.length, 2, "five beats still start a second bar");
assertEqual(leftover[1]?.startSec ?? 0, 2, "bar 2 at the fifth beat");
assertEqual(beatGrid(null, 60, 2).join(","), "0,1", "60 BPM fills 2s at 1s");

console.log("measures.test.ts ok");
