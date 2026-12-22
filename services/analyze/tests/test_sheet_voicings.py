from __future__ import annotations

import pytest

from songist_analyze.sheet_voicings import apply_sheet_voicings, normalize_sheet_voicings


def test_normalize_keeps_caged_picks() -> None:
    got = normalize_sheet_voicings({"G|maj": "A", "A|min": "C", "nope": "E"})
    assert got == {"G|maj": "A", "A|min": "C"}


def test_normalize_rejects_bad_shape() -> None:
    with pytest.raises(ValueError, match="CAGED"):
        normalize_sheet_voicings({"G|maj": "Z"})


def test_apply_sheet_voicings() -> None:
    doc: dict = {"id": "job_a"}
    apply_sheet_voicings(doc, {"C|maj": "G"})
    assert doc["sheetVoicings"]["C|maj"] == "G"
