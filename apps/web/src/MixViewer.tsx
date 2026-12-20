import { useEffect, useMemo, useRef, type RefObject } from "react";
import { lessonInputFrom, mixAttributes, seriesIndex } from "./mixLessons";
import type { MixAttribute } from "./mixLessons";
import type { AnalysisJob, StemName } from "./types";

type MixTap = {
  ctx: AudioContext;
  analyserL: AnalyserNode;
  analyserR: AnalyserNode;
};

const mixTaps = new WeakMap<HTMLAudioElement, MixTap | null>();

type CaptureAudio = HTMLAudioElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
  webkitCaptureStream?: () => MediaStream;
};

function captureAudioStream(audio: HTMLAudioElement): MediaStream | null {
  const node = audio as CaptureAudio;
  const capture = node.captureStream ?? node.mozCaptureStream ?? node.webkitCaptureStream;
  if (!capture) return null;
  try {
    return capture.call(node);
  } catch {
    return null;
  }
}

function tapMixAudio(audio: HTMLAudioElement): MixTap | null {
  if (mixTaps.has(audio)) return mixTaps.get(audio) ?? null;
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) {
    mixTaps.set(audio, null);
    return null;
  }
  // captureStream listens without rerouting speakers. createMediaElementSource
  // silences the element and can drop pitch preservation on playbackRate.
  const stream = captureAudioStream(audio);
  if (!stream) {
    mixTaps.set(audio, null);
    return null;
  }
  try {
    const ctx = new AC();
    const source = ctx.createMediaStreamSource(stream);
    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    analyserL.fftSize = 1024;
    analyserR.fftSize = 1024;
    analyserL.smoothingTimeConstant = 0;
    analyserR.smoothingTimeConstant = 0;
    source.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);
    const tap = { ctx, analyserL, analyserR };
    mixTaps.set(audio, tap);
    return tap;
  } catch {
    mixTaps.set(audio, null);
    return null;
  }
}

function signedFixed(value: number, digits = 2): string {
  const abs = Math.abs(value).toFixed(digits);
  if (value > 0) return `+${abs}`;
  if (value < 0) return `−${abs}`;
  return abs;
}

function sideToMidDb(width: number): string {
  if (width <= 0) return "−∞";
  if (width >= 1) return "+∞";
  return signedFixed(10 * Math.log10(width / (1 - width)), 1);
}

function pctSide(width: number): string {
  return `${Math.round(width * 100)}% side`;
}

function yFor(value: number, min: number, max: number, height: number): number {
  const t = (value - min) / Math.max(1e-9, max - min);
  return (1 - Math.min(1, Math.max(0, t))) * height;
}

function lanePath(values: number[], min: number, max: number, w: number, h: number): string {
  if (!values.length) return "";
  return values
    .map((v, i) => {
      const x = values.length === 1 ? 0 : (i / (values.length - 1)) * w;
      const y = yFor(v, min, max, h);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

function MixLane({
  label,
  valueText,
  values,
  min,
  max,
  nowIndex,
  typical,
  zero,
  onSeekRatio,
}: {
  label: string;
  valueText: string;
  values: number[];
  min: number;
  max: number;
  nowIndex: number;
  typical?: [number, number];
  zero?: number;
  onSeekRatio: (ratio: number) => void;
}) {
  const w = 1000;
  const h = 56;
  const nowX = values.length > 1 ? (nowIndex / (values.length - 1)) * w : 0;
  const typicalY0 = typical ? yFor(typical[1], min, max, h) : 0;
  const typicalY1 = typical ? yFor(typical[0], min, max, h) : 0;
  const zeroY = zero != null ? yFor(zero, min, max, h) : null;
  return (
    <div className="mix-lane">
      <div className="meter-label">
        <span>{label}</span>
        <span>{valueText}</span>
      </div>
      <svg
        className="mix-lane-svg"
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={label}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
          onSeekRatio(ratio);
        }}
      >
        {typical && (
          <rect
            className="mix-typical"
            x="0"
            y={Math.min(typicalY0, typicalY1)}
            width={w}
            height={Math.max(2, Math.abs(typicalY1 - typicalY0))}
          />
        )}
        {zeroY != null && <line className="mix-zero" x1="0" y1={zeroY} x2={w} y2={zeroY} />}
        <path className="mix-path" d={lanePath(values, min, max, w, h)} />
        <line className="mix-now-line" x1={nowX} y1="0" x2={nowX} y2={h} />
      </svg>
    </div>
  );
}

function Goniometer({
  density,
  audioRef,
  live,
}: {
  density: number[][] | null | undefined;
  audioRef: RefObject<HTMLAudioElement | null>;
  live: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;
    let raf = 0;
    const bufL = new Float32Array(1024);
    const bufR = new Float32Array(1024);

    const drawGrid = (w: number, h: number) => {
      ctx2d.fillStyle = "#0d0e12";
      ctx2d.fillRect(0, 0, w, h);
      if (density?.length) {
        const rows = density.length;
        const cols = density[0]?.length ?? 0;
        const cw = w / Math.max(1, cols);
        const ch = h / Math.max(1, rows);
        for (let y = 0; y < rows; y++) {
          const row = density[y];
          for (let x = 0; x < cols; x++) {
            const v = row[x] ?? 0;
            if (v <= 0) continue;
            ctx2d.fillStyle = `rgba(212, 164, 90, ${0.08 + v * 0.85})`;
            ctx2d.fillRect(x * cw, y * ch, cw + 0.5, ch + 0.5);
          }
        }
      }
      ctx2d.strokeStyle = "rgba(241, 235, 224, 0.16)";
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(w / 2, 8);
      ctx2d.lineTo(w / 2, h - 8);
      ctx2d.moveTo(8, h / 2);
      ctx2d.lineTo(w - 8, h / 2);
      ctx2d.stroke();
    };

    const paintLive = () => {
      const audio = audioRef.current;
      // Do not construct an AudioContext unless the mix is actually playing.
      // An unused context on the page makes WebKit/Blink run stem <audio>
      // through the pitch-hold stretcher (one locked tone for the whole WAV).
      if (!live) {
        const idle = audio ? mixTaps.get(audio) : null;
        if (idle && idle.ctx.state === "running") void idle.ctx.suspend();
      }
      const tap = live && audio ? tapMixAudio(audio) : null;
      if (tap && tap.ctx.state === "suspended") void tap.ctx.resume();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.floor(canvas.clientWidth * dpr);
      const h = Math.floor(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      drawGrid(w, h);
      if (live && tap) {
        tap.analyserL.getFloatTimeDomainData(bufL);
        tap.analyserR.getFloatTimeDomainData(bufR);
        ctx2d.fillStyle = "rgba(241, 235, 224, 0.85)";
        const n = Math.min(bufL.length, bufR.length);
        for (let i = 0; i < n; i += 2) {
          const mid = 0.5 * (bufL[i] + bufR[i]);
          const side = 0.5 * (bufL[i] - bufR[i]);
          const x = (side * 0.5 + 0.5) * w;
          const y = (0.5 - mid * 0.5) * h;
          ctx2d.fillRect(x, y, dpr, dpr);
        }
      }
    };

    const loop = () => {
      paintLive();
      if (live) raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [audioRef, density, live]);

  return <canvas ref={canvasRef} className="mix-gonio" width={180} height={180} aria-label="Mid/side goniometer" />;
}

function kindLabel(kind: MixAttribute["kind"]): string {
  if (kind === "strength") return "Keep";
  if (kind === "watch") return "Watch";
  return "Note";
}

type Props = {
  job: AnalysisJob;
  currentTime: number;
  durationSec: number;
  playing: boolean;
  listenStems: StemName[];
  audioRef: RefObject<HTMLAudioElement | null>;
  onSeek: (time: number) => void;
};

export default function MixViewer({
  job,
  currentTime,
  durationSec,
  playing,
  listenStems,
  audioRef,
  onSeek,
}: Props) {
  const stereo = job.analyses.stereo?.payload;
  const loudness = job.analyses.loudness?.payload;
  const freqBands = job.analyses.frequencyTimeline?.payload?.bands ?? [];
  const attributes = useMemo(
    () => mixAttributes(lessonInputFrom(stereo, loudness, freqBands)),
    [stereo, loudness, freqBands],
  );

  if (stereo?.width == null) {
    return (
      <article className="card mix-viewer">
        <h3>Mix viewer</h3>
        <p className="hint">Mono source — there is no stereo image to learn from.</p>
      </article>
    );
  }

  const widthSeries = stereo.widthOverTime ?? [];
  const panSeries = stereo.panOverTime ?? [];
  const phaseSeries = stereo.phaseOverTime ?? [];
  const levelSeries = stereo.levelDbOverTime ?? [];
  const hasSeries = widthSeries.length > 1;
  const nowWidth = hasSeries ? widthSeries[seriesIndex(widthSeries, currentTime, durationSec)] : stereo.width;
  const nowPan = panSeries.length ? panSeries[seriesIndex(panSeries, currentTime, durationSec)] : (stereo.lrBalance ?? 0);
  const nowPhase = phaseSeries.length
    ? phaseSeries[seriesIndex(phaseSeries, currentTime, durationSec)]
    : (stereo.phaseCorrelation ?? 0);
  const nowLevel = levelSeries.length ? levelSeries[seriesIndex(levelSeries, currentTime, durationSec)] : null;
  const live = playing && listenStems.length === 0;
  const seekRatio = (ratio: number) => {
    if (durationSec > 0) onSeek(ratio * durationSec);
  };

  return (
    <article className="card mix-viewer">
      <div className="mix-head">
        <h3>Mix viewer</h3>
        <p className="mix-kicker">Analysis only · not faders</p>
      </div>
      <p className="hint">
        Play the mix and watch these follow the playhead. They describe what is already in the file — Songist does
        not change width, L/R, or phase.
        {listenStems.length
          ? listenStems.length > 1
            ? " Hearing stacked stems: the goniometer and lanes still describe the mix file."
            : " Hearing a stem: the goniometer and lanes still describe the mix file."
          : ""}
        {!hasSeries ? " Re-analyze this file to fill width-over-time and stereo-by-band." : ""}
      </p>

      <div className="mix-scope-row">
        <div className="mix-gonio-wrap">
          <Goniometer density={stereo.goniometer?.density} audioRef={audioRef} live={live} />
          <div className="mix-gonio-caption">
            <span>Mid ↑</span>
            <span>Side →</span>
          </div>
          <p className="hint">
            A tall spike is a centered mix. Spread to the sides is stereo. Live dots follow the speakers
            {live ? " now" : " when the mix plays"}.
          </p>
        </div>
        <div className="mix-now">
          <div className="mix-now-item">
            <span className="mix-now-label">Now · width</span>
            <strong>
              {pctSide(nowWidth)} · S/M {sideToMidDb(nowWidth)} dB
            </strong>
            <span className="hint">Whole mix {pctSide(stereo.width)}</span>
          </div>
          <div className="mix-now-item">
            <span className="mix-now-label">Now · pan</span>
            <strong>{signedFixed(nowPan)}</strong>
            <span className="hint">Whole-mix L/R {signedFixed(stereo.lrBalance ?? 0)}</span>
          </div>
          <div className="mix-now-item">
            <span className="mix-now-label">Now · phase</span>
            <strong>{signedFixed(nowPhase)}</strong>
            <span className="hint">Whole-mix {signedFixed(stereo.phaseCorrelation ?? 0)}</span>
          </div>
          <div className="mix-now-item">
            <span className="mix-now-label">Loudness</span>
            <strong>
              {loudness?.integratedLufs ?? "—"} <small>LUFS</small>
            </strong>
            <span className="hint">
              {loudness?.crestDb != null ? `Crest ${loudness.crestDb.toFixed(1)} dB` : "Crest —"}
              {nowLevel != null ? ` · now ${nowLevel.toFixed(0)} dBFS` : ""}
            </span>
          </div>
        </div>
      </div>

      {hasSeries && (
        <div className="mix-lanes">
          <MixLane
            label="Width over time · 0–50% side"
            valueText={pctSide(nowWidth)}
            values={widthSeries}
            min={0}
            max={0.5}
            nowIndex={seriesIndex(widthSeries, currentTime, durationSec)}
            typical={[0.02, 0.15]}
            onSeekRatio={seekRatio}
          />
          <MixLane
            label="Pan over time · L −1 to +1 R"
            valueText={signedFixed(nowPan)}
            values={panSeries}
            min={-1}
            max={1}
            nowIndex={seriesIndex(panSeries, currentTime, durationSec)}
            typical={[-0.1, 0.1]}
            zero={0}
            onSeekRatio={seekRatio}
          />
          <MixLane
            label="Phase over time"
            valueText={signedFixed(nowPhase)}
            values={phaseSeries}
            min={-1}
            max={1}
            nowIndex={seriesIndex(phaseSeries, currentTime, durationSec)}
            typical={[0.8, 1]}
            zero={0}
            onSeekRatio={seekRatio}
          />
          {levelSeries.length > 1 && (
            <MixLane
              label="Level over time · dBFS"
              valueText={nowLevel != null ? `${nowLevel.toFixed(1)} dB` : "—"}
              values={levelSeries}
              min={-48}
              max={0}
              nowIndex={seriesIndex(levelSeries, currentTime, durationSec)}
              onSeekRatio={seekRatio}
            />
          )}
        </div>
      )}

      {!!stereo.bands?.length && (
        <div className="mix-bands">
          <div className="meter-label">
            <span>Stereo by band · side energy</span>
            <span>Bass stays centered · air can be wide</span>
          </div>
          {stereo.bands.map((band) => {
            const now =
              band.widthOverTime?.length && durationSec > 0
                ? band.widthOverTime[seriesIndex(band.widthOverTime, currentTime, durationSec)]
                : band.width;
            const fill = Math.min(100, (now / 0.5) * 100);
            return (
              <div className="mix-band" key={band.name}>
                <span className="mix-band-name">{band.name}</span>
                <div className="mix-band-track">
                  <div className="typical-span left" title="Typical centered band, about 0–15% side" />
                  <div className="fill" style={{ width: `${fill}%` }} />
                </div>
                <span className="mix-band-val">
                  {Math.round(now * 100)}%
                  <small> whole {Math.round(band.width * 100)}%</small>
                </span>
              </div>
            );
          })}
          <p className="hint">
            Same width number as the stereo card, split by frequency. Bars use a 0–50% side scale so a typical mix
            is readable. Click the lanes above to scrub; the band fills follow.
          </p>
        </div>
      )}

      {!!attributes.length && (
        <div className="mix-attrs">
          <div className="meter-label">
            <span>What to learn from this mix</span>
            <span>Readings, not a grade</span>
          </div>
          <div className="mix-attr-grid">
            {attributes.map((attr) => (
              <article key={attr.id} className={`mix-attr ${attr.kind}`}>
                <header>
                  <h4>{attr.title}</h4>
                  <span>{kindLabel(attr.kind)}</span>
                </header>
                <p className="mix-attr-verdict">{attr.verdict}</p>
                <p className="hint">{attr.detail}</p>
              </article>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
