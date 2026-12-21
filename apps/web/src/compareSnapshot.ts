import { meanDb } from "./mixLessons.ts";
import type { AnalysisJob } from "./types";

export type CompareGenre = "unspecified" | "pop" | "rock" | "country" | "hip-hop" | "r&b" | "folk";

export const COMPARE_GENRES: { id: CompareGenre; label: string }[] = [
  { id: "unspecified", label: "Any / unspecified" },
  { id: "pop", label: "Pop" },
  { id: "rock", label: "Rock" },
  { id: "country", label: "Country" },
  { id: "hip-hop", label: "Hip-hop" },
  { id: "r&b", label: "R&B" },
  { id: "folk", label: "Folk / singer-songwriter" },
];

/** Typical commercial ranges — teaching envelopes, not a named hit. */
export type GenreEnvelope = {
  bpm: [number, number];
  lufs: [number, number];
  width: [number, number];
  phaseMin: number;
};

export const GENRE_ENVELOPES: Record<CompareGenre, GenreEnvelope> = {
  unspecified: { bpm: [80, 130], lufs: [-14, -8], width: [0.04, 0.22], phaseMin: 0.7 },
  pop: { bpm: [95, 128], lufs: [-10, -7], width: [0.05, 0.2], phaseMin: 0.75 },
  rock: { bpm: [90, 140], lufs: [-11, -8], width: [0.06, 0.25], phaseMin: 0.7 },
  country: { bpm: [72, 120], lufs: [-13, -9], width: [0.04, 0.18], phaseMin: 0.8 },
  "hip-hop": { bpm: [70, 105], lufs: [-11, -7], width: [0.05, 0.22], phaseMin: 0.65 },
  "r&b": { bpm: [60, 100], lufs: [-12, -8], width: [0.05, 0.2], phaseMin: 0.7 },
  folk: { bpm: [70, 110], lufs: [-16, -11], width: [0.03, 0.16], phaseMin: 0.8 },
};

export type CompareSnapshot = {
  jobId: string;
  filename: string;
  name?: string | null;
  durationSec: number | null;
  bpm: number | null;
  key: string | null;
  scale: string | null;
  lufs: number | null;
  crestDb: number | null;
  truePeakDbtp: number | null;
  width: number | null;
  lrBalance: number | null;
  phase: number | null;
  bandDb: { name: string; db: number }[];
  chordLabels: string[];
  stemsPresent: { id: string; present: boolean; pan: number | null }[];
  lyricLines: number | null;
  vocalPresent: boolean | null;
  melody?: { stem: string; noteCount: number; midiLow: number; midiHigh: number } | null;
};

export function snapshotFromJob(job: AnalysisJob): CompareSnapshot {
  const tempo = job.analyses.tempo?.payload;
  const key = job.analyses.key?.payload;
  const loud = job.analyses.loudness?.payload;
  const stereo = job.analyses.stereo?.payload;
  const bands = job.analyses.frequencyTimeline?.payload?.bands ?? [];
  const chords = job.analyses.chords?.payload?.segments ?? [];
  const labels = [
    ...new Set(chords.filter((seg) => seg.quality !== "none").map((seg) => seg.label)),
  ];
  const present = job.analyses.instrumentation?.payload?.present ?? [];
  const lines = job.analyses.lyrics?.payload?.lines;
  const vocals = job.analyses.vocals?.payload;
  const tabs = job.analyses.tabs?.payload?.stems;
  const melodyStem = tabs?.vocals?.notes?.length
    ? tabs.vocals
    : tabs?.guitar?.notes?.length
      ? tabs.guitar
      : tabs?.other?.notes?.length
        ? tabs.other
        : null;
  const midis = melodyStem?.notes?.map((note) => note.midi) ?? [];
  const melody =
    melodyStem && midis.length
      ? {
          stem: melodyStem.stem,
          noteCount: midis.length,
          midiLow: Math.min(...midis),
          midiHigh: Math.max(...midis),
        }
      : null;
  return {
    jobId: job.id,
    filename: job.audio.filename,
    durationSec: job.audio.durationSec,
    bpm: tempo?.bpm ?? null,
    key: key?.key ?? null,
    scale: key?.scale ?? null,
    lufs: loud?.integratedLufs ?? null,
    crestDb: loud?.crestDb ?? null,
    truePeakDbtp: loud?.truePeakDbtp ?? null,
    width: stereo?.width ?? null,
    lrBalance: stereo?.lrBalance ?? null,
    phase: stereo?.phaseCorrelation ?? null,
    bandDb: bands.map((band) => ({ name: band.name, db: meanDb(band.dbOverTime) })),
    chordLabels: labels,
    stemsPresent: present.map((item) => ({
      id: item.id,
      present: item.present,
      pan: item.pan ?? null,
    })),
    lyricLines: lines ? lines.filter((line) => line.text.trim()).length : null,
    vocalPresent: vocals ? vocals.present : null,
    melody,
  };
}

export function displayName(snap: CompareSnapshot): string {
  const named = snap.name?.trim();
  if (named) return named;
  const slash = Math.max(snap.filename.lastIndexOf("/"), snap.filename.lastIndexOf("\\"));
  return snap.filename.slice(slash + 1) || snap.filename || "Reference";
}

export function keyLabel(snap: CompareSnapshot): string {
  if (!snap.key) return "—";
  return snap.scale ? `${snap.key} ${snap.scale}` : snap.key;
}

export function seventhShare(labels: string[]): number {
  if (!labels.length) return 0;
  const n = labels.filter((label) => /7$/.test(label) || label.includes("maj7")).length;
  return n / labels.length;
}
