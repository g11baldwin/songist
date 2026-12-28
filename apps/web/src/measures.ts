/** Spectrogram downbeats already treat every 4th beat as a barline. No time signature in analysis. */
export const BEATS_PER_BAR = 4;

export type MeasureMark = {
  startSec: number;
  number: number;
};

export type BeatMark = {
  startSec: number;
  downbeat: boolean;
  measure: number;
  beatInBar: number;
};

/** Prefer detected beat times; otherwise a regular grid from BPM. Empty if neither is usable. */
export function beatGrid(
  beatTimesSec: number[] | null | undefined,
  bpm: number | null | undefined,
  durationSec: number,
): number[] {
  const cap = durationSec > 0 ? durationSec : Number.POSITIVE_INFINITY;
  const detected = (beatTimesSec ?? []).filter(
    (t) => Number.isFinite(t) && t >= 0 && t < cap - 1e-6,
  );
  if (detected.length >= 2) return detected;
  if (bpm && bpm > 20 && bpm < 300 && durationSec > 0) {
    const step = 60 / bpm;
    const out: number[] = [];
    for (let i = 0; i * step < durationSec - 1e-6; i += 1) {
      out.push(Math.round(i * step * 1000) / 1000);
    }
    return out;
  }
  return detected;
}

export function measureMarks(beats: number[], beatsPerBar = BEATS_PER_BAR): MeasureMark[] {
  if (!beats.length) return [];
  const out: MeasureMark[] = [];
  for (let i = 0; i < beats.length; i += beatsPerBar) {
    out.push({ startSec: beats[i], number: out.length + 1 });
  }
  return out;
}

export function beatMarks(beats: number[], beatsPerBar = BEATS_PER_BAR): BeatMark[] {
  return beats.map((t, i) => {
    const beatInBar = (i % beatsPerBar) + 1;
    return {
      startSec: t,
      downbeat: beatInBar === 1,
      measure: Math.floor(i / beatsPerBar) + 1,
      beatInBar,
    };
  });
}

/** Hide inner-beat ticks when a bar would be narrower than this percent of the window. */
export function showInnerBeats(beats: number[], viewStart: number, viewEnd: number, minPct = 1.4): boolean {
  const span = viewEnd - viewStart;
  if (!(span > 0) || beats.length < 2) return false;
  const step = beats[1] - beats[0];
  if (!(step > 0)) return false;
  return (step / span) * 100 >= minPct;
}
