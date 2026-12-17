from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

from .config import CHECKOUT_JOBS_DIR, DATA_DIR, is_cloud_agent

DURATION_TOLERANCE_SEC = 0.15

# Seed/demo rows Gary never opened. Do not invent more names.
DEMO_FIXTURE_NAMES = {
    "other.wav",
    "verse-take.wav",
    "chorus-ref.wav",
    "demo-mix.wav",
    "older-cut.wav",
    "c-major-120bpm.wav",
}


def _filename_key(name: Any) -> str:
    if not isinstance(name, str):
        return ""
    return Path(name).name.strip().casefold()


def _duration(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if value != value:
        return None
    return float(value)


def _checksum(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip().casefold()


def is_demo_fixture(filename: Any) -> bool:
    return _filename_key(filename) in DEMO_FIXTURE_NAMES


def migrate_checkout_jobs() -> list[str]:
    """Copy checkout-relative jobs into the stable data dir once.

    A new git clone has an empty `services/analyze/data/jobs`. Past should keep
    mixes already analyzed on this Mac (`~/Songist-Data/jobs` by default).
    """
    copied: list[str] = []
    src = CHECKOUT_JOBS_DIR
    dest = DATA_DIR
    if not src.is_dir():
        return copied
    try:
        if dest.resolve() == src.resolve():
            return copied
    except OSError:
        return copied
    dest.mkdir(parents=True, exist_ok=True)
    for child in src.iterdir():
        if not child.is_dir() or not child.name.startswith("job_"):
            continue
        target = dest / child.name
        if target.exists():
            continue
        shutil.copytree(child, target)
        copied.append(child.name)
    library_src = src.parent / "compare-library.json"
    library_dest = dest.parent / "compare-library.json"
    if library_src.is_file() and not library_dest.exists():
        library_dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(library_src, library_dest)
    return copied


def purge_demo_jobs() -> list[str]:
    """Delete stored seed/demo analyses so they cannot reappear in Past.

    Hiding names is not enough: leftover folders in DATA_DIR stay on disk and
    show up again if a client lists jobs without the filter.
    """
    deleted: list[str] = []
    if not DATA_DIR.is_dir():
        return deleted
    root = DATA_DIR.resolve()
    for row in iter_job_rows():
        if not is_demo_fixture(row.get("filename")):
            continue
        name = row.get("dirName")
        if not isinstance(name, str) or not name or name != Path(name).name:
            continue
        path = DATA_DIR / name
        try:
            resolved = path.resolve()
            resolved.relative_to(root)
        except (OSError, ValueError):
            continue
        if not resolved.is_dir():
            continue
        shutil.rmtree(resolved)
        deleted.append(name)
    return deleted


def same_mix(left: dict[str, Any], right: dict[str, Any]) -> bool:
    if left.get("id") and left.get("id") == right.get("id"):
        return True
    sha_l, sha_r = _checksum(left.get("checksumSha256")), _checksum(right.get("checksumSha256"))
    if sha_l and sha_r and sha_l == sha_r:
        return True
    name_l, name_r = _filename_key(left.get("filename")), _filename_key(right.get("filename"))
    if not name_l or name_l != name_r:
        return False
    dur_l, dur_r = _duration(left.get("durationSec")), _duration(right.get("durationSec"))
    if dur_l is None or dur_r is None:
        return dur_l is None and dur_r is None
    return abs(dur_l - dur_r) <= DURATION_TOLERANCE_SEC


def dedupe_jobs(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep the newest row per job id and per mix (name+duration or checksum)."""
    unique: list[dict[str, Any]] = []
    for row in rows:
        job_id = row.get("id")
        if not isinstance(job_id, str) or not job_id:
            continue
        if any(same_mix(row, kept) for kept in unique):
            continue
        unique.append(row)
    return unique


def _public_row(row: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in row.items() if key != "dirName"}


def iter_job_rows() -> list[dict[str, Any]]:
    """Every stored analysis folder, newest first. Includes dirName. Not collapsed."""
    if not DATA_DIR.is_dir():
        return []
    rows: list[dict[str, Any]] = []
    for path in DATA_DIR.iterdir():
        if not path.is_dir():
            continue
        analysis = path / "analysis.json"
        if not analysis.is_file():
            continue
        try:
            doc = json.loads(analysis.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError, TypeError, ValueError):
            continue
        if not isinstance(doc, dict):
            continue
        job_id = doc.get("id") if isinstance(doc.get("id"), str) else path.name
        if not job_id:
            continue
        audio = doc.get("audio") if isinstance(doc.get("audio"), dict) else {}
        filename = audio.get("filename") if isinstance(audio.get("filename"), str) else None
        checksum = audio.get("checksumSha256") if isinstance(audio.get("checksumSha256"), str) else None
        rows.append(
            {
                "id": job_id,
                "dirName": path.name,
                "filename": filename or job_id,
                "status": doc.get("status") or "queued",
                "createdAt": doc.get("createdAt"),
                "durationSec": audio.get("durationSec"),
                "checksumSha256": checksum,
            }
        )
    rows.sort(key=lambda row: (str(row.get("createdAt") or ""), str(row["id"])), reverse=True)
    return rows


def matching_job_dir_names(job_id: str) -> list[str]:
    """Folder names for this job and every stored copy of the same mix."""
    if not job_id:
        return []
    rows = iter_job_rows()
    target = next((row for row in rows if row.get("id") == job_id or row.get("dirName") == job_id), None)
    if target is None:
        return []
    names: list[str] = []
    seen: set[str] = set()
    for row in rows:
        if not same_mix(row, target):
            continue
        name = row.get("dirName")
        if not isinstance(name, str) or not name or name in seen:
            continue
        seen.add(name)
        names.append(name)
    return names


def list_jobs() -> list[dict[str, Any]]:
    """Summaries of analyses already on this machine's DATA_DIR. Newest first."""
    purge_demo_jobs()
    return dedupe_jobs(
        [
            _public_row(row)
            for row in iter_job_rows()
            if not is_demo_fixture(row.get("filename"))
        ]
    )


def jobs_payload() -> dict[str, Any]:
    """GET /jobs body. Cloud VMs never list leftover agent jobs as Past analyses."""
    purge_demo_jobs()
    if is_cloud_agent():
        return {
            "thisComputer": False,
            "dataPath": None,
            "jobs": [],
        }
    return {
        "thisComputer": True,
        "dataPath": str(DATA_DIR),
        "jobs": list_jobs(),
    }
