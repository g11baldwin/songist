import { useEffect, useRef, useState } from "react";
import { audioUrl, downloadMixBounce, previewMixBounce, type BouncePreview } from "./api";
import {
  bounceFilename,
  clampLrBalance,
  clampWidthGain,
  formatLrBalance,
  formatWidthGain,
  predictedLrBalance,
  predictedWidth,
} from "./mixBounce";
import type { AnalysisJob } from "./types";

type Graph = {
  ctx: AudioContext;
  widthGain: GainNode;
  balL: GainNode;
  balR: GainNode;
};

const graphs = new WeakMap<HTMLAudioElement, Graph | null>();

function connectGraph(audio: HTMLAudioElement): Graph | null {
  if (graphs.has(audio)) return graphs.get(audio) ?? null;
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC();
    const source = ctx.createMediaElementSource(audio);
    const split = ctx.createChannelSplitter(2);
    const midFromL = ctx.createGain();
    const midFromR = ctx.createGain();
    const sideFromL = ctx.createGain();
    const sideFromR = ctx.createGain();
    const midSum = ctx.createGain();
    const sideSum = ctx.createGain();
    const widthGain = ctx.createGain();
    const sideToR = ctx.createGain();
    const balL = ctx.createGain();
    const balR = ctx.createGain();
    const merge = ctx.createChannelMerger(2);
    midFromL.gain.value = 0.5;
    midFromR.gain.value = 0.5;
    sideFromL.gain.value = 0.5;
    sideFromR.gain.value = -0.5;
    sideToR.gain.value = -1;
    widthGain.gain.value = 1;
    balL.gain.value = 1;
    balR.gain.value = 1;
    source.connect(split);
    split.connect(midFromL, 0);
    split.connect(midFromR, 1);
    split.connect(sideFromL, 0);
    split.connect(sideFromR, 1);
    midFromL.connect(midSum);
    midFromR.connect(midSum);
    sideFromL.connect(sideSum);
    sideFromR.connect(sideSum);
    sideSum.connect(widthGain);
    midSum.connect(balL);
    widthGain.connect(balL);
    midSum.connect(balR);
    widthGain.connect(sideToR);
    sideToR.connect(balR);
    balL.connect(merge, 0, 0);
    balR.connect(merge, 0, 1);
    merge.connect(ctx.destination);
    const graph = { ctx, widthGain, balL, balR };
    graphs.set(audio, graph);
    return graph;
  } catch {
    graphs.set(audio, null);
    return null;
  }
}

function applyGains(graph: Graph, widthGain: number, lrBalance: number, bypass: boolean) {
  const g = bypass ? 1 : clampWidthGain(widthGain);
  const b = bypass ? 0 : clampLrBalance(lrBalance);
  graph.widthGain.gain.value = g;
  graph.balL.gain.value = 1 - Math.max(b, 0);
  graph.balR.gain.value = 1 + Math.min(b, 0);
}

function pctSide(width: number): string {
  return `${Math.round(width * 100)}% side`;
}

function signedFixed(value: number, digits = 2): string {
  const abs = Math.abs(value).toFixed(digits);
  if (value > 0) return `+${abs}`;
  if (value < 0) return `−${abs}`;
  return abs;
}

type Props = {
  job: AnalysisJob;
  onPlayStart?: () => void;
};

export default function MixBounce({ job, onPlayStart }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const [widthGain, setWidthGain] = useState(1);
  const [lrBalance, setLrBalance] = useState(0);
  const [bypass, setBypass] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BouncePreview | null>(null);
  const stereo = job.analyses.stereo?.payload;
  const src = audioUrl(job.id);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!graphRef.current) graphRef.current = connectGraph(audio);
  }, []);

  useEffect(() => {
    const g = graphRef.current;
    if (!g) return;
    applyGains(g, widthGain, lrBalance, bypass);
  }, [widthGain, lrBalance, bypass]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    setPlaying(false);
  }, [src]);

  useEffect(() => {
    if (stereo?.width == null) return;
    let cancelled = false;
    const handle = window.setTimeout(() => {
      void previewMixBounce(job.id, { widthGain, lrBalance })
        .then((next) => {
          if (!cancelled) {
            setPreview(next);
            setError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : "Bounce preview failed");
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [job.id, widthGain, lrBalance, stereo?.width]);

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      onPlayStart?.();
      if (!graphRef.current) graphRef.current = connectGraph(audio);
      const g = graphRef.current;
      if (g) applyGains(g, widthGain, lrBalance, bypass);
      await g?.ctx.resume();
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  };

  const reset = () => {
    setWidthGain(1);
    setLrBalance(0);
    setBypass(false);
  };

  const exportBounce = async () => {
    setBusy(true);
    setError(null);
    try {
      const { blob, filename } = await downloadMixBounce(job.id, { widthGain, lrBalance });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename || bounceFilename(job.audio.filename, widthGain, lrBalance);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bounce export failed");
    } finally {
      setBusy(false);
    }
  };

  if (stereo?.width == null) {
    return (
      <article className="card mix-bounce">
        <h3>Mix bounce</h3>
        <p className="hint">Mono source — there is no stereo image to try or export.</p>
      </article>
    );
  }

  const wetWidth = bypass ? stereo.width : predictedWidth(stereo.width, widthGain);
  const wetLr = bypass ? (stereo.lrBalance ?? 0) : predictedLrBalance(stereo.lrBalance ?? 0, lrBalance);
  const shownWidth = preview && !bypass ? preview.width : wetWidth;
  const shownLr = preview && !bypass ? preview.lrBalance : wetLr;
  const dirty = Math.abs(widthGain - 1) >= 0.02 || Math.abs(lrBalance) >= 0.02;

  return (
    <article className="card mix-bounce">
      <div className="mix-head">
        <h3>Mix bounce</h3>
        <p className="mix-kicker">Try a change · then export</p>
      </div>
      <p className="hint">
        Width and L/R on a copy of the open mix. Dry (A) is the uploaded file. The stereo card and
        Mix viewer still describe that file — they are not these sliders. Export writes a WAV (44.1
        kHz analysis copy, peak-protected if widening clips). It does not bake reverb, delay, or the
        250 ms hit-timing nudge. Try Live has no speakers; hear this on a machine with sound.
      </p>
      <div className="audition-row">
        <button type="button" className="audition-play" onClick={() => void toggle()}>
          {playing ? "Stop bounce listen" : "Play bounce listen"}
        </button>
        <button type="button" className={bypass ? "chip on" : "chip"} onClick={() => setBypass((v) => !v)}>
          {bypass ? "Dry (A)" : "Wet (B)"}
        </button>
        <button type="button" className="chip" onClick={reset} disabled={!dirty && !bypass}>
          Reset
        </button>
        <button type="button" className="audition-play" disabled={busy} onClick={() => void exportBounce()}>
          {busy ? "Bouncing…" : "Export bounce WAV"}
        </button>
      </div>
      <div className="audition-sliders mix-bounce-sliders">
        <label>
          Width · {formatWidthGain(widthGain)}
          <input
            type="range"
            min={0}
            max={200}
            value={Math.round(widthGain * 100)}
            onChange={(event) => setWidthGain(Number(event.target.value) / 100)}
          />
        </label>
        <label>
          L/R · {formatLrBalance(lrBalance)}
          <input
            type="range"
            min={-100}
            max={100}
            value={Math.round(lrBalance * 100)}
            onChange={(event) => setLrBalance(Number(event.target.value) / 100)}
          />
        </label>
      </div>
      <p className="hint">
        The sliders are extra width and extra lean, not the stereo-card needles. Folding toward
        mono then leaning one side is a hard pan, so bounced side % can rise even if width is 0.
      </p>
      <div className="mix-bounce-readout">
        <div>
          <span className="mix-now-label">Uploaded mix</span>
          <strong>
            {pctSide(stereo.width)} · L/R {signedFixed(stereo.lrBalance ?? 0)}
          </strong>
        </div>
        <div>
          <span className="mix-now-label">If you bounce</span>
          <strong>
            {shownWidth == null ? "—" : pctSide(shownWidth)} · L/R{" "}
            {shownLr == null ? "—" : signedFixed(shownLr)}
          </strong>
          {preview?.peakScaled ? <span className="hint">Peak scaled so the WAV does not clip</span> : null}
        </div>
      </div>
      {preview?.phaseCorrelation != null && !bypass ? (
        <p className="hint">
          Bounced phase would read {signedFixed(preview.phaseCorrelation)}. Phase is not a fader
          here — widening usually lowers it.
        </p>
      ) : null}
      {error ? <p className="hint mix-bounce-error">{error}</p> : null}
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        crossOrigin="anonymous"
        onEnded={() => setPlaying(false)}
        onPause={() => setPlaying(false)}
      />
    </article>
  );
}
