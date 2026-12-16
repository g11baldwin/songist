from __future__ import annotations

import pytest

from songist_analyze.chord_edit import replace_chord_segments


def _chord_doc(segments):
    return {
        "id": "job_ch",
        "status": "complete",
        "analyses": {
            "chords": {
                "status": "complete",
                "payload": {
                    "disclaimer": "Estimated",
                    "beatSynchronous": True,
                    "segments": segments,
                },
            }
        },
    }


def test_replace_chord_segments_writes_g7():
    doc = _chord_doc(
        [{"startSec": 0, "endSec": 2, "label": "G", "root": "G", "quality": "maj", "confidence": 0.4}]
    )
    replace_chord_segments(
        doc,
        [{"startSec": 0, "endSec": 2, "label": "G7", "root": "G", "quality": "7", "confidence": 1}],
    )
    seg = doc["analyses"]["chords"]["payload"]["segments"][0]
    assert seg["label"] == "G7"
    assert seg["quality"] == "7"
    assert seg["confidence"] == 1


def test_replace_chord_segments_rejects_pending():
    doc = {"analyses": {"chords": {"status": "pending", "payload": None}}}
    with pytest.raises(ValueError, match="not ready"):
        replace_chord_segments(doc, [{"startSec": 0, "endSec": 1, "label": "G", "quality": "maj"}])


def test_replace_chord_segments_rejects_bad_quality():
    doc = _chord_doc(
        [{"startSec": 0, "endSec": 2, "label": "G", "root": "G", "quality": "maj", "confidence": 0.4}]
    )
    with pytest.raises(ValueError, match="unknown quality"):
        replace_chord_segments(
            doc,
            [{"startSec": 0, "endSec": 2, "label": "Gadd9", "root": "G", "quality": "add9"}],
        )
