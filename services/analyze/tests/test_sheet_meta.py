from __future__ import annotations

import pytest

from songist_analyze.sheet_meta import apply_sheet_meta, normalize_sheet_meta


def test_normalize_defaults() -> None:
    assert normalize_sheet_meta(None) == {
        "authors": "",
        "dateCreated": "",
        "copyrighted": False,
        "pro": "none",
        "proName": "",
    }


def test_normalize_ascap_and_copyright() -> None:
    got = normalize_sheet_meta(
        {
            "authors": "  Ada, Bob ",
            "dateCreated": "2026-12-22",
            "copyrighted": True,
            "pro": "ASCAP",
            "proName": "ignored",
        }
    )
    assert got["authors"] == "Ada, Bob"
    assert got["copyrighted"] is True
    assert got["pro"] == "ASCAP"
    assert got["proName"] == ""


def test_normalize_other_pro_keeps_name() -> None:
    got = normalize_sheet_meta({"pro": "other", "proName": "  GEMA "})
    assert got["pro"] == "other"
    assert got["proName"] == "GEMA"


def test_normalize_rejects_bad_date() -> None:
    with pytest.raises(ValueError, match="YYYY-MM-DD"):
        normalize_sheet_meta({"dateCreated": "12/22/2026"})


def test_normalize_rejects_unknown_pro() -> None:
    with pytest.raises(ValueError, match="unknown PRO"):
        normalize_sheet_meta({"pro": "ascap"})


def test_apply_sheet_meta_writes_job() -> None:
    doc: dict = {"id": "job_a"}
    apply_sheet_meta(doc, {"authors": "Ada", "pro": "BMI", "copyrighted": True, "dateCreated": "2026-01-01"})
    assert doc["sheetMeta"]["authors"] == "Ada"
    assert doc["sheetMeta"]["pro"] == "BMI"
