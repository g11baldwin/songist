export const PLAY_SPEEDS = [0.5, 0.75, 1] as const;
export type PlaySpeed = (typeof PLAY_SPEEDS)[number];

export function clampPlaySpeed(value: number): PlaySpeed {
  if (value <= 0.5) return 0.5;
  if (value >= 1) return 1;
  return 0.75;
}

export function formatPlaySpeed(speed: PlaySpeed): string {
  return speed === 1 ? "1×" : `${speed}×`;
}

export function applyPlaySpeed(el: HTMLMediaElement, speed: PlaySpeed): void {
  el.playbackRate = speed;
  el.preservesPitch = true;
  const webkit = el as HTMLMediaElement & { webkitPreservesPitch?: boolean };
  webkit.webkitPreservesPitch = true;
}

export function listenLabel(stems: string[], mixName: string): string {
  if (!stems.length) return mixName;
  if (stems.length === 1) return `${stems[0]} stem`;
  return stems.join(" + ");
}
