/** Mid/side width and L/R balance — same identities as the stereo card, as processors. */

export const WIDTH_GAIN_MIN = 0;
export const WIDTH_GAIN_MAX = 2;
export const LR_MIN = -1;
export const LR_MAX = 1;

export function clampWidthGain(value: number): number {
  if (value <= WIDTH_GAIN_MIN) return WIDTH_GAIN_MIN;
  if (value >= WIDTH_GAIN_MAX) return WIDTH_GAIN_MAX;
  return value;
}

export function clampLrBalance(value: number): number {
  if (value <= LR_MIN) return LR_MIN;
  if (value >= LR_MAX) return LR_MAX;
  return value;
}

export function predictedWidth(width: number, widthGain: number): number {
  const w = Math.min(1, Math.max(0, width));
  const g = clampWidthGain(widthGain);
  const g2 = g * g;
  return (g2 * w) / (g2 * w + (1 - w) + 1e-12);
}

export function predictedLrBalance(lrBalance: number, extra: number): number {
  const lr = Math.min(1, Math.max(-1, lrBalance));
  const b = clampLrBalance(extra);
  const l = (1 - lr) / 2;
  const r = (1 + lr) / 2;
  const gainL = 1 - Math.max(b, 0);
  const gainR = 1 + Math.min(b, 0);
  const l2 = l * gainL;
  const r2 = r * gainR;
  return (r2 - l2) / (r2 + l2 + 1e-12);
}

export function formatWidthGain(gain: number): string {
  const g = clampWidthGain(gain);
  if (g < 0.02) return "Mono fold";
  if (Math.abs(g - 1) < 0.02) return "As uploaded";
  if (g < 1) return `${g.toFixed(2)}× side · narrower`;
  return `${g.toFixed(2)}× side · wider`;
}

export function formatLrBalance(balance: number): string {
  const b = clampLrBalance(balance);
  if (Math.abs(b) < 0.02) return "As uploaded";
  if (b < 0) return `Lean L ${Math.abs(b).toFixed(2)}`;
  return `Lean R ${b.toFixed(2)}`;
}

export function bounceFilename(original: string, widthGain: number, lrBalance: number): string {
  const base = original.replace(/\.[^.]+$/, "") || "mix";
  const w = clampWidthGain(widthGain).toFixed(2).replace(".", "p");
  const b = clampLrBalance(lrBalance);
  const sign = b < 0 ? "m" : "p";
  const lr = `${sign}${Math.abs(b).toFixed(2).replace(".", "p")}`;
  return `${base}-bounce-w${w}-lr${lr}.wav`;
}
