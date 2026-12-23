import { HARM_N } from "./stemSound.ts";

export const HARM_BAND = 0.4;

export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n < 2 || n !== im.length || n & (n - 1)) throw new Error("fft size must be a power of two");
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j += 1) {
        const i0 = i + j;
        const i1 = i0 + half;
        const vRe = re[i1] * wRe - im[i1] * wIm;
        const vIm = re[i1] * wIm + im[i1] * wRe;
        re[i1] = re[i0] - vRe;
        im[i1] = im[i0] - vIm;
        re[i0] += vRe;
        im[i0] += vIm;
        const nRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nRe;
      }
    }
  }
}

export function ifftInPlace(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < im.length; i += 1) im[i] = -im[i];
  fftInPlace(re, im);
  const inv = 1 / re.length;
  for (let i = 0; i < re.length; i += 1) {
    re[i] *= inv;
    im[i] = -im[i] * inv;
  }
}

/** Scale bins around k*f0. Other bins (noise, residual) stay put. */
export function scaleHarmonicSpectrum(
  re: Float64Array,
  im: Float64Array,
  sampleRate: number,
  f0: number,
  gains: ArrayLike<number>,
): void {
  if (!(f0 > 0) || sampleRate <= 0) return;
  const n = re.length;
  const nyquist = sampleRate / 2;
  const binHz = sampleRate / n;
  const last = n >> 1;
  for (let k = 0; k < HARM_N; k += 1) {
    const g = gains[k] ?? 1;
    if (!Number.isFinite(g) || Math.abs(g - 1) < 1e-4) continue;
    const hz = f0 * (k + 1);
    if (hz >= nyquist) continue;
    const lo = Math.max(1, Math.floor((hz - HARM_BAND * f0) / binHz));
    const hi = Math.min(last - 1, Math.ceil((hz + HARM_BAND * f0) / binHz));
    for (let i = lo; i <= hi; i += 1) {
      re[i] *= g;
      im[i] *= g;
      const j = n - i;
      re[j] *= g;
      im[j] *= g;
    }
  }
}

export function binMagnitude(re: Float64Array, im: Float64Array, hz: number, sampleRate: number): number {
  const n = re.length;
  const i = Math.max(0, Math.min(n >> 1, Math.round((hz * n) / sampleRate)));
  return Math.hypot(re[i], im[i]);
}
