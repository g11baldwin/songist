import { hzChipLabel, hzViewPresets } from "./freqHz.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

const at44k = hzViewPresets(22050);
assert(at44k.includes(1000), "1 kHz chip on a 44.1k mix");
assert(at44k.includes(4000), "4 kHz chip");
assert(at44k.includes(8000), "8 kHz chip");
assert(at44k[0] === 1000, "1 kHz is the tightest view");
assert(!hzViewPresets(1500).includes(4000), "drop chips above nyquist");
assertEqual(hzViewPresets(0).length, 0, "no nyquist");
assertEqual(hzChipLabel(1000), "1 kHz", "1 kHz label");
assertEqual(hzChipLabel(4000), "4 kHz", "4 kHz label");
assertEqual(hzChipLabel(22050), "22 kHz", "nyquist label");

console.log("freqHz.test.ts ok");
