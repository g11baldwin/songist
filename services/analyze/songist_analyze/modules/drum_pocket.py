from __future__ import annotations

from typing import Any

import librosa
import numpy as np

MODULE_VERSION = "0.1.0"
MAX_NUDGE_SEC = 0.08
DISCLAIMER = (
    "This is hit timing vs the song’s meter, not drumhead tension — pitch does not change. "
    "A small time nudge, not a drum replace. Fills and flams smear. Leakage from other stems can look like extra hits."
)


def _mono(y: np.ndarray) -> np.ndarray:
    arr = np.asarray(y, dtype=np.float32)
    if arr.ndim > 1:
        return np.mean(arr, axis=1)
    return arr


def nearest_beat(time_sec: float, beat_times: list[float]) -> float:
    if not beat_times:
        return time_sec
    return min(beat_times, key=lambda beat: abs(beat - time_sec))


def analyze(y: np.ndarray, sr: int, beat_times: list[float]) -> dict[str, Any]:
    mono = _mono(y)
    if sr <= 0 or mono.size < sr // 10:
        return {
            "status": "failed",
            "confidence": None,
            "engine": {"name": "drum-onset-grid", "version": MODULE_VERSION},
            "payload": None,
            "error": "Drums stem is too short to measure pocket",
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
            "disclaimer": DISCLAIMER,
        },
    }
