from __future__ import annotations

import json

from songist_analyze import compare_library as clib


def _snap(filename: str = "radio.wav", bpm: float = 118) -> dict:
    return {
        "jobId": "job_ignore",
        "filename": filename,
        "durationSec": 180,
        "bpm": bpm,
        "key": "A",
        "scale": "minor",
        "lufs": -8.2,
        "crestDb": 12,
        "truePeakDbtp": -1,
        "width": 0.11,
        "lrBalance": 0,
        "phase": 0.9,
        "bandDb": [],
        "chordLabels": ["Am", "G", "F"],
        "stemsPresent": [],
        "lyricLines": None,
        "vocalPresent": True,
    }


def test_empty_when_missing(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(clib, "DATA_DIR", tmp_path / "jobs")
    data = clib.read_library()
    assert data["refs"] == []
    assert data["onFor"] == {}


def test_pin_rename_on_for_survives_reload(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(clib, "DATA_DIR", tmp_path / "jobs")
    row = clib.pin_ref(_snap(), name="Sweet Charity", source_job_id="job_abc123")
    assert row["id"].startswith("cref_")
    assert row["name"] == "Sweet Charity"
    assert row["snapshot"]["jobId"] == row["id"]
    assert row["snapshot"]["name"] == "Sweet Charity"
    assert row["snapshot"]["bpm"] == 118
    assert "audioPath" not in row
    assert "bytes" not in row["snapshot"]

    renamed = clib.rename_ref(row["id"], "Radio cut")
    assert renamed is not None
    assert renamed["name"] == "Radio cut"
    assert renamed["snapshot"]["name"] == "Radio cut"

    clib.set_on_for("job_you12ab", [row["id"], row["id"], "cref_deadbeefdead"])
    again = clib.read_library()
    assert [item["name"] for item in again["refs"]] == ["Radio cut"]
    assert again["onFor"]["job_you12ab"] == [row["id"]]
    stored = json.loads((tmp_path / "compare-library.json").read_text(encoding="utf-8"))
    assert stored["refs"][0]["snapshot"]["lufs"] == -8.2
    assert "wav" in stored["refs"][0]["snapshot"]["filename"]


def test_repin_same_source_updates_snapshot_keeps_id(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(clib, "DATA_DIR", tmp_path / "jobs")
    first = clib.pin_ref(_snap(bpm=100), name="Keep me", source_job_id="job_same12")
    second = clib.pin_ref(_snap(bpm=128), source_job_id="job_same12")
    assert first["id"] == second["id"]
    assert second["name"] == "Keep me"
    assert second["snapshot"]["bpm"] == 128
    assert len(clib.read_library()["refs"]) == 1


def test_cannot_compare_mix_to_itself(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(clib, "DATA_DIR", tmp_path / "jobs")
    row = clib.pin_ref(_snap(), source_job_id="job_self12")
    data = clib.set_on_for("job_self12", [row["id"]])
    assert "job_self12" not in data["onFor"]


def test_delete_ref_drops_on_for(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(clib, "DATA_DIR", tmp_path / "jobs")
    a = clib.pin_ref(_snap("a.wav"), source_job_id="job_aaaaaa")
    b = clib.pin_ref(_snap("b.wav"), source_job_id="job_bbbbbb")
    clib.set_on_for("job_cccccc", [a["id"], b["id"]])
    assert clib.delete_ref(a["id"]) is True
    data = clib.read_library()
    assert [row["id"] for row in data["refs"]] == [b["id"]]
    assert data["onFor"]["job_cccccc"] == [b["id"]]
    assert clib.delete_ref(a["id"]) is False
    assert clib.delete_ref("../refs") is False


def test_rejects_bad_source_and_job(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(clib, "DATA_DIR", tmp_path / "jobs")
    try:
        clib.pin_ref(_snap(), source_job_id="../jobs")
        raise AssertionError("should reject")
    except ValueError:
        pass
    try:
        clib.set_on_for("..", [])
        raise AssertionError("should reject")
    except ValueError:
        pass


def test_corrupt_file_starts_empty(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(clib, "DATA_DIR", tmp_path / "jobs")
    path = tmp_path / "compare-library.json"
    path.write_text("{not-json", encoding="utf-8")
    assert clib.read_library()["refs"] == []


def test_name_strips_paths_and_controls(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(clib, "DATA_DIR", tmp_path / "jobs")
    row = clib.pin_ref(_snap(), name="  ../hit\x00 song  ")
    assert "/" not in row["name"]
    assert "\x00" not in row["name"]
    assert "hit" in row["name"]
