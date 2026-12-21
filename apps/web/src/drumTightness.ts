/** Full-scale travel vs the grid. 80 ms was too small to hear on a mix. */
export const MAX_NUDGE_SEC = 0.25;

/** GET /drum-pocket only when the mix (or drums stem) should already be on disk. */
export function shouldFetchDrumPocket(job: {
  analyses: {
    tempo?: { status?: string } | null;
    decode?: { status?: string } | null;
    stems?: { status?: string } | null;
  };
}): boolean {
  if (job.analyses.tempo?.status !== "complete") return false;
  return job.analyses.decode?.status === "complete" || job.analyses.stems?.status === "complete";
}
export const GRAIN_FADE_SEC = 0.012;

export type DrumOnset = {
  timeSec: number;
  nearestBeatSec: number;
  offsetMs: number;
};

export type Grain = {
  srcStartSec: number;
  srcEndSec: number;
  destStartSec: number;
};

export function clampTightness(value: number): number {
  if (value <= -1) return -1;
  if (value >= 1) return 1;
  return value;
}

export function formatTightness(value: number): string {
  if (Math.abs(value) < 0.05) return "As recorded";
  if (value > 0) return `Closer to the meter ${Math.round(value * 100)}%`;
  return `Farther from the meter ${Math.round(Math.abs(value) * 100)}%`;
}

export function shiftSec(onset: DrumOnset, tightness: number, maxNudgeSec = MAX_NUDGE_SEC): number {
  const amount = clampTightness(tightness);
  const toward = onset.nearestBeatSec - onset.timeSec;
  const max = Math.max(0, maxNudgeSec);
  if (amount >= 0) {
    const capped = Math.max(-max, Math.min(max, toward));
    return amount * capped;
  }
  const sign = toward === 0 ? 1 : Math.sign(toward);
  return amount * sign * max;
}

export function planGrains(onsets: DrumOnset[], durationSec: number, tightness: number): Grain[] {
  const duration = Math.max(0, durationSec);
  if (!onsets.length || duration <= 0) return [];
  const amount = clampTightness(tightness);
  return onsets.map((onset, index) => {
    const prev = index === 0 ? 0 : (onsets[index - 1].timeSec + onset.timeSec) / 2;
    const next = index === onsets.length - 1 ? duration : (onset.timeSec + onsets[index + 1].timeSec) / 2;
    const shift = shiftSec(onset, amount);
    return {
      srcStartSec: Math.max(0, prev),
      srcEndSec: Math.min(duration, Math.max(prev, next)),
      destStartSec: prev + shift,
    };
  });
}

export function nudgeChannel(samples: Float32Array, sampleRate: number, grains: Grain[]): Float32Array {
  const out = new Float32Array(samples.length);
  const fade = Math.max(1, Math.round(GRAIN_FADE_SEC * sampleRate));
  for (const grain of grains) {
    const srcStart = Math.max(0, Math.floor(grain.srcStartSec * sampleRate));
    const srcEnd = Math.min(samples.length, Math.floor(grain.srcEndSec * sampleRate));
    const destStart = Math.floor(grain.destStartSec * sampleRate);
    const length = srcEnd - srcStart;
    if (length <= 0) continue;
    for (let i = 0; i < length; i++) {
      const dest = destStart + i;
      if (dest < 0 || dest >= out.length) continue;
      let gain = 1;
      if (i < fade) gain = i / fade;
      const tail = length - 1 - i;
      if (tail < fade) gain = Math.min(gain, tail / fade);
      out[dest] += samples[srcStart + i] * gain;
    }
  }
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 1) {
    const scale = 0.95 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= scale;
  }
  return out;
}
