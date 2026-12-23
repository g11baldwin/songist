import { EQ_HZ, HARM_N, appliedCents, centsToRatio, lookupAtTime, paramsAreDry, type StemSoundParams, type StemSoundPayload } from "./stemSound.ts";

const GRAIN = 1024;

export type StemSoundListenOpts = {
  stemUrl: string;
  otherStemUrls: { name: string; url: string }[];
  onFrame?: (info: { time: number; cents: number | null }) => void;
};

export class StemSoundListen {
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private harm: BiquadFilterNode[] = [];
  private eq: BiquadFilterNode[] = [];
  private buffer: AudioBuffer | null = null;
  private extras: HTMLAudioElement[] = [];
  private mutedAudio: HTMLAudioElement | null = null;
  private playing = false;
  private read = 0;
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
    this.applyFilters();
  }

  setPayload(payload: StemSoundPayload): void {
    this.payload = payload;
  }

  get currentTime(): number {
    if (!this.buffer || !this.ctx) return 0;
    return this.read / this.buffer.sampleRate;
  }

  async start(inSong: boolean, fromSec = 0): Promise<void> {
    this.stop();
    const ctx = new AudioContext();
    this.ctx = ctx;
    if (ctx.state === "suspended") await ctx.resume();
    const res = await fetch(this.opts.stemUrl);
    if (!res.ok) throw new Error("Could not load stem");
    const buf = await ctx.decodeAudioData(await res.arrayBuffer());
    this.buffer = buf;
    this.read = Math.max(0, Math.min(buf.length - 1, Math.floor(fromSec * buf.sampleRate)));

    const proc = ctx.createScriptProcessor(GRAIN, 1, 1);
    this.processor = proc;
    proc.onaudioprocess = (ev) => this.fill(ev.outputBuffer.getChannelData(0));

    let node: AudioNode = proc;
    this.harm = [];
    for (let i = 0; i < HARM_N; i += 1) {
      const f = ctx.createBiquadFilter();
      f.type = "peaking";
      f.Q.value = 18;
      f.gain.value = this.params.harmonicDb[i] ?? 0;
      node.connect(f);
      this.harm.push(f);
      node = f;
    }
    this.eq = [];
    EQ_HZ.forEach((hz, i) => {
      const f = ctx.createBiquadFilter();
      f.type = "peaking";
      f.frequency.value = hz;
      f.Q.value = 1.1;
      f.gain.value = this.params.eqDb[i] ?? 0;
      node.connect(f);
      this.eq.push(f);
      node = f;
    });
    node.connect(ctx.destination);

    const clock = new Audio();
    clock.src = this.opts.stemUrl;
    clock.muted = true;
    clock.preload = "auto";
    this.mutedAudio = clock;
    clock.currentTime = fromSec;
    clock.addEventListener("ended", () => this.stop(), { once: true });
    void clock.play().catch(() => undefined);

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
    this.dry = paramsAreDry(this.params);
  }

  stop(): void {
    this.playing = false;
    this.processor?.disconnect();
    this.processor = null;
    this.harm.forEach((n) => n.disconnect());
    this.eq.forEach((n) => n.disconnect());
    this.harm = [];
    this.eq = [];
    void this.ctx?.close();
    this.ctx = null;
    this.mutedAudio?.pause();
    this.mutedAudio = null;
    this.extras.forEach((a) => {
      a.pause();
      a.src = "";
    });
    this.extras = [];
    this.buffer = null;
  }

  private applyFilters(): void {
    this.harm.forEach((f, i) => {
      f.gain.value = this.params.harmonicDb[i] ?? 0;
    });
    this.eq.forEach((f, i) => {
      f.gain.value = this.params.eqDb[i] ?? 0;
    });
    const f0 = this.payload?.f0Hz;
    if (f0 && f0 > 0) {
      this.harm.forEach((f, i) => {
        f.frequency.value = f0 * (i + 1);
      });
    }
  }

  private fill(out: Float32Array): void {
    const buf = this.buffer;
    if (!buf || !this.playing) {
      out.fill(0);
      return;
    }
    const src = buf.getChannelData(0);
    const sr = buf.sampleRate;
    const t0 = this.read / sr;
    const look = lookupAtTime(this.payload?.window, t0);
    if (look.hz && look.hz > 0) {
      this.harm.forEach((f, i) => {
        f.frequency.value = look.hz! * (i + 1);
      });
    }
    const extra = this.dry ? 0 : appliedCents(this.params, look.residual);
    const ratio = extra === 0 ? 1 : centsToRatio(extra);
    const grain = 256;
    for (let i = 0; i < out.length; i += 1) {
      const local = i % grain;
      const pos = this.read + (i - local) + local * ratio;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const a = i0 >= 0 && i0 < src.length ? src[i0] : 0;
      const b = i0 + 1 >= 0 && i0 + 1 < src.length ? src[i0 + 1] : 0;
      out[i] = a + (b - a) * frac;
    }
    this.read += out.length;
    if (this.read >= src.length) this.playing = false;
    this.opts.onFrame?.({ time: t0, cents: look.cents });
  }
}
