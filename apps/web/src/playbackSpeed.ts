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

export function mediaDurationSec(elDuration: number, fallback: number): number {
  if (Number.isFinite(elDuration) && elDuration > 0) return elDuration;
  if (Number.isFinite(fallback) && fallback > 0) return fallback;
  return 0;
}

export function applyPlaySpeed(el: HTMLMediaElement, speed: PlaySpeed): void {
  const node = el as PitchMedia;
  // At 1× leave the stretcher off so the stem WAV plays as PCM. Holding
  // preservesPitch while reassigning playbackRate=1 re-inits WebKit/Blink's
  // phase vocoder, which on an isolated stem locks onto one fundamental.
  const holdPitch = speed !== 1;
  if (
    node.playbackRate === speed &&
    node.defaultPlaybackRate === speed &&
    node.preservesPitch === holdPitch
  ) {
    return;
  }
  // Pitch flags must be set before rate when slowing/speeding. Prefixed
  // names still matter on WebKit/Firefox.
  node.preservesPitch = holdPitch;
  node.webkitPreservesPitch = holdPitch;
  node.mozPreservesPitch = holdPitch;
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
