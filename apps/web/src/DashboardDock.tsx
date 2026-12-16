import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { InboxTrack, JobSummary } from "./api";
import { PAST_VISIBLE, indexOfJob, selectedPastId, stepIndex } from "./pastPicker";

export type DockPanel = "drop" | "past" | null;

type Props = {
  children: ReactNode;
  fileRef: RefObject<HTMLInputElement | null>;
  busy: boolean;
  blocked: boolean;
  over: boolean;
  onOver: (value: boolean) => void;
  onFile: (file: File) => void;
  jobs: JobSummary[];
  currentJobId: string | null;
  confirmRemoveId: string | null;
  removingId: string | null;
  onConfirmRemove: (id: string | null) => void;
  onOpen: (id: string) => void;
  onRemove: (row: JobSummary) => void;
  inboxTracks: InboxTrack[];
  inboxPath: string | null;
  libraryPath: string | null;
  remoteMessage: string | null;
  onAnalyzeInbox: (filename: string) => void;
};

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function DropIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3.2 6.8 8.4h3.2v6.4h4V8.4h3.2L12 3.2Zm-7.2 14.4v2.4h14.4v-2.4H4.8Z"
      />
    </svg>
  );
}

function PastIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 7.5V12l3.2 2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function Chevron({ dir }: { dir: "prev" | "next" }) {
  const d = dir === "prev" ? "M14 6 8 12l6 6" : "M10 6l6 6-6 6";
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function DashboardDock({
  children,
  fileRef,
  busy,
  blocked,
  over,
  onOver,
  onFile,
  jobs,
  currentJobId,
  confirmRemoveId,
  removingId,
  onConfirmRemove,
  onOpen,
  onRemove,
  inboxTracks,
  inboxPath,
  libraryPath,
  remoteMessage,
  onAnalyzeInbox,
}: Props) {
  const [panel, setPanel] = useState<DockPanel>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const selectedChipRef = useRef<HTMLButtonElement | null>(null);

  const selectedId = useMemo(
    () => selectedPastId(jobs, pickedId, currentJobId),
    [jobs, pickedId, currentJobId],
  );
  const selected = jobs.find((row) => row.id === selectedId) ?? null;
  const selectedIndex = indexOfJob(jobs, selectedId);
  const locked = busy || blocked;

  useEffect(() => {
    if (panel !== "past") return;
    setPickedId((current) => selectedPastId(jobs, current, currentJobId));
  }, [panel, jobs, currentJobId]);

  useEffect(() => {
    if (panel !== "past") return;
    selectedChipRef.current?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
  }, [panel, selectedId]);

  const toggle = (next: DockPanel) => {
    setPanel((cur) => (cur === next ? null : next));
    if (next !== "past") onConfirmRemove(null);
  };

  const step = (delta: number) => {
    if (!jobs.length) return;
    const next = jobs[stepIndex(selectedIndex, delta, jobs.length)];
    if (!next) return;
    setPickedId(next.id);
    onConfirmRemove(null);
  };

  return (
    <div className="dock-wrap">
      <header className="top">
        {children}
        <div className="dock-icons" role="toolbar" aria-label="Open mix or past analyses">
          <button
            type="button"
            className="dock-icon"
            aria-label="Drop a mix from this computer"
            title="Drop a mix from this computer"
            aria-expanded={panel === "drop"}
            onClick={() => toggle("drop")}
          >
            <DropIcon />
          </button>
          <button
            type="button"
            className="dock-icon"
            aria-label="Past analyses on this computer"
            title="Past analyses on this computer"
            aria-expanded={panel === "past"}
            onClick={() => toggle("past")}
          >
            <PastIcon />
          </button>
        </div>
      </header>

      {remoteMessage && <p className="dock-remote">{remoteMessage}</p>}

      {panel === "drop" && (
        <section className="dock-panel" aria-label="Drop a mix from this computer">
          <div
            className={`drop dock-drop${over ? " over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              onOver(true);
            }}
            onDragLeave={() => onOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              onOver(false);
              const file = e.dataTransfer.files[0];
              if (file) onFile(file);
            }}
            onClick={() => fileRef.current?.click()}
          >
            <h2>Drop a mix from this computer</h2>
            <p>wav · flac · mp3 · m4a · ogg · aac · click or drop</p>
          </div>
          {inboxTracks.length > 0 && (
            <div className="dock-inbox">
              <header>
                <h3>Files ready to analyze</h3>
                {inboxPath && <span className="path">{inboxPath}</span>}
              </header>
              <ul>
                {inboxTracks.map((track) => (
                  <li key={track.filename}>
                    <div>
                      <strong>{track.filename}</strong>
                      <span>{fmtBytes(track.bytes)}</span>
                    </div>
                    <button
                      type="button"
                      className="upload"
                      disabled={locked}
                      onClick={() => onAnalyzeInbox(track.filename)}
                    >
                      Analyze
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {panel === "past" && (
        <section className="dock-panel" aria-label="Past analyses on this computer">
          {jobs.length === 0 ? (
            <p className="hint dock-empty">
              None on this machine yet. Analyses live in <code>{libraryPath ?? "services/analyze/data/jobs"}</code>.
              Songs opened on Try Live stayed there.
            </p>
          ) : (
            <>
              <div className="dock-past-nav">
                <button
                  type="button"
                  className="dock-step"
                  aria-label="Newer mix"
                  disabled={selectedIndex <= 0}
                  onClick={() => step(-1)}
                >
                  <Chevron dir="prev" />
                </button>
                <div
                  className="dock-past-scroll"
                  role="listbox"
                  aria-label={`Past analyses, newest ${PAST_VISIBLE}`}
                >
                  {jobs.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      role="option"
                      className="dock-chip"
                      ref={row.id === selectedId ? selectedChipRef : undefined}
                      aria-selected={row.id === selectedId}
                      title={row.filename}
                      onClick={() => {
                        setPickedId(row.id);
                        onConfirmRemove(null);
                      }}
                    >
                      <strong>{row.filename}</strong>
                      <span>
                        {row.durationSec != null ? fmtTime(row.durationSec) : row.status}
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="dock-step"
                  aria-label="Older mix"
                  disabled={selectedIndex >= jobs.length - 1}
                  onClick={() => step(1)}
                >
                  <Chevron dir="next" />
                </button>
              </div>
              {selected && (
                <div className="dock-past-actions">
                  <span className="dock-picked">
                    {confirmRemoveId === selected.id
                      ? "Remove every stored copy of this mix from this computer?"
                      : selected.filename}
                  </span>
                  {confirmRemoveId === selected.id ? (
                    <>
                      <button
                        type="button"
                        className="upload danger"
                        disabled={removingId === selected.id}
                        onClick={() => void onRemove(selected)}
                      >
                        {removingId === selected.id ? "Removing…" : "Remove"}
                      </button>
                      <button
                        type="button"
                        className="upload ghost"
                        disabled={removingId === selected.id}
                        onClick={() => onConfirmRemove(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="upload"
                        disabled={locked || currentJobId === selected.id}
                        onClick={() => onOpen(selected.id)}
                      >
                        {currentJobId === selected.id ? "This one" : "Open"}
                      </button>
                      <button
                        type="button"
                        className="upload ghost"
                        disabled={locked || removingId != null}
                        onClick={() => onConfirmRemove(selected.id)}
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
