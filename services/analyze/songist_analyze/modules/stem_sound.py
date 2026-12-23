"""Per-stem FFT harmonics, pitch (≈1 ms display), and vibrato. Not mix-level FFT."""

from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

DISCLAIMER = (
    "Stem-level estimate from this isolated file — not the mix spectrogram. "
    "Harmonics, pitch, and vibrato are a guess; listen and tweak. "
    "Not a licensed copy of another singer’s performance."
)

HARM_N = 12
EQ_HZ = (80, 160, 320, 640, 1250, 2500, 5000)
TARGET_SR = 22050
# Pitch is measured every ~3 ms, then interpolated to 1 ms for the window view.
MEASURE_HOP = 64
DISPLAY_HOP_SEC = 0.001
MAX_WINDOW_SEC = 12.0
VIBRATO_BAND = (4.0, 8.0)
NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def hz_to_midi(hz: float) -> float:
    if not np.isfinite(hz) or hz <= 0:
        return float("nan")
    return 69.0 + 12.0 * float(np.log2(hz / 440.0))


def midi_name(midi: float) -> str:
    if not np.isfinite(midi):
        return "—"
    n = int(np.rint(midi))
    return f"{NOTE_NAMES[n % 12]}{(n // 12) - 1}"


def cents_from_nearest(hz: float) -> float:
    midi = hz_to_midi(hz)
    if not np.isfinite(midi):
        return float("nan")
    return float((midi - np.rint(midi)) * 100.0)


def _to_mono(samples: np.ndarray) -> np.ndarray:
    if samples.ndim > 1:
        return np.mean(samples, axis=1)
    return samples


def _smooth(values: np.ndarray, k: int) -> np.ndarray:
    if values.size == 0 or k <= 1:
        return values
    pad = k // 2
    kernel = np.ones(k, dtype=np.float64) / k
    filled = values.copy()
    finite = np.isfinite(filled)
    if np.any(finite):
        med = float(np.nanmedian(filled[finite]))
        filled[~finite] = med
    padded = np.pad(filled, pad, mode="edge")
    out = np.convolve(padded, kernel, mode="valid")
    out[~finite] = np.nan
    return out[: values.size]


def vibrato_of(cents: np.ndarray, hop_sec: float) -> dict:
    voiced = cents[np.isfinite(cents)]
    if voiced.size < 8 or hop_sec <= 0:
        return {"rateHz": None, "extentCents": 0.0}
    x = voiced - np.mean(voiced)
    n = int(x.size)
    spec = np.fft.rfft(x * np.hanning(n))
    freqs = np.fft.rfftfreq(n, hop_sec)
    band = (freqs >= VIBRATO_BAND[0]) & (freqs <= VIBRATO_BAND[1])
    if not np.any(band):
        return {"rateHz": None, "extentCents": round(float(np.std(voiced) * np.sqrt(2)), 1)}
    mag = np.abs(spec)
    peak_i = int(np.argmax(mag[band]))
    rate = float(freqs[band][peak_i])
    extent = float(np.std(voiced) * np.sqrt(2))
    return {"rateHz": round(rate, 2), "extentCents": round(extent, 1)}


def harmonic_mags(y: np.ndarray, sr: int, f0: float, n: int = HARM_N) -> list[float]:
    if y.size == 0 or sr <= 0 or not np.isfinite(f0) or f0 <= 0:
        return [0.0] * n
    n_fft = 4096
    mag = np.abs(librosa.stft(y, n_fft=n_fft, hop_length=n_fft // 4))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=n_fft)
    mean_mag = np.mean(mag, axis=1)
    out: list[float] = []
    for k in range(1, n + 1):
        hz = f0 * k
        if hz >= sr / 2:
            out.append(0.0)
            continue
        i = int(np.argmin(np.abs(freqs - hz)))
        lo = max(0, i - 1)
        hi = min(mean_mag.size, i + 2)
        out.append(float(np.max(mean_mag[lo:hi])))
    total = float(sum(out)) or 1.0
    return [round(v / total, 4) for v in out]


def analyze_array(y: np.ndarray, sr: int, name: str) -> dict:
    y = _to_mono(np.asarray(y, dtype=np.float32))
    if y.size == 0 or sr <= 0:
        return {
            "stem": name,
            "pitched": False,
            "f0Hz": None,
            "harmonics": [0.0] * HARM_N,
            "eqHz": list(EQ_HZ),
            "pitchHopSec": DISPLAY_HOP_SEC,
            "measureHopSec": None,
            "vibrato": {"rateHz": None, "extentCents": 0.0},
            "meanAbsCents": None,
            "timesSec": [],
            "hz": [],
            "cents": [],
            "voiced": [],
            "smoothHz": [],
            "disclaimer": DISCLAIMER,
        }

    orig_sr = int(sr)
    if orig_sr != TARGET_SR:
        y = librosa.resample(y, orig_sr=orig_sr, target_sr=TARGET_SR)
        sr = TARGET_SR
    hop = MEASURE_HOP
    hop_sec = hop / float(sr)
    pitched = name != "drums"
    f0 = np.full(max(1, 1 + (y.size - 1) // hop), np.nan, dtype=np.float64)
    if pitched:
        try:
            f0 = librosa.yin(
                y,
                fmin=65.0,
                fmax=1200.0 if name != "bass" else 400.0,
                sr=sr,
                hop_length=hop,
                frame_length=2048,
            ).astype(np.float64)
        except Exception:
            f0 = np.full(max(1, 1 + (y.size - 1) // hop), np.nan, dtype=np.float64)
    times = librosa.times_like(f0, sr=sr, hop_length=hop)
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=hop)[0]
    n = min(f0.size, times.size, rms.size)
    f0 = f0[:n]
    times = times[:n]
    rms = rms[:n]
    peak = float(np.max(rms)) + 1e-12
    rms_db = 20.0 * np.log10(rms / peak + 1e-12)
    voiced = np.isfinite(f0) & (f0 > 0) & (rms_db > -50.0) & (rms > 1e-4)
    f0 = np.where(voiced, f0, np.nan)
    cents = np.array([cents_from_nearest(float(v)) if np.isfinite(v) else np.nan for v in f0], dtype=np.float64)
    smooth = _smooth(f0, 21)
    vib = vibrato_of(cents, hop_sec)
    voiced_hz = f0[np.isfinite(f0)]
    f0_med = float(np.median(voiced_hz)) if voiced_hz.size else None
    harmonics = harmonic_mags(y, sr, f0_med) if f0_med else [0.0] * HARM_N
    abs_cents = cents[np.isfinite(cents)]
    return {
        "stem": name,
        "pitched": pitched,
        "f0Hz": None if f0_med is None else round(f0_med, 2),
        "note": midi_name(hz_to_midi(f0_med)) if f0_med else "—",
        "harmonics": harmonics,
        "eqHz": list(EQ_HZ),
        "pitchHopSec": DISPLAY_HOP_SEC,
        "measureHopSec": round(hop_sec, 5),
        "vibrato": vib,
        "meanAbsCents": None if abs_cents.size == 0 else round(float(np.mean(np.abs(abs_cents))), 1),
        "timesSec": [round(float(t), 4) for t in times],
        "hz": [None if not np.isfinite(v) else round(float(v), 2) for v in f0],
        "cents": [None if not np.isfinite(v) else round(float(v), 1) for v in cents],
        "voiced": [bool(v) for v in voiced],
        "smoothHz": [None if not np.isfinite(v) else round(float(v), 2) for v in smooth],
        "disclaimer": DISCLAIMER,
    }


def slice_window(payload: dict, start_sec: float, end_sec: float) -> dict:
    times = payload.get("timesSec") or []
    out = dict(payload)
    if not times:
        out["window"] = {
            "startSec": start_sec,
            "endSec": end_sec,
            "timesSec": [],
            "hz": [],
            "cents": [],
            "smoothHz": [],
            "voiced": [],
        }
        return out
    t = np.asarray(times, dtype=np.float64)
    hz = payload.get("hz") or []
    cents = payload.get("cents") or []
    voiced = payload.get("voiced") or []
    smooth = payload.get("smoothHz") or []
    lo = max(0.0, float(start_sec))
    hi = float(end_sec)
    if hi <= lo:
        hi = lo + 4.0
    if hi - lo > MAX_WINDOW_SEC:
        hi = lo + MAX_WINDOW_SEC
    grid = np.arange(lo, hi, DISPLAY_HOP_SEC)
    if grid.size == 0:
        grid = np.array([lo], dtype=np.float64)

    def interp_num(src: list) -> list:
        arr = np.array([np.nan if v is None else float(v) for v in src], dtype=np.float64)
        if arr.size != t.size:
            return [None] * int(grid.size)
        finite = np.isfinite(arr)
        if not np.any(finite):
            return [None] * int(grid.size)
        y = np.interp(grid, t[finite], arr[finite], left=np.nan, right=np.nan)
        return [None if not np.isfinite(v) else round(float(v), 2) for v in y]

    out.pop("timesSec", None)
    out.pop("hz", None)
    out.pop("cents", None)
    out.pop("voiced", None)
    out.pop("smoothHz", None)
    voiced_g = np.interp(grid, t, np.asarray(voiced, dtype=np.float64), left=0, right=0) >= 0.5
    out["window"] = {
        "startSec": round(lo, 3),
        "endSec": round(hi, 3),
        "timesSec": [round(float(v), 4) for v in grid],
        "hz": interp_num(list(hz)),
        "cents": interp_num(list(cents)),
        "smoothHz": interp_num(list(smooth)),
        "voiced": [bool(v) for v in voiced_g],
    }
    return out


_cache: dict[str, tuple[float, dict]] = {}


def analyze_stem_file(path: Path, name: str, start_sec: float = 0.0, end_sec: float | None = None) -> dict:
    path = Path(path)
    mtime = path.stat().st_mtime
    key = str(path.resolve())
    hit = _cache.get(key)
    if hit and hit[0] == mtime:
        full = hit[1]
    else:
        samples, sr = sf.read(str(path), always_2d=True, dtype="float32")
        y = _to_mono(samples)
        full = analyze_array(y, int(sr), name)
        _cache[key] = (mtime, full)
    duration = 0.0
    times = full.get("timesSec") or []
    if times:
        duration = float(times[-1]) + float(full.get("measureHopSec") or 0.003)
    hi = duration if end_sec is None else min(duration, float(end_sec))
    lo = max(0.0, float(start_sec))
    return slice_window(full, lo, hi)
