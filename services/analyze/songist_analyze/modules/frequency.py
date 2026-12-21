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
    SPEC_PX_PER_SEC,
    SPEC_WIDTH_MAX,
    SPEC_WIDTH_MIN,
)

SURFACE_ROWS = 128
SURFACE_COLS = 160
WINDOW_ROWS = 160
WINDOW_COLS = 72
WINDOW_ROWS_MAX = 1024
WINDOW_SPAN_SEC = 12.0
FFT_SIZES = (2048, 4096, 8192, 16384)
MAX_STFT_FRAMES = 4000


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


def resample_grid(arr: np.ndarray, rows: int, cols: int) -> np.ndarray:
    h, w = arr.shape
    if h < 1 or w < 1:
        return np.zeros((rows, cols), dtype=np.float32)
    freq = _resample_freq(arr.astype(np.float32, copy=False), rows)
    return _resample_time(freq, cols)


def _resample_freq(arr: np.ndarray, rows: int) -> np.ndarray:
    h, w = arr.shape
    if rows == h:
        return arr
    if rows < h:
        out = np.empty((rows, w), dtype=np.float32)
        edges = np.linspace(0, h, rows + 1)
        for i in range(rows):
            a = int(edges[i])
            b = max(int(np.ceil(edges[i + 1])), a + 1)
            out[i] = np.max(arr[a:b], axis=0)
        return out
    ys = np.linspace(0, h - 1, rows)
    y0 = np.clip(np.floor(ys).astype(np.int32), 0, h - 1)
    y1 = np.clip(y0 + 1, 0, h - 1)
    fy = (ys - y0)[:, None]
    return arr[y0] * (1.0 - fy) + arr[y1] * fy


def _resample_time(arr: np.ndarray, cols: int) -> np.ndarray:
    h, w = arr.shape
    if cols == w:
        return arr
    out = np.empty((h, cols), dtype=np.float32)
    if cols < w:
        edges = np.linspace(0, w, cols + 1)
        for i in range(cols):
            a = int(edges[i])
            b = max(int(np.ceil(edges[i + 1])), a + 1)
            out[:, i] = np.max(arr[:, a:b], axis=1)
        return out
    xs = np.linspace(0, w - 1, cols)
    src_x = np.arange(w)
    for i in range(h):
        out[i] = np.interp(xs, src_x, arr[i])
    return out


def _to_mono(samples: np.ndarray) -> np.ndarray:
    if samples.ndim > 1:
        return np.mean(samples, axis=1)
    return samples


def clamp_fft_size(n_fft: int | None) -> int:
    if n_fft is None:
        return FFT_SIZE
    try:
        n = int(n_fft)
    except (TypeError, ValueError):
        return FFT_SIZE
    if n in FFT_SIZES:
        return n
    return min(FFT_SIZES, key=lambda size: abs(size - n))


def hop_for(n_fft: int, n_samples: int = 0) -> int:
    del n_fft
    hop = HOP_LENGTH
    if n_samples > 0:
        hop = max(hop, int(np.ceil(n_samples / MAX_STFT_FRAMES)))
    return int(hop)


def band_bins(n_fft: int, sr: int, max_hz: float | None) -> int:
    n_bins = int(n_fft) // 2 + 1
    nyquist = max(float(sr) / 2.0, 1.0)
    if max_hz is None:
        return n_bins
    want = min(nyquist, max(float(max_hz), 20.0))
    keep = int(np.ceil(want / nyquist * (n_bins - 1))) + 1
    return int(np.clip(keep, 8, n_bins))


def display_rows(n_fft: int, sr: int, max_hz: float | None, base: int = WINDOW_ROWS) -> int:
    del base
    keep = band_bins(n_fft, sr, max_hz)
    return int(np.clip(keep, 32, WINDOW_ROWS_MAX))


def _surface_meta(payload: dict, n_fft: int, sr: int, hop: int) -> dict:
    payload["fftSize"] = int(n_fft)
    payload["hopLength"] = int(hop)
    payload["binHz"] = round(float(sr) / float(n_fft), 2) if n_fft else 0.0
    return payload


def _stft_db(y_mono: np.ndarray, sr: int, n_fft: int | None = None) -> tuple[np.ndarray, int, int]:
    n_fft = clamp_fft_size(n_fft)
    hop = hop_for(n_fft, int(y_mono.size))
    if y_mono.size < 16:
        y_mono = np.pad(y_mono, (0, 16 - int(y_mono.size)))
    stft = librosa.stft(y_mono.astype(np.float32), n_fft=n_fft, hop_length=hop)
    mag = np.abs(stft)
    peak = float(np.max(mag)) if mag.size else 0.0
    db = librosa.amplitude_to_db(mag, ref=peak if peak > 0 else 1.0)
    return db.astype(np.float32), n_fft, hop


def surface_payload(
    db: np.ndarray,
    sr: int,
    rows: int = SURFACE_ROWS,
    cols: int = SURFACE_COLS,
    max_hz: float | None = None,
) -> dict:
    n_bins = int(db.shape[0])
    nyquist = float(sr / 2.0)
    top = nyquist
    cropped = db
    if max_hz is not None and n_bins > 1 and nyquist > 0:
        want = min(nyquist, max(float(max_hz), 20.0))
        keep = int(np.ceil(want / nyquist * (n_bins - 1))) + 1
        keep = int(np.clip(keep, 8, n_bins))
        cropped = db[:keep]
        top = want
    grid = resample_grid(np.clip(cropped, SPEC_DB_MIN, SPEC_DB_MAX).astype(np.float32), rows, cols)
    return {
        "freqMinHz": 0.0,
        "freqMaxHz": round(float(top), 1),
        "dbMin": SPEC_DB_MIN,
        "dbMax": SPEC_DB_MAX,
        "freqAxis": "linear",
        "db": [[round(float(v), 1) for v in row] for row in grid],
    }


def surface_window(
    y_mono: np.ndarray,
    sr: int,
    start_sec: float,
    end_sec: float,
    rows: int | None = None,
    cols: int | None = None,
    max_hz: float | None = None,
    n_fft: int | None = None,
) -> dict:
    n_fft = clamp_fft_size(n_fft)
    n = int(y_mono.size)
    span = max(0.0, float(end_sec) - float(start_sec))
    if rows is None:
        rows = SURFACE_ROWS if span > WINDOW_SPAN_SEC else WINDOW_ROWS
    if cols is None:
        cols = SURFACE_COLS if span > WINDOW_SPAN_SEC else WINDOW_COLS
    rows = display_rows(n_fft, max(sr, 1), max_hz, rows)
    if n < 1 or sr < 1:
        return _surface_meta(
            surface_payload(np.full((8, 8), SPEC_DB_MIN, dtype=np.float32), max(sr, 1), rows, cols, max_hz=max_hz),
            n_fft,
            max(sr, 1),
            hop_for(n_fft, 0),
        )
    start = int(np.clip(start_sec, 0, None) * sr)
    end = int(np.clip(end_sec, 0, None) * sr)
    start = min(max(0, start), max(0, n - 1))
    end = min(max(start + 8, end), n)
    db, used_fft, hop = _stft_db(y_mono[start:end], sr, n_fft)
    return _surface_meta(surface_payload(db, sr, rows, cols, max_hz=max_hz), used_fft, sr, hop)


def analyze(y_mono: np.ndarray, sr: int, image_path: Path, image_rel: str | None = None) -> dict:
    stft = librosa.stft(y_mono, n_fft=FFT_SIZE, hop_length=HOP_LENGTH)
    mag = np.abs(stft)
    peak = float(np.max(mag)) if mag.size else 0.0
    db = librosa.amplitude_to_db(mag, ref=peak if peak > 0 else 1.0)
    freqs = librosa.fft_frequencies(sr=sr, n_fft=FFT_SIZE)
    n_frames = db.shape[1]
    duration = n_frames * HOP_LENGTH / sr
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
    image_path.parent.mkdir(parents=True, exist_ok=True)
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
            "hopLength": HOP_LENGTH,
            "sampleRate": sr,
            "fftSize": FFT_SIZE,
            "freqAxis": "log",
            "dbMin": SPEC_DB_MIN,
            "dbMax": SPEC_DB_MAX,
            "timeHopSec": round(time_hop_sec, 4),
            "image": {
                "path": image_rel or image_path.name,
                "width": int(rgb.shape[1]),
                "height": int(rgb.shape[0]),
            },
            "bands": bands,
            "surface": surface_payload(db, sr),
        },
    }


def spectrograms_for_stems(arrays: dict[str, np.ndarray], sr: int, out_dir: Path) -> dict[str, dict]:
    """Write one spectrogram PNG per stem and return their frequency payloads."""
    out: dict[str, dict] = {}
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, samples in arrays.items():
        try:
            image_path = out_dir / f"{name}.spectrogram.png"
            result = analyze(
                _to_mono(np.asarray(samples)).astype(np.float32),
                int(sr),
                image_path,
                image_rel=f"stems/{name}.spectrogram.png",
            )
            out[name] = result["payload"]
        except Exception:
            continue
    return out


def analyze_stem_wav(wav_path: Path, image_path: Path, name: str) -> dict:
    import soundfile as sf

    samples, sr = sf.read(str(wav_path), always_2d=False, dtype="float32")
    return analyze(
        _to_mono(np.asarray(samples)).astype(np.float32),
        int(sr),
        image_path,
        image_rel=f"stems/{name}.spectrogram.png",
    )


def merge_stem_payloads(freq_module: dict | None, stem_payloads: dict[str, dict]) -> dict:
    module = dict(freq_module or {})
    payload = dict(module.get("payload") or {})
    stems = dict(payload.get("stems") or {})
    stems.update(stem_payloads)
    payload["stems"] = stems
    module["payload"] = payload
    return module
