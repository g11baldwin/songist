import { applyPlaySpeed, clampPlaySpeed, formatPlaySpeed, listenLabel, mediaDurationSec, PLAY_SPEEDS, wirePlaySpeed } from "./playbackSpeed.ts";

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
assertEqual(mediaDurationSec(12.5, 8), 12.5, "element duration wins");
assertEqual(mediaDurationSec(45, 8), 45, "45s stem WAV, not an 8s buffer");
assertEqual(mediaDurationSec(45, 20), 45, "45s stem WAV, not a 20s buffer");
assertEqual(mediaDurationSec(45, 45), 45, "WAV matches mix duration");
assertEqual(mediaDurationSec(Number.POSITIVE_INFINITY, 8), 8, "infinite duration falls back");
assertEqual(mediaDurationSec(Number.NaN, 8), 8, "nan duration falls back");
assertEqual(mediaDurationSec(0, 8), 8, "zero duration falls back");
assertEqual(mediaDurationSec(Number.NaN, 0), 0, "no duration");

const fake = {
  playbackRate: 1,
  defaultPlaybackRate: 1,
  preservesPitch: false,
  webkitPreservesPitch: false,
  mozPreservesPitch: false,
} as unknown as HTMLMediaElement & {
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
};
applyPlaySpeed(fake, 1);
assertEqual(fake.preservesPitch, false, "1× plays PCM, no stretcher");
assertEqual(fake.webkitPreservesPitch, false, "webkit stretcher off at 1×");
assertEqual(fake.mozPreservesPitch, false, "moz stretcher off at 1×");
assertEqual(fake.playbackRate, 1, "identity rate");
applyPlaySpeed(fake, 0.5);
assertEqual(fake.preservesPitch, true, "preserve pitch before rate");
assertEqual(fake.webkitPreservesPitch, true, "webkit preserve pitch");
assertEqual(fake.mozPreservesPitch, true, "moz preserve pitch");
assertEqual(fake.defaultPlaybackRate, 0.5, "default rate");
assertEqual(fake.playbackRate, 0.5, "rate");
applyPlaySpeed(fake, 1.5);
assertEqual(fake.playbackRate, 1.5, "faster rate");
assertEqual(fake.preservesPitch, true, "pitch still held at 1.5");
applyPlaySpeed(fake, 1);
assertEqual(fake.preservesPitch, false, "back to 1× drops stretcher");
assertEqual(fake.playbackRate, 1, "back to identity rate");
let rateWrites = 0;
let defaultWrites = 0;
const identityState = { rate: 1, defaultRate: 1 };
const identity = {
  preservesPitch: false,
  webkitPreservesPitch: false,
  mozPreservesPitch: false,
  get playbackRate() {
    return identityState.rate;
  },
  set playbackRate(value: number) {
    rateWrites += 1;
    identityState.rate = value;
  },
  get defaultPlaybackRate() {
    return identityState.defaultRate;
  },
  set defaultPlaybackRate(value: number) {
    defaultWrites += 1;
    identityState.defaultRate = value;
  },
} as unknown as HTMLMediaElement & {
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
};
applyPlaySpeed(identity, 1);
assertEqual(identity.preservesPitch, false, "1× PCM keeps stretcher off");
assertEqual(rateWrites, 0, "do not reassign playbackRate if already 1");
assertEqual(defaultWrites, 0, "do not reassign defaultPlaybackRate if already 1");

const listeners: Record<string, () => void> = {};
const wired = {
  ...fake,
  playbackRate: 1,
  defaultPlaybackRate: 1,
  addEventListener(name: string, fn: () => void) {
    listeners[name] = fn;
  },
  removeEventListener(name: string) {
    delete listeners[name];
  },
} as unknown as HTMLMediaElement;
let speed: (typeof PLAY_SPEEDS)[number] = 0.75;
const stop = wirePlaySpeed(wired, () => speed);
assertEqual(wired.playbackRate, 0.75, "wire applies immediately");
speed = 2;
listeners.play?.();
assertEqual(wired.playbackRate, 2, "wire reapplies on play");
assertEqual((wired as HTMLMediaElement & { preservesPitch?: boolean }).preservesPitch, true, "wire keeps pitch");
stop();

console.log("playbackSpeed tests ok");
