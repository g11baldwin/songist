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

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/**
 * Where a zoom step should stay put: playhead if it is in view, otherwise the
 * start or end of the song when that edge is already on screen, otherwise the
 * pointer (or the middle of the window).
 */
export function zoomAnchor(
  timeSec: number,
  viewStart: number,
  viewEnd: number,
  durationSec: number,
  pointerRatio?: number,
): number {
  const now = nowPivot(timeSec, viewStart, viewEnd);
  if (now != null) return now;
  const span = viewEnd - viewStart;
  if (!(span > 0)) return clamp01(pointerRatio ?? 0.5);
  const eps = span * 1e-6;
  const atStart = viewStart <= eps;
  const atEnd = durationSec > 0 && viewEnd >= durationSec - eps;
  if (atStart && !atEnd) return 0;
  if (atEnd && !atStart) return 1;
  return clamp01(pointerRatio ?? 0.5);
}

export type WheelLike = {
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
};

const WHEEL_LINE_PX = 16;
const WHEEL_PAGE_PX = 480;

export function wheelDeltaPx(event: WheelLike): { x: number; y: number } {
  const scale = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? WHEEL_PAGE_PX : 1;
  return { x: event.deltaX * scale, y: event.deltaY * scale };
}

/** Sideways or shift-wheel pans; pinch/ctrl and vertical wheel zoom. */
export function wheelIntent(event: WheelLike): "pan" | "zoom" {
  if (event.ctrlKey || event.metaKey) return "zoom";
  const { x, y } = wheelDeltaPx(event);
  if (event.shiftKey) return "pan";
  if (Math.abs(x) > Math.abs(y) && x !== 0) return "pan";
  return "zoom";
}

export function panFromWheel(zoom: number, pan: number, event: WheelLike, widthPx: number): number {
  const { x, y } = wheelDeltaPx(event);
  const delta = event.shiftKey && Math.abs(y) >= Math.abs(x) ? y : x;
  return clampPan(zoom, pan + delta / (Math.max(1, widthPx) * Math.max(MIN_ZOOM, zoom)));
}

export function applyTimelineWheel(
  zoom: number,
  pan: number,
  durationSec: number,
  timeSec: number,
  event: WheelLike,
  pointerRatio: number,
  widthPx: number,
  maxZoom = MAX_ZOOM,
): { zoom: number; pan: number } {
  if (wheelIntent(event) === "pan") {
    return { zoom, pan: panFromWheel(zoom, pan, event, widthPx) };
  }
  const view = visibleRange(zoom, pan, durationSec);
  const pivot = zoomAnchor(timeSec, view.start, view.end, durationSec, pointerRatio);
  const dy = event.deltaY !== 0 ? event.deltaY : event.deltaX;
  const factor = dy < 0 ? 1.18 : 1 / 1.18;
  return zoomAround(zoom, pan, factor, pivot, maxZoom);
}

export const LANE_DRAG_PX = 3;

/** Tap a chord bubble to edit; drag the lane to seek. Capture only after a drag. */
export function lanePointerIntent(startedOnChord: boolean, moved: boolean): "select" | "seek" | "scrub" {
  if (moved) return "scrub";
  return startedOnChord ? "select" : "seek";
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
