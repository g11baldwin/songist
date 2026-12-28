from __future__ import annotations

import re
from typing import Any

PROS = ("none", "ASCAP", "BMI", "SESAC", "SOCAN", "PRS", "GMR", "other")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def normalize_sheet_meta(raw: dict[str, Any] | None) -> dict[str, Any]:
    src = raw or {}
    authors = str(src.get("authors") or "").strip()[:200]
    date = str(src.get("dateCreated") or "").strip()
    if date and not DATE_RE.fullmatch(date):
        raise ValueError("dateCreated must be YYYY-MM-DD")
    pro = str(src.get("pro") or "none").strip()
    if pro not in PROS:
        raise ValueError("unknown PRO")
    pro_name = str(src.get("proName") or "").strip()[:80] if pro == "other" else ""
    return {
        "authors": authors,
        "dateCreated": date,
        "copyrighted": bool(src.get("copyrighted")),
        "pro": pro,
        "proName": pro_name,
    }


def apply_sheet_meta(doc: dict[str, Any], raw: dict[str, Any] | None) -> None:
    doc["sheetMeta"] = normalize_sheet_meta(raw)
