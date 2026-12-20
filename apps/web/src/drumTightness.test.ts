import { formatTightness, planGrains, shiftSec, nudgeChannel, MAX_NUDGE_SEC, shouldFetchDrumPocket } from "./drumTightness.ts";
import type { DrumOnset } from "./drumTightness.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assertClose(got: number, expected: number, label: string, eps = 1e-6): void {
  if (Math.abs(got - expected) > eps) {
    throw new Error(`${label}: got ${got} expected ${expected}`);
  }
}

const late: DrumOnset = { timeSec: 1.02, nearestBeatSec: 1.0, offsetMs: 20 };

assertEqual(formatTightness(0), "As recorded", "original label");
assertEqual(formatTightness(1), "Closer to the meter 100%", "on-meter label");
assertEqual(formatTightness(-0.5), "Farther from the meter 50%", "off-meter label");

assertClose(shiftSec(late, 1), -0.02, "tighter pulls toward the beat");
assertClose(shiftSec(late, -1), MAX_NUDGE_SEC, "full-scale farther travels the cap, not the residual");
assertClose(shiftSec({ timeSec: 0, nearestBeatSec: 0.5, offsetMs: -500 }, 1), MAX_NUDGE_SEC, "cap large pulls");
assertClose(
  shiftSec({ timeSec: 1.16, nearestBeatSec: 1.0, offsetMs: 160 }, 1),
  -0.16,
  "160 ms late can pull the full residual now that the cap is 250 ms",
);
assertEqual(MAX_NUDGE_SEC, 0.25, "full-scale cap is 250 ms");

const grains = planGrains(
  [
    { timeSec: 0.5, nearestBeatSec: 0.5, offsetMs: 0 },
    { timeSec: 1.02, nearestBeatSec: 1.0, offsetMs: 20 },
  ],
  2,
  1,
);
assertEqual(grains.length, 2, "two grains");
assertClose(grains[1].destStartSec, grains[1].srcStartSec - 0.02, "second grain dest is earlier", 1e-4);

const sr = 1000;
const samples = new Float32Array(2000);
samples[1020] = 1;
const nudged = nudgeChannel(samples, sr, planGrains([late], 2, 1));
let peakAt = 0;
let peak = 0;
for (let i = 0; i < nudged.length; i++) {
  if (Math.abs(nudged[i]) > peak) {
    peak = Math.abs(nudged[i]);
    peakAt = i;
  }
}
if (peakAt >= 1020) {
  throw new Error(`tighter should move the hit earlier, peak at ${peakAt}`);
}

const veryLate: DrumOnset = { timeSec: 1.16, nearestBeatSec: 1.0, offsetMs: 160 };
const wide = new Float32Array(3000);
wide[1160] = 1;
const pulled = nudgeChannel(wide, sr, planGrains([veryLate], 3, 1));
let pulledAt = 0;
let pulledPeak = 0;
for (let i = 0; i < pulled.length; i++) {
  if (Math.abs(pulled[i]) > pulledPeak) {
    pulledPeak = Math.abs(pulled[i]);
    pulledAt = i;
  }
}
assertClose(pulledAt, 1000, "160 ms late hit lands on the beat at full closer", 8);

const fartherGrains = planGrains([late], 2, -1);
assertClose(fartherGrains[0].destStartSec, fartherGrains[0].srcStartSec + MAX_NUDGE_SEC, "full-scale farther is a 250 ms push", 1e-4);

assertEqual(
  shouldFetchDrumPocket({ analyses: { tempo: { status: "pending" }, decode: { status: "complete" } } }),
  false,
  "no pocket fetch before tempo",
);
assertEqual(
  shouldFetchDrumPocket({ analyses: { tempo: { status: "complete" }, decode: { status: "complete" } } }),
  true,
  "pocket fetch when mix PCM should exist",
);
assertEqual(
  shouldFetchDrumPocket({ analyses: { tempo: { status: "complete" }, stems: { status: "complete" } } }),
  true,
  "pocket fetch when drums stem should exist",
);

console.log("drumTightness tests ok");
