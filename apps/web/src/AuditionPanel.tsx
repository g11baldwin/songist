import { useEffect, useMemo, useRef, useState } from "react";
import { audioUrl, getDrumPocket, stemUrl, type DrumPocketResult } from "./api";
import { formatTightness, nudgeChannel, planGrains, shouldFetchDrumPocket } from "./drumTightness";
import type { AnalysisJob, StemName } from "./types";
import { stemNamesOf } from "./types";

type Graph = {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  dry: GainNode;
  delay: DelayNode;
  delayGain: GainNode;
  delayFb: GainNode;
  verbA: DelayNode;
  verbB: DelayNode;
  verbC: DelayNode;
  verbGain: GainNode;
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
    const dry = ctx.createGain();
    const delay = ctx.createDelay(1.5);
    const delayGain = ctx.createGain();
    const delayFb = ctx.createGain();
    const verbA = ctx.createDelay(0.2);
    const verbB = ctx.createDelay(0.2);
    const verbC = ctx.createDelay(0.2);
    const verbGain = ctx.createGain();
    verbA.delayTime.value = 0.029;
    verbB.delayTime.value = 0.037;
    verbC.delayTime.value = 0.043;
    source.connect(dry);
    dry.connect(ctx.destination);
    source.connect(delay);
    delay.connect(delayGain);
    delayGain.connect(ctx.destination);
    delay.connect(delayFb);
    delayFb.connect(delay);
    source.connect(verbA);
    source.connect(verbB);
    source.connect(verbC);
    verbA.connect(verbGain);
    verbB.connect(verbGain);
    verbC.connect(verbGain);
    verbGain.connect(ctx.destination);
    const graph = { ctx, source, dry, delay, delayGain, delayFb, verbA, verbB, verbC, verbGain };
    graphs.set(audio, graph);
    return graph;
  } catch {
    graphs.set(audio, null);
    return null;
  }
}

type Props = {
  job: AnalysisJob;
  bpm: number | null;
};

export default function AuditionPanel({ job, bpm }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const [source, setSource] = useState<"mix" | StemName>("mix");
  const [reverb, setReverb] = useState(0);
  const [delayAmt, setDelayAmt] = useState(0);
  const [delayMs, setDelayMs] = useState(90);
  const [bypass, setBypass] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [tightness, setTightness] = useState(0);
  const [pocket, setPocket] = useState<DrumPocketResult | null>(null);
  const [pocketError, setPocketError] = useState<string | null>(null);
  const pocketSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const pocketCtxRef = useRef<AudioContext | null>(null);
  const stemsReady = job.analyses.stems?.status === "complete";
  const names = stemsReady ? stemNamesOf(job) : [];
  const drumsReady = stemsReady && names.includes("drums");
  const src = useMemo(() => {
    if (source === "mix") return audioUrl(job.id);
    return stemUrl(job.id, source);
  }, [job.id, source]);

  const ensureGraph = () => {
    const audio = audioRef.current;
    if (!audio) return null;
    if (!graphRef.current) graphRef.current = connectGraph(audio);
    return graphRef.current;
  };

  useEffect(() => {
    const g = graphRef.current;
    if (!g) return;
    const wetR = bypass ? 0 : reverb / 100;
    const wetD = bypass ? 0 : delayAmt / 100;
    g.dry.gain.value = 1;
    g.verbGain.gain.value = wetR * 0.35;
    g.delayGain.gain.value = wetD * 0.55;
    g.delayFb.gain.value = wetD * 0.35;
    g.delay.delayTime.value = Math.max(0.02, delayMs / 1000);
  }, [reverb, delayAmt, delayMs, bypass]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    pocketSrcRef.current?.stop();
    pocketSrcRef.current = null;
    setPlaying(false);
  }, [src]);

  useEffect(() => {
    if (!shouldFetchDrumPocket(job)) {
      setPocket(null);
      setPocketError(null);
      return;
    }
    let cancelled = false;
    setPocketError(null);
    void getDrumPocket(job.id)
      .then((next) => {
        if (!cancelled) setPocket(next);
      })
      .catch((err) => {
        if (!cancelled) setPocketError(err instanceof Error ? err.message : "Could not measure hit timing vs the meter");
      });
    return () => {
      cancelled = true;
    };
  }, [job.id, job.analyses.tempo?.status, job.analyses.decode?.status, job.analyses.stems?.status]);

  const beatMs = bpm && bpm > 40 ? 60000 / bpm : null;
  const dotted8 = beatMs ? Math.round(beatMs * 0.75) : null;

  const stopPocket = () => {
    try {
      pocketSrcRef.current?.stop();
    } catch {
      /* already stopped */
    }
    pocketSrcRef.current = null;
  };

  const playTightDrums = async () => {
    const onsets = pocket?.payload?.onsets ?? [];
    if (!onsets.length) throw new Error("No hits to nudge");
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) throw new Error("This browser cannot audition hit timing");
    const ctx = pocketCtxRef.current ?? new AC();
    pocketCtxRef.current = ctx;
    if (ctx.state === "suspended") await ctx.resume();
    const fromDrums = pocket?.payload?.source === "drums" && drumsReady;
    const res = await fetch(fromDrums ? stemUrl(job.id, "drums") : audioUrl(job.id));
    if (!res.ok) throw new Error(fromDrums ? "Could not load drums stem" : "Could not load mix");
    const decoded = await ctx.decodeAudioData(await res.arrayBuffer());
    const grains = planGrains(onsets, decoded.duration, tightness);
    const out = ctx.createBuffer(decoded.numberOfChannels, decoded.length, decoded.sampleRate);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      out.getChannelData(c).set(nudgeChannel(decoded.getChannelData(c), decoded.sampleRate, grains));
    }
    const sourceNode = ctx.createBufferSource();
    sourceNode.buffer = out;
    sourceNode.connect(ctx.destination);
    sourceNode.onended = () => {
      if (pocketSrcRef.current === sourceNode) {
        pocketSrcRef.current = null;
        setPlaying(false);
      }
    };
    sourceNode.start();
    pocketSrcRef.current = sourceNode;
  };

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      stopPocket();
      setPlaying(false);
      return;
    }
    const usePocket = Math.abs(tightness) >= 0.05 && (pocket?.payload?.onsets.length ?? 0) > 0;
    try {
      if (usePocket) {
        await playTightDrums();
        setPlaying(true);
        return;
      }
      const graph = ensureGraph();
      await graph?.ctx.resume();
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  };

  return (
    <article className="card audition-panel">
      <div className="mix-head">
        <h3>Audition</h3>
        <p className="mix-kicker">Hear a change · not a bounce</p>
      </div>
      <p className="hint">
        Temporary reverb and delay on a copy of the playback — the mix file and Mix viewer numbers
        do not change. Hit timing vs the meter moves when hits land relative to the beat grid, not
        how tight the heads are (pitch stays put). Without a drums stem it uses transients in the
        full mix, so a nudge moves vocals too — Demucs is not required to try the slider. Full scale
        is up to 250 ms toward or away from the grid (timing, not pitch). Fills can smear. Phrasing
        and vibrato stay parked. Try Live has no speakers; A/B this on a machine with sound.
      </p>
      <div className="audition-row">
        <label>
          Source
          <select
            value={source}
            onChange={(event) => setSource(event.target.value as "mix" | StemName)}
          >
            <option value="mix">Original mix</option>
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="audition-play" onClick={() => void toggle()}>
          {playing ? "Stop audition" : "Play audition"}
        </button>
        <button type="button" className={bypass ? "chip on" : "chip"} onClick={() => setBypass((v) => !v)}>
          {bypass ? "Dry (A)" : "Wet (B)"}
        </button>
      </div>
      <div className="audition-sliders">
        <label>
          Reverb {reverb}%
          <input type="range" min={0} max={100} value={reverb} onChange={(e) => setReverb(Number(e.target.value))} />
        </label>
        <label>
          Delay {delayAmt}%
          <input type="range" min={0} max={100} value={delayAmt} onChange={(e) => setDelayAmt(Number(e.target.value))} />
        </label>
        <label>
          Delay {delayMs} ms
          <input
            type="range"
            min={40}
            max={600}
            value={delayMs}
            onChange={(e) => setDelayMs(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="audition-pocket">
        <label>
          Hit timing vs the meter · {formatTightness(tightness)}
          <input
            type="range"
            min={-100}
            max={100}
            value={Math.round(tightness * 100)}
            disabled={!pocket?.payload?.onsets.length}
            onChange={(event) => setTightness(Number(event.target.value) / 100)}
          />
        </label>
        <p className="hint">
          {pocketError
            ? pocketError
            : pocket?.payload
              ? `Hits sit ${pocket.payload.meanAbsOffsetMs.toFixed(0)} ms off the meter on average (${pocket.payload.onsets.length} onsets). ${pocket.payload.disclaimer} Off-center plays a dry ${pocket.payload.source === "drums" ? "drums" : "mix"} listen; reverb/delay stay on the wet player.`
              : "Measuring when hits land vs the song’s meter…"}
        </p>
      </div>
      {dotted8 != null && (
        <p className="hint">
          Tempo {bpm?.toFixed(1)} BPM · dotted 8th ≈ {dotted8} ms
          {" · "}
          <button type="button" className="linkish" onClick={() => setDelayMs(80)}>
            slap 80 ms
          </button>
          {" · "}
          <button type="button" className="linkish" onClick={() => setDelayMs(dotted8)}>
            dotted 8th
          </button>
        </p>
      )}
      <audio
        ref={audioRef}
        src={src}
        preload="none"
        onEnded={() => setPlaying(false)}
        onPause={() => setPlaying(false)}
      />
    </article>
  );
}
