from __future__ import annotations

import librosa
import numpy as np

PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

MAJOR_PROFILE = np.array(
    [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
    dtype=np.float64,
)
MINOR_PROFILE = np.array(
    [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
    dtype=np.float64,
)


def _rotate(profile: np.ndarray, steps: int) -> np.ndarray:
    return np.roll(profile, steps)


def _corr(a: np.ndarray, b: np.ndarray) -> float:
    a = a - np.mean(a)
    b = b - np.mean(b)
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0:
        return 0.0
    return float(np.dot(a, b) / denom)


def _relative(tonic: str, scale: str) -> tuple[str, str]:
    idx = PITCH_CLASSES.index(tonic)
    if scale == "major":
        return PITCH_CLASSES[(idx - 3) % 12], "minor"
    return PITCH_CLASSES[(idx + 3) % 12], "major"


def analyze(y_mono: np.ndarray, sr: int) -> dict:
    chroma = librosa.feature.chroma_cqt(y=y_mono, sr=sr)
    chroma_mean = np.mean(chroma, axis=1)
    if np.max(chroma_mean) > 0:
        chroma_mean = chroma_mean / np.max(chroma_mean)

    scores: list[tuple[float, str, str]] = []
    for i, name in enumerate(PITCH_CLASSES):
        scores.append((_corr(chroma_mean, _rotate(MAJOR_PROFILE, i)), name, "major"))
        scores.append((_corr(chroma_mean, _rotate(MINOR_PROFILE, i)), name, "minor"))
    scores.sort(key=lambda item: item[0], reverse=True)

    best_score, tonic, scale = scores[0]
    second = scores[1][0]
    worst = scores[-1][0]
    span = best_score - worst
    confidence = (best_score - second) / span if span > 1e-6 else 0.0
    confidence = float(np.clip(confidence, 0.0, 1.0))
    confidence = round(float(np.clip(0.55 * confidence + 0.45 * max(best_score, 0.0), 0.0, 1.0)), 3)

    alt_tonic, alt_scale = _relative(tonic, scale)
    return {
        "status": "complete",
        "confidence": confidence,
        "engine": {"name": "librosa.chroma_cqt+kk", "version": librosa.__version__},
        "payload": {
            "key": tonic,
            "scale": scale,
            "alternate": {"key": alt_tonic, "scale": alt_scale},
            "correlation": round(best_score, 3),
        },
    }
