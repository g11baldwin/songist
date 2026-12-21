import { followScrollLeft, isUserTabScroll } from "./tabScroll.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

assertEqual(followScrollLeft(0, 400), 0, "start pinned left");
assertEqual(followScrollLeft(200, 400), Math.max(0, 200 - 400 * 0.28), "playhead near 28%");
assertEqual(followScrollLeft(800, 400), 800 - 400 * 0.28, "later in the song");
assertEqual(followScrollLeft(100, 0), 0, "no width");

assert(isUserTabScroll(0, 800, 400), "far from expected is a pan");
assert(!isUserTabScroll(followScrollLeft(800, 400), 800, 400), "on target is follow noise");
assert(!isUserTabScroll(followScrollLeft(800, 400) + 4, 800, 400), "few px of audio-control jitter is not a pan");

console.log("tabScroll.test.ts ok");
