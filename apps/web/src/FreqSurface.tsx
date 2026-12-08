import { useEffect, useRef } from "react";

type Layer = {
  db: number[][];
  tint?: string;
};

type Props = {
  layers: Layer[];
  dbMin: number;
  dbMax: number;
  durationSec: number;
  currentTime: number;
  zoom: number;
  pan: number;
  yaw: number;
  pitch: number;
  onSeek: (time: number) => void;
  onOrbit: (yaw: number, pitch: number) => void;
  onPan: (pan: number) => void;
};

const MAGMA = [
  [0, 0, 4],
  [28, 16, 68],
  [79, 18, 123],
  [129, 37, 129],
  [181, 54, 122],
  [229, 80, 100],
  [251, 135, 97],
  [254, 194, 135],
  [252, 253, 191],
];

function lerpColor(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t)) * (MAGMA.length - 1);
  const i = Math.min(MAGMA.length - 2, Math.floor(x));
  const f = x - i;
  const a = MAGMA[i];
  const b = MAGMA[i + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ];
}

function parseTint(tint: string): [number, number, number] {
  const hex = tint.replace("#", "");
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function amp(db: number, dbMin: number, dbMax: number): number {
  return Math.min(1, Math.max(0, (db - dbMin) / (dbMax - dbMin)));
}

type Pt = { x: number; y: number; d: number };

function project(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  cx: number,
  cy: number,
  scale: number,
): Pt {
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const x0 = (x - 0.5) * 2.35;
  const y0 = (y - 0.28) * 1.15;
  const z0 = z * 0.92;
  const x1 = x0 * cyaw - y0 * syaw;
  const y1 = x0 * syaw + y0 * cyaw;
  const y2 = y1 * cp - z0 * sp;
  const z2 = y1 * sp + z0 * cp;
  const persp = 2.4 / (2.4 + y2 + 1.15);
  return { x: cx + x1 * scale * persp, y: cy - z2 * scale * persp, d: y2 };
}

export default function FreqSurface({
  layers,
  dbMin,
  dbMax,
  durationSec,
  currentTime,
  zoom,
  pan,
  yaw,
  pitch,
  onSeek,
  onOrbit,
  onPan,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    yaw: number;
    pitch: number;
    pan: number;
    orbit: boolean;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#050506";
    ctx.fillRect(0, 0, w, h);

    const layer = layers[0];
    if (!layer?.db.length || !layer.db[0]?.length) return;

    const rows = layer.db.length;
    const cols = layer.db[0].length;
    const t0 = pan;
    const t1 = Math.min(1, pan + 1 / zoom);
    const col0 = Math.max(0, Math.floor(t0 * (cols - 1)));
    const col1 = Math.min(cols - 1, Math.ceil(t1 * (cols - 1)));
    const span = Math.max(1, col1 - col0);
    const cx = w * 0.5;
    const cy = h * 0.64;
    const scale = Math.min(w * 0.33, h * 0.88);

    const mapT = (col: number) => (col - col0) / span;
    const mapF = (row: number) => row / (rows - 1);
    const mapZ = (row: number, col: number, db: number[][]) => amp(db[row][col] ?? dbMin, dbMin, dbMax);

    type Face = { pts: Pt[]; fill: string; d: number };
    const faces: Face[] = [];

    for (const item of layers) {
      const grid = item.db;
      if (!grid.length) continue;
      const tint = item.tint ? parseTint(item.tint) : null;
      const rMax = Math.min(rows, grid.length) - 1;
      const cMax = Math.min(cols, grid[0]?.length ?? 0) - 1;
      for (let r = 0; r < rMax; r++) {
        for (let c = col0; c < Math.min(col1, cMax); c++) {
          const z00 = mapZ(r, c, grid);
          const z10 = mapZ(r, c + 1, grid);
          const z01 = mapZ(r + 1, c, grid);
          const z11 = mapZ(r + 1, c + 1, grid);
          const p00 = project(mapT(c), mapF(r), z00, yaw, pitch, cx, cy, scale);
          const p10 = project(mapT(c + 1), mapF(r), z10, yaw, pitch, cx, cy, scale);
          const p01 = project(mapT(c), mapF(r + 1), z01, yaw, pitch, cx, cy, scale);
          const p11 = project(mapT(c + 1), mapF(r + 1), z11, yaw, pitch, cx, cy, scale);
          const rise = (z00 + z10 + z01 + z11) / 4;
          const nx = z00 + z01 - z10 - z11;
          const ny = z00 + z10 - z01 - z11;
          const light = Math.min(1, Math.max(0.28, 0.55 + nx * 0.35 + ny * 0.2 + rise * 0.25));
          let rgb = tint ?? lerpColor(rise);
          rgb = [rgb[0] * light, rgb[1] * light, rgb[2] * light];
          const alpha = tint ? 0.72 : 1;
          faces.push({
            pts: [p00, p10, p11, p01],
            fill: `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${alpha})`,
            d: (p00.d + p10.d + p11.d + p01.d) / 4,
          });
        }
      }
    }

    faces.sort((a, b) => b.d - a.d);
    for (const face of faces) {
      ctx.beginPath();
      ctx.moveTo(face.pts[0].x, face.pts[0].y);
      for (let i = 1; i < face.pts.length; i++) ctx.lineTo(face.pts[i].x, face.pts[i].y);
      ctx.closePath();
      ctx.fillStyle = face.fill;
      ctx.fill();
    }

    const box = [
      project(0, 0, 0, yaw, pitch, cx, cy, scale),
      project(1, 0, 0, yaw, pitch, cx, cy, scale),
      project(1, 1, 0, yaw, pitch, cx, cy, scale),
      project(0, 1, 0, yaw, pitch, cx, cy, scale),
      project(0, 0, 1, yaw, pitch, cx, cy, scale),
    ];
    ctx.strokeStyle = "rgba(241,235,224,0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(box[0].x, box[0].y);
    ctx.lineTo(box[1].x, box[1].y);
    ctx.lineTo(box[2].x, box[2].y);
    ctx.lineTo(box[3].x, box[3].y);
    ctx.closePath();
    ctx.moveTo(box[0].x, box[0].y);
    ctx.lineTo(box[4].x, box[4].y);
    ctx.stroke();

    ctx.fillStyle = "rgba(241,235,224,0.55)";
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("time →", box[1].x - 36, box[1].y + 16);
    ctx.fillText("Hz", box[3].x - 18, box[3].y - 6);
    ctx.fillText("dB ↑", box[4].x - 10, box[4].y - 8);

    if (durationSec > 0) {
      const t = (currentTime / durationSec - t0) / (t1 - t0);
      if (t >= 0 && t <= 1) {
        const a = project(t, 0, 0, yaw, pitch, cx, cy, scale);
        const b = project(t, 1, 0, yaw, pitch, cx, cy, scale);
        const c = project(t, 1, 1, yaw, pitch, cx, cy, scale);
        const d = project(t, 0, 1, yaw, pitch, cx, cy, scale);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.lineTo(d.x, d.y);
        ctx.closePath();
        ctx.fillStyle = "rgba(212,164,90,0.18)";
        ctx.fill();
        ctx.strokeStyle = "rgba(212,164,90,0.9)";
        ctx.stroke();
      }
    }
  }, [layers, dbMin, dbMax, durationSec, currentTime, zoom, pan, yaw, pitch]);

  const timeFromClientX = (clientX: number, rect: DOMRect) => {
    const pivot = (clientX - rect.left) / rect.width;
    return (pan + pivot / zoom) * durationSec;
  };

  return (
    <canvas
      ref={canvasRef}
      className="freq-surface"
      onPointerDown={(event) => {
        (event.currentTarget as HTMLCanvasElement).setPointerCapture(event.pointerId);
        drag.current = {
          x: event.clientX,
          y: event.clientY,
          yaw,
          pitch,
          pan,
          orbit: event.shiftKey || event.altKey || event.button === 2,
          moved: false,
        };
      }}
      onPointerMove={(event) => {
        const info = drag.current;
        if (!info) return;
        const dx = event.clientX - info.x;
        const dy = event.clientY - info.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) info.moved = true;
        if (info.orbit) {
          onOrbit(info.yaw + dx * 0.008, Math.min(1.15, Math.max(0.12, info.pitch + dy * 0.008)));
        } else {
          onPan(info.pan - dx / ((event.currentTarget.clientWidth || 1) * zoom));
        }
      }}
      onPointerUp={(event) => {
        const info = drag.current;
        drag.current = null;
        if (!info || info.moved || info.orbit) return;
        const rect = event.currentTarget.getBoundingClientRect();
        onSeek(timeFromClientX(event.clientX, rect));
      }}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}
