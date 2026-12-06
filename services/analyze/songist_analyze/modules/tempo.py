from __future__ import annotations

import librosa
import numpy as np

from ..config import HOP_LENGTH


def _as_float(value) -> float:
    arr = np.asarray(value)
    if arr.ndim == 0:
        return float(arr)
    return float(np.median(arr))


def analyze(y_mono: np.ndarray, sr: int) -> dict:
    onset_env = librosa.onset.onset_strength(y=y_mono, sr=sr, hop_length=HOP_LENGTH)
    tempo, beats = librosa.beat.beat_track(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=HOP_LENGTH,
        units="time",
    )
    bpm = round(_as_float(tempo), 2)
    if bpm <= 0:
        bpm = 0.0

    tempo_curve = librosa.feature.tempo(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=HOP_LENGTH,
        aggregate=None,
    )
    curve = np.asarray(tempo_curve, dtype=np.float64).ravel()
    std = float(np.std(curve)) if curve.size else 0.0
    constant = std < 8.0
    confidence = float(np.clip(1.0 / (1.0 + std / 6.0), 0.0, 1.0))

    candidates = []
    for factor in (0.5, 2.0):
        cand = round(bpm * factor, 2)
        if 30.0 <= cand <= 320.0 and abs(cand - bpm) > 1.0:
            candidates.append(cand)

    beat_times = [round(float(t), 3) for t in np.asarray(beats).ravel().tolist()]

    return {
        "status": "complete",
        "confidence": round(confidence, 3),
        "engine": {"name": "librosa.beat.beat_track", "version": librosa.__version__},
        "payload": {
            "bpm": bpm,
            "constant": bool(constant),
            "tempoStd": round(std, 2),
            "octaveCandidates": candidates,
            "beatTimesSec": beat_times,
        },
    }
