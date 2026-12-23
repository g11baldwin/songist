/* AudioWorklet: scale existing harmonic bands in an STFT. Do not synthesize sines. */
const NFFT = 2048;
const HOP = 1024;
const HARM_N = 12;
const HARM_BAND = 0.4;

function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i += 1) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}

function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j += 1) {
        const i0 = i + j;
        const i1 = i0 + half;
        const vRe = re[i1] * wRe - im[i1] * wIm;
        const vIm = re[i1] * wIm + im[i1] * wRe;
        re[i1] = re[i0] - vRe;
        im[i1] = im[i0] - vIm;
        re[i0] += vRe;
        im[i0] += vIm;
        const nRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nRe;
      }
    }
  }
}

function ifftInPlace(re, im) {
  for (let i = 0; i < im.length; i += 1) im[i] = -im[i];
  fftInPlace(re, im);
  const inv = 1 / re.length;
  for (let i = 0; i < re.length; i += 1) {
    re[i] *= inv;
    im[i] = -im[i] * inv;
  }
}

function scaleHarmonicSpectrum(re, im, sampleRate, f0, gains) {
  if (!(f0 > 0) || sampleRate <= 0) return;
  const n = re.length;
  const nyquist = sampleRate / 2;
  const binHz = sampleRate / n;
  const last = n >> 1;
  for (let k = 0; k < HARM_N; k += 1) {
    const g = gains[k] ?? 1;
    if (!Number.isFinite(g) || Math.abs(g - 1) < 1e-4) continue;
    const hz = f0 * (k + 1);
    if (hz >= nyquist) continue;
    const lo = Math.max(1, Math.floor((hz - HARM_BAND * f0) / binHz));
    const hi = Math.min(last - 1, Math.ceil((hz + HARM_BAND * f0) / binHz));
    for (let i = lo; i <= hi; i += 1) {
      re[i] *= g;
      im[i] *= g;
      const j = n - i;
      re[j] *= g;
      im[j] *= g;
    }
  }
}

class StemHarmonicScaleProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.win = hann(NFFT);
    this.gains = new Float32Array(HARM_N);
    this.gains.fill(1);
    this.f0 = 0;
    this.channels = [];
    this.port.onmessage = (event) => {
      const data = event.data || {};
      if (data.gains) {
        for (let i = 0; i < HARM_N; i += 1) this.gains[i] = data.gains[i] ?? 1;
      }
      if (typeof data.f0 === "number" && data.f0 > 0) this.f0 = data.f0;
    };
  }

  ensure(c) {
    while (this.channels.length <= c) {
      this.channels.push({
        input: new Float32Array(NFFT),
        filled: 0,
        ola: new Float32Array(NFFT),
        out: new Float32Array(NFFT * 4),
        outRead: 0,
        outWrite: 0,
        outCount: 0,
        re: new Float64Array(NFFT),
        im: new Float64Array(NFFT),
      });
    }
    return this.channels[c];
  }

  transform(ch) {
    for (let s = 0; s < NFFT; s += 1) {
      ch.re[s] = ch.input[s] * this.win[s];
      ch.im[s] = 0;
    }
    fftInPlace(ch.re, ch.im);
    scaleHarmonicSpectrum(ch.re, ch.im, sampleRate, this.f0, this.gains);
    ifftInPlace(ch.re, ch.im);
    for (let s = 0; s < NFFT; s += 1) ch.ola[s] += ch.re[s];
    const cap = ch.out.length;
    for (let s = 0; s < HOP; s += 1) {
      ch.out[ch.outWrite] = ch.ola[s];
      ch.outWrite = (ch.outWrite + 1) % cap;
      ch.outCount += 1;
    }
    ch.ola.copyWithin(0, HOP);
    ch.ola.fill(0, NFFT - HOP);
    ch.input.copyWithin(0, HOP);
    ch.filled = NFFT - HOP;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || !output.length) return true;
    const frames = output[0].length;
    const nCh = output.length;
    const haveIn = input && input.length && input[0] && input[0].length === frames;
    for (let c = 0; c < nCh; c += 1) {
      const ch = this.ensure(c);
      const inp = haveIn && input[c] ? input[c] : null;
      const out = output[c];
      for (let i = 0; i < frames; i += 1) {
        ch.input[ch.filled] = inp ? inp[i] : 0;
        ch.filled += 1;
        if (ch.filled >= NFFT) this.transform(ch);
        if (ch.outCount > 0) {
          out[i] = ch.out[ch.outRead];
          ch.outRead = (ch.outRead + 1) % ch.out.length;
          ch.outCount -= 1;
        } else {
          out[i] = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("stem-harmonic-scale", StemHarmonicScaleProcessor);
