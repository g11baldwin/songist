import { applyPlaySpeed, clampPlaySpeed, formatPlaySpeed, listenLabel, PLAY_SPEEDS } from "./playbackSpeed.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(PLAY_SPEEDS.join(","), "0.5,0.75,1,1.25,1.5,2", "chip set");
assertEqual(clampPlaySpeed(0.5), 0.5, "half");
assertEqual(clampPlaySpeed(0.75), 0.75, "three quarters");
assertEqual(clampPlaySpeed(1), 1, "full");
assertEqual(clampPlaySpeed(1.25), 1.25, "quarter up");
assertEqual(clampPlaySpeed(1.5), 1.5, "half up");
assertEqual(clampPlaySpeed(2), 2, "double");
assertEqual(clampPlaySpeed(0.2), 0.5, "below half");
assertEqual(clampPlaySpeed(1.1), 1, "near one");
assertEqual(clampPlaySpeed(1.9), 2, "near double");
assertEqual(clampPlaySpeed(4), 2, "above double");
assertEqual(formatPlaySpeed(0.5), "0.5×", "half label");
assertEqual(formatPlaySpeed(1), "1×", "full label");
assertEqual(formatPlaySpeed(1.25), "1.25×", "quarter-up label");
assertEqual(formatPlaySpeed(2), "2×", "double label");
assertEqual(listenLabel([], "mix.wav"), "mix.wav", "mix");
assertEqual(listenLabel(["vocals"], "mix.wav"), "vocals stem", "single");
assertEqual(listenLabel(["vocals", "drums"], "mix.wav"), "vocals + drums", "stack");

const fake = { playbackRate: 1, preservesPitch: false, webkitPreservesPitch: false } as unknown as HTMLMediaElement & {
  webkitPreservesPitch?: boolean;
};
applyPlaySpeed(fake, 1.5);
assertEqual(fake.playbackRate, 1.5, "rate");
assertEqual(fake.preservesPitch, true, "preserve pitch");
assertEqual(fake.webkitPreservesPitch, true, "webkit preserve pitch");

console.log("playbackSpeed tests ok");
