import { chapterAtTime, mixChapters } from "./mixChapters.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

assertEqual(mixChapters([], [], 10).length, 0, "empty");
assertEqual(mixChapters([-12, -12, -12], [0.02, 0.02, 0.02], 0).length, 0, "no duration");

const quietThenLift = mixChapters(
  [-24, -24, -24, -24, -10, -9, -9, -10],
  [0.02, 0.02, 0.02, 0.02, 0.06, 0.07, 0.07, 0.06],
  8,
);
assert(quietThenLift.length >= 2, "at least quiet and lift");
assert(
  quietThenLift.some((ch) => ch.kind === "quiet") && quietThenLift.some((ch) => ch.kind === "lift"),
  "quiet then lift",
);
const now = chapterAtTime(quietThenLift, 6.5);
assert(now && now.kind === "lift", "playhead in lift");

const flat = mixChapters(Array(20).fill(-14), Array(20).fill(0.03), 10);
assert(flat.length >= 1, "flat mix still has a body");
assert(
  flat.every((ch) => ch.kind === "body"),
  "even level is body, not fake verse/chorus",
);

console.log("mixChapters.test.ts ok");
