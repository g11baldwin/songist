from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np
from PIL import Image

from ..config import (
    BANDS,
    BAND_POINTS,
    FFT_SIZE,
    HOP_LENGTH,
    SPEC_DB_MAX,
    SPEC_DB_MIN,
    SPEC_HEIGHT,
    SPEC_MAX_FRAMES,
    SPEC_PX_PER_SEC,
    SPEC_WIDTH_MAX,
    SPEC_WIDTH_MIN,
)


_MAGMA = np.array(
    [
        [0, 0, 4],
        [28, 16, 68],
        [79, 18, 123],
        [129, 37, 129],
        [181, 54, 122],
        [229, 80, 100],
        [251, 135, 97],
        [254, 194, 135],
        [252, 253, 191],
    ],
    dtype=np.float64,
)


def _colormap(values: np.ndarray) -> np.ndarray:
    n = len(_MAGMA) - 1
    x = np.clip(values, 0.0, 1.0) * n
    i = np.floor(x).astype(np.int32)
    f = (x - i)[..., None]
    i = np.clip(i, 0, n - 1)
    lo = _MAGMA[i]
    hi = _MAGMA[np.clip(i + 1, 0, n)]
    rgb = lo + (hi - lo) * f
    return np.clip(rgb, 0, 255).astype(np.uint8)


def _downsample(arr: np.ndarray, max_points: int) -> np.ndarray:
    if arr.size <= max_points:
        return arr
    idx = np.linspace(0, arr.size - 1, max_points).astype(np.int32)
    return arr[idx]


def analyze(y_mono: np.ndarray, sr: int, image_path: Path) -> dict:
    hop = HOP_LENGTH
    n_guess = 1 + max(0, (len(y_mono) - FFT_SIZE) // hop)
    if n_guess > SPEC_MAX_FRAMES:
        hop = max(HOP_LENGTH, int(np.ceil(len(y_mono) / SPEC_MAX_FRAMES)))
    stft = librosa.stft(y_mono, n_fft=FFT_SIZE, hop_length=hop)
    mag = np.abs(stft)
    db = librosa.amplitude_to_db(mag, ref=np.max)
    freqs = librosa.fft_frequencies(sr=sr, n_fft=FFT_SIZE)
    n_frames = db.shape[1]
    duration = n_frames * hop / sr
    width = int(np.clip(duration * SPEC_PX_PER_SEC, SPEC_WIDTH_MIN, SPEC_WIDTH_MAX))

    fmin = 20.0
    fmax = max(fmin * 2, sr / 2.0)
    log_freqs = np.geomspace(fmin, fmax, SPEC_HEIGHT)
    idx = np.clip(np.searchsorted(freqs, log_freqs), 1, len(freqs) - 1)
    lo = idx - 1
    hi = idx
    span = np.maximum(freqs[hi] - freqs[lo], 1e-9)
    weight = (log_freqs - freqs[lo]) / span
    log_db = ((1.0 - weight)[:, None] * db[lo] + weight[:, None] * db[hi]).astype(np.float32)
    log_db = np.clip(log_db, SPEC_DB_MIN, SPEC_DB_MAX)

    if n_frames != width:
        xs = np.linspace(0, n_frames - 1, width)
        src_x = np.arange(n_frames)
        resized = np.empty((SPEC_HEIGHT, width), dtype=np.float32)
        for i in range(SPEC_HEIGHT):
            resized[i] = np.interp(xs, src_x, log_db[i])
        log_db = resized

    norm = (log_db - SPEC_DB_MIN) / (SPEC_DB_MAX - SPEC_DB_MIN)
    rgb = _colormap(np.flipud(norm))
    Image.fromarray(rgb, mode="RGB").save(image_path)

    bands = []
    for name, lo_hz, hi_hz in BANDS:
        mask = (freqs >= lo_hz) & (freqs < min(hi_hz, sr / 2.0))
        if not np.any(mask):
            energy = np.full(n_frames, SPEC_DB_MIN, dtype=np.float32)
        else:
            energy = np.mean(db[mask], axis=0).astype(np.float32)
        energy_ds = _downsample(energy, BAND_POINTS)
        bands.append(
            {
                "name": name,
                "hz": [lo_hz, hi_hz],
                "dbOverTime": [round(float(v), 2) for v in energy_ds],
            }
        )

    time_hop_sec = float(duration / max(1, len(bands[0]["dbOverTime"]) - 1)) if n_frames else 0.0

    return {
        "status": "complete",
        "confidence": 1.0,
        "engine": {"name": "librosa.stft", "version": librosa.__version__},
        "payload": {
            "hopLength": int(hop),
            "sampleRate": sr,
            "fftSize": FFT_SIZE,
            "freqAxis": "log",
            "fMinHz": 20.0,
            "fMaxHz": float(fmax),
            "dbMin": SPEC_DB_MIN,
            "dbMax": SPEC_DB_MAX,
            "timeHopSec": round(time_hop_sec, 4),
            "image": {
                "path": "spectrogram.png",
                "width": int(rgb.shape[1]),
                "height": int(rgb.shape[0]),
            },
            "bands": bands,
        },
    }
