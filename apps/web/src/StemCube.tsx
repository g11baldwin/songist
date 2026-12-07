import { useRef, useState } from "react";
import type { InstrumentationItem, StemName } from "./types";
import { STEM_NAMES } from "./types";

const STEM_COLOR: Record<StemName, string> = {
  vocals: "#d4a45a",
  drums: "#e07a6c",
  bass: "#6ea0c8",
  other: "#8fba7a",
};

type Props = {
  items: InstrumentationItem[];
  onPlayStem: (name: StemName) => void;
};

export default function StemCube({ items, onPlayStem }: Props) {
  const [rx, setRx] = useState(-18);
  const [ry, setRy] = useState(-32);
  const drag = useRef<{ x: number; y: number; rx: number; ry: number; moved: boolean } | null>(null);

  return (
    <div className="cube-block">
      <div
        className="cube-scene"
        onPointerDown={(event) => {
          (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, rx, ry, moved: false };
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const dx = event.clientX - drag.current.x;
          const dy = event.clientY - drag.current.y;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.current.moved = true;
          setRy(drag.current.ry + dx * 0.4);
          setRx(Math.min(40, Math.max(-70, drag.current.rx - dy * 0.35)));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
      >
        <div className="cube" style={{ transform: `rotateX(${rx}deg) rotateY(${ry}deg)` }}>
          <span className="cube-face front">Front</span>
          <span className="cube-face back">Back</span>
          <span className="cube-face left">L</span>
          <span className="cube-face right">R</span>
          <span className="cube-face top">High</span>
          <span className="cube-face bottom">Low</span>
          {STEM_NAMES.map((name) => {
            const item = items.find((entry) => entry.id === name);
            const pan = item?.pan ?? 0;
            const height = item?.height ?? 0.5;
            const depth = item?.depth ?? 0.35;
            const x = ((pan + 1) / 2) * 100;
            const y = (1 - height) * 100;
            const z = (0.5 - depth) * 140;
            const present = item?.present ?? true;
            return (
              <button
                key={name}
                type="button"
                className={`cube-dot ${present ? "" : "dim"}`}
                style={{
                  left: `${x}%`,
                  top: `${y}%`,
                  transform: `translate(-50%, -50%) translateZ(${z}px)`,
                  background: STEM_COLOR[name],
                }}
                title={`${name}  pan ${pan.toFixed(2)}  height ${height.toFixed(2)}  depth ${depth.toFixed(2)}  delay ${item?.delayMs ?? 0}ms  reverb ${item?.reverb ?? 0}`}
                onClick={() => {
                  if (drag.current?.moved) return;
                  onPlayStem(name);
                }}
              >
                {name[0]}
              </button>
            );
          })}
        </div>
      </div>
      <p className="cube-axes">
        <span>L ← pan → R</span>
        <span>low ← height → high</span>
        <span>front ← depth → back</span>
      </p>
    </div>
  );
}
