import {
  clampPan,
  fmtWindow,
  laneBox,
  playheadPctInWindow,
  timeAtRatio,
  visibleRange,
  windowTicks,
  zoomAround,
} from "./freqZoom.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assertClose(got: number, expected: number, label: string, eps = 1e-9): void {
  if (Math.abs(got - expected) > eps) {
    throw new Error(`${label}: got ${got} expected ${expected}`);
  }
}

const full = visibleRange(1, 0, 80);
assertClose(full.start, 0, "full window start");
assertClose(full.end, 80, "full window end");

const zoomed = visibleRange(4, 0.25, 80);
assertClose(zoomed.start, 20, "4x pan 0.25 start");
assertClose(zoomed.end, 40, "4x pan 0.25 end");

const inside = laneBox(24, 28, 20, 40);
assertEqual(inside !== null, true, "inside lane exists");
assertClose(inside!.leftPct, 20, "inside left 4s of 20s window");
assertClose(inside!.widthPct, 20, "inside width");

const clippedLeft = laneBox(10, 24, 20, 40);
assertEqual(clippedLeft !== null, true, "left clip exists");
assertClose(clippedLeft!.leftPct, 0, "left clip starts at 0");
assertClose(clippedLeft!.widthPct, 20, "left clip remaining 4s");

const clippedRight = laneBox(36, 50, 20, 40);
assertEqual(clippedRight !== null, true, "right clip exists");
assertClose(clippedRight!.leftPct, 80, "right clip left");
assertClose(clippedRight!.widthPct, 20, "right clip remaining 4s");

assertEqual(laneBox(0, 5, 20, 40), null, "fully left of window");
assertEqual(laneBox(50, 60, 20, 40), null, "fully right of window");
assertEqual(laneBox(10, 12, 12, 12), null, "zero span window");

assertClose(playheadPctInWindow(30, 20, 40) ?? -1, 50, "playhead mid-window");
assertEqual(playheadPctInWindow(10, 20, 40), null, "playhead before window");
assertEqual(playheadPctInWindow(50, 20, 40), null, "playhead after window");

assertClose(timeAtRatio(0, 4, 0.25, 80), 20, "click left edge of zoomed lane");
assertClose(timeAtRatio(0.5, 4, 0.25, 80), 30, "click middle of zoomed lane");
assertClose(timeAtRatio(1, 4, 0.25, 80), 40, "click right edge of zoomed lane");
assertClose(timeAtRatio(0.5, 1, 0, 80), 40, "full-song click is still mid-song");
assertClose(timeAtRatio(-1, 1, 0, 80), 0, "clamp low");
assertClose(timeAtRatio(2, 1, 0, 80), 80, "clamp high");

assertEqual(fmtWindow(0), "0:00.0", "fmt 0");
assertEqual(fmtWindow(65.24), "1:05.2", "fmt 65.24");

const ticks = windowTicks(20, 40, 4);
assertEqual(ticks.includes(25), true, "tick 25");
assertEqual(ticks.includes(30), true, "tick 30");
assertEqual(ticks.includes(35), true, "tick 35");
assertEqual(ticks.includes(20), false, "no tick on left edge (label would clip)");

const around = zoomAround(1, 0, 4, 0.5, 128);
assertClose(around.zoom, 4, "zoomAround 4x");
assertClose(around.pan, 0.375, "zoomAround keeps 0.5 pivot");
assertClose(clampPan(4, 0.9), 0.75, "clamp pan so window stays in song");

const fullSong = laneBox(10, 11.2, 0, 120);
assertClose(fullSong!.widthPct, 1, "1.2s chord is 1% of the whole song");
const closeUp = laneBox(10, 11.2, 0, 15);
assertClose(closeUp!.widthPct, 8, "same chord is 8% of an 8× / 15s window — past the 4% label threshold");

console.log("freqZoom.test.ts ok");
