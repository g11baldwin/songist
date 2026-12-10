export const PLAY_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type PlaySpeed = (typeof PLAY_SPEEDS)[number];

type PitchMedia = HTMLMediaElement & {
  preservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
};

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
  const node = el as PitchMedia;
  // Pitch flags must be set before rate. Some engines time-stretch only when
  // these are already true; WebKit/Firefox still use the prefixed names.
  node.preservesPitch = true;
  node.webkitPreservesPitch = true;
  node.mozPreservesPitch = true;
  node.defaultPlaybackRate = speed;
  node.playbackRate = speed;
}

const SPEED_EVENTS = ["play", "playing", "loadeddata", "seeked"] as const;

export function wirePlaySpeed(el: HTMLMediaElement, getSpeed: () => PlaySpeed): () => void {
  const apply = () => applyPlaySpeed(el, getSpeed());
  for (const name of SPEED_EVENTS) el.addEventListener(name, apply);
  apply();
  return () => {
    for (const name of SPEED_EVENTS) el.removeEventListener(name, apply);
  };
}

export function listenLabel(stems: string[], mixName: string): string {
  if (!stems.length) return mixName;
  if (stems.length === 1) return `${stems[0]} stem`;
  return stems.join(" + ");
}
