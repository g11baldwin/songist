from __future__ import annotations

from typing import Any

CAGE_IDS = ("C", "A", "G", "E", "D")


def normalize_sheet_voicings(raw: dict[str, Any] | None) -> dict[str, str]:
    src = raw or {}
    out: dict[str, str] = {}
    for key, value in src.items():
        if not isinstance(key, str) or "|" not in key:
            continue
        root, _, family = key.partition("|")
        if not root or family not in {"maj", "min"}:
            continue
        cage = str(value or "").strip()
        if cage not in CAGE_IDS:
            raise ValueError("unknown CAGED shape")
        out[f"{root}|{family}"] = cage
    return out


def apply_sheet_voicings(doc: dict[str, Any], raw: dict[str, Any] | None) -> None:
    doc["sheetVoicings"] = normalize_sheet_voicings(raw)
