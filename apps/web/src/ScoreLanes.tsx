import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import {
  applyTimelineWheel,
  LANE_DRAG_PX,
  fmtWindow,
  laneBox,
  lanePointerIntent,
  maxZoomFor,
  panToPlaceTime,
  playheadOffscreen,
  playheadPctClamped,
  timeAtRatio,
  visibleRange,
  windowTicks,
} from "./freqZoom";
import { useEdgeScrub } from "./useEdgeScrub";
import { lineAtTime } from "./LyricsPanel";
import { beatMarks, measureMarks, showInnerBeats } from "./measures";
import { displayChordLabel, type ChordNotation } from "./nashville";
import type { ChordSegment, LyricLine, ModuleStatus } from "./types";

const PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function chordFill(root: string | null, quality: string): string {
  if (!root || quality === "none") return "rgba(241, 235, 224, 0.08)";
  const i = Math.max(0, PITCH_CLASSES.indexOf(root));
  const minorish = quality === "min" || quality === "min7";
  const hue = (i * 30 + (minorish ? 14 : 0)) % 360;
  const sat =
    quality === "dim" ? 22 : minorish ? 34 : quality === "7" ? 50 : quality === "maj7" ? 40 : 44;
  return `hsl(${hue} ${sat}% 32%)`;
}

function chordAtTime(segments: ChordSegment[], time: number): ChordSegment | null {
  if (!segments.length) return null;
  const hit = segments.find((seg) => time >= seg.startSec && time < seg.endSec);
  if (hit) return hit;
  return segments[segments.length - 1];
}

function lyricHint(
  status: ModuleStatus | undefined,
  current: LyricLine | null,
  stemsMissing?: boolean,
): string {
  if (status === "running") return "Transcribing sung words…";
  if (status === "skipped") return "No singing on this mix";
  if (status === "failed") return "Lyrics failed";
  if (current?.text) return current.text;
  if (status === "complete") return "—";
  if (stemsMissing) return "Install Demucs to fill this lyric lane";
  return "Lyrics after the vocal stem";
}

type Props = {
  chords: ChordSegment[];
  lyrics: LyricLine[];
  lyricsStatus?: ModuleStatus;
  stemsMissing?: boolean;
  ready: boolean;
  durationSec: number;
  currentTime: number;
  zoom: number;
  pan: number;
  selectedStartSec?: number | null;
  selectedEndSec?: number | null;
  notation?: ChordNotation;
  tonic?: string | null;
  showMeasures?: boolean;
  beats?: number[];
  onSelectChord?: (seg: ChordSegment | null) => void;
  onSeek: (time: number) => void;
  onZoomPan: (next: { zoom: number; pan: number }) => void;
  children?: ReactNode;
};

export default function ScoreLanes({
  chords,
  lyrics,
  lyricsStatus,
  stemsMissing,
  ready,
  durationSec,
  currentTime,
  zoom,
  pan,
  selectedStartSec = null,
  selectedEndSec = null,
  notation = "concert",
  tonic = null,
  showMeasures = false,
  beats = [],
  onSelectChord,
  onSeek,
  onZoomPan,
  children,
}: Props) {
  const chordBodyRef = useRef<HTMLDivElement | null>(null);
  const lyricBodyRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const durationRef = useRef(durationSec);
  const timeRef = useRef(currentTime);
  const onZoomPanRef = useRef(onZoomPan);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const scrubbing = useRef(false);
  const laneScrub = useRef(false);
  const skipClickSeek = useRef(false);
  const ignoreChordClick = useRef(false);
  const pendingChord = useRef<ChordSegment | null>(null);
  zoomRef.current = zoom;
  panRef.current = pan;
  durationRef.current = durationSec;
  timeRef.current = currentTime;
  onZoomPanRef.current = onZoomPan;

  const view = visibleRange(zoom, pan, durationSec);
  const ticks = windowTicks(view.start, view.end);
  const playheadPct = playheadPctClamped(currentTime, view.start, view.end);
  const offscreen = playheadOffscreen(currentTime, view.start, view.end);
  const edgeScrub = useEdgeScrub({
    zoom,
    pan,
    durationSec,
    onSeek,
    onPan: (next) => onZoomPan({ zoom, pan: next }),
  });
  const currentChord = chordAtTime(chords, currentTime);
  const currentLyric = lineAtTime(lyrics, currentTime);
  const nowLyric = lyricHint(lyricsStatus, currentLyric, stemsMissing);
  const nowChordLabel = currentChord ? displayChordLabel(currentChord, notation, tonic) : null;
  const measures = showMeasures ? measureMarks(beats) : [];
  const innerBeats = showMeasures && showInnerBeats(beats, view.start, view.end);
  const beatOverlay = showMeasures ? beatMarks(beats) : [];

  useEffect(() => {
    const els = [chordBodyRef.current, lyricBodyRef.current].filter(
      (el): el is HTMLDivElement => el != null,
    );
    if (!els.length) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const el = event.currentTarget as HTMLElement;
      const rect = el.getBoundingClientRect();
      const pointer = (event.clientX - rect.left) / Math.max(1, rect.width);
      onZoomPanRef.current(
        applyTimelineWheel(
          zoomRef.current,
          panRef.current,
          durationRef.current,
          timeRef.current,
          event,
          pointer,
          rect.width,
          maxZoomFor(durationRef.current),
        ),
      );
    };
    for (const el of els) el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      for (const el of els) el.removeEventListener("wheel", onWheel);
    };
  }, []);

  const seekFromEvent = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    onSeek(timeAtRatio(ratio, zoom, pan, durationSec));
  };

  const ratioFromEvent = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return (clientX - rect.left) / Math.max(1, rect.width);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (scrubbing.current) return;
    // Do not capture yet — capturing on down swallows click on chord bubbles.
    ignoreChordClick.current = false;
    drag.current = { x: event.clientX, moved: false };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (scrubbing.current || !drag.current) return;
    const dx = event.clientX - drag.current.x;
    if (Math.abs(dx) > LANE_DRAG_PX) {
      drag.current.moved = true;
      ignoreChordClick.current = true;
    }
    if (!drag.current.moved) return;
    const ratio = ratioFromEvent(event.clientX, event.currentTarget);
    if (!laneScrub.current) {
      laneScrub.current = true;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* released */
      }
      edgeScrub.start(ratio);
      onSeek(timeAtRatio(ratio, zoom, pan, durationSec));
      return;
    }
    edgeScrub.move(ratio);
  };

  const endLanePointer = (event: PointerEvent<HTMLDivElement>, commitTap: boolean) => {
    if (scrubbing.current) return;
    const info = drag.current;
    drag.current = null;
    const startedOnChord = skipClickSeek.current;
    skipClickSeek.current = false;
    if (laneScrub.current) {
      laneScrub.current = false;
      edgeScrub.stop();
    }
    if (!commitTap || !info) {
      pendingChord.current = null;
      return;
    }
    const intent = lanePointerIntent(startedOnChord, info.moved);
    const hit = pendingChord.current;
    pendingChord.current = null;
    if (intent === "scrub") return;
    if (intent === "select") {
      if (hit) onSelectChord?.(hit);
      return;
    }
    seekFromEvent(event.clientX, event.currentTarget);
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    endLanePointer(event, true);
  };

  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    endLanePointer(event, false);
  };

  const onPlayheadDown = (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    event.preventDefault();
    (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
    scrubbing.current = true;
    drag.current = null;
    if (offscreen && durationSec) {
      const edge = offscreen === "before" ? 0 : 1;
      const placed = panToPlaceTime(zoom, currentTime, durationSec, edge);
      onZoomPan({ zoom, pan: placed });
      edgeScrub.start(edge, { pan: placed });
      return;
    }
    const body = event.currentTarget.parentElement;
    const ratio = body ? ratioFromEvent(event.clientX, body) : 0.5;
    edgeScrub.start(ratio);
    onSeek(timeAtRatio(ratio, zoom, pan, durationSec));
  };

  const onPlayheadMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!scrubbing.current) return;
    const body = event.currentTarget.parentElement;
    if (!body) return;
    edgeScrub.move(ratioFromEvent(event.clientX, body));
  };

  const onPlayheadUp = (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    scrubbing.current = false;
    edgeScrub.stop();
  };

  const renderPlayhead = () =>
    playheadPct != null ? (
      <div
        className={`playhead score-playhead${offscreen ? " offscreen" : ""}`}
        style={{ left: `${playheadPct}%` }}
        title={
          offscreen
            ? offscreen === "before"
              ? "Now is earlier — drag or hold at this edge to scroll"
              : "Now is later — drag or hold at this edge to scroll"
            : "Drag now · hold at an edge to scroll"
        }
        onPointerDown={onPlayheadDown}
        onPointerMove={onPlayheadMove}
        onPointerUp={onPlayheadUp}
        onPointerCancel={onPlayheadUp}
      />
    ) : null;

  return (
    <div className="score">
      <div className="score-now" aria-live="polite">
        <div className="score-now-chord" title={nowChordLabel ?? currentChord?.label ?? "No chord"}>
          {nowChordLabel ?? "—"}
        </div>
        <div className="score-now-lyric" title={nowLyric}>
          {nowLyric}
        </div>
        <div className="score-now-window">
          {durationSec
            ? `${fmtWindow(view.start)}–${fmtWindow(view.end)} · ${zoom.toFixed(1)}×`
            : ""}
        </div>
      </div>
      <div
        className="score-body"
        ref={chordBodyRef}
        title="Drag to seek · hold at an edge to scroll · sideways or shift-scroll pans · wheel zooms"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div className="score-ruler" aria-hidden="true">
          {ticks.map((t) => {
            const box = laneBox(t, t + 1e-6, view.start, view.end);
            if (!box) return null;
            return (
              <span key={t} className="score-tick" style={{ left: `${box.leftPct}%` }}>
                {fmtWindow(t)}
              </span>
            );
          })}
        </div>
        <div className={`score-lane chord-lane${showMeasures ? " with-measures" : ""}`}>
          {!showMeasures && <span className="score-lane-tag">Chords</span>}
          {ready &&
            beatOverlay.map((mark, i) => {
              if (!mark.downbeat && !innerBeats) return null;
              const box = laneBox(mark.startSec, mark.startSec + 1e-6, view.start, view.end);
              if (!box) return null;
              return (
                <span
                  key={`beat-${mark.startSec}-${i}`}
                  className={`score-beat${mark.downbeat ? " down" : ""}`}
                  style={{ left: `${box.leftPct}%` }}
                  aria-hidden="true"
                />
              );
            })}
          {ready &&
            measures.map((mark) => {
              const box = laneBox(mark.startSec, mark.startSec + 1e-6, view.start, view.end);
              if (!box) return null;
              return (
                <span
                  key={`bar-${mark.number}-${mark.startSec}`}
                  className="score-measure"
                  style={{ left: `${box.leftPct}%` }}
                >
                  {mark.number}
                </span>
              );
            })}
          {ready &&
            chords.map((seg, i) => {
              const box = laneBox(seg.startSec, seg.endSec, view.start, view.end);
              if (!box) return null;
              const active = currentChord === seg;
              const selected =
                selectedStartSec != null &&
                selectedEndSec != null &&
                Math.abs(seg.startSec - selectedStartSec) < 1e-6 &&
                Math.abs(seg.endSec - selectedEndSec) < 1e-6;
              const shown = displayChordLabel(seg, notation, tonic);
              const concertHint = notation === "nashville" && shown !== seg.label ? ` · ${seg.label}` : "";
              return (
                <div
                  key={`${seg.startSec}-${seg.label}-${i}`}
                  role="button"
                  tabIndex={0}
                  className={`chord-seg${active ? " active" : ""}${selected ? " selected" : ""}`}
                  title={`${shown}${concertHint} · ${seg.startSec.toFixed(1)}s–${seg.endSec.toFixed(1)}s · click to edit`}
                  style={{
                    left: `${box.leftPct}%`,
                    width: `${Math.max(box.widthPct, 0.35)}%`,
                    background: chordFill(seg.root, seg.quality),
                  }}
                  onPointerDown={() => {
                    skipClickSeek.current = true;
                    pendingChord.current = seg;
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (ignoreChordClick.current) {
                      ignoreChordClick.current = false;
                      return;
                    }
                    onSelectChord?.(seg);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelectChord?.(seg);
                    }
                  }}
                >
                  {box.widthPct > 4 ? shown : ""}
                </div>
              );
            })}
        </div>
        {renderPlayhead()}
      </div>
      {children}
      <div
        className="score-body score-body-lyrics"
        ref={lyricBodyRef}
        title="Drag to seek · hold at an edge to scroll · sideways or shift-scroll pans · wheel zooms"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div className="score-lane lyric-lane">
          <span className="score-lane-tag">Lyrics</span>
          {ready &&
            lyrics.map((line, i) => {
              const start = Math.max(0, line.startSec);
              const end = Math.max(start, Math.min(line.endSec, durationSec || line.endSec));
              const box = laneBox(start, end, view.start, view.end);
              if (!box) return null;
              const active = currentLyric === line;
              return (
                <div
                  key={`${line.startSec}-${line.text}-${i}`}
                  className={`lyric-seg${active ? " active" : ""}`}
                  title={`${line.text} · ${line.startSec.toFixed(1)}s–${line.endSec.toFixed(1)}s`}
                  style={{
                    left: `${box.leftPct}%`,
                    width: `${Math.max(box.widthPct, 0.45)}%`,
                  }}
                >
                  {box.widthPct > 6 ? line.text : ""}
                </div>
              );
            })}
        </div>
        {renderPlayhead()}
      </div>
    </div>
  );
}
