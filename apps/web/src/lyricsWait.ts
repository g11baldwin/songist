import type { Health } from "./api";
import type { AnalysisJob } from "./types";

export function lyricsWaitCopy(job: AnalysisJob, health: Health | null | undefined): string {
  const lyrics = job.analyses.lyrics;
  const vocals = job.analyses.vocals;
  const stems = job.analyses.stems;
  const singing = Boolean(vocals?.payload?.present);
  const stemsDone = stems?.status === "complete";
  if (lyrics?.payload?.disclaimer) return lyrics.payload.disclaimer;
  if (lyrics?.status === "skipped") return lyrics.error ?? "No singing on this mix.";
  if (lyrics?.status === "failed") return lyrics.error ?? "Lyrics failed.";
  if (lyrics?.status === "running") return "Transcribing the vocal stem…";
  if (singing) return "Sung words from the vocal stem, not a licensed lyric sheet.";
  if (stemsDone) return "No singing detected on the vocal stem.";
  if (stems?.status === "failed") {
    return "Stem separation failed — retry 4-stem or 6-stem in the Stems card, then lyrics can fill this lane.";
  }
  if (stems?.status === "skipped") {
    return "Stems were skipped, so there is no vocal stem for lyrics.";
  }
  const stemsOk = health?.stems.available ?? stems?.available ?? job.engine.stemsAvailable;
  if (stemsOk === false) {
    return (
      health?.stems.warning ??
      "Demucs is not installed in the analyze venv, so stems and the lyric timeline cannot run. On a Mac, from services/analyze: source .venv/bin/activate && pip install torch torchaudio && pip install -r requirements-stems.txt, then restart the analyze API and refresh the browser."
    );
  }
  if (health?.lyrics && health.lyrics.available === false) {
    return (
      health.lyrics.warning ??
      "Whisper is not installed. After stems finish, lyrics still need: pip install -r requirements-stems.txt"
    );
  }
  return "Lyrics wait until the vocal stem is separated.";
}
