import {
  appliedCents,
  centsToRatio,
  dbToGain,
  defaultParams,
  eqLabel,
  lookupAtTime,
  paramsAreDry,
  residualCents,
  harmonicBarLevel,
  scaledHarmonic,
} from "./stemSound.ts";

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
}

assert(Math.abs(centsToRatio(0) - 1) < 1e-9, "0 cents is unity");
assert(centsToRatio(1200) === 2, "+1 octave doubles");
assert(Math.abs(residualCents(440, 440)) < 1e-9, "in tune residual 0");
assert(residualCents(440 * 2 ** (50 / 1200), 440) > 40, "sharp residual");
assertEqual(eqLabel(80), "80", "Hz label");
assertEqual(eqLabel(1250), "1.3k", "kHz label");

const dry = defaultParams();
assert(Math.abs(dbToGain(0) - 1) < 1e-9, "0 dB is unity");
assert(Math.abs(dbToGain(6) - 2) < 0.02, "+6 dB doubles");
assertEqual(scaledHarmonic(0.5, 0), 0.5, "0 dB keeps measured bar");
assert(scaledHarmonic(0.5, 6) > 0.9, "boost raises bar");
assert(scaledHarmonic(0.5, -6) < 0.3, "cut lowers bar");
assert(harmonicBarLevel(0.5, 0) === 0.5, "idle bar is measured");
assert(harmonicBarLevel(0, 12) > 0.2, "boost on a quiet partial still grows the bar");
assert(harmonicBarLevel(0.5, -12) < 0.15, "cut shrinks the bar");
assert(paramsAreDry(dry), "defaults are dry");
assert(!paramsAreDry({ ...dry, cents: 12 }), "cents is wet");
assert(!paramsAreDry({ ...dry, vibratoAmount: 0 }), "flatten vibrato is wet");

const window = {
  startSec: 0,
  endSec: 1,
  timesSec: [0, 0.001, 0.002],
  hz: [196, 200, 198],
  cents: [0, 20, 10],
  smoothHz: [196, 196, 196],
  voiced: [true, true, true],
};
assertEqual(lookupAtTime(window, 0.0015).hz, 200, "lookup nearest frame");
assert(appliedCents({ ...dry, vibratoAmount: 0 }, 20) === -20, "flatten inverts residual");
assert(appliedCents({ ...dry, vibratoAmount: 1 }, 20) === 0, "amount 1 keeps original vibrato");
console.log("stemSound.test.ts ok");
