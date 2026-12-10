import { hatsFor, lessonInputFrom, mixAttributes, nowCallout, seriesIndex } from "./mixLessons.ts";
import type { Band, LoudnessPayload, StereoPayload } from "./types.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

assertEqual(seriesIndex([0, 1, 2, 3], 0, 4), 0, "start");
assertEqual(seriesIndex([0, 1, 2, 3], 4, 4), 3, "end");
assertEqual(seriesIndex([0, 1, 2, 3], 2, 4), 2, "mid");
assertEqual(seriesIndex([], 1, 4), 0, "empty");

const lost5: StereoPayload = {
  width: 0.022,
  lrBalance: 0.03,
  phaseCorrelation: 0.957,
  panOverTime: [0, 0.02],
  bands: [
    { name: "sub", hz: [20, 60], width: 0.008 },
    { name: "bass", hz: [60, 250], width: 0.012 },
    { name: "low-mid", hz: [250, 500], width: 0.02 },
    { name: "mid", hz: [500, 2000], width: 0.03 },
    { name: "high-mid", hz: [2000, 4000], width: 0.05 },
    { name: "presence", hz: [4000, 6000], width: 0.08 },
    { name: "air", hz: [6000, 20000], width: 0.12 },
  ],
};

const loudness: LoudnessPayload = {
  integratedLufs: -9.71,
  truePeakDbtp: -1.2,
  rmsDb: -14.5,
  crestDb: 13.3,
};

const bands: Band[] = [
  { name: "sub", hz: [20, 60], dbOverTime: [-28] },
  { name: "bass", hz: [60, 250], dbOverTime: [-18] },
  { name: "low-mid", hz: [250, 500], dbOverTime: [-16] },
  { name: "mid", hz: [500, 2000], dbOverTime: [-14] },
  { name: "high-mid", hz: [2000, 4000], dbOverTime: [-18] },
  { name: "presence", hz: [4000, 6000], dbOverTime: [-22] },
  { name: "air", hz: [6000, 20000], dbOverTime: [-30] },
];

const attrs = mixAttributes(lessonInputFrom(lost5, loudness, bands));
const byId = Object.fromEntries(attrs.map((a) => [a.id, a]));

assert(byId.foundation.kind === "strength", "centered mix is a strength");
assert(byId.foundation.verdict.includes("typical"), "typical copy");
assert(byId["width-bands"].kind === "strength", "bass narrower than air");
assert(byId.mono.kind === "strength", "high phase is mono compatible");
assert(byId.stage.kind === "strength", "even L/R");
assert(byId.tone.kind === "strength", "usable tonal shape");
assert(byId.loudness.verdict.includes("Loud"), "Lost_5 is a loud master");

const wide = mixAttributes({
  width: 0.55,
  lrBalance: -0.2,
  phaseCorrelation: 0.05,
  widthByBand: [
    { name: "bass", width: 0.4 },
    { name: "air", width: 0.1 },
  ],
  integratedLufs: -7.2,
  truePeakDbtp: 0.3,
  crestDb: 6.1,
  bandDb: [
    { name: "bass", db: -22 },
    { name: "low-mid", db: -8 },
    { name: "mid", db: -16 },
    { name: "presence", db: -18 },
  ],
});
assert(
  wide.every((a) => a.kind !== "strength" || a.id === "missing") || wide.some((a) => a.kind === "watch"),
  "problem mix has watches",
);
assert(wide.find((a) => a.id === "width-bands")?.kind === "watch", "bass wider than air is a watch");
assert(wide.find((a) => a.id === "mono")?.kind === "watch", "uncorrelated phase is a watch");
assert(wide.find((a) => a.id === "tone")?.kind === "watch", "muddy low-mids");

const oldStereo: StereoPayload = {
  width: 0.022,
  lrBalance: 0.03,
  phaseCorrelation: 0.957,
  panOverTime: [0, 0.01],
};
const oldAttrs = mixAttributes(lessonInputFrom(oldStereo, { integratedLufs: -14, truePeakDbtp: -1 }, null));
assert(oldAttrs.some((a) => a.id === "foundation" && a.kind === "strength"), "old jobs still get lessons");
assert(!oldAttrs.some((a) => a.id === "width-bands"), "no band series on old schema");

const hats = hatsFor(byId.foundation);
assert(hats.write.includes("center"), "write hat mentions center");
assert(hats.engineer.length > 20, "engineer hat");
assert(hats.produce.length > 20, "produce hat");

const lift = nowCallout({ nowWidth: 0.03, meanWidth: 0.02, nowLevel: -8, meanLevel: -14, nowPhase: 0.9 });
assert(lift?.title.includes("lift"), "level lift callout");
const sides = nowCallout({ nowWidth: 0.12, meanWidth: 0.03, nowLevel: -14, meanLevel: -14, nowPhase: 0.9 });
assert(sides?.title.includes("Sides"), "width callout");

console.log("mixLessons tests ok");
