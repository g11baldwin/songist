/** Half-width of a BPM interval from detector confidence and local tempo std. */
export function tempoHalfWidth(opts: {
  bpm: number;
  confidence?: number | null;
  tempoStd?: number | null;
}): number {
  const bpm = Number.isFinite(opts.bpm) ? Math.abs(opts.bpm) : 0;
  const conf =
    opts.confidence != null && Number.isFinite(opts.confidence)
      ? Math.min(0.99, Math.max(0.05, opts.confidence))
      : 0.5;
  const std =
    opts.tempoStd != null && Number.isFinite(opts.tempoStd) ? Math.abs(opts.tempoStd) : 0;
  const fromConf = 1.96 * (1 - conf) * Math.max(bpm, 1) * 0.06;
  const half = Math.max(0.5, fromConf, std * 0.5);
  return Math.min(16, Math.round(half * 2) / 2);
}

export function tempoRangeLabel(bpm: number, half: number): string {
  if (!(bpm > 0) || !(half > 0)) return "";
  const lo = Math.max(1, bpm - half);
  const hi = bpm + half;
  return `${fmtBpm(lo)}–${fmtBpm(hi)}`;
}

function fmtBpm(n: number): string {
  const rounded = Math.round(n * 2) / 2;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
