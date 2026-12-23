export const HARM_N = 12;
export const EQ_HZ = [80, 160, 320, 640, 1250, 2500, 5000] as const;
export const DEFAULT_VIBRATO_AMOUNT = 1;

export type StemSoundWindow = {
  startSec: number;
  endSec: number;
  timesSec: number[];
  hz: (number | null)[];
  cents: (number | null)[];
  smoothHz: (number | null)[];
  voiced: boolean[];
};

export type StemSoundPayload = {
  stem: string;
  pitched: boolean;
  f0Hz: number | null;
  note?: string;
  harmonics: number[];
  eqHz: number[];
  pitchHopSec: number;
  measureHopSec: number | null;
  vibrato: { rateHz: number | null; extentCents: number };
  meanAbsCents: number | null;
  window: StemSoundWindow;
  disclaimer: string;
};

export type HarmonicProfile = {
  id: string;
  label: string;
  stem: string;
  f0Hz: number | null;
  harmonics: number[];
  savedAt: string;
};

export type StemSoundParams = {
  cents: number;
  vibratoAmount: number;
  harmonicDb: number[];
  eqDb: number[];
};

export function emptyHarmonicDb(): number[] {
  return Array.from({ length: HARM_N }, () => 0);
}

export function emptyEqDb(): number[] {
  return Array.from({ length: EQ_HZ.length }, () => 0);
}

export function defaultParams(): StemSoundParams {
  return { cents: 0, vibratoAmount: DEFAULT_VIBRATO_AMOUNT, harmonicDb: emptyHarmonicDb(), eqDb: emptyEqDb() };
}

export function centsToRatio(cents: number): number {
  if (!Number.isFinite(cents)) return 1;
  return 2 ** (cents / 1200);
}

export function residualCents(hz: number | null, smoothHz: number | null): number {
  if (hz == null || smoothHz == null || !(hz > 0) || !(smoothHz > 0)) return 0;
  return 1200 * Math.log2(hz / smoothHz);
}

export function lookupAtTime(window: StemSoundWindow | undefined, timeSec: number): {
  hz: number | null;
  cents: number | null;
  smoothHz: number | null;
  residual: number;
} {
  if (!window?.timesSec.length) return { hz: null, cents: null, smoothHz: null, residual: 0 };
  const times = window.timesSec;
  let i = 0;
  while (i + 1 < times.length && times[i + 1] <= timeSec) i += 1;
  const hz = window.hz[i] ?? null;
  const cents = window.cents[i] ?? null;
  const smoothHz = window.smoothHz[i] ?? null;
  return { hz, cents, smoothHz, residual: residualCents(hz, smoothHz) };
}

export function appliedCents(params: StemSoundParams, residual: number): number {
  return params.cents + (params.vibratoAmount - 1) * residual;
}

export function dbToGain(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return 10 ** (db / 20);
}

/** Measured partial after the harmonic slider, for the bar and the listen mix. */
export function scaledHarmonic(measured: number, db: number): number {
  return Math.max(0, measured * dbToGain(db));
}

/** Bar height source: sliders move the gold bar even when that partial was near silent. */
export function harmonicBarLevel(measured: number, db: number): number {
  if (Math.abs(db) <= 0.05) return Math.max(0, measured);
  if (db > 0) return Math.max(measured, 0.08) * dbToGain(db);
  return Math.max(0, measured * dbToGain(db));
}

export function paramsAreDry(params: StemSoundParams): boolean {
  if (Math.abs(params.cents) > 0.05) return false;
  if (Math.abs(params.vibratoAmount - 1) > 0.01) return false;
  if (params.harmonicDb.some((v) => Math.abs(v) > 0.05)) return false;
  if (params.eqDb.some((v) => Math.abs(v) > 0.05)) return false;
  return true;
}

const PROFILE_KEY = "songist.stemHarmonics";

export function readHarmonicProfiles(): HarmonicProfile[] {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is HarmonicProfile => {
      return Boolean(row && typeof row === "object" && Array.isArray((row as HarmonicProfile).harmonics));
    });
  } catch {
    return [];
  }
}

export function saveHarmonicProfile(profile: HarmonicProfile): HarmonicProfile[] {
  const next = [profile, ...readHarmonicProfiles().filter((row) => row.id !== profile.id)].slice(0, 12);
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  return next;
}

export function eqLabel(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)}k`;
  return `${hz}`;
}
