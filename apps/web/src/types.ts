export type JobStatus = "queued" | "running" | "complete" | "failed";
export type ModuleStatus = "pending" | "running" | "complete" | "skipped" | "failed";

export type EngineInfo = {
  name: string;
  version: string;
};

export type Band = {
  name: string;
  hz: [number, number];
  dbOverTime: number[];
};

export type FrequencyPayload = {
  hopLength: number;
  sampleRate: number;
  fftSize: number;
  freqAxis: string;
  dbMin: number;
  dbMax: number;
  timeHopSec: number;
  image: { path: string; width: number; height: number };
  bands: Band[];
};

export type TempoPayload = {
  bpm: number;
  constant: boolean;
  tempoStd?: number;
  octaveCandidates: number[];
  beatTimesSec: number[];
};

export type KeyPayload = {
  key: string;
  scale: string;
  alternate?: { key: string; scale: string };
  correlation?: number;
};

export type StereoPayload = {
  width: number | null;
  lrBalance: number | null;
  phaseCorrelation: number | null;
  panOverTime: number[] | null;
  channels?: number;
};

export type LoudnessPayload = {
  integratedLufs: number | null;
  truePeakDbtp: number | null;
};

export type ChordQuality = "maj" | "min" | "dim" | "none";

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

export type Module<T> = {
  status: ModuleStatus;
  confidence: number | null;
  engine: EngineInfo | null;
  payload: T | null;
  error?: string;
};

export type AnalysisJob = {
  id: string;
  createdAt: string;
  status: JobStatus;
  error: string | null;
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
    modules: { name: string; version: string; status: ModuleStatus }[];
  };
  analyses: {
    frequencyTimeline: Module<FrequencyPayload>;
    tempo: Module<TempoPayload>;
    key: Module<KeyPayload>;
    stereo: Module<StereoPayload>;
    loudness: Module<LoudnessPayload>;
    chords: Module<ChordsPayload>;
    stems: null;
    instrumentation: null;
    vocals: null;
    lyrics: null;
  };
};
