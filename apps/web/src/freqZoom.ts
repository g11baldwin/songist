export const MIN_ZOOM = 1;
export const MAX_ZOOM = 128;
export const MIN_WINDOW_SEC = 1.5;

export function maxZoomFor(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= MIN_WINDOW_SEC) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, durationSec / MIN_WINDOW_SEC);
}

export function clampPan(zoom: number, pan: number): number {
  const window = 1 / zoom;
  return Math.min(Math.max(0, 1 - window), Math.max(0, pan));
}

export function zoomAround(
  zoom: number,
  pan: number,
  factor: number,
  pivot: number,
  maxZoom = MAX_ZOOM,
): { zoom: number; pan: number } {
  const t = pan + pivot / zoom;
  const next = Math.min(maxZoom, Math.max(MIN_ZOOM, zoom * factor));
  const nextPan = clampPan(next, t - pivot / next);
  return { zoom: next, pan: nextPan };
}

export function visibleRange(zoom: number, pan: number, durationSec: number): { start: number; end: number } {
  const start = pan * durationSec;
  return { start, end: start + durationSec / zoom };
}
