import type { AnalysisJob, ModuleStatus } from "./types";

type StemsSlice = {
  status?: ModuleStatus;
  requestedModel?: string;
  payload?: { model?: string } | null;
  error?: string;
};

export function sixStemOutcome(stems: StemsSlice | null | undefined): "started" | "failed" | "ignored" {
  if (!stems) return "ignored";
  if (stems.status === "failed") return "failed";
  if (stems.status === "running") return "started";
  if (stems.requestedModel === "htdemucs_6s" || stems.payload?.model === "htdemucs_6s") return "started";
  return "ignored";
}

export function sixStemError(job: Pick<AnalysisJob, "analyses">): string {
  const stems = job.analyses.stems;
  const outcome = sixStemOutcome(stems);
  if (outcome === "failed") {
    return stems?.error ?? "Stem separation failed";
  }
  if (outcome === "ignored") {
    return "6-stem did not start. Restart the analyze API (the Python uvicorn process) on this branch and press 6 stems again.";
  }
  return "";
}
