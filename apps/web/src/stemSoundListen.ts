import {
  EQ_HZ,
  HARM_N,
  appliedCents,
  centsToRatio,
  dbToGain,
  lookupAtTime,
  paramsAreDry,
  type StemSoundParams,
  type StemSoundPayload,
} from "./stemSound.ts";

const GRAIN = 1024;

export type StemSoundListenOpts = {
  stemUrl: string;
  otherStemUrls: { name: string; url: string }[];
  onFrame?: (info: { time: number; cents: number | null }) => void;
};

function activeDb(values: number[] | undefined, i: number): boolean {
  return Math.abs(values?.[i] ?? 0) > 0.05;
}

export class StemSoundListen {
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private eq: BiquadFilterNode[] = [];
  private buffer: AudioBuffer | null = null;
  private mono: Float32Array | null = null;
  private extras: HTMLAudioElement[] = [];
  private playing = false;
  private read = 0;
  private f0 = 0;
  private phase = new Float64Array(HARM_N);
  private params: StemSoundParams = {
    cents: 0,
    vibratoAmount: 1,
    harmonicDb: Array.from({ length: HARM_N }, () => 0),
    eqDb: Array.from({ length: EQ_HZ.length }, () => 0),
  };
  private payload: StemSoundPayload | null = null;
  private dry = true;
  private opts: StemSoundListenOpts;

  constructor(opts: StemSoundListenOpts) {
    this.opts = opts;
  }

  setParams(params: StemSoundParams): void {
    this.params = params;
    this.dry = paramsAreDry(params);
    this.wireEq();
  }

  setPayload(payload: StemSoundPayload): void {
    this.payload = payload;
    if (payload.f0Hz && payload.f0Hz > 0 && this.f0 === 0) this.f0 = payload.f0Hz;
  }

  get currentTime(): number {
    if (!this.buffer) return 0;
    return this.read / this.buffer.sampleRate;
  }

  async start(inSong: boolean, fromSec = 0): Promise<void> {
    this.stop();
    const ctx = new AudioContext();
    this.ctx = ctx;
    if (ctx.state === "suspended") await ctx.resume();
    const res = await fetch(this.opts.stemUrl, { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load stem");
    const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    this.buffer = buf;
    this.mono = mixMono(buf);
    this.read = Math.max(0, Math.min(buf.length - 1, Math.floor(fromSec * buf.sampleRate)));
    this.phase.fill(0);
    this.f0 = this.payload?.f0Hz && this.payload.f0Hz > 0 ? this.payload.f0Hz : 0;
    this.dry = paramsAreDry(this.params);

    const proc = ctx.createScriptProcessor(GRAIN, 1, 1);
    this.processor = proc;
    proc.onaudioprocess = (ev) => this.fill(ev.outputBuffer.getChannelData(0));
    this.wireEq();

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
  }

  stop(): void {
    this.playing = false;
    this.processor?.disconnect();
    this.processor = null;
    this.eq.forEach((n) => n.disconnect());
    this.eq = [];
    void this.ctx?.close();
    this.ctx = null;
    this.extras.forEach((a) => {
      a.pause();
      a.src = "";
    });
    this.extras = [];
    this.buffer = null;
    this.mono = null;
  }

  private wireEq(): void {
    const proc = this.processor;
    const ctx = this.ctx;
    if (!proc || !ctx) return;
    proc.disconnect();
    this.eq.forEach((n) => n.disconnect());
    this.eq = [];
    let node: AudioNode = proc;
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
  }

  private fill(out: Float32Array): void {
    const src = this.mono;
    const buf = this.buffer;
    if (!src || !buf || !this.playing) {
      out.fill(0);
      return;
    }
    const sr = buf.sampleRate;
    const t0 = this.read / sr;
    const look = lookupAtTime(this.payload?.window, t0);
    const extra = this.dry ? 0 : appliedCents(this.params, look.residual);
    const ratio = extra === 0 ? 1 : centsToRatio(extra);
    if (ratio === 1) {
      for (let i = 0; i < out.length; i += 1) {
        const p = this.read + i;
        out[i] = p >= 0 && p < src.length ? src[p] : 0;
      }
    } else {
      for (let i = 0; i < out.length; i += 1) {
        const pos = this.read + i * ratio;
        const i0 = Math.floor(pos);
        const frac = pos - i0;
        const a = i0 >= 0 && i0 < src.length ? src[i0] : 0;
        const b = i0 + 1 >= 0 && i0 + 1 < src.length ? src[i0 + 1] : 0;
        out[i] = a + (b - a) * frac;
      }
    }
    this.addHarmonics(out, sr, look.smoothHz ?? look.hz);
    this.read += out.length;
    if (this.read >= src.length) this.playing = false;
    this.opts.onFrame?.({ time: t0, cents: look.cents });
  }

  private addHarmonics(out: Float32Array, sr: number, instHz: number | null): void {
    if (!this.params.harmonicDb.some((_, i) => activeDb(this.params.harmonicDb, i))) return;
    const target = instHz && instHz > 0 ? instHz : this.payload?.f0Hz;
    if (!(target && target > 0)) return;
    this.f0 = this.f0 > 0 ? this.f0 + (target - this.f0) * 0.12 : target;
    let power = 0;
    for (let i = 0; i < out.length; i += 1) power += out[i] * out[i];
    const rms = Math.sqrt(power / out.length);
    if (rms < 1e-4) return;
    const nyquist = sr / 2;
    for (let k = 0; k < HARM_N; k += 1) {
      const db = this.params.harmonicDb[k] ?? 0;
      const freq = this.f0 * (k + 1);
      if (Math.abs(db) < 0.05 || freq >= nyquist) continue;
      const gain = dbToGain(db);
      const measured = this.payload?.harmonics[k] ?? 0;
      if (db < 0 && measured < 0.02) continue;
      const mix = (gain - 1) * (0.1 + measured) * rms * 1.8;
      const step = (2 * Math.PI * freq) / sr;
      for (let i = 0; i < out.length; i += 1) {
        this.phase[k] += step;
        out[i] += mix * Math.sin(this.phase[k]);
      }
      this.phase[k] %= 2 * Math.PI;
    }
  }
}

function mixMono(buf: AudioBuffer): Float32Array {
  const n = buf.length;
  const out = new Float32Array(n);
  const ch = buf.numberOfChannels;
  for (let c = 0; c < ch; c += 1) {
    const data = buf.getChannelData(c);
    for (let i = 0; i < n; i += 1) out[i] += data[i];
  }
  if (ch > 1) {
    const inv = 1 / ch;
    for (let i = 0; i < n; i += 1) out[i] *= inv;
  }
  return out;
}
