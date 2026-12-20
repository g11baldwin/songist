from __future__ import annotations

from pathlib import Path
from typing import Any

import librosa
import numpy as np

MODULE_VERSION = "0.2.0"
MAX_NUDGE_SEC = 0.25
DRUMS_DISCLAIMER = (
    "Hit timing vs the song’s meter on the drums stem, not drumhead tension — pitch does not change. "
    "A time nudge up to 250 ms toward or away from the beat grid, not a drum replace. "
    "Fills and flams smear more at full scale. Leakage from other stems can look like extra hits."
)
MIX_DISCLAIMER = (
    "No drums stem, so this uses transients in the full mix vs the meter — not a separated drum track. "
    "Nudging moves the whole mix (vocals included) up to 250 ms. Pitch does not change. "
    "Separate stems with Demucs for drums-only timing."
)
DISCLAIMER = DRUMS_DISCLAIMER


def timing_audio(job: Path) -> tuple[Path | None, str]:
    drums = job / "stems" / "drums.wav"
    if drums.is_file() and drums.stat().st_size > 0:
        return drums, "drums"
    mix = job / "analysis.wav"
    if mix.is_file() and mix.stat().st_size > 0:
        return mix, "mix"
    for original in sorted(job.glob("original.*")):
        if original.is_file() and original.suffix.lower() in {".wav", ".flac"} and original.stat().st_size > 0:
            return original, "mix"
    return None, "mix"


def _mono(y: np.ndarray) -> np.ndarray:
    arr = np.asarray(y, dtype=np.float32)
    if arr.ndim > 1:
        return np.mean(arr, axis=1)
    return arr


def nearest_beat(time_sec: float, beat_times: list[float]) -> float:
    if not beat_times:
        return time_sec
    return min(beat_times, key=lambda beat: abs(beat - time_sec))


def analyze(y: np.ndarray, sr: int, beat_times: list[float], source: str = "drums") -> dict[str, Any]:
    src = "mix" if source == "mix" else "drums"
    mono = _mono(y)
    if sr <= 0 or mono.size < sr // 10:
        return {
            "status": "failed",
            "confidence": None,
            "engine": {"name": "drum-onset-grid", "version": MODULE_VERSION},
            "payload": None,
            "error": "Audio is too short to measure hit timing vs the meter",
        }
    beats = [float(b) for b in beat_times if b is not None and b >= 0]
    hop = 256
    onsets = librosa.onset.onset_detect(
        y=mono,
        sr=sr,
        hop_length=hop,
        units="time",
        backtrack=True,
    )
    hits: list[dict[str, Any]] = []
    for t in onsets:
        time_sec = float(t)
        beat = nearest_beat(time_sec, beats)
        offset_ms = (time_sec - beat) * 1000.0
        hits.append(
            {
                "timeSec": round(time_sec, 4),
                "nearestBeatSec": round(beat, 4),
                "offsetMs": round(offset_ms, 1),
            }
        )
    abs_offsets = [abs(h["offsetMs"]) for h in hits]
    mean_abs = float(np.mean(abs_offsets)) if abs_offsets else 0.0
    return {
        "status": "complete",
        "confidence": 0.6 if hits else 0.2,
        "engine": {"name": "drum-onset-grid", "version": MODULE_VERSION},
        "payload": {
            "onsets": hits,
            "meanAbsOffsetMs": round(mean_abs, 1),
            "beatCount": len(beats),
            "maxNudgeSec": MAX_NUDGE_SEC,
            "source": src,
            "disclaimer": MIX_DISCLAIMER if src == "mix" else DRUMS_DISCLAIMER,
        },
    }
