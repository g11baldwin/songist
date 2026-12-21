/** Keep the playhead about this far from the left of the tab scroller. */
export const TAB_FOLLOW_PIVOT = 0.28;

/** Layout/audio-control jitter smaller than this is not a user pan. */
export const TAB_FOLLOW_SLOP_PX = 12;

export function followScrollLeft(playheadX: number, viewWidth: number, pivot = TAB_FOLLOW_PIVOT): number {
  if (!(viewWidth > 0)) return 0;
  return Math.max(0, playheadX - viewWidth * pivot);
}

/** True when scrollLeft moved far from the follow target — a real drag/wheel. */
export function isUserTabScroll(
  scrollLeft: number,
  playheadX: number,
  viewWidth: number,
  slop = TAB_FOLLOW_SLOP_PX,
): boolean {
  const expected = followScrollLeft(playheadX, viewWidth);
  return Math.abs(scrollLeft - expected) > slop;
}
