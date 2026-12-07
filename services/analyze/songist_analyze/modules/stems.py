from __future__ import annotations

import gc
import math
import os
import threading
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

from ..config import (
    CPU_STEMS_WARNING,
    MODULE_VERSION,
    STEM_NAMES,
    STEM_PRESENT_THRESHOLD,
    STEMS_MODEL,
    STEMS_MODULE_VERSION,
    VOCAL_ENERGY_THRESHOLD,
    VOCAL_RMS_FLOOR,
)

_runtime_lock = threading.Lock()
_runtime: dict[str, Any] | None = None
_model = None
_model_lock = threading.Lock()
_skip_ids: set[str] = set()
_skip_lock = threading.Lock()


def rms(samples: np.ndarray) -> float:
    if samples.size == 0:
        return 0.0
    return float(np.sqrt(np.mean(np.square(samples))))


def _mono(samples: np.ndarray) -> np.ndarray:
    if samples.ndim == 1:
        return samples.astype(np.float64, copy=False)
    return samples.mean(axis=1).astype(np.float64)


def spectral_height(samples: np.ndarray, sr: int) -> float:
    """0 = low (sub/bass), 1 = high (presence/air). Log spectral centroid."""
    mono = _mono(samples)
    n_fft = 2048
    if mono.size < n_fft:
        mono = np.pad(mono, (0, n_fft - int(mono.size)))
    window = np.hanning(n_fft)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / max(sr, 1))
    hop = n_fft // 2
    cents: list[float] = []
    last = max(1, int(mono.size) - n_fft + 1)
    step = max(hop, last // 24)
    for i in range(0, last, step):
        spec = np.abs(np.fft.rfft(mono[i : i + n_fft] * window))
        mag = spec + 1e-12
        cents.append(float(np.sum(freqs * mag) / np.sum(mag)))
        if len(cents) >= 32:
            break
    centroid = float(np.median(cents)) if cents else 200.0
    lo, hi = math.log(80.0), math.log(6000.0)
    return float(np.clip((math.log(max(centroid, 20.0)) - lo) / (hi - lo), 0.0, 1.0))


def _env(mono: np.ndarray, sr: int, hop: int | None = None) -> tuple[np.ndarray, int]:
    hop = int(hop or max(1, sr // 100))
    n = 1 + max(0, (mono.size - hop) // hop)
    env = np.empty(n, dtype=np.float64)
    for i in range(n):
        env[i] = rms(mono[i * hop : (i + 1) * hop])
    return env, hop


def delay_ms_vs_reference(stem: np.ndarray, reference: np.ndarray, sr: int) -> float:
    """Envelope lag of stem vs mix/drums in ms. Positive = stem later (further back)."""
    a = _mono(stem)
    b = _mono(reference)
    n = min(a.size, b.size)
    if n < sr // 20:
        return 0.0
    a, b = a[:n], b[:n]
    env_a, hop = _env(a, sr)
    env_b, _ = _env(b, sr, hop)
    m = min(env_a.size, env_b.size)
    env_a, env_b = env_a[:m], env_b[:m]
    if m < 8:
        return 0.0
    env_a = env_a - env_a.mean()
    env_b = env_b - env_b.mean()
    corr = np.correlate(env_a, env_b, mode="full")
    mid = m - 1
    max_lag = min(m - 1, max(1, int(0.08 * sr / hop)))
    sl = corr[mid - max_lag : mid + max_lag + 1]
    peak_val = float(np.max(sl))
    denom = float(np.sqrt(np.sum(env_a**2) * np.sum(env_b**2)) + 1e-12)
    if peak_val / denom < 0.12:
        return 0.0
    peak = int(np.argmax(sl)) - max_lag
    if abs(peak) >= max_lag and peak_val / denom < 0.35:
        return 0.0
    return float(np.clip(peak * hop / sr * 1000.0, -80.0, 80.0))


def reverb_amount(samples: np.ndarray, sr: int) -> float:
    """0 dry / 1 wet from energy 80–280ms after onsets vs the first 40ms."""
    mono = _mono(samples)
    env, hop = _env(mono, sr, max(1, sr // 200))
    if env.size < 20:
        return 0.0
    early_n = max(1, int(0.04 * sr / hop))
    late0 = max(early_n + 1, int(0.08 * sr / hop))
    late1 = max(late0 + 1, int(0.35 * sr / hop))
    peak = int(np.argmax(env))
    if peak + late1 >= env.size:
        peak = max(0, env.size - late1 - 1)
    early = float(np.mean(env[peak : peak + early_n]))
    late = float(np.mean(env[peak + late0 : peak + late1]))
    ratio = late / (early + 1e-12)
    return float(np.clip((ratio - 0.03) / 0.4, 0.0, 1.0))


def depth_from_delay_reverb(delay_ms: float, reverb: float) -> float:
    """0 front / 1 back. Later onset and wetter tail sit further back."""
    delay_term = float(np.clip((delay_ms + 5.0) / 45.0, 0.0, 1.0))
    return float(np.clip(0.4 * delay_term + 0.6 * reverb, 0.0, 1.0))


def pan_from_samples(samples: np.ndarray) -> float:
    """Single pan in [-1, 1] from L/R energy. Mono is center."""
    if samples.size == 0:
        return 0.0
    if samples.ndim == 1 or samples.shape[-1] < 2:
        return 0.0
    left = samples[:, 0]
    right = samples[:, 1]
    l_rms = rms(left)
    r_rms = rms(right)
    return float(np.clip((r_rms - l_rms) / (l_rms + r_rms + 1e-12), -1.0, 1.0))


def mean_energy(samples: np.ndarray) -> float:
    if samples.size == 0:
        return 0.0
    return float(np.mean(np.square(samples)))


def frame_rms_db(samples: np.ndarray, hop: int = 2205) -> np.ndarray:
    mono = samples.mean(axis=1) if samples.ndim > 1 else samples
    hop = max(1, int(hop))
    if mono.size < hop:
        return np.array([20.0 * math.log10(rms(mono) + 1e-12)], dtype=np.float64)
    n_frames = 1 + (mono.size - hop) // hop
    out = np.empty(n_frames, dtype=np.float64)
    for i in range(n_frames):
        frame = mono[i * hop : i * hop + hop]
        out[i] = 20.0 * math.log10(rms(frame) + 1e-12)
    return out


def _confidence_from_margin(ratio: float, threshold: float) -> float:
    span = max(threshold, 0.04)
    margin = abs(ratio - threshold) / span
    score = 1.0 / (1.0 + math.exp(-3.0 * (margin - 0.15)))
    return round(float(min(0.98, max(0.55, score))), 3)


def vocal_present_from_energy(vocal: np.ndarray, ratio: float) -> tuple[bool, float]:
    stem_rms = rms(vocal)
    dense = ratio >= VOCAL_ENERGY_THRESHOLD and stem_rms >= VOCAL_RMS_FLOOR
    frames = frame_rms_db(vocal)
    p95 = float(np.percentile(frames, 95))
    active = float(np.mean(frames > -25.0))
    sparse = p95 >= -24.0 and active >= 0.04
    present = bool(dense or sparse)
    if dense:
        confidence = _confidence_from_margin(ratio, VOCAL_ENERGY_THRESHOLD)
    elif sparse:
        confidence = round(float(min(0.95, max(0.6, 0.55 + 2.5 * active))), 3)
    else:
        confidence = _confidence_from_margin(ratio, VOCAL_ENERGY_THRESHOLD)
    return present, confidence


def instrumentation_from_stems(
    stems: dict[str, np.ndarray],
    mix: np.ndarray | None = None,
    sr: int = 44100,
) -> dict[str, Any]:
    energies = {name: mean_energy(stems[name]) for name in STEM_NAMES if name in stems}
    total = sum(energies.values())
    reference = mix if mix is not None else stems.get("drums")
    present_list: list[dict[str, Any]] = []
    for name in STEM_NAMES:
        if name not in stems:
            continue
        energy = energies[name]
        ratio = energy / (total + 1e-12)
        threshold = VOCAL_ENERGY_THRESHOLD if name == "vocals" else STEM_PRESENT_THRESHOLD
        stem_rms = rms(stems[name])
        if name == "vocals":
            is_present, confidence = vocal_present_from_energy(stems[name], ratio)
        else:
            is_present = ratio >= threshold and stem_rms >= VOCAL_RMS_FLOOR
            confidence = _confidence_from_margin(ratio, threshold)
        delay_ms = 0.0
        if reference is not None:
            delay_ms = delay_ms_vs_reference(stems[name], reference, sr)
        reverb = reverb_amount(stems[name], sr)
        present_list.append(
            {
                "id": name,
                "present": is_present,
                "confidence": confidence,
                "pan": round(pan_from_samples(stems[name]), 3),
                "height": round(spectral_height(stems[name], sr), 3),
                "delayMs": round(delay_ms, 1),
                "reverb": round(reverb, 3),
                "depth": round(depth_from_delay_reverb(delay_ms, reverb), 3),
                "energyRatio": round(ratio, 4),
                "rmsDb": round(20.0 * math.log10(stem_rms + 1e-12), 2),
            }
        )
    vocals_item = next((item for item in present_list if item["id"] == "vocals"), None)
    overall = vocals_item["confidence"] if vocals_item else 0.7
    return {
        "status": "complete",
        "confidence": overall,
        "engine": {"name": "stem-energy-pan-depth", "version": MODULE_VERSION},
        "payload": {
            "present": present_list,
            "stage": {
                "x": "pan",
                "y": "height",
                "z": "depth",
                "disclaimer": (
                    "Cube axes: L–R pan from stem L/R energy; low–high from spectral centroid; "
                    "front–back from onset delay vs the mix and post-transient energy (reverb-ish). "
                    "Not a 3D capture or a mix session."
                ),
            },
        },
    }


def vocals_from_instrumentation(instrumentation: dict[str, Any]) -> dict[str, Any]:
    items = instrumentation.get("payload", {}).get("present") or []
    vocals_item = next((item for item in items if item["id"] == "vocals"), None)
    if vocals_item is None:
        return {
            "status": "failed",
            "confidence": None,
            "engine": {"name": "vocal-stem-energy", "version": MODULE_VERSION},
            "payload": None,
            "error": "No vocal stem energy",
        }
    present = bool(vocals_item["present"])
    return {
        "status": "complete",
        "confidence": vocals_item["confidence"],
        "engine": {"name": "vocal-stem-energy", "version": MODULE_VERSION},
        "payload": {
            "present": present,
            "label": "vocal" if present else "instrumental",
            "energyRatio": vocals_item["energyRatio"],
            "rmsDb": vocals_item["rmsDb"],
        },
    }


def request_skip(job_id: str) -> None:
    with _skip_lock:
        _skip_ids.add(job_id)


def clear_skip(job_id: str) -> None:
    with _skip_lock:
        _skip_ids.discard(job_id)


def skip_requested(job_id: str) -> bool:
    with _skip_lock:
        return job_id in _skip_ids


def stems_runtime() -> dict[str, Any]:
    global _runtime
    with _runtime_lock:
        if _runtime is not None:
            return dict(_runtime)
        demucs_ok = False
        torch_ok = False
        device = "cpu"
        demucs_version = None
        try:
            import demucs  # type: ignore

            demucs_ok = True
            demucs_version = getattr(demucs, "__version__", None)
        except Exception:
            demucs_ok = False
        try:
            import torch

            torch_ok = True
            device = "cuda" if torch.cuda.is_available() else "cpu"
        except Exception:
            torch_ok = False
        cpu_slow = device != "cuda"
        _runtime = {
            "available": bool(demucs_ok and torch_ok),
            "device": device,
            "model": STEMS_MODEL,
            "cpuSlow": cpu_slow,
            "demucsVersion": demucs_version,
            "warning": CPU_STEMS_WARNING if cpu_slow else None,
        }
        return dict(_runtime)


def pending_stems_modules() -> dict[str, dict[str, Any]]:
    runtime = stems_runtime()
    engine = {
        "name": STEMS_MODEL,
        "version": runtime.get("demucsVersion") or STEMS_MODULE_VERSION,
        "device": runtime["device"],
    }
    pending = {
        "status": "pending",
        "confidence": None,
        "engine": engine,
        "payload": None,
        "cpuSlow": runtime["cpuSlow"],
        "warning": runtime["warning"],
    }
    return {
        "stems": dict(pending),
        "instrumentation": {
            "status": "pending",
            "confidence": None,
            "engine": {"name": "stem-energy-pan", "version": MODULE_VERSION},
            "payload": None,
        },
        "vocals": {
            "status": "pending",
            "confidence": None,
            "engine": {"name": "vocal-stem-energy", "version": MODULE_VERSION},
            "payload": None,
        },
    }


def skipped_stems_modules(reason: str = "Skipped by user") -> dict[str, dict[str, Any]]:
    runtime = stems_runtime()
    skipped = {
        "status": "skipped",
        "confidence": None,
        "engine": {
            "name": STEMS_MODEL,
            "version": runtime.get("demucsVersion") or STEMS_MODULE_VERSION,
            "device": runtime["device"],
        },
        "payload": None,
        "cpuSlow": runtime["cpuSlow"],
        "warning": runtime["warning"],
        "error": reason,
    }
    return {
        "stems": dict(skipped),
        "instrumentation": {
            "status": "skipped",
            "confidence": None,
            "engine": {"name": "stem-energy-pan", "version": MODULE_VERSION},
            "payload": None,
            "error": reason,
        },
        "vocals": {
            "status": "skipped",
            "confidence": None,
            "engine": {"name": "vocal-stem-energy", "version": MODULE_VERSION},
            "payload": None,
            "error": reason,
        },
    }


def failed_stems_modules(message: str) -> dict[str, dict[str, Any]]:
    runtime = stems_runtime()
    failed = {
        "status": "failed",
        "confidence": None,
        "engine": {
            "name": STEMS_MODEL,
            "version": runtime.get("demucsVersion") or STEMS_MODULE_VERSION,
            "device": runtime["device"],
        },
        "payload": None,
        "cpuSlow": runtime["cpuSlow"],
        "warning": runtime["warning"],
        "error": message,
    }
    return {
        "stems": dict(failed),
        "instrumentation": {
            "status": "failed",
            "confidence": None,
            "engine": {"name": "stem-energy-pan", "version": MODULE_VERSION},
            "payload": None,
            "error": message,
        },
        "vocals": {
            "status": "failed",
            "confidence": None,
            "engine": {"name": "vocal-stem-energy", "version": MODULE_VERSION},
            "payload": None,
            "error": message,
        },
    }


def _load_model(device: str):
    global _model
    with _model_lock:
        if _model is None:
            from demucs.pretrained import get_model

            model = get_model(STEMS_MODEL)
            model.eval()
            _model = model
        return _model.to(device)


def separate_to_wavs(pcm_path: Path, out_dir: Path, device: str) -> dict[str, Path]:
    """Run Hybrid Demucs (htdemucs) and write four stem WAVs. Lazy-imports torch."""
    import torch
    from demucs.apply import apply_model

    torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))
    samples, sr = sf.read(str(pcm_path), always_2d=True, dtype="float32")
    if samples.shape[1] == 1:
        samples = np.repeat(samples, 2, axis=1)
    elif samples.shape[1] > 2:
        samples = samples[:, :2]

    wav = torch.from_numpy(np.ascontiguousarray(samples.T))
    if sr != 44100:
        from torchaudio.functional import resample

        wav = resample(wav, sr, 44100)
        sr = 44100

    model = _load_model(device)
    mix = wav.unsqueeze(0)
    segment = 6 if device == "cpu" else None
    with torch.inference_mode():
        sources = apply_model(
            model,
            mix,
            device=device,
            split=True,
            overlap=0.25,
            shifts=1,
            progress=False,
            segment=segment,
        )[0]
    if device == "cpu":
        model.to("cpu")

    out_dir.mkdir(parents=True, exist_ok=True)
    names = list(model.sources)
    written: dict[str, Path] = {}
    for index, name in enumerate(names):
        if name not in STEM_NAMES:
            continue
        audio = sources[index].detach().cpu().numpy().T
        audio = np.clip(audio, -1.0, 1.0).astype(np.float32)
        path = out_dir / f"{name}.wav"
        sf.write(str(path), audio, sr, subtype="PCM_16")
        written[name] = path
    del mix, wav, sources
    gc.collect()
    missing = [name for name in STEM_NAMES if name not in written]
    if missing:
        raise RuntimeError(f"Demucs did not write stems: {', '.join(missing)}")
    return written


def load_stem_arrays(paths: dict[str, Path]) -> dict[str, np.ndarray]:
    arrays: dict[str, np.ndarray] = {}
    for name, path in paths.items():
        data, _sr = sf.read(str(path), always_2d=True, dtype="float32")
        arrays[name] = data
    return arrays


def complete_stems_module(paths: dict[str, Path], sample_rate: int) -> dict[str, Any]:
    runtime = stems_runtime()
    return {
        "status": "complete",
        "confidence": 0.8,
        "engine": {
            "name": STEMS_MODEL,
            "version": runtime.get("demucsVersion") or STEMS_MODULE_VERSION,
            "device": runtime["device"],
        },
        "cpuSlow": runtime["cpuSlow"],
        "warning": runtime["warning"],
        "payload": {
            "names": list(STEM_NAMES),
            "files": {name: f"stems/{name}.wav" for name in STEM_NAMES},
            "sampleRate": int(sample_rate),
            "disclaimer": "Separated estimates, not isolated masters. Leakage is normal.",
        },
    }
