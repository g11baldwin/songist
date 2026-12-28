export type JobStatus = "queued" | "running" | "complete" | "failed";
export type ModuleStatus = "pending" | "running" | "complete" | "skipped" | "failed";

export type EngineInfo = {
  name: string;
  version: string;
  device?: string;
};

export type StemName = "vocals" | "drums" | "bass" | "guitar" | "piano" | "other";

export type OtherLabel = {
  id: string;
  label: string;
  confidence: number;
};

export type Band = {
  name: string;
  hz: [number, number];
  dbOverTime: number[];
};

export type FrequencySurface = {
  freqMinHz: number;
  freqMaxHz: number;
  dbMin: number;
  dbMax: number;
  freqAxis?: "linear" | "log";
  fftSize?: number;
  hopLength?: number;
  binHz?: number;
  db: number[][];
};

export type StemFrequencyPayload = {
  hopLength: number;
  sampleRate: number;
  fftSize: number;
  freqAxis: string;
  dbMin: number;
  dbMax: number;
  timeHopSec: number;
  image: { path: string; width: number; height: number };
  bands: Band[];
  surface?: FrequencySurface;
};

export type FrequencyPayload = StemFrequencyPayload & {
  stems?: Partial<Record<StemName, StemFrequencyPayload>>;
};

export type TempoPayload = {
  bpm: number;
  constant: boolean;
  tempoStd?: number;
  octaveCandidates: number[];
  beatTimesSec: number[];
  source?: "mix" | "drums";
};

export type KeyPayload = {
  key: string;
  scale: string;
  alternate?: { key: string; scale: string };
  correlation?: number;
};

export type StereoBand = {
  name: string;
  hz: [number, number];
  width: number;
  widthOverTime?: number[];
};

export type Goniometer = {
  size: number;
  axis: "mid-side";
  density: number[][];
};

export type StereoPayload = {
  width: number | null;
  lrBalance: number | null;
  phaseCorrelation: number | null;
  panOverTime: number[] | null;
  widthOverTime?: number[] | null;
  phaseOverTime?: number[] | null;
  levelDbOverTime?: number[] | null;
  timeHopSec?: number | null;
  bands?: StereoBand[] | null;
  goniometer?: Goniometer | null;
  channels?: number;
};

export type LoudnessPayload = {
  integratedLufs: number | null;
  truePeakDbtp: number | null;
  rmsDb?: number | null;
  crestDb?: number | null;
};

export type ChordQuality = "maj" | "min" | "dim" | "7" | "min7" | "maj7" | "none";

export type ChordSegment = {
  startSec: number;
  endSec: number;
  label: string;
  root: string | null;
  quality: ChordQuality;
  confidence: number;
};

export type ChordsPayload = {
  disclaimer: string;
  beatSynchronous: boolean;
  keyHint?: { key: string; scale: string } | null;
  segments: ChordSegment[];
};

export type StemsPayload = {
  names: StemName[];
  files: Partial<Record<StemName, string>>;
  sampleRate: number;
  disclaimer: string;
  model?: "htdemucs" | "htdemucs_6s";
};

export type InstrumentationItem = {
  id: StemName;
  present: boolean;
  confidence: number;
  pan: number;
  energyRatio: number;
  rmsDb: number;
  labels?: OtherLabel[];
};

export type InstrumentationPayload = {
  present: InstrumentationItem[];
  otherDisclaimer?: string;
};

export type VocalsPayload = {
  present: boolean;
  label: "vocal" | "instrumental";
  energyRatio: number;
  rmsDb: number;
};

export type LyricWord = {
  startSec: number;
  endSec: number;
  text: string;
};

export type LyricLine = {
  startSec: number;
  endSec: number;
  text: string;
  words?: LyricWord[];
};

export type LyricsPayload = {
  text: string;
  language: string | null;
  source: "vocals";
  disclaimer: string;
  lines: LyricLine[];
  /** True after the lyric window saved a Whisper-line fix in this browser. */
  edited?: boolean;
};

export type DrumOnset = {
  timeSec: number;
  nearestBeatSec: number;
  offsetMs: number;
};

export type DrumPocketPayload = {
  onsets: DrumOnset[];
  meanAbsOffsetMs: number;
  beatCount: number;
  maxNudgeSec?: number;
  source?: "drums" | "mix";
  disclaimer: string;
};

export type TabString = {
  label: string;
  openMidi: number;
};

export type TabNote = {
  startSec: number;
  endSec: number;
  midi: number;
  name: string;
  string?: number;
  fret?: number;
  voiced?: number;
  rmsDb?: number;
};

export type StemTabResult = {
  status: ModuleStatus;
  stem: StemName;
  instrument: "guitar" | "bass" | "voice" | "piano" | null;
  strings: TabString[];
  notes: TabNote[];
  confidence?: number | null;
  error?: string | null;
};

export type TabsPayload = {
  disclaimer: string;
  stems: Partial<Record<StemName, StemTabResult>>;
};

import type { SheetMeta } from "./sheetMeta";

export type { ProOrg as SheetPro, SheetMeta } from "./sheetMeta";

export type DecodePayload = {
  durationSec?: number;
};

export type Module<T> = {
  status: ModuleStatus;
  confidence: number | null;
  engine: EngineInfo | null;
  payload: T | null;
  error?: string;
  cpuSlow?: boolean;
  warning?: string;
  available?: boolean;
  requestedModel?: "htdemucs" | "htdemucs_6s";
  progress?: string | null;
  startedAt?: string | null;
};

export type AnalysisJob = {
  id: string;
  createdAt: string;
  status: JobStatus;
  error: string | null;
  sheetMeta?: SheetMeta | null;
  sheetVoicings?: Record<string, "C" | "A" | "G" | "E" | "D"> | null;
  audio: {
    filename: string;
    durationSec: number | null;
    sampleRate: number | null;
    channels: number | null;
    format: string | null;
    checksumSha256: string | null;
  };
  engine: {
    version: string;
    stemsDevice?: string;
    stemsCpuSlow?: boolean;
    stemsAvailable?: boolean;
    modules: { name: string; version: string; status: ModuleStatus }[];
  };
  analyses: {
    decode?: Module<DecodePayload> | null;
    frequencyTimeline: Module<FrequencyPayload>;
    tempo: Module<TempoPayload>;
    key: Module<KeyPayload>;
    stereo: Module<StereoPayload>;
    loudness: Module<LoudnessPayload>;
    chords: Module<ChordsPayload>;
    stems: Module<StemsPayload> | null;
    instrumentation: Module<InstrumentationPayload> | null;
    vocals: Module<VocalsPayload> | null;
    tabs: Module<TabsPayload> | null;
    lyrics: Module<LyricsPayload> | null;
    drumPocket?: Module<DrumPocketPayload> | null;
  };
};

export const STEM_NAMES: StemName[] = ["vocals", "drums", "bass", "other"];
export const STEM_NAMES_6: StemName[] = ["vocals", "drums", "bass", "guitar", "piano", "other"];

export function stemNamesOf(job: { analyses: { stems: Module<StemsPayload> | null } }): StemName[] {
  return job.analyses.stems?.payload?.names ?? STEM_NAMES;
}
