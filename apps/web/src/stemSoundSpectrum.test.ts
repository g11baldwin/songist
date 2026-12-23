import { binMagnitude, fftInPlace, scaleHarmonicSpectrum } from "./stemSoundSpectrum.ts";
import { dbToGain } from "./stemSound.ts";

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

const n = 2048;
const sr = 20480;
const f0 = 200;
const re = new Float64Array(n);
const im = new Float64Array(n);
for (let i = 0; i < n; i += 1) {
  const t = i / sr;
  re[i] = Math.sin(2 * Math.PI * f0 * t) + 0.5 * Math.sin(2 * Math.PI * 2 * f0 * t);
}

const copy = new Float64Array(re);
fftInPlace(re, im);
const h1 = binMagnitude(re, im, f0, sr);
const h2 = binMagnitude(re, im, 2 * f0, sr);
assert(h1 > 0, "fundamental present");
assert(h2 > 0, "second partial present");
assert(h2 > h1 * 0.3, "second partial is strong");

const gains = Array.from({ length: 12 }, () => 1);
gains[1] = 0;
scaleHarmonicSpectrum(re, im, sr, f0, gains);
const h2cut = binMagnitude(re, im, 2 * f0, sr);
const h1cut = binMagnitude(re, im, f0, sr);
assert(h2cut < h2 * 0.15, "cutting H2 removes that partial, not a new tone");
assert(h1cut > h1 * 0.85, "cutting H2 leaves the fundamental");

re.set(copy);
im.fill(0);
fftInPlace(re, im);
gains[1] = dbToGain(12);
scaleHarmonicSpectrum(re, im, sr, f0, gains);
const h2boost = binMagnitude(re, im, 2 * f0, sr);
assert(h2boost > h2 * 2, "boosting H2 scales the existing 2f0 bin");
console.log("stemSoundSpectrum.test.ts ok");
