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

  const send = async (text: string, mode: "chat" | "critique" | "suggest" = "chat") => {
    const trimmed = text.trim();
    if (!trimmed || busy || !available) return;
    const nextTurns: ChatTurn[] = [...turns, { role: "user", content: trimmed }];
    setTurns(nextTurns);
    if (mode === "chat") setDraft("");
    setBusy(true);
    onError(null);
    try {
      const result = await askCoach(job.id, {
        messages: nextTurns,
        genre,
        references: refs,
        mode,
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
        Analyze writes a critique with why (lyrics, melody, pocket, arrangement). Suggest proposes
        enhancements toward
        {refs.length ? ` ${refs.map((row) => row.name || row.filename).join(", ")}` : " the genre lane"}
        . Chat stays open for follow-ups. Numbers and Whisper lines only — not a hit’s published lyrics.
        {lineCount ? ` ${lineCount} transcribed line${lineCount === 1 ? "" : "s"}.` : ""}
      </p>
      {!available && <p className="warn">{runtime?.warning ?? "Coach is off until the analyze API has SONGIST_LLM_API_KEY or OPENAI_API_KEY."}</p>}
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
          void send(draft);
        }}
      >
        <div className="coach-presets">
          <button
            type="button"
            className="chip"
            disabled={!available || busy}
            onClick={() =>
              void send(
                "Critique this mix in detail. For lyrics, melody, and the rhythm section, say what is weak or working and why, citing the numbers and my transcribed lines.",
                "critique",
              )
            }
          >
            Analyze mix
          </button>
          <button
            type="button"
            className="chip"
            disabled={!available || busy}
            onClick={() =>
              void send(
                "Suggest concrete enhancements so this mix moves toward the chosen reference (or the genre lane if none). Melody, lead vocal tonality, EQ/filter, arrangement. For each: what, why, and how to try it.",
                "suggest",
              )
            }
          >
            Suggest
          </button>
        </div>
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
              : "Coach needs an API key on the analyze process"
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
