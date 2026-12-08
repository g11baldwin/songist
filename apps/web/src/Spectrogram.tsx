import { useEffect, useMemo, useRef, useState } from "react";

const MIN_ZOOM = 1;
const MAX_ZOOM = 14;

function hzLabel(hz: number): string {
  if (hz >= 1000) {
    const k = hz / 1000;
    return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}

function yToHz(yFrac: number, fMin: number, fMax: number): number {
  const t = Math.min(1, Math.max(0, yFrac));
  return Math.exp(Math.log(fMax) + t * (Math.log(fMin) - Math.log(fMax)));
}

type Props = {
  src: string | null;
  ready: boolean;
  durationSec: number;
  currentTime: number;
  beats: number[];
  fMinHz: number;
  fMaxHz: number;
  onSeek: (time: number) => void;
};

export default function Spectrogram({
  src,
  ready,
  durationSec,
  currentTime,
  beats,
  fMinHz,
  fMaxHz,
  onSeek,
}: Props) {
  const viewRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);

  useEffect(() => {
    setZoom(1);
    setTx(0);
    setTy(0);
  }, [src]);

  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.18 : 1 / 1.18;
      zoomAt(factor, event.clientX - rect.left, event.clientY - rect.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const clampPan = (nextZoom: number, nextTx: number, nextTy: number) => {
    const view = viewRef.current;
    if (!view) return { tx: nextTx, ty: nextTy };
    const w = view.clientWidth;
    const h = view.clientHeight;
    const minX = w - w * nextZoom;
    const minY = h - h * nextZoom;
    return {
      tx: Math.min(0, Math.max(minX, nextTx)),
      ty: Math.min(0, Math.max(minY, nextTy)),
    };
  };

  const zoomAt = (factor: number, cx: number, cy: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
    if (next === zoom) return;
    const ix = (cx - tx) / zoom;
    const iy = (cy - ty) / zoom;
    const nextTx = cx - ix * next;
    const nextTy = cy - iy * next;
    const pan = clampPan(next, nextTx, nextTy);
    setZoom(next);
    setTx(pan.tx);
    setTy(pan.ty);
  };

  const labels = useMemo(() => {
    const view = viewRef.current;
    const h = view?.clientHeight || 280;
    const fracs = [0.04, 0.35, 0.65, 0.96];
    return fracs.map((frac) => {
      const yImage = (frac * h - ty) / (h * zoom);
      return hzLabel(yToHz(yImage, fMinHz, fMaxHz));
    });
  }, [zoom, ty, fMinHz, fMaxHz]);

  const timeFromClientX = (clientX: number) => {
    const view = viewRef.current;
    if (!view || !durationSec) return 0;
    const rect = view.getBoundingClientRect();
    const cx = clientX - rect.left;
    const xImage = (cx - tx) / zoom;
    const ratio = Math.min(1, Math.max(0, xImage / rect.width));
    return ratio * durationSec;
  };

  return (
    <div className="spec-wrap">
      <div className="freq-axis">
        {labels.map((label, i) => (
          <span key={`${label}-${i}`}>{label}</span>
        ))}
      </div>
      <div className="spec-column">
        <div className="spec-tools">
          <button type="button" className="chip" onClick={() => zoomAt(1 / 1.35, (viewRef.current?.clientWidth ?? 0) / 2, (viewRef.current?.clientHeight ?? 0) / 2)}>
            −
          </button>
          <button type="button" className="chip" onClick={() => zoomAt(1.35, (viewRef.current?.clientWidth ?? 0) / 2, (viewRef.current?.clientHeight ?? 0) / 2)}>
            +
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => {
              setZoom(1);
              setTx(0);
              setTy(0);
            }}
          >
            Reset
          </button>
          <span className="spec-zoom-label">{zoom.toFixed(1)}× · scroll to zoom · drag to pan</span>
        </div>
        <div
          className="spec"
          ref={viewRef}
          onPointerDown={(event) => {
            (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX, y: event.clientY, tx, ty, moved: false };
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            const dx = event.clientX - drag.current.x;
            const dy = event.clientY - drag.current.y;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.current.moved = true;
            const pan = clampPan(zoom, drag.current.tx + dx, drag.current.ty + dy);
            setTx(pan.tx);
            setTy(pan.ty);
          }}
          onPointerUp={(event) => {
            const info = drag.current;
            drag.current = null;
            if (!info || info.moved) return;
            onSeek(timeFromClientX(event.clientX));
          }}
        >
          <div className="spec-layer" style={{ transform: `translate(${tx}px, ${ty}px) scale(${zoom})` }}>
            {ready && src ? <img src={src} alt="Log-frequency spectrogram" draggable={false} /> : <div style={{ height: 280 }} />}
            {ready &&
              beats.map((t, i) => (
                <div
                  key={`${t}-${i}`}
                  className={`beat ${i % 4 === 0 ? "down" : ""}`}
                  style={{ left: `${(t / (durationSec || 1)) * 100}%` }}
                />
              ))}
            <div className="playhead" style={{ left: `${durationSec > 0 ? (currentTime / durationSec) * 100 : 0}%` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
