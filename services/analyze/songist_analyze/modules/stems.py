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


def instrumentation_from_stems(stems: dict[str, np.ndarray]) -> dict[str, Any]:
    energies = {name: mean_energy(stems[name]) for name in STEM_NAMES if name in stems}
    total = sum(energies.values())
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
        present_list.append(
            {
                "id": name,
                "present": is_present,
                "confidence": confidence,
                "pan": round(pan_from_samples(stems[name]), 3),
                "energyRatio": round(ratio, 4),
                "rmsDb": round(20.0 * math.log10(stem_rms + 1e-12), 2),
            }
        )
    vocals_item = next((item for item in present_list if item["id"] == "vocals"), None)
    overall = vocals_item["confidence"] if vocals_item else 0.7
    return {
        "status": "complete",
        "confidence": overall,
        "engine": {"name": "stem-energy-pan", "version": MODULE_VERSION},
        "payload": {"present": present_list},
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
