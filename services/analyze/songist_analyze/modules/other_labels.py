from __future__ import annotations

import math
from typing import Any

import librosa
import numpy as np

LABEL_IDS = ("guitar", "piano", "synth", "strings", "brass", "percussion")
LABEL_FLOOR = 0.55
MAX_LABELS = 3


def _mono(samples: np.ndarray) -> np.ndarray:
    if samples.ndim > 1:
        return np.mean(samples, axis=1).astype(np.float32)
    return samples.astype(np.float32)


def _clip_center(y: np.ndarray, sr: int, max_sec: float = 24.0) -> np.ndarray:
    max_n = int(max_sec * sr)
    if y.size <= max_n:
        return y
    start = (y.size - max_n) // 2
    return y[start : start + max_n]


def _sigmoid(x: float) -> float:
    return float(1.0 / (1.0 + math.exp(-x)))


def _features(y: np.ndarray, sr: int) -> dict[str, float]:
    duration = max(y.size / float(sr), 1e-6)
    harm, perc = librosa.effects.hpss(y)
    h_e = float(np.mean(np.square(harm)))
    p_e = float(np.mean(np.square(perc)))
    harm_ratio = h_e / (h_e + p_e + 1e-12)
    hop = 512
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
    onsets = librosa.onset.onset_detect(onset_envelope=onset_env, sr=sr, hop_length=hop, units="time")
    onset_rate = float(len(onsets) / duration)
    cent = float(np.median(librosa.feature.spectral_centroid(y=y, sr=sr, hop_length=hop)))
    flat = float(np.median(librosa.feature.spectral_flatness(y=y, hop_length=hop)))
    zcr = float(np.median(librosa.feature.zero_crossing_rate(y, hop_length=hop)))
    chroma = librosa.feature.chroma_cqt(y=y, sr=sr, hop_length=hop)
    chroma_peak = float(np.mean(np.max(chroma, axis=0)))
    rms = librosa.feature.rms(y=y, hop_length=hop)[0]
    peak = float(np.max(rms) + 1e-12)
    active = float(np.mean(rms > 0.12 * peak))
    flux = float(np.mean(np.abs(np.diff(onset_env)))) if onset_env.size > 1 else 0.0
    return {
        "harm_ratio": harm_ratio,
        "onset_rate": onset_rate,
        "centroid": cent,
        "flatness": flat,
        "zcr": zcr,
        "chroma_peak": chroma_peak,
        "active": active,
        "flux": flux,
        "rms": float(np.sqrt(np.mean(np.square(y)))),
    }


def _scores(feat: dict[str, float]) -> dict[str, float]:
    h = feat["harm_ratio"]
    on = feat["onset_rate"]
    cent = feat["centroid"]
    flat = feat["flatness"]
    zcr = feat["zcr"]
    chroma = feat["chroma_peak"]
    flux = feat["flux"]
    return {
        "guitar": _sigmoid(
            1.1 * (h - 0.42)
            + 0.8 * (flux - 0.5)
            - 0.9 * abs(cent - 1800) / 1800
            + 2.4 * min(zcr, 0.12)
            + 1.4 * (chroma - 0.35)
            - 0.6
        ),
        "piano": _sigmoid(
            1.6 * (h - 0.5)
            + 1.1 * (flux - 0.6)
            + 1.8 * (chroma - 0.4)
            - abs(cent - 1600) / 2200
            - 1.6 * flat
            - 0.35
        ),
        "synth": _sigmoid(
            2.4 * (h - 0.62)
            - 2.2 * flux
            + 2.2 * (chroma - 0.4)
            - 4.0 * flat
            - 3.5 * zcr
            - 0.05
        ),
        "strings": _sigmoid(
            2.2 * (h - 0.6)
            - 2.0 * flux
            + 1.6 * (chroma - 0.38)
            - 3.5 * flat
            - abs(cent - 1200) / 2500
            - 0.2
        ),
        "brass": _sigmoid(
            1.4 * (h - 0.5)
            - 0.15 * on
            + (cent - 1800) / 2200
            + 1.1 * (chroma - 0.32)
            - 0.45
        ),
        "percussion": _sigmoid(
            2.4 * (1.0 - h)
            + 0.35 * on
            + 5.0 * flat
            + 4.0 * zcr
            - 1.6 * chroma
            - 0.8
        ),
    }


def label_other_stem(samples: np.ndarray, sr: int) -> list[dict[str, Any]]:
    """Guess instruments in the leftover Demucs `other` stem. Not isolation."""
    y = _clip_center(_mono(np.asarray(samples)), int(sr))
    if y.size < int(0.4 * sr):
        return []
    rms = float(np.sqrt(np.mean(np.square(y))))
    if rms < 10 ** (-40 / 20):
        return []
    feat = _features(y, int(sr))
    ranked = sorted(_scores(feat).items(), key=lambda item: item[1], reverse=True)
    out: list[dict[str, Any]] = []
    for name, score in ranked:
        if score < LABEL_FLOOR:
            continue
        out.append(
            {
                "id": name,
                "label": name,
                "confidence": round(float(min(0.92, max(LABEL_FLOOR, score))), 3),
            }
        )
        if len(out) >= MAX_LABELS:
            break
    return out
