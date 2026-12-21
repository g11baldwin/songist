/** STFT sizes the 3D waterfall can request. 2048 is the analysis default. */
export const FFT_SIZES = [2048, 4096, 8192, 16384] as const;
export type FftSize = (typeof FFT_SIZES)[number];
export type FftScope = "window" | "song";

export const DEFAULT_FFT_SIZE: FftSize = 2048;
export const WINDOW_SURFACE_SEC = 12;

export function fftChipLabel(n: number): string {
  return `${Math.round(n / 1024)}k`;
}

export function fftBinHz(nFft: number, sampleRate = 44100): number {
  if (!(nFft > 0) || !(sampleRate > 0)) return 0;
  return sampleRate / nFft;
}

export function fftBinLabel(nFft: number, sampleRate = 44100): string {
  const hz = fftBinHz(nFft, sampleRate);
  if (!(hz > 0)) return "";
  const tenths = Math.round(hz * 10) / 10;
  return `${Number.isInteger(tenths) ? String(tenths) : tenths.toFixed(1)} Hz/bin`;
}

export function clampFftSize(n: number): FftSize {
  let best: FftSize = DEFAULT_FFT_SIZE;
  let dist = Number.POSITIVE_INFINITY;
  for (const size of FFT_SIZES) {
    const d = Math.abs(size - n);
    if (d < dist) {
      dist = d;
      best = size;
    }
  }
  return best;
}

/** Live STFT whenever the window is zoomed, or whenever a finer FFT is selected. */
export function wantsLiveSurface(spanSec: number, fftSize: number, _scope?: FftScope): boolean {
  const zoomed = spanSec <= WINDOW_SURFACE_SEC;
  return zoomed || fftSize !== DEFAULT_FFT_SIZE;
}
