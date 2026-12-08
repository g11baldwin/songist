import type { StemName } from "./types";
import { STEM_NAMES } from "./types";

export type GraphView = {
  mode: "mix" | "single" | "stack";
  stems: StemName[];
};

export function graphView(
  graphStems: StemName[],
  listenStem: StemName | null,
  stemsReady: boolean,
  followPlay = true,
): GraphView {
  if (!stemsReady) return { mode: "mix", stems: [] };
  const ensemble = STEM_NAMES.filter((name) => graphStems.includes(name));
  if (ensemble.length >= 2) return { mode: "stack", stems: ensemble };
  if (followPlay && listenStem) return { mode: "single", stems: [listenStem] };
  if (ensemble.length === 1) return { mode: "single", stems: ensemble };
  return { mode: "mix", stems: [] };
}

export function toggleGraphStem(current: StemName[], name: StemName): StemName[] {
  return current.includes(name) ? current.filter((item) => item !== name) : [...current, name];
}
