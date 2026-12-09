from __future__ import annotations

import json
from typing import Any

from .config import DATA_DIR


def list_jobs() -> list[dict[str, Any]]:
    """Summaries of analyses already on this machine's DATA_DIR. Newest first."""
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
        rows.append(
            {
                "id": job_id,
                "filename": filename or job_id,
                "status": doc.get("status") or "queued",
                "createdAt": doc.get("createdAt"),
                "durationSec": audio.get("durationSec"),
            }
        )
    rows.sort(key=lambda row: (str(row.get("createdAt") or ""), str(row["id"])), reverse=True)
    return rows
