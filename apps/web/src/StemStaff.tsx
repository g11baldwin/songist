import type { MouseEvent, ReactElement } from "react";
import {
  bottomStep,
  durationMeta,
  flagScale,
  flagTint,
  keySignatureMarks,
  ledgerHalfLines,
  staffHalfLines,
  type Accidental,
  type Clef,
  type DurationName,
  type StaffGlyph,
  type StaffModel,
} from "./stemNotation";

export const STAFF_TOP = 28;
export const LINE_GAP = 11;
export const STAFF_HEIGHT = 118;
export const GUTTER_WIDTH = 96;

type Props = {
  model: StaffModel;
  widthPx: number;
  pxPerSec: number;
  durationSec: number;
  playheadX: number;
  ticks: number[];
  nowStartSec?: number | null;
  fmt: (sec: number) => string;
  onSeekClick: (event: MouseEvent<HTMLDivElement>) => void;
};

function yAtHalf(halfLines: number): number {
  return STAFF_TOP + 4 * LINE_GAP - halfLines * (LINE_GAP / 2);
}

function yAtStep(step: number, clef: Clef): number {
  return yAtHalf(staffHalfLines(step, clef));
}

function TrebleClef({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x}, ${y})`} fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round">
      <path d="M12 86 C12 70 4 64 4 52 C4 40 14 34 22 42 C30 50 28 64 16 72 C8 78 10 90 20 94 C28 97 34 90 32 80" />
      <path d="M32 80 L14 18 C12 8 22 4 28 12 C32 18 28 26 20 22" />
      <circle cx="12" cy="86" r="3.2" fill="currentColor" stroke="none" />
    </g>
  );
}

function BassClef({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x}, ${y})`} fill="currentColor" stroke="currentColor">
      <path
        d="M8 38 C8 22 28 18 28 38 C28 52 14 58 8 66"
        fill="none"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="6" cy="40" r="3.4" stroke="none" />
      <circle cx="34" cy="32" r="1.7" stroke="none" />
      <circle cx="34" cy="44" r="1.7" stroke="none" />
    </g>
  );
}

function accidentalMark(kind: Accidental, x: number, y: number): ReactElement {
  if (kind === "sharp") {
    return (
      <g transform={`translate(${x - 11}, ${y})`} stroke="currentColor" fill="none" strokeWidth="1.2">
        <path d="M-3 -8 L-3 8 M3 -8 L3 8" />
        <path d="M-6 -3 L6 -1 M-6 1 L6 3" strokeWidth="1.8" />
      </g>
    );
  }
  if (kind === "flat") {
    return (
      <g transform={`translate(${x - 10}, ${y})`} stroke="currentColor" fill="none" strokeWidth="1.2">
        <path d="M-2 -10 L-2 6 C-2 2 6 0 6 -2 C6 -6 -2 -4 -2 0" />
      </g>
    );
  }
  return (
    <g transform={`translate(${x - 11}, ${y})`} stroke="currentColor" fill="none" strokeWidth="1.2">
      <path d="M-3 -8 L-3 8 M3 -8 L3 8 M-3 -3 L3 -3 M-3 3 L3 3" />
    </g>
  );
}

function flagPath(stemX: number, fy: number, stemUp: boolean, scale: number): string {
  const s = scale;
  if (stemUp) {
    return `M${stemX} ${fy} C${stemX + 12 * s} ${fy + 2 * s} ${stemX + 14 * s} ${fy + 8 * s} ${stemX + 3 * s} ${fy + 14 * s} L${stemX} ${fy + 11 * s} Z`;
  }
  return `M${stemX} ${fy} C${stemX - 12 * s} ${fy - 2 * s} ${stemX - 14 * s} ${fy - 8 * s} ${stemX - 3 * s} ${fy - 14 * s} L${stemX} ${fy - 11 * s} Z`;
}

function FlagGlyph({
  x,
  y,
  up,
  count,
  tint,
  scale,
}: {
  x: number;
  y: number;
  up: boolean;
  count: number;
  tint: string;
  scale: number;
}) {
  const step = 6.2 * scale;
  return (
    <g fill={tint} stroke={tint} strokeWidth={0.45} strokeLinejoin="round">
      {Array.from({ length: count }, (_, i) => {
        const fy = up ? y + i * step : y - i * step;
        return <path key={i} d={flagPath(x, fy, up, scale)} />;
      })}
    </g>
  );
}

function restShape(duration: DurationName, x: number, yMid: number, scale: number): ReactElement {
  const meta = durationMeta(duration);
  if (duration === "whole") {
    return <rect x={x - 6} y={yMid - LINE_GAP - 3} width="12" height="6" fill="currentColor" />;
  }
  if (duration === "half" || duration === "dottedHalf") {
    return (
      <g>
        <rect x={x - 6} y={yMid - 3} width="12" height="6" fill="currentColor" />
        {meta.dotted ? <circle cx={x + 10} cy={yMid} r="1.6" fill="currentColor" /> : null}
      </g>
    );
  }
  if (duration === "quarter" || duration === "dottedQuarter") {
    return (
      <g stroke="currentColor" fill="none" strokeWidth="1.4" strokeLinecap="round">
        <path d={`M${x - 2} ${yMid - 16} C${x + 8} ${yMid - 10} ${x - 8} ${yMid - 2} ${x + 2} ${yMid + 4} C${x + 10} ${yMid + 10} ${x - 4} ${yMid + 16} ${x - 1} ${yMid + 18}`} />
        {meta.dotted ? <circle cx={x + 10} cy={yMid} r="1.6" fill="currentColor" stroke="none" /> : null}
      </g>
    );
  }
  const flags = meta.flags;
  const top = yMid - 10;
  const tint = flagTint(duration) ?? "currentColor";
  return (
    <g stroke="currentColor" fill="currentColor" strokeWidth="1.2">
      <line x1={x} y1={top} x2={x} y2={yMid + 12} />
      <FlagGlyph x={x} y={top} up count={flags} tint={tint} scale={scale} />
      <circle cx={x} cy={top} r="2.1" stroke="none" />
      {meta.dotted ? <circle cx={x + 10} cy={yMid} r="1.6" stroke="none" /> : null}
    </g>
  );
}

function NoteGlyph({
  glyph,
  x,
  clef,
  active,
  scale,
}: {
  glyph: StaffGlyph;
  x: number;
  clef: Clef;
  active: boolean;
  scale: number;
}) {
  const y = yAtStep(glyph.staffStep, clef);
  const half = staffHalfLines(glyph.staffStep, clef);
  const meta = durationMeta(glyph.duration);
  const stemUp = half < 4;
  const headW = 6.4;
  const stemX = stemUp ? x + headW - 0.8 : x - headW + 0.8;
  const stemLen = LINE_GAP * (3.2 + (scale - 1) * 0.6);
  const stemEnd = stemUp ? y - stemLen : y + stemLen;
  const ledgers = ledgerHalfLines(half);
  const tint = flagTint(glyph.duration);
  return (
    <g className={active ? "staff-note active" : "staff-note"} fill="currentColor" stroke="currentColor">
      <title>{glyph.duration}{glyph.name ? ` · ${glyph.name}` : ""}</title>
      {ledgers.map((h) => (
        <line
          key={h}
          x1={x - 11}
          x2={x + 11}
          y1={yAtHalf(h)}
          y2={yAtHalf(h)}
          strokeWidth="1.15"
        />
      ))}
      {glyph.accidental ? accidentalMark(glyph.accidental, x, y) : null}
      <ellipse
        cx={x}
        cy={y}
        rx={headW}
        ry={4.2}
        transform={`rotate(-18 ${x} ${y})`}
        fill={meta.filled ? "currentColor" : "none"}
        strokeWidth={meta.filled ? 0 : 1.35}
      />
      {meta.stem ? <line x1={stemX} y1={y} x2={stemX} y2={stemEnd} strokeWidth="1.2" /> : null}
      {meta.flags > 0 && tint ? (
        <FlagGlyph x={stemX} y={stemEnd} up={stemUp} count={meta.flags} tint={tint} scale={scale} />
      ) : null}
      {meta.dotted ? <circle cx={x + headW + 5} cy={y - 1} r="1.7" stroke="none" /> : null}
    </g>
  );
}

function KeySignature({ fifths, clef, x }: { fifths: number; clef: Clef; x: number }) {
  const marks = keySignatureMarks(fifths, clef, x);
  if (!marks.length) return null;
  return (
    <g>
      {marks.map((mark) => (
        <g key={mark.key}>{accidentalMark(mark.kind, mark.x, yAtStep(mark.step, clef))}</g>
      ))}
    </g>
  );
}

function TimeSig({ x, clef }: { x: number; clef: Clef }) {
  const top = yAtStep(bottomStep(clef) + 6, clef);
  const bot = yAtStep(bottomStep(clef) + 2, clef);
  return (
    <g fill="currentColor" stroke="none" fontFamily="var(--display), serif" fontWeight="700" fontSize="15" textAnchor="middle">
      <text x={x} y={top + 5}>
        4
      </text>
      <text x={x} y={bot + 5}>
        4
      </text>
    </g>
  );
}

export function StaffGutter({ model }: { model: StaffModel }) {
  const lines = [0, 1, 2, 3, 4];
  const sigWidth = Math.abs(model.keyFifths) * 8;
  return (
    <div className="staff-gutter" aria-hidden>
      <span className="tab-ruler-spacer" />
      <svg
        className="staff-gutter-svg"
        width={GUTTER_WIDTH}
        height={STAFF_HEIGHT}
        viewBox={`0 0 ${GUTTER_WIDTH} ${STAFF_HEIGHT}`}
      >
        {lines.map((i) => (
          <line
            key={i}
            x1={4}
            x2={GUTTER_WIDTH}
            y1={STAFF_TOP + (4 - i) * LINE_GAP}
            y2={STAFF_TOP + (4 - i) * LINE_GAP}
            stroke="currentColor"
            strokeWidth="1.1"
          />
        ))}
        {model.clef === "bass" ? <BassClef x={2} y={STAFF_TOP - 22} /> : <TrebleClef x={0} y={STAFF_TOP - 18} />}
        <KeySignature fifths={model.keyFifths} clef={model.clef} x={40} />
        <TimeSig x={48 + sigWidth} clef={model.clef} />
      </svg>
    </div>
  );
}

export default function StemStaff({
  model,
  widthPx,
  pxPerSec,
  durationSec,
  playheadX,
  ticks,
  nowStartSec,
  fmt,
  onSeekClick,
}: Props) {
  const lines = [0, 1, 2, 3, 4];
  const ties = model.glyphs.filter((g) => g.kind === "note" && g.tiedToNext);
  const scale = flagScale(pxPerSec);
  return (
    <>
      <div className="tab-canvas staff-canvas" style={{ width: `${widthPx}px` }} onClick={onSeekClick}>
        <div className="tab-ruler">
          {ticks.map((t) => (
            <span key={t} className="tab-tick" style={{ left: `${t * pxPerSec}px` }}>
              {fmt(t)}
            </span>
          ))}
        </div>
        <svg
          className="staff-svg"
          width={widthPx}
          height={STAFF_HEIGHT}
          viewBox={`0 0 ${Math.max(widthPx, 1)} ${STAFF_HEIGHT}`}
        >
          {lines.map((i) => (
            <line
              key={i}
              x1={0}
              x2={widthPx}
              y1={STAFF_TOP + (4 - i) * LINE_GAP}
              y2={STAFF_TOP + (4 - i) * LINE_GAP}
              stroke="currentColor"
              strokeWidth="1.1"
            />
          ))}
          {model.barTimesSec.map((t) =>
            t <= 0 || t >= durationSec ? null : (
              <line
                key={`bar-${t}`}
                className="staff-bar"
                x1={t * pxPerSec}
                x2={t * pxPerSec}
                y1={STAFF_TOP}
                y2={STAFF_TOP + 4 * LINE_GAP}
                stroke="currentColor"
                strokeOpacity="0.35"
                strokeWidth="1"
              />
            ),
          )}
          {ties.map((g, i) => {
            const next = model.glyphs.find(
              (other) => other.kind === "note" && other.startSec >= g.endSec - 1e-6 && other.midi === g.midi,
            );
            if (!next) return null;
            const x1 = g.startSec * pxPerSec + 6;
            const x2 = next.startSec * pxPerSec - 6;
            const y = yAtStep(g.staffStep, model.clef) + 8;
            const c = Math.min(14, Math.max(8, (x2 - x1) * 0.2));
            return (
              <path
                key={`tie-${i}`}
                d={`M${x1} ${y} C${x1 + c} ${y + 8} ${x2 - c} ${y + 8} ${x2} ${y}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
              />
            );
          })}
          {model.glyphs.map((g, i) => {
            const x = g.startSec * pxPerSec + 10;
            const active = g.kind === "note" && nowStartSec != null && Math.abs((g.startSec ?? 0) - nowStartSec) < 1e-6;
            if (g.kind === "rest") {
              return <g key={`r-${i}`}>{restShape(g.duration, x, yAtHalf(4), scale)}</g>;
            }
            return <NoteGlyph key={`n-${i}`} glyph={g} x={x} clef={model.clef} active={active} scale={scale} />;
          })}
        </svg>
        <div className="playhead" style={{ left: `${playheadX}px` }} />
      </div>
    </>
  );
}
