import { useState } from "react";
import { askCoach, type Health } from "./api";
import type { CompareSnapshot } from "./compareSnapshot";
import type { AnalysisJob } from "./types";

type ChatTurn = { role: "user" | "assistant"; content: string };

type Props = {
  job: AnalysisJob;
  genre: string;
  refs: CompareSnapshot[];
  health?: Health | null;
  onError: (message: string | null) => void;
};

export default function CoachPanel({ job, genre, refs, health, onError }: Props) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const runtime = health?.coach;
  const available = runtime?.available === true;
  const lineCount = job.analyses.lyrics?.payload?.lines?.filter((line) => line.text.trim()).length ?? 0;

  const send = async () => {
    const text = draft.trim();
    if (!text || busy || !available) return;
    const nextTurns: ChatTurn[] = [...turns, { role: "user", content: text }];
    setTurns(nextTurns);
    setDraft("");
    setBusy(true);
    onError(null);
    try {
      const result = await askCoach(job.id, {
        messages: nextTurns,
        genre,
        references: refs,
      });
      setTurns([...nextTurns, { role: "assistant", content: result.reply }]);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Coach request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="coach-panel">
      <h4>Coach</h4>
      <p className="hint">
        Talks story and arrangement from this mix’s numbers
        {lineCount ? ` and ${lineCount} transcribed line${lineCount === 1 ? "" : "s"}` : ""}.
        It does not look up or paste a hit’s published lyrics.
        {refs.length ? ` Reference files are metrics only (${refs.map((row) => row.name || row.filename).join(", ")}).` : ""}
      </p>
      {available && runtime?.model ? (
        <p className="hint">
          Using {runtime.model}
          {runtime.provider ? ` via ${runtime.provider}` : ""}. Restart uvicorn after changing keys.
        </p>
      ) : null}
      {!available && (
        <p className="warn">
          {runtime?.warning ??
            "Set SONGIST_LLM_API_KEY (or ANTHROPIC_API_KEY) on the analyze API, then restart uvicorn."}
        </p>
      )}
      {turns.length > 0 && (
        <ul className="coach-log">
          {turns.map((turn, index) => (
            <li key={`${turn.role}-${index}`} className={turn.role}>
              <strong>{turn.role === "user" ? "You" : "Coach"}</strong>
              <p>{turn.content}</p>
            </li>
          ))}
        </ul>
      )}
      <form
        className="coach-compose"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="coach-draft">
          Ask the coach
        </label>
        <textarea
          id="coach-draft"
          rows={3}
          value={draft}
          disabled={!available || busy}
          placeholder={
            available
              ? "Ask about arrangement, chorus placement, or how this sits next to your references…"
              : "Coach needs an API key on the analyze process — restart uvicorn after setting it"
          }
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="chip on" disabled={!available || busy || !draft.trim()}>
          {busy ? "Thinking…" : "Ask"}
        </button>
      </form>
    </div>
  );
}
