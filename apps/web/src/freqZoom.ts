export const MIN_ZOOM = 1;
export const MAX_ZOOM = 128;
export const MIN_WINDOW_SEC = 1.5;

export type TimeWindow = { start: number; end: number };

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

export function visibleRange(zoom: number, pan: number, durationSec: number): TimeWindow {
  const start = pan * durationSec;
  return { start, end: start + durationSec / zoom };
}

export function fmtWindow(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  const whole = Math.floor(s);
  const tenth = Math.floor((s - whole) * 10);
  return `${m}:${whole.toString().padStart(2, "0")}.${tenth}`;
}

/** Place a timed segment in the visible spectrogram window. Null if fully outside. */
export function laneBox(
  startSec: number,
  endSec: number,
  viewStart: number,
  viewEnd: number,
): { leftPct: number; widthPct: number } | null {
  const span = viewEnd - viewStart;
  if (!(span > 0)) return null;
  const start = Math.max(startSec, viewStart);
  const end = Math.min(endSec, viewEnd);
  if (end <= start) return null;
  return {
    leftPct: ((start - viewStart) / span) * 100,
    widthPct: ((end - start) / span) * 100,
  };
}

export function playheadPctInWindow(
  timeSec: number,
  viewStart: number,
  viewEnd: number,
): number | null {
  const span = viewEnd - viewStart;
  if (!(span > 0)) return null;
  if (timeSec < viewStart || timeSec > viewEnd) return null;
  return ((timeSec - viewStart) / span) * 100;
}

/** 0–100, clamped to the window edges when now is off-screen. */
export function playheadPctClamped(
  timeSec: number,
  viewStart: number,
  viewEnd: number,
): number | null {
  const span = viewEnd - viewStart;
  if (!(span > 0)) return null;
  if (timeSec <= viewStart) return 0;
  if (timeSec >= viewEnd) return 100;
  return ((timeSec - viewStart) / span) * 100;
}

export function playheadOffscreen(
  timeSec: number,
  viewStart: number,
  viewEnd: number,
): "before" | "after" | null {
  if (!(viewEnd > viewStart)) return null;
  if (timeSec < viewStart) return "before";
  if (timeSec > viewEnd) return "after";
  return null;
}

/** 0–1 position of now in the window, or null if now is off-screen. */
export function nowPivot(
  timeSec: number,
  viewStart: number,
  viewEnd: number,
): number | null {
  const span = viewEnd - viewStart;
  if (!(span > 0)) return null;
  if (timeSec < viewStart || timeSec > viewEnd) return null;
  return (timeSec - viewStart) / span;
}

/** Fraction of the visible window treated as a hold-to-scroll edge. */
export const EDGE_SCROLL_MARGIN = 0.08;
const EDGE_SCROLL_MAX_WINDOWS_PER_SEC = 1.0;

/** Signed window-spans per second. Negative = earlier. Zero away from the edges. */
export function edgeScrollVelocity(pointerRatio: number, margin = EDGE_SCROLL_MARGIN): number {
  const r = Math.min(1, Math.max(0, pointerRatio));
  if (r < margin) return -((margin - r) / margin) * EDGE_SCROLL_MAX_WINDOWS_PER_SEC;
  if (r > 1 - margin) return ((r - (1 - margin)) / margin) * EDGE_SCROLL_MAX_WINDOWS_PER_SEC;
  return 0;
}

export function panToPlaceTime(
  zoom: number,
  timeSec: number,
  durationSec: number,
  ratio: number,
): number {
  if (!(durationSec > 0) || !(zoom > 0)) return 0;
  return clampPan(zoom, timeSec / durationSec - Math.min(1, Math.max(0, ratio)) / zoom);
}

export function stepEdgeScroll(
  zoom: number,
  pan: number,
  durationSec: number,
  pointerRatio: number,
  dtSec: number,
): { pan: number; timeSec: number; scrolled: boolean } {
  const vel = edgeScrollVelocity(pointerRatio);
  const dt = Math.min(0.08, Math.max(0, dtSec));
  const nextPan = vel === 0 ? pan : clampPan(zoom, pan + vel * (1 / zoom) * dt);
  return {
    pan: nextPan,
    timeSec: timeAtRatio(pointerRatio, zoom, nextPan, durationSec),
    scrolled: nextPan !== pan,
  };
}

/** Map a 0–1 click along a lane to song time in the current zoom/pan window. */
export function timeAtRatio(ratio: number, zoom: number, pan: number, durationSec: number): number {
  const t = (pan + Math.min(1, Math.max(0, ratio)) / zoom) * durationSec;
  return Math.min(Math.max(0, t), Math.max(0, durationSec));
}

export function windowTicks(viewStart: number, viewEnd: number, targetCount = 6): number[] {
  const span = viewEnd - viewStart;
  if (!(span > 0)) return [];
  const raw = span / Math.max(1, targetCount);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((n) => n * pow).find((n) => n >= raw) ?? pow * 10;
  const first = Math.ceil((viewStart + step * 1e-6) / step) * step;
  const ticks: number[] = [];
  for (let t = first; t < viewEnd - step * 0.04; t += step) {
    ticks.push(Number(t.toFixed(6)));
  }
  return ticks;
}
