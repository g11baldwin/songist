import { EQ_HZ, HARM_N, dbToGain, lookupAtTime, type StemSoundParams, type StemSoundPayload } from "./stemSound.ts";

export type StemSoundListenOpts = {
  stemUrl: string;
  otherStemUrls: { name: string; url: string }[];
  onFrame?: (info: { time: number; cents: number | null }) => void;
};

function harmonicsWet(params: StemSoundParams): boolean {
  return params.harmonicDb.some((v) => Math.abs(v) > 0.05);
}

function eqWet(params: StemSoundParams): boolean {
  return params.eqDb.some((v) => Math.abs(v) > 0.05);
}

export class StemSoundListen {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private eq: BiquadFilterNode[] = [];
  private buffer: AudioBuffer | null = null;
  private extras: HTMLAudioElement[] = [];
  private playing = false;
  private fromSec = 0;
  private startedAt = 0;
  private frameTimer = 0;
  private workletLoaded = false;
  private params: StemSoundParams = {
    cents: 0,
    vibratoAmount: 1,
    harmonicDb: Array.from({ length: HARM_N }, () => 0),
    eqDb: Array.from({ length: EQ_HZ.length }, () => 0),
  };
  private payload: StemSoundPayload | null = null;
  private opts: StemSoundListenOpts;
  private graphGen = 0;

  constructor(opts: StemSoundListenOpts) {
    this.opts = opts;
  }

  setParams(params: StemSoundParams): void {
    const wasHarm = harmonicsWet(this.params);
    const wasEq = eqWet(this.params);
    this.params = params;
    if (!this.playing || !this.ctx || !this.buffer) return;
    const nowHarm = harmonicsWet(params);
    const nowEq = eqWet(params);
    if (wasHarm !== nowHarm || wasEq !== nowEq) {
      this.graph(this.currentTime);
      return;
    }
    this.pushWorklet();
    this.applyEqGains();
  }

  setPayload(payload: StemSoundPayload): void {
    this.payload = payload;
    this.pushWorklet();
  }

  get currentTime(): number {
    if (!this.ctx || !this.playing) return this.fromSec;
    return this.fromSec + Math.max(0, this.ctx.currentTime - this.startedAt);
  }

  async start(inSong: boolean, fromSec = 0): Promise<void> {
    this.stop();
    const ctx = new AudioContext();
    this.ctx = ctx;
    if (ctx.state === "suspended") await ctx.resume();
    const res = await fetch(this.opts.stemUrl, { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load stem");
    this.buffer = await ctx.decodeAudioData(await res.arrayBuffer());
    if (!this.workletLoaded) {
      await ctx.audioWorklet.addModule(new URL("./stemSoundWorklet.js", import.meta.url).href);
      this.workletLoaded = true;
    }
    if (inSong) {
      this.extras = this.opts.otherStemUrls.map((row) => {
        const a = new Audio(row.url);
        a.preload = "auto";
        a.currentTime = fromSec;
        void a.play().catch(() => undefined);
        return a;
      });
    }
    this.playing = true;
    this.graph(fromSec);
  }

  stop(): void {
    this.playing = false;
    if (this.frameTimer) cancelAnimationFrame(this.frameTimer);
    this.frameTimer = 0;
    this.tearGraph();
    void this.ctx?.close();
    this.ctx = null;
    this.workletLoaded = false;
    this.extras.forEach((a) => {
      a.pause();
      a.src = "";
    });
    this.extras = [];
    this.buffer = null;
  }

  private tearGraph(): void {
    const src = this.source;
    this.source = null;
    try {
      src?.stop();
    } catch {
      /* already stopped */
    }
    src?.disconnect();
    this.worklet?.disconnect();
    this.worklet = null;
    this.eq.forEach((n) => n.disconnect());
    this.eq = [];
  }

  private graph(fromSec: number): void {
    const ctx = this.ctx;
    const buf = this.buffer;
    if (!ctx || !buf || !this.playing) return;
    const gen = ++this.graphGen;
    this.tearGraph();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.onended = () => {
      if (this.source === src) this.stop();
    };
    let node: AudioNode = src;
    if (harmonicsWet(this.params) && this.workletLoaded) {
      const ch = Math.max(1, buf.numberOfChannels);
      const worklet = new AudioWorkletNode(ctx, "stem-harmonic-scale", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [ch],
        channelCount: ch,
        channelCountMode: "explicit",
      });
      this.worklet = worklet;
      src.connect(worklet);
      node = worklet;
      this.pushWorklet();
    }
    this.eq = [];
    EQ_HZ.forEach((hz, i) => {
      const db = this.params.eqDb[i] ?? 0;
      if (Math.abs(db) < 0.05) return;
      const f = ctx.createBiquadFilter();
      f.type = "peaking";
      f.frequency.value = hz;
      f.Q.value = 1.1;
      f.gain.value = db;
      node.connect(f);
      this.eq.push(f);
      node = f;
    });
    node.connect(ctx.destination);
    this.fromSec = Math.max(0, fromSec);
    this.startedAt = ctx.currentTime;
    this.source = src;
    src.start(0, this.fromSec);
    if (this.frameTimer) cancelAnimationFrame(this.frameTimer);
    const tick = () => {
      if (!this.playing || gen !== this.graphGen) return;
      const t = this.currentTime;
      const look = lookupAtTime(this.payload?.window, t);
      this.opts.onFrame?.({ time: t, cents: look.cents });
      this.pushWorklet();
      this.frameTimer = requestAnimationFrame(tick);
    };
    this.frameTimer = requestAnimationFrame(tick);
  }

  private pushWorklet(): void {
    if (!this.worklet) return;
    const t = this.currentTime;
    const look = lookupAtTime(this.payload?.window, t);
    const f0 = look.smoothHz ?? look.hz ?? this.payload?.f0Hz ?? 0;
    this.worklet.port.postMessage({
      f0,
      gains: this.params.harmonicDb.map((db) => dbToGain(db)),
    });
  }

  private applyEqGains(): void {
    let i = 0;
    EQ_HZ.forEach((_, idx) => {
      const db = this.params.eqDb[idx] ?? 0;
      if (Math.abs(db) < 0.05) return;
      if (this.eq[i]) this.eq[i].gain.value = db;
      i += 1;
    });
  }
}
