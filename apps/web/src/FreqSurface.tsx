import { useEffect, useRef, useState } from "react";
import { panToPlaceTime } from "./freqZoom";
import { useEdgeScrub } from "./useEdgeScrub";

type Layer = {
  db: number[][];
  tint?: string;
};

export type FreqProbe = {
  timeSec: number;
  hz: number;
  db: number;
};

type Props = {
  layers: Layer[];
  dbMin: number;
  dbMax: number;
  freqMinHz: number;
  freqMaxHz: number;
  displayMaxHz: number;
  durationSec: number;
  currentTime: number;
  zoom: number;
  pan: number;
  viewStartSec: number;
  viewEndSec: number;
  gridCoversView: boolean;
  yaw: number;
  pitch: number;
  dragMode: "rotate" | "pan";
  probe: FreqProbe | null;
  onSeek: (time: number) => void;
  onOrbit: (yaw: number, pitch: number) => void;
  onPan: (pan: number) => void;
  onProbe: (probe: FreqProbe | null) => void;
  onPin: (probe: FreqProbe) => void;
};

const RAINBOW = [
  [28, 0, 72],
  [62, 24, 168],
  [16, 72, 230],
  [0, 186, 214],
  [48, 220, 64],
  [210, 255, 36],
  [255, 236, 48],
];

function lerpColor(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t)) * (RAINBOW.length - 1);
  const i = Math.min(RAINBOW.length - 2, Math.floor(x));
  const f = x - i;
  const a = RAINBOW[i];
  const b = RAINBOW[i + 1];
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

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function dbNorm(db: number, dbMin: number, dbMax: number): number {
  return Math.min(1, Math.max(0, (db - dbMin) / (dbMax - dbMin)));
}

function magHeight(db: number, dbMin: number, dbMax: number): number {
  const mag = 10 ** (db / 20);
  const magMin = 10 ** (dbMin / 20);
  const magMax = 10 ** (dbMax / 20);
  return Math.min(1, Math.max(0, (mag - magMin) / (magMax - magMin)));
}

type Pt = { x: number; y: number; d: number };

function project(
  freq: number,
  time: number,
  amp: number,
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
  const x0 = (freq - 0.5) * 2.85;
  const y0 = time * 1.35 - 0.06;
  const z0 = amp * 1.55;
  const x1 = x0 * cyaw - y0 * syaw;
  const y1 = x0 * syaw + y0 * cyaw;
  const y2 = y1 * cp - z0 * sp;
  const z2 = y1 * sp + z0 * cp;
  const persp = 2.85 / (2.85 + y2 + 0.9);
  return { x: cx + x1 * scale * persp, y: cy - z2 * scale * persp, d: y2 };
}

function fitCamera(yaw: number, pitch: number, w: number, h: number): { cx: number; cy: number; scale: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const samples: Array<[number, number, number]> = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
    [0.5, 0, 1],
    [0.5, 1, 1],
    [0.35, 0, 1],
    [0, 0.45, 0.7],
  ];
  for (const [freq, time, amp] of samples) {
    const p = project(freq, time, amp, yaw, pitch, 0, 0, 1);
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const padX = 0.05;
  const padY = 0.14;
  const scale = Math.min(
    (w * (1 - 2 * padX)) / Math.max(1e-6, maxX - minX),
    (h * (1 - 2 * padY)) / Math.max(1e-6, maxY - minY),
  );
  return {
    scale,
    cx: w / 2 - ((minX + maxX) / 2) * scale,
    cy: h / 2 - ((minY + maxY) / 2) * scale,
  };
}

function sampleDb(grid: number[][], row: number, colF: number, fallback: number): number {
  const cols = grid[row]?.length ?? 0;
  if (!cols) return fallback;
  const c0 = Math.min(cols - 1, Math.max(0, Math.floor(colF)));
  const c1 = Math.min(cols - 1, c0 + 1);
  const t = colF - c0;
  const a = grid[row][c0] ?? fallback;
  const b = grid[row][c1] ?? fallback;
  return a * (1 - t) + b * t;
}

function fmtHz(hz: number): string {
  return `${Math.round(hz)}`;
}

function fmtSec(sec: number): string {
  return `${Math.max(0, sec).toFixed(1)}s`;
}

function distToSeg2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const len = abx * abx + aby * aby;
  const t = len < 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / len));
  const x = ax + t * abx;
  const y = ay + t * aby;
  return (px - x) ** 2 + (py - y) ** 2;
}

function fmtNow(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  const whole = Math.floor(s);
  const tenth = Math.floor((s - whole) * 10);
  return `${m}:${whole.toString().padStart(2, "0")}.${tenth}`;
}

export default function FreqSurface({
  layers,
  dbMin,
  dbMax,
  freqMinHz,
  freqMaxHz,
  displayMaxHz,
  durationSec,
  currentTime,
  zoom,
  pan,
  viewStartSec,
  viewEndSec,
  gridCoversView,
  yaw,
  pitch,
  dragMode,
  probe,
  onSeek,
  onOrbit,
  onPan,
  onProbe,
  onPin,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hits = useRef<Array<FreqProbe & { x: number; y: number }>>([]);
  const nowGrab = useRef<{ segs: Array<[Pt, Pt]>; handle: Pt | null; label: { x: number; y: number; w: number; h: number } | null }>({
    segs: [],
    handle: null,
    label: null,
  });
  const timeAxis = useRef<{ a: Pt; b: Pt; start: number; span: number } | null>(null);
  const [frame, setFrame] = useState(0);
  const probeRef = useRef(onProbe);
  probeRef.current = onProbe;
  const edgeScrub = useEdgeScrub({
    zoom,
    pan,
    durationSec,
    onSeek,
    onPan,
  });

  const axisRatio = (mx: number, my: number) => {
    const axis = timeAxis.current;
    if (!axis) return 0.5;
    const abx = axis.b.x - axis.a.x;
    const aby = axis.b.y - axis.a.y;
    const len = abx * abx + aby * aby;
    if (len < 1e-6) return 0.5;
    return ((mx - axis.a.x) * abx + (my - axis.a.y) * aby) / len;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => setFrame((n) => n + 1));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  const drag = useRef<{
    x: number;
    y: number;
    yaw: number;
    pitch: number;
    pan: number;
    orbit: boolean;
    scrub: boolean;
    scrubTime: number;
    scrubMx: number;
    scrubMy: number;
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
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, w, h);

    const layer = layers[0];
    if (!layer?.db.length || !layer.db[0]?.length) return;

    const rows = layer.db.length;
    const cols = layer.db[0].length;
    const shownMax = Math.min(freqMaxHz, Math.max(freqMinHz + 200, displayMaxHz));
    const rowFrac = (shownMax - freqMinHz) / Math.max(1e-6, freqMaxHz - freqMinHz);
    const rowsUsed = Math.max(4, Math.round(rowFrac * (rows - 1)) + 1);
    const t0 = pan;
    const t1 = Math.min(1, pan + 1 / zoom);
    const col0 = gridCoversView ? 0 : Math.max(0, t0 * (cols - 1));
    const col1 = gridCoversView ? cols - 1 : Math.min(cols - 1, t1 * (cols - 1));
    const span = Math.max(1e-6, col1 - col0);
    const winStart = viewStartSec;
    const winEnd = Math.max(viewStartSec + 0.001, viewEndSec);
    const winSpan = winEnd - winStart;
    const { cx, cy, scale } = fitCamera(yaw, pitch, w, h);
    const nDraw = Math.min(80, Math.max(48, Math.round(span + 1)));
    const playT = (currentTime - winStart) / winSpan;

    let peak = 1e-6;
    for (const item of layers) {
      const rMax = Math.min(rowsUsed, item.db.length);
      for (let i = 0; i <= nDraw; i++) {
        const colF = col0 + (i / nDraw) * span;
        for (let r = 0; r < rMax; r++) {
          peak = Math.max(peak, magHeight(sampleDb(item.db, r, colF, dbMin), dbMin, dbMax));
        }
      }
    }
    const riseScale = 1 / peak;

    const floor = [
      project(0, 0, 0, yaw, pitch, cx, cy, scale),
      project(1, 0, 0, yaw, pitch, cx, cy, scale),
      project(1, 1, 0, yaw, pitch, cx, cy, scale),
      project(0, 1, 0, yaw, pitch, cx, cy, scale),
    ];
    ctx.beginPath();
    ctx.moveTo(floor[0].x, floor[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(floor[i].x, floor[i].y);
    ctx.closePath();
    ctx.fillStyle = "#07060c";
    ctx.fill();
    ctx.strokeStyle = "rgba(180, 170, 210, 0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();

    type Slice = { i: number; time: number; depth: number };
    const slices: Slice[] = [];
    timeAxis.current = {
      a: project(0.5, 0, 1, yaw, pitch, cx, cy, scale),
      b: project(0.5, 1, 1, yaw, pitch, cx, cy, scale),
      start: winStart,
      span: winSpan,
    };
    for (let i = 0; i <= nDraw; i++) {
      const time = i / nDraw;
      const mid = project(0.5, time, 0, yaw, pitch, cx, cy, scale);
      slices.push({ i, time, depth: mid.d });
    }
    slices.sort((a, b) => b.depth - a.depth);

    hits.current = [];
    const fillUnder = layers.length === 1;
    const liveIndex = playT >= 0 && playT <= 1 ? Math.round(playT * nDraw) : -1;

    for (const slice of slices) {
      const live = slice.i === liveIndex;
      const colF = col0 + slice.time * span;
      for (const item of layers) {
        const grid = item.db;
        if (!grid.length) continue;
        const rMax = Math.min(rowsUsed, grid.length);
        const tint = item.tint ? parseTint(item.tint) : null;
        const pts: Pt[] = [];
        const colors: string[] = [];
        for (let r = 0; r < rMax; r++) {
          const db = sampleDb(grid, r, colF, dbMin);
          const rise = Math.min(1, magHeight(db, dbMin, dbMax) * riseScale);
          const tone = Math.pow(dbNorm(db, dbMin, dbMax), 0.72);
          let rgb = lerpColor(tone);
          if (tint) rgb = mixRgb(tint, rgb, 0.4);
          if (live) rgb = mixRgb(rgb, [255, 220, 120], 0.32);
          pts.push(project(r / Math.max(1, rMax - 1), slice.time, rise, yaw, pitch, cx, cy, scale));
          colors.push(`rgb(${rgb[0]},${rgb[1]},${rgb[2]})`);
        }
        const left = project(0, slice.time, 0, yaw, pitch, cx, cy, scale);
        const right = project(1, slice.time, 0, yaw, pitch, cx, cy, scale);
        if (fillUnder) {
          ctx.beginPath();
          ctx.moveTo(left.x, left.y);
          for (const pt of pts) ctx.lineTo(pt.x, pt.y);
          ctx.lineTo(right.x, right.y);
          ctx.closePath();
          ctx.fillStyle = live ? "rgba(18, 12, 4, 0.96)" : "#000000";
          ctx.fill();
        }
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.lineWidth = live ? 1.85 : 1.08;
        let run = 0;
        while (run < pts.length - 1) {
          const key = colors[run];
          ctx.strokeStyle = key;
          ctx.beginPath();
          ctx.moveTo(pts[run].x, pts[run].y);
          let end = run + 1;
          ctx.lineTo(pts[end].x, pts[end].y);
          while (end < pts.length - 1 && colors[end] === key) {
            end += 1;
            ctx.lineTo(pts[end].x, pts[end].y);
          }
          ctx.stroke();
          run = end;
        }
        const step = rMax > 72 ? 2 : 1;
        for (let r = 0; r < rMax; r += step) {
          const pt = pts[r];
          if (!pt) continue;
          hits.current.push({
            x: pt.x,
            y: pt.y,
            timeSec: winStart + slice.time * winSpan,
            hz: freqMinHz + (r / Math.max(1, rMax - 1)) * (shownMax - freqMinHz),
            db: sampleDb(grid, r, colF, dbMin),
          });
        }
      }
    }

    ctx.fillStyle = "rgba(210, 205, 230, 0.78)";
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    const hzTicks = 4;
    for (let i = 0; i <= hzTicks; i++) {
      const f = i / hzTicks;
      const p = project(f, 0, 0, yaw, pitch, cx, cy, scale);
      const hz = freqMinHz + f * (shownMax - freqMinHz);
      ctx.beginPath();
      ctx.strokeStyle = "rgba(180, 170, 210, 0.45)";
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y + 6);
      ctx.stroke();
      ctx.fillText(fmtHz(hz), p.x, p.y + 18);
    }
    const hzLeft = project(0, 0, 0, yaw, pitch, cx, cy, scale);
    ctx.textAlign = "left";
    ctx.fillText("Hz", hzLeft.x - 28, hzLeft.y + 18);

    ctx.textAlign = "left";
    const timeTicks = 2;
    for (let i = 0; i <= timeTicks; i++) {
      const t = i / timeTicks;
      const p = project(1, t, 0, yaw, pitch, cx, cy, scale);
      const sec = winStart + t * winSpan;
      ctx.fillText(fmtSec(sec), p.x + 8, p.y + 4);
    }
    const timeEnd = project(1, 1, 0, yaw, pitch, cx, cy, scale);
    ctx.fillStyle = "rgba(210, 205, 230, 0.5)";
    ctx.fillText("s", timeEnd.x + 8, timeEnd.y - 12);

    const nowT = playT;
    ctx.font = "bold 12px ui-monospace, SFMono-Regular, Menlo, monospace";
    if (nowT >= 0 && nowT <= 1) {
      const a = project(0, nowT, 0, yaw, pitch, cx, cy, scale);
      const b = project(1, nowT, 0, yaw, pitch, cx, cy, scale);
      const c = project(1, nowT, 1, yaw, pitch, cx, cy, scale);
      const d = project(0, nowT, 1, yaw, pitch, cx, cy, scale);
      ctx.strokeStyle = "#e8c36a";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.stroke();
      if (layer.db.length) {
        const rMax = rowsUsed;
        const colF = col0 + nowT * span;
        ctx.beginPath();
        for (let r = 0; r < rMax; r++) {
          const db = sampleDb(layer.db, r, colF, dbMin);
          const rise = Math.min(1, magHeight(db, dbMin, dbMax) * riseScale);
          const pt = project(r / Math.max(1, rMax - 1), nowT, rise, yaw, pitch, cx, cy, scale);
          if (r === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.strokeStyle = "#f3d48a";
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      const label = project(1, nowT, 0.72, yaw, pitch, cx, cy, scale);
      ctx.fillStyle = "#e8c36a";
      ctx.textAlign = "left";
      const lx = Math.min(w - 92, Math.max(8, label.x + 8));
      const ly = Math.min(h - 10, Math.max(16, label.y));
      ctx.fillText(`now ${fmtNow(currentTime)}`, lx, ly);
      const top = project(0.5, nowT, 1, yaw, pitch, cx, cy, scale);
      const handle = {
        x: Math.min(w - 10, Math.max(10, top.x)),
        y: Math.min(h - 10, Math.max(10, top.y)),
        d: top.d,
      };
      ctx.beginPath();
      ctx.arc(handle.x, handle.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = "#e8c36a";
      ctx.fill();
      ctx.strokeStyle = "#1a140c";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      nowGrab.current = {
        segs: [
          [c, d],
          [c, b],
          [d, a],
        ],
        handle,
        label: { x: lx, y: ly - 12, w: 96, h: 18 },
      };
    } else {
      const edge = nowT < 0 ? 0 : 1;
      const a = project(0, edge, 0, yaw, pitch, cx, cy, scale);
      const b = project(1, edge, 0, yaw, pitch, cx, cy, scale);
      const c = project(1, edge, 1, yaw, pitch, cx, cy, scale);
      const d = project(0, edge, 1, yaw, pitch, cx, cy, scale);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "rgba(232, 195, 106, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      const top = project(0.5, edge, 1, yaw, pitch, cx, cy, scale);
      const handle = {
        x: Math.min(w - 10, Math.max(10, top.x)),
        y: Math.min(h - 10, Math.max(10, top.y)),
        d: top.d,
      };
      ctx.beginPath();
      ctx.arc(handle.x, handle.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(232, 195, 106, 0.7)";
      ctx.fill();
      ctx.strokeStyle = "#1a140c";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      const p = project(1, edge, 0.55, yaw, pitch, cx, cy, scale);
      ctx.fillStyle = "#e8c36a";
      ctx.textAlign = "left";
      const label = nowT < 0 ? "now is earlier — hold to scroll" : "now is later — hold to scroll";
      const lx = Math.min(w - 220, Math.max(8, p.x + 8));
      const ly = Math.min(h - 10, Math.max(16, p.y));
      ctx.fillText(label, lx, ly);
      nowGrab.current = {
        segs: [
          [c, d],
          [c, b],
          [d, a],
        ],
        handle,
        label: { x: lx, y: ly - 12, w: 210, h: 18 },
      };
    }

    if (probe) {
      const t = (probe.timeSec - winStart) / winSpan;
      const spanHz = Math.max(1, shownMax - freqMinHz);
      const f = (probe.hz - freqMinHz) / spanHz;
      if (t >= -0.02 && t <= 1.02 && f >= -0.02 && f <= 1.02) {
        const rise = Math.min(1, magHeight(probe.db, dbMin, dbMax) * riseScale);
        const p = project(Math.min(1, Math.max(0, f)), Math.min(1, Math.max(0, t)), rise, yaw, pitch, cx, cy, scale);
        ctx.strokeStyle = "#f1ebe0";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x - 11, p.y);
        ctx.lineTo(p.x + 11, p.y);
        ctx.moveTo(p.x, p.y - 11);
        ctx.lineTo(p.x, p.y + 11);
        ctx.stroke();
      }
    }
  }, [
    layers,
    dbMin,
    dbMax,
    freqMinHz,
    freqMaxHz,
    displayMaxHz,
    durationSec,
    currentTime,
    zoom,
    pan,
    viewStartSec,
    viewEndSec,
    gridCoversView,
    yaw,
    pitch,
    dragMode,
    probe,
    frame,
  ]);

  const pick = (clientX: number, clientY: number, rect: DOMRect, maxDist = 42) => {
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    let best: (FreqProbe & { x: number; y: number }) | null = null;
    let bestD = maxDist * maxDist;
    for (const hit of hits.current) {
      const d = (hit.x - mx) ** 2 + (hit.y - my) ** 2;
      if (d < bestD) {
        bestD = d;
        best = hit;
      }
    }
    if (!best) return null;
    return { timeSec: best.timeSec, hz: best.hz, db: best.db };
  };

  const nearNow = (mx: number, my: number) => {
    const grab = nowGrab.current;
    if (grab.handle && (mx - grab.handle.x) ** 2 + (my - grab.handle.y) ** 2 < 22 * 22) return true;
    if (grab.label && mx >= grab.label.x && mx <= grab.label.x + grab.label.w && my >= grab.label.y && my <= grab.label.y + grab.label.h) {
      return true;
    }
    for (const [a, b] of grab.segs) {
      if (distToSeg2(mx, my, a.x, a.y, b.x, b.y) < 16 * 16) return true;
    }
    return false;
  };

  return (
    <canvas
      ref={canvasRef}
      className={`freq-surface${dragMode === "pan" ? " pan" : ""}`}
      onPointerDown={(event) => {
        (event.currentTarget as HTMLCanvasElement).setPointerCapture(event.pointerId);
        const rect = event.currentTarget.getBoundingClientRect();
        const invert = event.shiftKey || event.altKey || event.button === 2;
        const mx = event.clientX - rect.left;
        const my = event.clientY - rect.top;
        const scrub = nearNow(mx, my);
        const playT = durationSec > 0 ? (currentTime - viewStartSec) / Math.max(0.001, viewEndSec - viewStartSec) : 0.5;
        let startPan = pan;
        if (scrub && (playT < 0 || playT > 1) && durationSec > 0) {
          startPan = panToPlaceTime(zoom, currentTime, durationSec, playT < 0 ? 0 : 1);
          onPan(startPan);
        }
        drag.current = {
          x: event.clientX,
          y: event.clientY,
          yaw,
          pitch,
          pan: startPan,
          scrub,
          scrubTime: currentTime,
          scrubMx: mx,
          scrubMy: my,
          orbit: scrub ? false : dragMode === "rotate" ? !invert : invert,
          moved: false,
        };
        if (scrub) {
          edgeScrub.start(Math.min(1, Math.max(0, axisRatio(mx, my))), { pan: startPan });
        }
      }}
      onPointerMove={(event) => {
        const info = drag.current;
        const rect = event.currentTarget.getBoundingClientRect();
        if (!info) {
          const mx = event.clientX - rect.left;
          const my = event.clientY - rect.top;
          event.currentTarget.style.cursor = nearNow(mx, my) ? "ew-resize" : dragMode === "pan" ? "ew-resize" : "grab";
          probeRef.current(pick(event.clientX, event.clientY, rect));
          return;
        }
        const dx = event.clientX - info.x;
        const dy = event.clientY - info.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) info.moved = true;
        if (info.scrub) {
          const mx = event.clientX - rect.left;
          const my = event.clientY - rect.top;
          edgeScrub.move(axisRatio(mx, my));
          return;
        }
        if (info.orbit) {
          onOrbit(info.yaw + dx * 0.012, Math.min(1.25, Math.max(0.12, info.pitch + dy * 0.01)));
        } else {
          const width = event.currentTarget.clientWidth || 1;
          const height = event.currentTarget.clientHeight || 1;
          onPan(info.pan - dx / (width * zoom) + dy / (height * zoom));
        }
      }}
      onPointerUp={(event) => {
        const info = drag.current;
        drag.current = null;
        edgeScrub.stop();
        if (!info || info.moved || info.scrub) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const next = pick(event.clientX, event.clientY, rect, 80);
        if (next) {
          onPin(next);
          onSeek(next.timeSec);
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        edgeScrub.stop();
      }}
      onPointerLeave={() => {
        if (!drag.current) probeRef.current(null);
      }}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}
