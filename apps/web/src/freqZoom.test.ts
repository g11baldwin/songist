import {
  applyTimelineWheel,
  clampPan,
  lanePointerIntent,
  edgeScrollVelocity,
  fmtWindow,
  laneBox,
  nowPivot,
  panToPlaceTime,
  playheadOffscreen,
  playheadPctClamped,
  playheadPctInWindow,
  stepEdgeScroll,
  timeAtRatio,
  visibleRange,
  wheelIntent,
  windowTicks,
  zoomAnchor,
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
assertClose(playheadPctClamped(10, 20, 40) ?? -1, 0, "off-left clamps to 0");
assertClose(playheadPctClamped(50, 20, 40) ?? -1, 100, "off-right clamps to 100");
assertClose(playheadPctClamped(30, 20, 40) ?? -1, 50, "inside still mid");
assertEqual(playheadOffscreen(10, 20, 40), "before", "before");
assertEqual(playheadOffscreen(50, 20, 40), "after", "after");
assertEqual(playheadOffscreen(30, 20, 40), null, "inside not offscreen");
assertClose(nowPivot(30, 20, 40) ?? -1, 0.5, "now mid-window is pivot 0.5");
assertClose(nowPivot(0, 0, 80) ?? -1, 0, "now at song start is left pivot");
assertEqual(nowPivot(10, 20, 40), null, "off-screen now has no pivot");

const keepNow = zoomAround(1, 0, 4, nowPivot(0, 0, 80) ?? 0.5, 128);
assertClose(keepNow.zoom, 4, "zoom in around now");
assertClose(keepNow.pan, 0, "now at 0 stays at left of window");

assertClose(zoomAnchor(0, 0, 80, 80, 0.5), 0, "full song with now at start uses playhead, not mid");
assertClose(zoomAnchor(80, 0, 80, 80, 0.5), 1, "full song with now at end uses playhead");
assertClose(zoomAnchor(30, 20, 40, 80), 0.5, "now in view is the pivot");
assertClose(zoomAnchor(50, 0, 20, 80, 0.5), 0, "scrolled to start keeps left even if pointer is mid");
assertClose(zoomAnchor(10, 60, 80, 80, 0.5), 1, "scrolled to end keeps right");
assertClose(zoomAnchor(10, 20, 40, 80, 0.25), 0.25, "mid-song window uses pointer when now is off-screen");
assertClose(zoomAnchor(10, 20, 40, 80), 0.5, "mid-song window defaults to center");

const zoomAtStart = zoomAround(2, 0, 2, zoomAnchor(50, 0, 40, 80, 0.5), 128);
assertClose(zoomAtStart.zoom, 4, "zoom in while looking at start");
assertClose(zoomAtStart.pan, 0, "start stays on screen — not the old mid-window pan");
const zoomAtEnd = zoomAround(2, 0.5, 2, zoomAnchor(10, 40, 80, 80, 0.5), 128);
assertClose(zoomAtEnd.zoom, 4, "zoom in while looking at end");
assertClose(zoomAtEnd.pan, 0.75, "end stays on screen");

assertEqual(wheelIntent({ deltaX: 40, deltaY: 2 }), "pan", "sideways wheel pans");
assertEqual(wheelIntent({ deltaX: 0, deltaY: -12 }), "zoom", "vertical wheel zooms");
assertEqual(wheelIntent({ deltaX: 0, deltaY: 12, shiftKey: true }), "pan", "shift-wheel pans");
assertEqual(wheelIntent({ deltaX: 40, deltaY: 2, ctrlKey: true }), "zoom", "pinch/ctrl still zooms");

const wheeledPan = applyTimelineWheel(4, 0.25, 80, 30, { deltaX: 40, deltaY: 0 }, 0.5, 400, 128);
assertClose(wheeledPan.zoom, 4, "horizontal wheel does not zoom");
assertEqual(wheeledPan.pan > 0.25, true, "scroll right shows later time");
const wheeledZoomStart = applyTimelineWheel(2, 0, 80, 50, { deltaX: 0, deltaY: -10 }, 0.5, 400, 128);
assertEqual(wheeledZoomStart.zoom > 2, true, "vertical wheel zooms in");
assertClose(wheeledZoomStart.pan, 0, "zoom in at song start stays at start");
const playheadBeatsPointer = applyTimelineWheel(1, 0, 80, 0, { deltaX: 0, deltaY: -10 }, 0.5, 400, 128);
assertClose(playheadBeatsPointer.pan, 0, "playhead at start beats mid-lane pointer");
const expectedNow = zoomAround(1, 0, 1.18, 0.5, 128);
const midNow = applyTimelineWheel(1, 0, 80, 40, { deltaX: 0, deltaY: -10 }, 0, 400, 128);
assertClose(midNow.zoom, expectedNow.zoom, "playhead mid uses same zoom factor");
assertClose(midNow.pan, expectedNow.pan, "playhead mid beats pointer at left edge");
const shiftPan = applyTimelineWheel(4, 0.25, 80, 30, { deltaX: 0, deltaY: 40, shiftKey: true }, 0.5, 400, 128);
assertClose(shiftPan.zoom, 4, "shift-wheel does not zoom");
assertEqual(shiftPan.pan > 0.25, true, "shift-wheel down pans later");

assertEqual(edgeScrollVelocity(0.5), 0, "center does not scroll");
assertEqual(edgeScrollVelocity(0.2) === 0, true, "outside 8% margin is still");
assertEqual(edgeScrollVelocity(0) < 0, true, "left edge scrolls earlier");
assertEqual(edgeScrollVelocity(1) > 0, true, "right edge scrolls later");
assertEqual(Math.abs(edgeScrollVelocity(0)) > Math.abs(edgeScrollVelocity(0.04)), true, "harder into the edge is faster");

const placed = panToPlaceTime(4, 40, 80, 1);
assertClose(placed, 0.25, "place t=40 at right edge of 20s window");
const placedLeft = panToPlaceTime(4, 40, 80, 0);
assertClose(placedLeft, 0.5, "place t=40 at left edge");

const leftStep = stepEdgeScroll(4, 0.25, 80, 0, 0.2);
assertEqual(leftStep.scrolled, true, "left hold moves pan");
assertEqual(leftStep.pan < 0.25, true, "left hold pans earlier");
assertEqual(leftStep.timeSec < 20, true, "left hold seeks earlier than window start 20");
const midStep = stepEdgeScroll(4, 0.25, 80, 0.5, 0.2);
assertEqual(midStep.scrolled, false, "mid pointer does not pan");
assertClose(midStep.timeSec, 30, "mid pointer seeks mid-window");
const startClamp = stepEdgeScroll(4, 0, 80, 0, 1);
assertClose(startClamp.pan, 0, "cannot pan before 0");
assertClose(startClamp.timeSec, 0, "seeks song start");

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

assertEqual(lanePointerIntent(true, false), "select", "tap on chord selects, does not seek");
assertEqual(lanePointerIntent(false, false), "seek", "tap on empty lane seeks");
assertEqual(lanePointerIntent(true, true), "scrub", "drag from a chord still seeks");
assertEqual(lanePointerIntent(false, true), "scrub", "drag on empty lane seeks");

console.log("freqZoom.test.ts ok");
