import { useCallback, useEffect, useRef } from "react";
import { edgeScrollVelocity, stepEdgeScroll, timeAtRatio } from "./freqZoom";

type Args = {
  zoom: number;
  pan: number;
  durationSec: number;
  onSeek: (time: number) => void;
  onPan: (pan: number) => void;
};

/**
 * While the pointer is down on the now marker, holding in the window's left or
 * right edge pans the timeline and keeps seeking. pointermove does not fire when
 * the cursor is still, so this uses rAF.
 */
export function useEdgeScrub({ zoom, pan, durationSec, onSeek, onPan }: Args) {
  const live = useRef({ zoom, pan, durationSec, onSeek, onPan });
  live.current = { zoom, pan, durationSec, onSeek, onPan };
  const hold = useRef<{ ratio: number; lastTs: number; raf: number } | null>(null);

  const stop = useCallback(() => {
    const current = hold.current;
    hold.current = null;
    if (current) window.cancelAnimationFrame(current.raf);
  }, []);

  const tick = useCallback((ts: number) => {
    const current = hold.current;
    if (!current) return;
    const dt = current.lastTs ? Math.min(0.05, (ts - current.lastTs) / 1000) : 0;
    current.lastTs = ts;
    const { zoom: z, pan: p, durationSec: dur, onSeek: seek, onPan: panTo } = live.current;
    if (dur > 0 && edgeScrollVelocity(current.ratio) !== 0) {
      const step = stepEdgeScroll(z, p, dur, current.ratio, dt);
      if (step.scrolled) panTo(step.pan);
      seek(step.timeSec);
    }
    current.raf = window.requestAnimationFrame(tick);
  }, []);

  const start = useCallback(
    (ratio: number, placed?: { pan?: number; zoom?: number }) => {
      stop();
      if (placed?.pan != null) live.current.pan = placed.pan;
      if (placed?.zoom != null) live.current.zoom = placed.zoom;
      hold.current = { ratio, lastTs: 0, raf: window.requestAnimationFrame(tick) };
    },
    [stop, tick],
  );

  const move = useCallback(
    (ratio: number) => {
      const { zoom: z, pan: p, durationSec: dur, onSeek: seek } = live.current;
      if (hold.current) hold.current.ratio = ratio;
      if (!(dur > 0)) return;
      if (edgeScrollVelocity(ratio) === 0) {
        seek(timeAtRatio(ratio, z, p, dur));
      }
    },
    [],
  );

  useEffect(() => () => stop(), [stop]);

  return { start, move, stop };
}
