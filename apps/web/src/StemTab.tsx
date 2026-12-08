import type { StemTabResult } from "./types";

type Props = {
  tab: StemTabResult;
  durationSec: number;
  currentTime: number;
};

export default function StemTab({ tab, durationSec, currentTime }: Props) {
  if (tab.status === "running") {
    return <p className="hint tab-msg">Estimating tab from this stem’s pitch…</p>;
  }
  if (tab.status === "skipped" || tab.status === "failed") {
    return <p className="hint tab-msg">{tab.error ?? "No tab for this stem"}</p>;
  }
  const strings = tab.strings ?? [];
  const notes = tab.notes ?? [];
  const playheadPct = durationSec > 0 ? (currentTime / durationSec) * 100 : 0;
  const now = notes.find((n) => currentTime >= n.startSec && currentTime < n.endSec);
  return (
    <div className="tab-block">
      <div className="tab-now" title={now ? `${now.name} · fret ${now.fret}` : "No note"}>
        {now ? `${now.name}` : "—"}
      </div>
      <div className="tab-staff" aria-label={`${tab.stem} ${tab.instrument ?? ""} tab`}>
        <div className="tab-names">
          {strings.map((string, index) => (
            <span key={`${string.label}-${index}`}>{string.label}</span>
          ))}
        </div>
        <div className="tab-lines">
          {strings.map((string, index) => (
            <div className="tab-string-line" key={`${string.label}-${index}`}>
              {notes
                .filter((note) => note.string === index)
                .map((note, i) => {
                  const left = durationSec > 0 ? (note.startSec / durationSec) * 100 : 0;
                  const width = durationSec > 0 ? ((note.endSec - note.startSec) / durationSec) * 100 : 0;
                  return (
                    <span
                      key={`${note.startSec}-${note.fret}-${i}`}
                      className={`tab-fret${now === note ? " active" : ""}`}
                      style={{ left: `${left}%`, width: `${Math.max(width, 1.2)}%` }}
                      title={`${note.name} · ${string.label} string · fret ${note.fret}`}
                    >
                      {note.fret}
                    </span>
                  );
                })}
            </div>
          ))}
          <div className="playhead" style={{ left: `${playheadPct}%` }} />
        </div>
      </div>
    </div>
  );
}
