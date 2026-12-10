export const PLAY_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type PlaySpeed = (typeof PLAY_SPEEDS)[number];

export function clampPlaySpeed(value: number): PlaySpeed {
  let best: PlaySpeed = PLAY_SPEEDS[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const speed of PLAY_SPEEDS) {
    const dist = Math.abs(speed - value);
    if (dist < bestDist) {
      best = speed;
      bestDist = dist;
    }
  }
  return best;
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
