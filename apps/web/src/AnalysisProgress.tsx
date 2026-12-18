import { useEffect, useState } from "react";
import type { AnalysisProgressView, ProgressStage } from "./analysisProgressModel";
import type { ModuleStatus } from "./types";

function mark(status: ModuleStatus): string {
  if (status === "complete") return "✓";
  if (status === "running") return "●";
  if (status === "failed") return "×";
  if (status === "skipped") return "–";
  return "○";
}

function elapsedLabel(startedAt: string | null | undefined, now: number): string | null {
  if (!startedAt) return null;
  const then = Date.parse(startedAt);
  if (!Number.isFinite(then)) return null;
  const sec = Math.max(0, Math.floor((now - then) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const handle = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(handle);
  }, [active]);
  return now;
}

function StageRow({ stage, now }: { stage: ProgressStage; now: number }) {
  const elapsed = stage.status === "running" ? elapsedLabel(stage.startedAt, now) : null;
  return (
    <li data-status={stage.status}>
      <span className="analysis-progress-mark" aria-hidden="true">
        {mark(stage.status)}
      </span>
      <span>
        <strong>{stage.label}</strong>
        {stage.detail && <span className="analysis-progress-detail">{stage.detail}</span>}
        {elapsed && <span className="analysis-progress-elapsed">{elapsed}</span>}
      </span>
    </li>
  );
}

export default function AnalysisProgress({ view }: { view: AnalysisProgressView }) {
  const running = view.stages.some((stage) => stage.status === "running");
  const now = useNow(running);
  const fill = Math.round(view.ratio * 100);
  return (
    <section className="analysis-progress" aria-live="polite" aria-busy={running}>
      <p className="analysis-progress-kicker">Working</p>
      <h2>{view.headline}</h2>
      {view.detail && <p className="hint">{view.detail}</p>}
      <div
        className="analysis-progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={view.totalCount}
        aria-valuenow={view.doneCount}
        aria-label="Completed analysis stages"
      >
        <div className="fill" style={{ width: `${fill}%` }} />
      </div>
      <p className="analysis-progress-count">
        {view.doneCount} of {view.totalCount} stages complete
      </p>
      <ol>
        {view.stages.map((stage) => (
          <StageRow key={stage.id} stage={stage} now={now} />
        ))}
      </ol>
    </section>
  );
}
