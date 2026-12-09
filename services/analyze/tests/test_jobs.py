from __future__ import annotations

import json

from songist_analyze import library as jobs


def test_list_jobs_empty_dir(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs, "DATA_DIR", tmp_path / "missing")
    assert jobs.list_jobs() == []


def test_list_jobs_reads_analysis_json(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    older = root / "job_old"
    newer = root / "job_new"
    older.mkdir(parents=True)
    newer.mkdir()
    (older / "analysis.json").write_text(
        json.dumps(
            {
                "id": "job_old",
                "createdAt": "2026-12-01T00:00:00Z",
                "status": "complete",
                "audio": {"filename": "old.wav", "durationSec": 8.0},
            }
        ),
        encoding="utf-8",
    )
    (newer / "analysis.json").write_text(
        json.dumps(
            {
                "id": "job_new",
                "createdAt": "2026-12-09T12:00:00Z",
                "status": "complete",
                "audio": {"filename": "mix.wav", "durationSec": 12.5},
            }
        ),
        encoding="utf-8",
    )
    (root / "noise.txt").write_text("ignore", encoding="utf-8")
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    rows = jobs.list_jobs()
    assert [row["id"] for row in rows] == ["job_new", "job_old"]
    assert rows[0]["filename"] == "mix.wav"
    assert rows[0]["durationSec"] == 12.5


def test_list_jobs_skips_corrupt_json(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    bad = root / "job_bad"
    good = root / "job_ok"
    bad.mkdir(parents=True)
    good.mkdir()
    (bad / "analysis.json").write_text("{not-json", encoding="utf-8")
    (good / "analysis.json").write_text(
        json.dumps({"id": "job_ok", "createdAt": "2026-12-09T00:00:00Z", "status": "failed", "audio": {}}),
        encoding="utf-8",
    )
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    rows = jobs.list_jobs()
    assert [row["id"] for row in rows] == ["job_ok"]
    assert rows[0]["filename"] == "job_ok"
