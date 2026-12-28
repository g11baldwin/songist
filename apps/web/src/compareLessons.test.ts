import { compareLessons } from "./compareLessons.ts";
import { displayName, snapshotFromJob, seventhShare, type CompareSnapshot } from "./compareSnapshot.ts";
import type { AnalysisJob } from "./types.ts";

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(seventhShare(["G", "C", "D"]), 0, "triads have no sevenths");
assertEqual(seventhShare(["G", "G7", "Gm7"]), 2 / 3, "two of three are sevenths");

const yours: CompareSnapshot = {
  jobId: "job_you",
  filename: "Lost_5-short.wav",
  durationSec: 11,
  bpm: 83.35,
  key: "G",
  scale: "major",
  lufs: -9.71,
  crestDb: 13.3,
  truePeakDbtp: -1.2,
  width: 0.022,
  lrBalance: 0.03,
  phase: 0.957,
  bandDb: [{ name: "bass", db: -18 }],
  chordLabels: ["G", "C", "D", "Am"],
  stemsPresent: [],
  lyricLines: null,
  vocalPresent: true,
};

const hit: CompareSnapshot = {
  ...yours,
  jobId: "job_hit",
  filename: "radio-hit.wav",
  bpm: 118,
  lufs: -8.2,
  width: 0.11,
  chordLabels: ["G", "G7", "C", "D7", "Em7"],
};

const vsHit = compareLessons(yours, [hit], "pop");
const byId = Object.fromEntries(vsHit.map((a) => [a.id, a]));
assert(byId.tempo.verdict.includes("83.4") || byId.tempo.verdict.includes("83.35") || byId.tempo.verdict.includes("118"), "tempo names both BPMs");
assert(byId.tempo.detail.includes("Slower") || byId.tempo.detail.toLowerCase().includes("slower"), "83 vs 118 is slower");
assert(byId.key.verdict.includes("G major"), "same key called out");
assert(byId.chords.detail.toLowerCase().includes("seventh"), "reference sevenths mentioned");
assert(!vsHit.some((a) => /blinding|billboard|spotify|taylor/i.test(a.detail + a.verdict)), "no named hit");

const namedHit: CompareSnapshot = { ...hit, name: "Radio cut" };
assertEqual(displayName(namedHit), "Radio cut", "saved name wins over filename");
const vsNamed = compareLessons(yours, [namedHit], "pop");
const namedTempo = vsNamed.find((a) => a.id === "tempo");
assert(namedTempo && namedTempo.detail.includes("Radio cut"), "lessons use the saved name");

const vsGenre = compareLessons(yours, [], "pop");
const genreBy = Object.fromEntries(vsGenre.map((a) => [a.id, a]));
assert(genreBy.how.title.toLowerCase().includes("hit") || genreBy.how.verdict.toLowerCase().includes("save"), "empty refs explain how to compare");
assert(genreBy.tempo.detail.includes("95") && genreBy.tempo.detail.includes("128"), "pop BPM envelope");
assert(genreBy.how.detail.toLowerCase().includes("specific song") || genreBy.how.detail.toLowerCase().includes("you choose"), "choose a specific song, not a catalog");

const fakeJob = {
  id: "job_snap",
  audio: { filename: "demo.wav", durationSec: 10, sampleRate: 44100, channels: 2, format: "wav", checksumSha256: null },
  analyses: {
    tempo: { payload: { bpm: 100, constant: true, octaveCandidates: [], beatTimesSec: [] } },
    key: { payload: { key: "C", scale: "major" } },
    loudness: { payload: { integratedLufs: -12, truePeakDbtp: -1, crestDb: 12 } },
    stereo: { payload: { width: 0.1, lrBalance: 0, phaseCorrelation: 0.9 } },
    frequencyTimeline: { payload: { bands: [{ name: "mid", hz: [500, 2000], dbOverTime: [-14, -15] }] } },
    chords: {
      payload: {
        segments: [
          { startSec: 0, endSec: 2, label: "C", root: "C", quality: "maj", confidence: 0.8 },
          { startSec: 2, endSec: 4, label: "G7", root: "G", quality: "7", confidence: 0.7 },
          { startSec: 4, endSec: 5, label: "N.C.", root: null, quality: "none", confidence: 0.2 },
        ],
      },
    },
    lyrics: { payload: { lines: [{ startSec: 0, endSec: 1, text: "hello" }, { startSec: 1, endSec: 2, text: "  " }] } },
    vocals: { payload: { present: true } },
    instrumentation: { payload: { present: [{ id: "vocals", present: true, pan: 0 }] } },
  },
} as unknown as AnalysisJob;

const snap = snapshotFromJob(fakeJob);
assertEqual(snap.bpm, 100, "bpm");
assertEqual(snap.chordLabels.join(","), "C,G7", "N.C. dropped, unique labels");
assertEqual(snap.lyricLines, 1, "blank lyric line ignored");
assertEqual(snap.vocalPresent, true, "vocal present");

console.log("compareLessons tests ok");
