from __future__ import annotations

import json
import re
import secrets
import threading
from copy import deepcopy
from pathlib import Path
from typing import Any

from .config import DATA_DIR
from .jobs import is_job_id, utc_now

_lock = threading.Lock()
LIBRARY_FILENAME = "compare-library.json"
_REF_ID = re.compile(r"^cref_[0-9a-f]{12}$")


def library_path() -> Path:
    return DATA_DIR.parent / LIBRARY_FILENAME


def empty_library() -> dict[str, Any]:
    return {"version": 1, "refs": [], "onFor": {}}


def is_ref_id(ref_id: str) -> bool:
    return bool(ref_id) and bool(_REF_ID.fullmatch(ref_id))


def clean_name(raw: str | None, fallback: str = "Reference") -> str:
    text = "".join(ch for ch in (raw or "").strip() if ch.isprintable())
    text = text.replace("/", "-").replace("\\", "-")[:80].strip()
    if text:
        return text
    fb = "".join(ch for ch in fallback.strip() if ch.isprintable())[:80].strip()
    return fb or "Reference"


def _default_name(snapshot: dict[str, Any]) -> str:
    filename = snapshot.get("filename")
    if isinstance(filename, str) and filename.strip():
        base = Path(filename).name
        return base.rsplit(".", 1)[0] if "." in base else base
    return "Reference"


def read_library() -> dict[str, Any]:
    path = library_path()
    if not path.exists():
        return empty_library()
    with _lock:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return empty_library()
    if not isinstance(data, dict):
        return empty_library()
    refs = data.get("refs")
    on_for = data.get("onFor")
    if not isinstance(refs, list):
        refs = []
    if not isinstance(on_for, dict):
        on_for = {}
    cleaned_on: dict[str, list[str]] = {}
    for key, value in on_for.items():
        if not isinstance(key, str) or not is_job_id(key):
            continue
        if not isinstance(value, list):
            continue
        cleaned_on[key] = [item for item in value if isinstance(item, str) and is_ref_id(item)]
    return {"version": 1, "refs": [row for row in refs if isinstance(row, dict)], "onFor": cleaned_on}


def write_library(data: dict[str, Any]) -> None:
    path = library_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "refs": data.get("refs") or [],
        "onFor": data.get("onFor") or {},
    }
    tmp = path.with_suffix(".json.tmp")
    with _lock:
        tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        tmp.replace(path)


def _normalize_snapshot(snapshot: dict[str, Any], ref_id: str, name: str) -> dict[str, Any]:
    snap = deepcopy(snapshot)
    snap["jobId"] = ref_id
    snap["name"] = name
    if not isinstance(snap.get("filename"), str) or not snap["filename"].strip():
        snap["filename"] = name
    return snap


def pin_ref(
    snapshot: dict[str, Any],
    *,
    name: str | None = None,
    source_job_id: str | None = None,
) -> dict[str, Any]:
    if not isinstance(snapshot, dict):
        raise ValueError("Snapshot must be an object")
    if source_job_id is not None and source_job_id != "" and not is_job_id(source_job_id):
        raise ValueError("Invalid source job")
    data = read_library()
    refs: list[dict[str, Any]] = data["refs"]
    existing = None
    if source_job_id:
        for row in refs:
            if row.get("sourceJobId") == source_job_id:
                existing = row
                break
    if existing is not None:
        label = clean_name(name, str(existing.get("name") or _default_name(snapshot)))
        ref_id = existing["id"] if is_ref_id(str(existing.get("id") or "")) else "cref_" + secrets.token_hex(6)
        existing["id"] = ref_id
        existing["name"] = label
        existing["sourceJobId"] = source_job_id
        existing["snapshot"] = _normalize_snapshot(snapshot, ref_id, label)
        existing["updatedAt"] = utc_now()
        write_library(data)
        return existing
    label = clean_name(name, _default_name(snapshot))
    ref_id = "cref_" + secrets.token_hex(6)
    row = {
        "id": ref_id,
        "name": label,
        "sourceJobId": source_job_id,
        "createdAt": utc_now(),
        "updatedAt": utc_now(),
        "snapshot": _normalize_snapshot(snapshot, ref_id, label),
    }
    refs.append(row)
    write_library(data)
    return row


def rename_ref(ref_id: str, name: str) -> dict[str, Any] | None:
    if not is_ref_id(ref_id):
        return None
    data = read_library()
    for row in data["refs"]:
        if row.get("id") != ref_id:
            continue
        label = clean_name(name, str(row.get("name") or "Reference"))
        row["name"] = label
        row["updatedAt"] = utc_now()
        snap = row.get("snapshot")
        if isinstance(snap, dict):
            snap["name"] = label
        write_library(data)
        return row
    return None


def delete_ref(ref_id: str) -> bool:
    if not is_ref_id(ref_id):
        return False
    data = read_library()
    before = len(data["refs"])
    data["refs"] = [row for row in data["refs"] if row.get("id") != ref_id]
    if len(data["refs"]) == before:
        return False
    on_for = data["onFor"]
    for key, ids in list(on_for.items()):
        next_ids = [item for item in ids if item != ref_id]
        if next_ids:
            on_for[key] = next_ids
        else:
            del on_for[key]
    write_library(data)
    return True


def set_on_for(job_id: str, ref_ids: list[str]) -> dict[str, Any]:
    if not is_job_id(job_id):
        raise ValueError("Invalid job")
    data = read_library()
    known = {row.get("id") for row in data["refs"]}
    unique: list[str] = []
    for ref_id in ref_ids:
        if not is_ref_id(ref_id) or ref_id not in known or ref_id in unique:
            continue
        row = next(item for item in data["refs"] if item.get("id") == ref_id)
        if row.get("sourceJobId") == job_id:
            continue
        unique.append(ref_id)
    if unique:
        data["onFor"][job_id] = unique
    else:
        data["onFor"].pop(job_id, None)
    write_library(data)
    return data
