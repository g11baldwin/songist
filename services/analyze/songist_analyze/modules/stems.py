from __future__ import annotations

import gc
import math
import os
import sys
import threading
from pathlib import Path
from collections.abc import Callable
from typing import Any

import numpy as np
import soundfile as sf

from ..config import (
    ALL_STEM_NAMES,
    CPU_STEMS_6_WARNING,
    CPU_STEMS_WARNING,
    MODULE_VERSION,
    STEM_NAMES,
    STEM_NAMES_6,
    STEM_PRESENT_THRESHOLD,
    STEMS_MISSING_WARNING,
    STEMS_MODEL,
    STEMS_MODEL_6,
    STEMS_MODULE_VERSION,
    VOCAL_ENERGY_THRESHOLD,
    VOCAL_RMS_FLOOR,
)
from .other_labels import label_other_stem

_runtime_lock = threading.Lock()
_runtime: dict[str, Any] | None = None
_models: dict[str, Any] = {}
_model_lock = threading.Lock()


def known_stem(name: str) -> bool:
    return name in ALL_STEM_NAMES


def stem_names_for(model: str) -> tuple[str, ...]:
    return STEM_NAMES_6 if model == STEMS_MODEL_6 else STEM_NAMES


def normalize_stem_model(model: str | None) -> str:
    if model in (None, "", STEMS_MODEL):
        return STEMS_MODEL
    if model == STEMS_MODEL_6:
        return STEMS_MODEL_6
    raise ValueError(f"Unknown stem model: {model}")


def requested_stem_model(query_model: str | None = None, body_model: str | None = None) -> str:
    return normalize_stem_model(body_model or query_model)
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


def instrumentation_from_stems(
    stems: dict[str, np.ndarray],
    names: tuple[str, ...] | None = None,
    *,
    label_other: bool = False,
    sample_rate: int | None = None,
) -> dict[str, Any]:
    order = names or tuple(stems.keys())
    energies = {name: mean_energy(stems[name]) for name in order if name in stems}
    total = sum(energies.values())
    present_list: list[dict[str, Any]] = []
    for name in order:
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
        item: dict[str, Any] = {
            "id": name,
            "present": is_present,
            "confidence": confidence,
            "pan": round(pan_from_samples(stems[name]), 3),
            "energyRatio": round(ratio, 4),
            "rmsDb": round(20.0 * math.log10(stem_rms + 1e-12), 2),
        }
        if label_other and name == "other" and sample_rate:
            item["labels"] = label_other_stem(stems[name], int(sample_rate))
        present_list.append(item)
    vocals_item = next((item for item in present_list if item["id"] == "vocals"), None)
    overall = vocals_item["confidence"] if vocals_item else 0.7
    payload: dict[str, Any] = {"present": present_list}
    if label_other:
        payload["otherDisclaimer"] = (
            "Labels on other are a timbre guess of the leftover stem, not isolated parts."
        )
    return {
        "status": "complete",
        "confidence": overall,
        "engine": {"name": "stem-energy-pan", "version": MODULE_VERSION},
        "payload": payload,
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


def _format_import_error(exc: BaseException) -> str:
    text = f"{type(exc).__name__}: {exc}".strip()
    return text[:500]


def _python_probe() -> tuple[str, list[str]]:
    path: list[str] = []
    for entry in sys.path[:8]:
        text = str(entry)
        path.append(text[:197] + "..." if len(text) > 200 else text)
    return sys.executable, path


def describe_stems_runtime(
    *,
    demucs_ok: bool,
    torch_ok: bool,
    cuda: bool,
    demucs_version: str | None,
    demucs_error: str | None = None,
    torch_error: str | None = None,
    python: str | None = None,
    sys_path: list[str] | None = None,
) -> dict[str, Any]:
    available = bool(demucs_ok and torch_ok)
    device = "cuda" if torch_ok and cuda else "cpu"
    cpu_slow = available and device != "cuda"
    probe = " · ".join(part for part in (demucs_error, torch_error) if part)
    if not available:
        warning = STEMS_MISSING_WARNING
        if probe:
            warning = f"{STEMS_MISSING_WARNING} Import: {probe}"
        warning6 = warning
    elif cpu_slow:
        warning = CPU_STEMS_WARNING
        warning6 = CPU_STEMS_6_WARNING
    else:
        warning = None
        warning6 = None
    executable, snippet = _python_probe()
    return {
        "available": available,
        "device": device,
        "model": STEMS_MODEL,
        "models": [STEMS_MODEL, STEMS_MODEL_6],
        "cpuSlow": cpu_slow,
        "demucsVersion": demucs_version if demucs_ok else None,
        "demucsError": None if demucs_ok else demucs_error,
        "torchError": None if torch_ok else torch_error,
        "python": python or executable,
        "sysPath": list(sys_path) if sys_path is not None else snippet,
        "warning": warning,
        "warning6": warning6,
    }


def _runtime_fields(runtime: dict[str, Any]) -> dict[str, Any]:
    return {
        "available": runtime["available"],
        "cpuSlow": runtime["cpuSlow"],
        "warning": runtime["warning"],
    }


def _probe_imports() -> tuple[bool, bool, bool, str | None, str | None, str | None]:
    demucs_ok = False
    torch_ok = False
    cuda = False
    demucs_version = None
    demucs_error = None
    torch_error = None
    try:
        import demucs  # type: ignore

        demucs_ok = True
        demucs_version = getattr(demucs, "__version__", None)
    except Exception as exc:
        demucs_ok = False
        demucs_error = _format_import_error(exc)
    try:
        import torch

        torch_ok = True
        cuda = bool(torch.cuda.is_available())
    except Exception as exc:
        torch_ok = False
        torch_error = _format_import_error(exc)
    return demucs_ok, torch_ok, cuda, demucs_version, demucs_error, torch_error


def stems_runtime() -> dict[str, Any]:
    global _runtime
    with _runtime_lock:
        if _runtime is not None and _runtime.get("available"):
            return dict(_runtime)
        python, sys_path = _python_probe()
        demucs_ok, torch_ok, cuda, demucs_version, demucs_error, torch_error = _probe_imports()
        _runtime = describe_stems_runtime(
            demucs_ok=demucs_ok,
            torch_ok=torch_ok,
            cuda=cuda,
            demucs_version=demucs_version,
            demucs_error=demucs_error,
            torch_error=torch_error,
            python=python,
            sys_path=sys_path,
        )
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
        **_runtime_fields(runtime),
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
        **_runtime_fields(runtime),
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
        **_runtime_fields(runtime),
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


def _load_model(device: str, model_name: str = STEMS_MODEL):
    with _model_lock:
        model = _models.get(model_name)
        if model is None:
            from demucs.pretrained import get_model

            model = get_model(model_name)
            model.eval()
            _models[model_name] = model
        return model.to(device)


def match_stem_length(audio: np.ndarray, mix_samples: int, sr: int) -> np.ndarray:
    """Keep each stem as long as the mix. A single HTDemucs chunk is ~7.8s."""
    n = int(audio.shape[0])
    mix_n = int(mix_samples)
    if n == mix_n:
        return audio
    slop = max(1, int(sr * 0.05))
    if n > mix_n:
        return audio[:mix_n]
    if mix_n - n <= slop:
        pad_shape = (mix_n - n, *audio.shape[1:])
        return np.concatenate([audio, np.zeros(pad_shape, dtype=audio.dtype)], axis=0)
    raise RuntimeError(
        f"Demucs returned {n / max(sr, 1):.1f}s of stem audio for a {mix_n / max(sr, 1):.1f}s mix. "
        "That is one transformer chunk, not the performance — re-run stems."
    )


def separate_to_wavs(
    pcm_path: Path,
    out_dir: Path,
    device: str,
    model_name: str = STEMS_MODEL,
    on_progress: Callable[[str], None] | None = None,
) -> dict[str, Path]:
    """Run Hybrid Demucs and write stem WAVs. Lazy-imports torch."""
    import torch
    from demucs.apply import apply_model

    def note(message: str) -> None:
        if on_progress:
            on_progress(message)

    wanted = stem_names_for(model_name)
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

    note(f"Loading {model_name}…")
    model = _load_model(device, model_name)
    mix = wav.unsqueeze(0)
    mix_samples = int(wav.shape[-1])
    # HTDemucs positional embeddings are trained at model.segment (~7.8s).
    # Passing a shorter CPU segment makes apply_model pad/trim to that length
    # per chunk incorrectly and can write ~8s of tonal garbage.
    note(f"Separating {len(wanted)} stems with {model_name}…")
    with torch.inference_mode():
        sources = apply_model(
            model,
            mix,
            device=device,
            split=True,
            overlap=0.25,
            shifts=1,
            progress=False,
            segment=None,
        )[0]
    if device == "cpu":
        model.to("cpu")

    out_dir.mkdir(parents=True, exist_ok=True)
    names = list(model.sources)
    written: dict[str, Path] = {}
    note("Writing stem WAVs…")
    for index, name in enumerate(names):
        if name not in wanted:
            continue
        audio = sources[index].detach().cpu().numpy().T
        audio = np.clip(audio, -1.0, 1.0).astype(np.float32)
        audio = match_stem_length(audio, mix_samples, sr)
        path = out_dir / f"{name}.wav"
        sf.write(str(path), audio, sr, subtype="PCM_16")
        written[name] = path
    del mix, wav, sources
    gc.collect()
    missing = [name for name in wanted if name not in written]
    if missing:
        raise RuntimeError(f"Demucs did not write stems: {', '.join(missing)}")
    return written


def load_stem_arrays(paths: dict[str, Path]) -> dict[str, np.ndarray]:
    arrays: dict[str, np.ndarray] = {}
    for name, path in paths.items():
        data, _sr = sf.read(str(path), always_2d=True, dtype="float32")
        arrays[name] = data
    return arrays


def complete_stems_module(
    paths: dict[str, Path],
    sample_rate: int,
    model_name: str = STEMS_MODEL,
) -> dict[str, Any]:
    runtime = stems_runtime()
    names = stem_names_for(model_name)
    six = model_name == STEMS_MODEL_6
    disclaimer = (
        "Six-stem Hybrid Demucs estimates (vocals / drums / bass / guitar / piano / other), "
        "not isolated masters. Guitar and piano leak more than the four-stem split."
        if six
        else "Separated estimates, not isolated masters. Leakage is normal."
    )
    return {
        "status": "complete",
        "confidence": 0.8,
        "engine": {
            "name": model_name,
            "version": runtime.get("demucsVersion") or STEMS_MODULE_VERSION,
            "device": runtime["device"],
        },
        **_runtime_fields(runtime),
        "warning": runtime.get("warning6") if six else runtime["warning"],
        "payload": {
            "names": list(names),
            "files": {name: f"stems/{name}.wav" for name in names},
            "sampleRate": int(sample_rate),
            "model": model_name,
            "disclaimer": disclaimer,
        },
    }
