import { applyLyricLineEdits, lyricEditKeys, overlayLyricEdits } from "./lyricEdit.ts";
import type { AnalysisJob, LyricsPayload, ModuleStatus } from "./types.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (JSON.stringify(got) !== JSON.stringify(expected)) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function blank(status: ModuleStatus = "complete") {
  return { status, confidence: null, engine: null, payload: null };
}

function lyricsPayload(partial: Partial<LyricsPayload> = {}): LyricsPayload {
  return {
    text: "Hello darkness",
    language: "en",
    source: "vocals",
    disclaimer: "Speech-to-text from the vocal stem, not a licensed lyric sheet.",
    lines: [
      { startSec: 0.4, endSec: 2.1, text: "Hello darkness" },
      { startSec: 2.1, endSec: 4.8, text: "my old friend" },
    ],
    ...partial,
  };
}

function jobWithLyrics(id: string, payload: LyricsPayload | null, status: ModuleStatus = "complete"): AnalysisJob {
  return {
    id,
    createdAt: "2026-12-16T00:00:00Z",
    status: "complete",
    error: null,
    audio: {
      filename: "mix.wav",
      durationSec: 10,
      sampleRate: 44100,
      channels: 2,
      format: "wav",
      checksumSha256: null,
    },
    engine: { version: "0.2.0", modules: [] },
    analyses: {
      frequencyTimeline: blank(),
      tempo: blank(),
      key: blank(),
      stereo: blank(),
      loudness: blank(),
      chords: blank(),
      stems: blank(),
      instrumentation: blank(),
      vocals: blank(),
      tabs: blank(),
      lyrics: { status, confidence: 0.7, engine: { name: "base", version: "0.2.0" }, payload },
    },
  };
}

const captured = jobWithLyrics("job_a", lyricsPayload());
const withWords = jobWithLyrics(
  "job_a",
  lyricsPayload({
    lines: [
      {
        startSec: 0.4,
        endSec: 2.1,
        text: "Hello darkness",
        words: [{ startSec: 0.4, endSec: 0.9, text: "Hello" }],
      },
      { startSec: 2.1, endSec: 4.8, text: "my old friend" },
    ],
  }),
);
const rewritten = applyLyricLineEdits(withWords, ["Hello darkness", "my old pal"]);
assertEqual(rewritten.analyses.lyrics?.payload?.lines[1].words, undefined, "changed line drops word times");

const saved = applyLyricLineEdits(captured, ["Hello darkness", "my old pal"]);

assertEqual(saved.analyses.lyrics?.payload?.edited, true, "save marks edited");
assertEqual(saved.analyses.lyrics?.payload?.lines[1].text, "my old pal", "second line text");
assertEqual(saved.analyses.lyrics?.payload?.lines[1].startSec, 2.1, "timestamps kept");
assertEqual(saved.analyses.lyrics?.payload?.text, "Hello darkness my old pal", "joined text");
assertEqual(captured.analyses.lyrics?.payload?.lines[1].text, "my old friend", "original job unchanged");

const trimmed = applyLyricLineEdits(captured, ["  Hello   darkness  ", "my old friend"]);
assertEqual(trimmed.analyses.lyrics?.payload?.lines[0].text, "Hello darkness", "collapse whitespace");

const apiAgain = jobWithLyrics("job_a", lyricsPayload());
const restored = overlayLyricEdits(apiAgain, saved);
assertEqual(restored.analyses.lyrics?.payload?.lines[1].text, "my old pal", "overlay keeps save");
assertEqual(restored.analyses.lyrics?.payload?.edited, true, "overlay marks edited");

assertEqual(
  overlayLyricEdits(apiAgain, jobWithLyrics("job_b", lyricsPayload({ edited: true, text: "nope", lines: [] }))).analyses
    .lyrics?.payload?.lines[1].text,
  "my old friend",
  "other job snapshot ignored",
);

assertEqual(
  overlayLyricEdits(saved, jobWithLyrics("job_a", lyricsPayload({ edited: true, text: "stale", lines: [] }))).analyses
    .lyrics?.payload?.text,
  "Hello darkness my old pal",
  "incoming edited payload wins",
);

const pending = jobWithLyrics("job_a", null, "running");
assertEqual(overlayLyricEdits(pending, saved).analyses.lyrics?.payload, null, "do not overlay onto running capture");

const otherSong = jobWithLyrics("job_b", lyricsPayload());
assertEqual(
  overlayLyricEdits(apiAgain, otherSong, {
    job_a: { jobId: "job_a", payload: saved.analyses.lyrics!.payload! },
  }).analyses.lyrics?.payload?.lines[1].text,
  "my old pal",
  "per-job store survives lastJob becoming another song",
);

const sameMix = jobWithLyrics("job_d", lyricsPayload());
sameMix.audio.checksumSha256 = "abc123";
assertEqual(
  overlayLyricEdits(sameMix, otherSong, {
    "sha:abc123": { jobId: "job_a", checksumSha256: "abc123", payload: saved.analyses.lyrics!.payload! },
  }).analyses.lyrics?.payload?.lines[1].text,
  "my old pal",
  "checksum store follows the mix",
);

assertEqual(lyricEditKeys(sameMix).includes("sha:abc123"), true, "checksum key");

const textOnly = jobWithLyrics("job_a", lyricsPayload({ lines: [], text: "Hello darkness" }));
const textSaved = applyLyricLineEdits(textOnly, ["Hello darkness my old pal"]);
assertEqual(textSaved.analyses.lyrics?.payload?.text, "Hello darkness my old pal", "text-only sheet");
assertEqual(textSaved.analyses.lyrics?.payload?.lines.length, 0, "no invented timed lines");

assertEqual(applyLyricLineEdits(pending, ["x"]), pending, "incomplete lyrics unchanged");

console.log("lyricEdit tests ok");
