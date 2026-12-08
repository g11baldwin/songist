import type { TabNote } from "./types";

export type TabSensitivity = "more" | "default" | "less";

type Gate = { minVoiced: number; minDur: number; minRmsDb: number };

const GATE: Record<TabSensitivity, Gate> = {
  more: { minVoiced: 0, minDur: 0, minRmsDb: -99 },
  default: { minVoiced: 0.62, minDur: 0.08, minRmsDb: -40 },
  less: { minVoiced: 0.75, minDur: 0.11, minRmsDb: -32 },
};

export function defaultTabSensitivity(): TabSensitivity {
  return "more";
}

export function filterTabNotes(notes: TabNote[], sensitivity: TabSensitivity): TabNote[] {
  if (sensitivity === "more") return notes;
  const gate = GATE[sensitivity];
  return notes.filter((note) => {
    const dur = Math.max(0, note.endSec - note.startSec);
    const voiced = note.voiced ?? 0.7;
    const rmsDb = note.rmsDb ?? -28;
    return dur >= gate.minDur && voiced >= gate.minVoiced && rmsDb >= gate.minRmsDb;
  });
}
