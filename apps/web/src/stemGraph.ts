import type { StemName } from "./types";

export type GraphView = {
  mode: "mix" | "single" | "stack";
  stems: StemName[];
};

export function graphView(
  graphStems: StemName[],
  listenStems: StemName[] | StemName | null,
  stemsReady: boolean,
  followPlay = true,
): GraphView {
  if (!stemsReady) return { mode: "mix", stems: [] };
  const hearing = Array.isArray(listenStems) ? listenStems : listenStems ? [listenStems] : [];
  if (graphStems.length >= 2) return { mode: "stack", stems: graphStems };
  if (followPlay && hearing.length >= 2) return { mode: "stack", stems: hearing };
  if (followPlay && hearing.length === 1) return { mode: "single", stems: hearing };
  if (graphStems.length === 1) return { mode: "single", stems: graphStems };
  return { mode: "mix", stems: [] };
}

export function toggleGraphStem(current: StemName[], name: StemName): StemName[] {
  return current.includes(name) ? current.filter((item) => item !== name) : [...current, name];
}
