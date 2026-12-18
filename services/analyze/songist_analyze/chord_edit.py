from __future__ import annotations

from typing import Any

CHORD_QUALITIES = frozenset({"maj", "min", "dim", "7", "min7", "maj7", "none"})


def replace_chord_segments(doc: dict[str, Any], segments: list[dict[str, Any]]) -> None:
    """Replace stored chord timeline segments after a user edit."""
    analyses = doc.get("analyses")
    if not isinstance(analyses, dict):
        raise ValueError("Chords are not ready to edit")
    chords = analyses.get("chords")
    if not isinstance(chords, dict) or chords.get("status") != "complete":
        raise ValueError("Chords are not ready to edit")
    payload = chords.get("payload")
    if not isinstance(payload, dict):
        raise ValueError("Chords are not ready to edit")
    if not isinstance(segments, list) or not segments:
        raise ValueError("Need at least one chord segment")
    cleaned: list[dict[str, Any]] = []
    for i, raw in enumerate(segments):
        if not isinstance(raw, dict):
            raise ValueError(f"Segment {i} is not an object")
        try:
            start = float(raw["startSec"])
            end = float(raw["endSec"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"Segment {i} needs startSec and endSec") from exc
        if not (end > start):
            raise ValueError(f"Segment {i} ends before it starts")
        label = str(raw.get("label") or "").strip()
        if not label:
            raise ValueError(f"Segment {i} needs a label")
        quality = str(raw.get("quality") or "").strip()
        if quality not in CHORD_QUALITIES:
            raise ValueError(f"Segment {i} has an unknown quality")
        root = raw.get("root")
        if root is not None:
            root = str(root).strip() or None
        try:
            confidence = float(raw.get("confidence", 1.0))
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Segment {i} has a bad confidence") from exc
        cleaned.append(
            {
                "startSec": start,
                "endSec": end,
                "label": label,
                "root": root,
                "quality": quality,
                "confidence": max(0.0, min(1.0, confidence)),
            }
        )
    cleaned.sort(key=lambda seg: (seg["startSec"], seg["endSec"]))
    payload["segments"] = cleaned
