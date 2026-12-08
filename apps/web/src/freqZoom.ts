export const MIN_ZOOM = 1;
export const MAX_ZOOM = 16;

export function clampPan(zoom: number, pan: number): number {
  const window = 1 / zoom;
  return Math.min(Math.max(0, 1 - window), Math.max(0, pan));
}

export function zoomAround(
  zoom: number,
  pan: number,
  factor: number,
  pivot: number,
): { zoom: number; pan: number } {
  const t = pan + pivot / zoom;
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
  const nextPan = clampPan(next, t - pivot / next);
  return { zoom: next, pan: nextPan };
}

export function visibleRange(zoom: number, pan: number, durationSec: number): { start: number; end: number } {
  const start = pan * durationSec;
  return { start, end: start + durationSec / zoom };
}
