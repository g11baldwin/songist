from __future__ import annotations

import json
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import ENGINE_VERSION, DATA_DIR
from .modules.stems import pending_stems_modules, stems_runtime


_lock = threading.Lock()

DECODE_MODULE_NAMES = ("decode",)
FAST_MODULE_NAMES = ("frequencyTimeline", "tempo", "key", "stereo", "loudness", "chords")
STEM_MODULE_NAMES = ("stems", "instrumentation", "vocals")
LYRICS_MODULE_NAMES = ("lyrics",)
MODULE_NAMES = DECODE_MODULE_NAMES + FAST_MODULE_NAMES + STEM_MODULE_NAMES + LYRICS_MODULE_NAMES


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def job_dir(job_id: str) -> Path:
    return DATA_DIR / job_id


def mix_playback_path(job_id: str) -> Path | None:
    """Original mix for <audio>, or analysis.wav if the original was not kept."""
    folder = job_dir(job_id)
    originals = sorted(
        p for p in folder.glob("original.*") if p.is_file() and p.stat().st_size > 0
    )
    if originals:
        return originals[0]
    pcm = folder / "analysis.wav"
    if pcm.is_file() and pcm.stat().st_size > 0:
        return pcm
    return None


def is_job_id(job_id: str) -> bool:
    if not job_id or job_id != Path(job_id).name or job_id in {".", ".."}:
        return False
    return True


def delete_job(job_id: str) -> bool:
    """Remove this job’s folder from DATA_DIR. Returns False if it was not there."""
    if not is_job_id(job_id):
        return False
    path = job_dir(job_id)
    try:
        path.resolve().relative_to(DATA_DIR.resolve())
    except (OSError, ValueError):
        return False
    if not path.is_dir():
        return False
    with _lock:
        if not path.is_dir():
            return False
        shutil.rmtree(path)
    return True


def delete_matching_jobs(job_id: str) -> list[str]:
    """Remove this job folder and every stored copy of the same mix.

    Identity matches the past-analyses list: job id, checksum, or filename+duration.
    Returns the folder names that were deleted.
    """
    if not is_job_id(job_id):
        return []
    from .library import matching_job_dir_names

    names = matching_job_dir_names(job_id)
    if job_id not in names:
        names = [job_id, *names]
    deleted: list[str] = []
    seen: set[str] = set()
    for name in names:
        if name in seen:
            continue
        seen.add(name)
        if delete_job(name):
            deleted.append(name)
    return deleted


def analysis_path(job_id: str) -> Path:
    return job_dir(job_id) / "analysis.json"


def pending_module() -> dict[str, Any]:
    return {
        "status": "pending",
        "confidence": None,
        "engine": None,
        "payload": None,
    }


def new_document(job_id: str, filename: str) -> dict[str, Any]:
    runtime = stems_runtime()
    stem_modules = pending_stems_modules()
    return {
        "id": job_id,
        "createdAt": utc_now(),
        "status": "queued",
        "error": None,
        "audio": {
            "filename": filename,
            "durationSec": None,
            "sampleRate": None,
            "channels": None,
            "format": Path(filename).suffix.lstrip(".").lower() or None,
            "checksumSha256": None,
        },
        "engine": {
            "version": ENGINE_VERSION,
            "stemsDevice": runtime["device"],
            "stemsCpuSlow": runtime["cpuSlow"],
            "stemsAvailable": runtime["available"],
            "modules": [
                {"name": name, "version": ENGINE_VERSION, "status": "pending"}
                for name in MODULE_NAMES
            ],
        },
        "analyses": {
            "decode": pending_module(),
            "frequencyTimeline": pending_module(),
            "tempo": pending_module(),
            "key": pending_module(),
            "stereo": pending_module(),
            "loudness": pending_module(),
            "chords": pending_module(),
            "stems": stem_modules["stems"],
            "instrumentation": stem_modules["instrumentation"],
            "vocals": stem_modules["vocals"],
            "tabs": None,
            "lyrics": pending_module(),
        },
    }


def write_document(job_id: str, doc: dict[str, Any]) -> None:
    path = analysis_path(job_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    with _lock:
        tmp.write_text(json.dumps(doc, indent=2), encoding="utf-8")
        tmp.replace(path)


def read_document(job_id: str) -> dict[str, Any] | None:
    path = analysis_path(job_id)
    if not path.exists():
        return None
    with _lock:
        return json.loads(path.read_text(encoding="utf-8"))


def update_document(job_id: str, mutator) -> dict[str, Any]:
    with _lock:
        path = analysis_path(job_id)
        doc = json.loads(path.read_text(encoding="utf-8"))
        mutator(doc)
        tmp = path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(doc, indent=2), encoding="utf-8")
        tmp.replace(path)
        return doc


def set_module_engine_status(doc: dict[str, Any], name: str, status: str) -> None:
    for module in doc["engine"]["modules"]:
        if module["name"] == name:
            module["status"] = status
            return
    doc["engine"]["modules"].append(
        {"name": name, "version": ENGINE_VERSION, "status": status}
    )


def set_module_progress(doc: dict[str, Any], name: str, label: str | None) -> None:
    module = dict(doc["analyses"].get(name) or pending_module())
    if label is None:
        module.pop("progress", None)
    else:
        module["progress"] = label
    doc["analyses"][name] = module
