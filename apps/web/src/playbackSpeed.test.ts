import { applyPlaySpeed, clampPlaySpeed, formatPlaySpeed, listenLabel } from "./playbackSpeed.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(clampPlaySpeed(0.5), 0.5, "half");
assertEqual(clampPlaySpeed(0.75), 0.75, "three quarters");
assertEqual(clampPlaySpeed(1), 1, "full");
assertEqual(clampPlaySpeed(0.2), 0.5, "below half");
assertEqual(clampPlaySpeed(1.5), 1, "above one");
assertEqual(formatPlaySpeed(0.5), "0.5×", "half label");
assertEqual(formatPlaySpeed(1), "1×", "full label");
assertEqual(listenLabel([], "mix.wav"), "mix.wav", "mix");
assertEqual(listenLabel(["vocals"], "mix.wav"), "vocals stem", "single");
assertEqual(listenLabel(["vocals", "drums"], "mix.wav"), "vocals + drums", "stack");

const fake = { playbackRate: 1, preservesPitch: false, webkitPreservesPitch: false } as unknown as HTMLMediaElement & {
  webkitPreservesPitch?: boolean;
};
applyPlaySpeed(fake, 0.75);
assertEqual(fake.playbackRate, 0.75, "rate");
assertEqual(fake.preservesPitch, true, "preserve pitch");
assertEqual(fake.webkitPreservesPitch, true, "webkit preserve pitch");

console.log("playbackSpeed tests ok");
