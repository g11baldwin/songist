import {
  clampFftSize,
  DEFAULT_FFT_SIZE,
  fftBinHz,
  fftBinLabel,
  fftChipLabel,
  wantsLiveSurface,
} from "./freqFft.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

assertEqual(fftChipLabel(2048), "2k", "2k chip");
assertEqual(fftChipLabel(8192), "8k", "8k chip");
assertEqual(fftChipLabel(16384), "16k", "16k chip");
assertEqual(Math.round(fftBinHz(2048, 44100) * 10) / 10, 21.5, "2048 bin Hz");
assertEqual(fftBinLabel(2048, 44100), "21.5 Hz/bin", "2k bin label");
assertEqual(fftBinLabel(8192, 44100), "5.4 Hz/bin", "8k bin label");
assertEqual(clampFftSize(9000), 8192, "snap 9k to 8k");
assertEqual(clampFftSize(14000), 16384, "snap 14k to 16k");
assertEqual(DEFAULT_FFT_SIZE, 2048, "default FFT");

assert(wantsLiveSurface(8, 2048, "window"), "zoomed window always live");
assert(wantsLiveSurface(40, 8192, "window"), "finer FFT resamples the visible mix even zoomed out");
assert(wantsLiveSurface(40, 4096, "song"), "4k FFT is live on the whole mix");
assert(!wantsLiveSurface(40, 2048, "window"), "default FFT keeps the baked overview");
assert(!wantsLiveSurface(40, 2048, "song"), "default FFT keeps the baked overview");

console.log("freqFft.test.ts ok");
