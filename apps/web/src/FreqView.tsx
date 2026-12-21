import { useEffect, useMemo, useRef, useState } from "react";
import { surfaceUrl } from "./api";
import FreqSurface from "./FreqSurface";
import type { FreqProbe } from "./FreqSurface";
import { STEM_COLOR } from "./StemsPanel";
import {
  applyTimelineWheel,
  clampPan,
  fmtWindow,
  maxZoomFor,
  MIN_ZOOM,
  visibleRange,
  zoomAnchor,
  zoomAround,
} from "./freqZoom";
import {
  DEFAULT_FFT_SIZE,
  FFT_SIZES,
  fftBinLabel,
  fftChipLabel,
  wantsLiveSurface,
  type FftScope,
  type FftSize,
} from "./freqFft";
import { hzChipLabel, hzViewPresets } from "./freqHz";
import type { GraphView } from "./stemGraph";
import type { FrequencyPayload, StemFrequencyPayload, StemName } from "./types";

type Props = {
  jobId: string;
  ready: boolean;
  view: GraphView;
  freq: FrequencyPayload | null | undefined;
  srcFor: (stem: StemName | null) => string;
  durationSec: number;
  currentTime: number;
  playing?: boolean;
  beats: number[];
  listenStems: StemName[];
  zoom: number;
  pan: number;
  onZoomPan: (next: { zoom: number; pan: number }) => void;
  onSeek: (time: number) => void;
  onNeedJob: () => void;
};

function hzLabel(hz: number): string {
  return hzChipLabel(hz);
}

async function surfaceFromImage(src: string, rows = 128, cols = 160): Promise<number[][]> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, cols, rows);
  const data = ctx.getImageData(0, 0, cols, rows).data;
  const db: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: number[] = [];
    const srcR = rows - 1 - r;
    for (let c = 0; c < cols; c++) {
      const i = (srcR * cols + c) * 4;
      const lum = (data[i] + data[i + 1] + data[i + 2]) / (3 * 255);
      row.push(-80 + lum * 80);
    }
    db.push(row);
  }
  return db;
}

function payloadFor(freq: FrequencyPayload | null | undefined, stem: StemName | null): StemFrequencyPayload | null {
  if (!freq) return null;
  if (stem) return freq.stems?.[stem] ?? freq;
  return freq;
}

export default function FreqView({
  jobId,
  ready,
  view,
  freq,
  srcFor,
  durationSec,
  currentTime,
  playing = false,
  beats,
  listenStems,
  zoom,
  pan,
  onZoomPan,
  onSeek,
  onNeedJob,
}: Props) {
  const viewRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const [yaw, setYaw] = useState(0.32);
  const [pitch, setPitch] = useState(0.58);
  const [dragMode, setDragMode] = useState<"rotate" | "pan">("rotate");
  const [full, setFull] = useState(false);
  const [hover, setHover] = useState<FreqProbe | null>(null);
  const [pinned, setPinned] = useState<FreqProbe | null>(null);
  const [freqCeil, setFreqCeil] = useState(8000);
  const [fftSize, setFftSize] = useState<FftSize>(DEFAULT_FFT_SIZE);
  const [fftScope, setFftScope] = useState<FftScope>("window");
  const [sampled, setSampled] = useState<Record<string, number[][]>>({});
  const [windowed, setWindowed] = useState<Record<string, number[][]>>({});
  const [windowMaxHz, setWindowMaxHz] = useState<number | null>(null);
  const [liveCoversView, setLiveCoversView] = useState(false);
  const [fftBusy, setFftBusy] = useState(false);
  const drag = useRef<{ x: number; pan: number; moved: boolean } | null>(null);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const durationRef = useRef(durationSec);
  const currentTimeRef = useRef(currentTime);
  const onZoomPanRef = useRef(onZoomPan);
  zoomRef.current = zoom;
  panRef.current = pan;
  durationRef.current = durationSec;
  currentTimeRef.current = currentTime;
  onZoomPanRef.current = onZoomPan;

  const srcKey = view.mode === "mix" ? "mix" : view.stems.join("+");
  useEffect(() => {
    setFreqCeil(8000);
  }, [jobId, srcKey]);

  const layers = useMemo(() => {
    const names = view.mode === "stack" ? view.stems : view.mode === "single" ? view.stems : [null];
    const out: { db: number[][]; tint?: string }[] = [];
    for (const name of names) {
      const payload = payloadFor(freq ?? null, name);
      const grid = windowed[name ?? "mix"] ?? payload?.surface?.db ?? sampled[name ?? "mix"];
      if (!grid?.length) continue;
      out.push({
        db: grid,
        tint: view.mode === "stack" && name ? STEM_COLOR[name] : undefined,
      });
    }
    return out;
  }, [freq, view, sampled, windowed]);

  useEffect(() => {
    let cancelled = false;
    const names: Array<StemName | null> =
      view.mode === "mix" ? [null] : view.stems.length ? view.stems : [null];
    void Promise.all(
      names.map(async (name) => {
        const payload = payloadFor(freq ?? null, name);
        if (payload?.surface?.db?.length) return;
        const key = name ?? "mix";
        if (sampled[key]) return;
        try {
          const db = await surfaceFromImage(srcFor(name));
          if (!cancelled && db.length) {
            setSampled((prev) => (prev[key] ? prev : { ...prev, [key]: db }));
          }
        } catch {
          /* image not ready */
        }
      }),
    );
    return () => {
      cancelled = true;
    };
  }, [freq, view, srcFor, sampled]);

  useEffect(() => {
    if (mode !== "3d" || !playing || !durationSec) return;
    const { start, end } = visibleRange(zoom, pan, durationSec);
    if (currentTime < start || currentTime > end) {
      onZoomPan({ zoom, pan: clampPan(zoom, currentTime / durationSec - 0.25 / zoom) });
    }
  }, [mode, playing, durationSec, currentTime, zoom, pan, onZoomPan]);

  const capZoom = maxZoomFor(durationSec);

  useEffect(() => {
    setWindowed({});
    setWindowMaxHz(null);
    setLiveCoversView(false);
    setFftBusy(false);
  }, [jobId, srcKey]);

  useEffect(() => {
    if (mode !== "3d" || !ready || !durationSec) return;
    const viewRange = visibleRange(zoom, pan, durationSec);
    const span = viewRange.end - viewRange.start;
    if (!wantsLiveSurface(span, fftSize, fftScope)) {
      setWindowed({});
      setWindowMaxHz(null);
      setLiveCoversView(false);
      setFftBusy(false);
      return;
    }
    const fetchStart = fftScope === "song" ? 0 : viewRange.start;
    const fetchEnd = fftScope === "song" ? durationSec : viewRange.end;
    const covers =
      Math.abs(fetchStart - viewRange.start) < 0.05 && Math.abs(fetchEnd - viewRange.end) < 0.05;
    const nyquist = freq?.surface?.freqMaxHz ?? 20000;
    const ceil = Math.min(nyquist, Math.max(500, freqCeil));
    const names: Array<StemName | null> =
      view.mode === "mix" ? [null] : view.stems.length ? view.stems : [null];
    let cancelled = false;
    const handle = window.setTimeout(() => {
      if (cancelled) return;
      setFftBusy(true);
      void Promise.all(
        names.map(async (name) => {
          const res = await fetch(surfaceUrl(jobId, fetchStart, fetchEnd, name, ceil, fftSize));
          if (!res.ok) throw new Error("surface");
          const body = (await res.json()) as { db?: number[][]; freqMaxHz?: number };
          return [name ?? "mix", body.db ?? [], body.freqMaxHz] as const;
        }),
      )
        .then((rows) => {
          if (cancelled) return;
          const next: Record<string, number[][]> = {};
          let band = ceil;
          for (const [key, db, hz] of rows) {
            if (db.length) next[key] = db;
            if (typeof hz === "number" && Number.isFinite(hz) && hz > 0) band = hz;
          }
          setWindowed(next);
          setWindowMaxHz(Object.keys(next).length ? band : null);
          setLiveCoversView(covers);
          setFftBusy(false);
        })
        .catch(() => {
          if (!cancelled) setFftBusy(false);
        });
    }, 70);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [mode, ready, durationSec, zoom, pan, jobId, srcKey, freqCeil, freq?.surface?.freqMaxHz, fftSize, fftScope]);

  const applyZoom = (factor: number, pivot?: number) => {
    const view = visibleRange(zoom, pan, durationSec);
    const around = pivot ?? zoomAnchor(currentTime, view.start, view.end, durationSec);
    onZoomPan(zoomAround(zoom, pan, factor, around, capZoom));
  };

  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFull(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [full]);

  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const pointer = (event.clientX - rect.left) / Math.max(1, rect.width);
      onZoomPanRef.current(
        applyTimelineWheel(
          zoomRef.current,
          panRef.current,
          durationRef.current,
          currentTimeRef.current,
          event,
          pointer,
          rect.width,
          maxZoomFor(durationRef.current),
        ),
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const playheadPct = durationSec > 0 ? (currentTime / durationSec) * 100 : 0;
  const layerStyle = {
    transform: `translateX(${-pan * zoom * 100}%) scaleX(${zoom})`,
    transformOrigin: "0 0",
  } as const;
  const dbMin = freq?.surface?.dbMin ?? freq?.dbMin ?? -80;
  const dbMax = freq?.surface?.dbMax ?? freq?.dbMax ?? 0;
  const fMin = freq?.surface?.freqMinHz ?? 0;
  const fMax = freq?.surface?.freqMaxHz ?? 20000;
  const freqPresets = hzViewPresets(fMax);
  const displayMaxHz = Math.min(fMax, Math.max(500, freqCeil));
  const gridMaxHz = windowMaxHz ?? fMax;
  const viewRange = durationSec ? visibleRange(zoom, pan, durationSec) : { start: 0, end: 0 };
  const liveWindow = wantsLiveSurface(viewRange.end - viewRange.start, fftSize, fftScope);
  const sampleRate = freq?.sampleRate ?? 44100;
  const axis = [0.04, 0.35, 0.65, 0.96].map((frac) => {
    const t = 1 - frac;
    return hzLabel(Math.exp(Math.log(20) + t * (Math.log(Math.max(fMax, 40)) - Math.log(20))));
  });

  const seekFromX = (clientX: number, el: HTMLElement | null) => {
    if (!el || !durationSec) return;
    const rect = el.getBoundingClientRect();
    const pivot = (clientX - rect.left) / Math.max(1, rect.width);
    onSeek((pan + pivot / zoom) * durationSec);
  };

  const probe2d = (clientX: number, clientY: number, el: HTMLElement | null): FreqProbe | null => {
    if (!el || !durationSec) return null;
    const rect = el.getBoundingClientRect();
    const u = (clientX - rect.left) / Math.max(1, rect.width);
    const v = (clientY - rect.top) / Math.max(1, rect.height);
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const timeSec = (pan + u / zoom) * durationSec;
    const hz = Math.exp(Math.log(20) + (1 - v) * (Math.log(Math.max(fMax, 40)) - Math.log(20)));
    const grid = layers[0]?.db;
    let db = dbMin;
    if (grid?.length && grid[0]?.length) {
      const linear = freq?.surface?.freqAxis !== "log";
      const rowT = linear
        ? (hz - fMin) / Math.max(1, fMax - fMin)
        : 1 - v;
      const row = Math.min(grid.length - 1, Math.max(0, Math.round(rowT * (grid.length - 1))));
      const col = Math.min(grid[0].length - 1, Math.max(0, Math.round((timeSec / durationSec) * (grid[0].length - 1))));
      db = grid[row][col] ?? dbMin;
    }
    return { timeSec, hz, db };
  };

  const shown = pinned ?? hover;
  const readout = shown
    ? `${fmtWindow(shown.timeSec)} · ${hzLabel(shown.hz)} · ${shown.db.toFixed(1)} dB`
    : "";

  const renderBeats = (keyPrefix: string) =>
    ready &&
    beats.map((t, i) => (
      <div
        key={`${keyPrefix}-${t}-${i}`}
        className={`beat ${i % 4 === 0 ? "down" : ""}`}
        style={{ left: `${(t / (durationSec || 1)) * 100}%` }}
      />
    ));

  return (
    <div
      className={`spec-wrap${view.mode === "stack" && mode === "2d" ? " stacked" : ""}${mode === "3d" ? " mode-3d" : ""}${full ? " fullscreen" : ""}`}
      ref={viewRef}
    >
      <div className="spec-tools">
        <button type="button" className={mode === "3d" ? "chip on" : "chip"} onClick={() => setMode("3d")}>
          3D
        </button>
        <button type="button" className={mode === "2d" ? "chip on" : "chip"} onClick={() => setMode("2d")}>
          2D
        </button>
        <button type="button" className="chip" onClick={() => applyZoom(1 / 1.35)} disabled={zoom <= MIN_ZOOM}>
          −
        </button>
        <button type="button" className="chip" onClick={() => applyZoom(1.35)} disabled={zoom >= capZoom}>
          +
        </button>
        <button
          type="button"
          className="chip"
          onClick={() => {
            onZoomPan({ zoom: 1, pan: 0 });
            setYaw(0.32);
            setPitch(0.58);
          }}
        >
          Reset
        </button>
        {mode === "3d" && (
          <>
            <button
              type="button"
              className={dragMode === "rotate" ? "chip on" : "chip"}
              onClick={() => setDragMode("rotate")}
            >
              Rotate
            </button>
            <button
              type="button"
              className={dragMode === "pan" ? "chip on" : "chip"}
              onClick={() => setDragMode("pan")}
            >
              Pan
            </button>
            <button
              type="button"
              className="chip"
              disabled={!durationSec}
              onClick={() => {
                const t = currentTime / durationSec;
                onZoomPan({ zoom, pan: clampPan(zoom, t - 0.3 / zoom) });
              }}
            >
              Now
            </button>
          </>
        )}
        {mode === "3d" && (
          <>
            <span className="spec-zoom-label">Hz</span>
            {freqPresets.map((hz) => (
              <button
                key={hz}
                type="button"
                className={Math.abs(displayMaxHz - hz) < 1 ? "chip on" : "chip"}
                onClick={() => setFreqCeil(hz)}
              >
                {hzChipLabel(hz)}
              </button>
            ))}
            <button
              type="button"
              className={displayMaxHz >= fMax - 1 ? "chip on" : "chip"}
              onClick={() => setFreqCeil(fMax)}
            >
              {Math.round(fMax / 1000)} kHz
            </button>
            <div className="spec-control" role="group" aria-label="FFT size">
              <span className="spec-control-kicker">
                FFT
                <small>{fftBusy ? "resampling…" : fftBinLabel(fftSize, sampleRate)}</small>
              </span>
              {FFT_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  className={fftSize === size ? "chip on" : "chip"}
                  onClick={() => setFftSize(size)}
                >
                  {fftChipLabel(size)}
                </button>
              ))}
            </div>
            <div className="spec-control" role="group" aria-label="FFT range">
              <span className="spec-control-kicker">
                Apply
                <small>
                  {fftScope === "window"
                    ? liveWindow
                      ? "visible time"
                      : "2k overview"
                    : "full mix"}
                </small>
              </span>
              <button
                type="button"
                className={fftScope === "window" ? "chip on" : "chip"}
                onClick={() => setFftScope("window")}
              >
                Window
              </button>
              <button
                type="button"
                className={fftScope === "song" ? "chip on" : "chip"}
                onClick={() => setFftScope("song")}
              >
                Song
              </button>
            </div>
          </>
        )}
        <button type="button" className={full ? "chip on" : "chip"} onClick={() => setFull((on) => !on)}>
          {full ? "Exit" : "Full"}
        </button>
        {readout ? <span className="spec-readout">{readout}</span> : null}
        <span className="spec-zoom-label">
          {zoom.toFixed(1)}×
          {durationSec ? ` · ${fmtWindow(viewRange.start)}–${fmtWindow(viewRange.end)}` : ""}
          {mode === "3d"
            ? dragMode === "rotate"
              ? " · drag rotate · drag gold now to scrub · hold now at an edge to scroll · shift or sideways scroll pans"
              : " · drag pan · drag gold now to scrub · hold now at an edge to scroll · shift or sideways scroll pans"
            : " · scroll zoom · shift or sideways scroll pans · chords and lyrics follow this window"}
        </span>
      </div>
      {mode === "2d" && view.mode !== "stack" && (
        <div className="freq-axis">
          {axis.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      )}
      <div className="spec-column">
        {mode === "3d" ? (
          <div className="spec spec-3d">
            <FreqSurface
              layers={layers}
              dbMin={dbMin}
              dbMax={dbMax}
              freqMinHz={fMin}
              freqMaxHz={gridMaxHz}
              displayMaxHz={displayMaxHz}
              durationSec={durationSec}
              currentTime={currentTime}
              zoom={zoom}
              pan={pan}
              viewStartSec={viewRange.start}
              viewEndSec={viewRange.end}
              gridCoversView={
                liveCoversView && Boolean(windowed.mix || view.stems.some((name) => windowed[name]))
              }
              yaw={yaw}
              pitch={pitch}
              dragMode={dragMode}
              probe={pinned}
              onSeek={onSeek}
              onOrbit={(nextYaw, nextPitch) => {
                setYaw(nextYaw);
                setPitch(nextPitch);
              }}
              onPan={(next) => onZoomPan({ zoom, pan: clampPan(zoom, next) })}
              onProbe={setHover}
              onPin={setPinned}
            />
          </div>
        ) : view.mode === "stack" ? (
          <div className="spec-stack">
            {view.stems.map((name) => (
              <div key={name} className={`spec-lane${listenStems.includes(name) ? " live" : ""}`}>
                <div className="spec-lane-label">
                  <span className="spec-lane-hz">20 kHz</span>
                  <span className="spec-lane-name" style={{ color: STEM_COLOR[name] }}>
                    {name}
                  </span>
                  <span className="spec-lane-hz">20 Hz</span>
                </div>
                <div
                  className="spec"
                  onPointerDown={(event) => {
                    (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
                    drag.current = { x: event.clientX, pan, moved: false };
                  }}
                  onPointerMove={(event) => {
                    if (!drag.current) {
                      setHover(probe2d(event.clientX, event.clientY, event.currentTarget));
                      return;
                    }
                    const dx = event.clientX - drag.current.x;
                    if (Math.abs(dx) > 3) drag.current.moved = true;
                    onZoomPan({
                      zoom,
                      pan: clampPan(zoom, drag.current.pan - dx / ((event.currentTarget.clientWidth || 1) * zoom)),
                    });
                  }}
                  onPointerUp={(event) => {
                    const info = drag.current;
                    drag.current = null;
                    const next = probe2d(event.clientX, event.clientY, event.currentTarget);
                    if (next) setHover(next);
                    if (!info || info.moved) return;
                    if (next) setPinned(next);
                    seekFromX(event.clientX, event.currentTarget);
                  }}
                  onPointerLeave={() => setHover(null)}
                >
                  <div className="spec-layer" style={layerStyle}>
                    {ready ? (
                      <img
                        src={srcFor(name)}
                        alt={`${name} spectrogram`}
                        style={{ height: view.stems.length <= 2 ? 140 : 104 }}
                        onLoad={onNeedJob}
                      />
                    ) : (
                      <div style={{ height: view.stems.length <= 2 ? 140 : 104 }} />
                    )}
                    {renderBeats(name)}
                    <div className="playhead" style={{ left: `${playheadPct}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div
            className="spec"
            onPointerDown={(event) => {
              (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
              drag.current = { x: event.clientX, pan, moved: false };
            }}
            onPointerMove={(event) => {
              if (!drag.current) {
                setHover(probe2d(event.clientX, event.clientY, event.currentTarget));
                return;
              }
              const dx = event.clientX - drag.current.x;
              if (Math.abs(dx) > 3) drag.current.moved = true;
              onZoomPan({
                zoom,
                pan: clampPan(zoom, drag.current.pan - dx / ((event.currentTarget.clientWidth || 1) * zoom)),
              });
            }}
            onPointerUp={(event) => {
              const info = drag.current;
              drag.current = null;
              const next = probe2d(event.clientX, event.clientY, event.currentTarget);
              if (next) setHover(next);
              if (!info || info.moved) return;
              if (next) setPinned(next);
              seekFromX(event.clientX, event.currentTarget);
            }}
            onPointerLeave={() => setHover(null)}
          >
            <div className="spec-layer" style={layerStyle}>
              {ready ? (
                <img
                  src={srcFor(view.mode === "single" ? view.stems[0] : null)}
                  alt="Log-frequency spectrogram"
                  onLoad={onNeedJob}
                />
              ) : (
                <div style={{ height: 280 }} />
              )}
              {renderBeats("mix")}
              <div className="playhead" style={{ left: `${playheadPct}%` }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
