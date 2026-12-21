from __future__ import annotations

import json

from songist_analyze import library as jobs
from songist_analyze.jobs import delete_job, delete_matching_jobs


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


def _write_job(root, job_id: str, created: str, filename: str, duration, checksum: str | None = None) -> None:
    path = root / job_id
    path.mkdir(parents=True, exist_ok=True)
    audio = {"filename": filename, "durationSec": duration}
    if checksum:
        audio["checksumSha256"] = checksum
    (path / "analysis.json").write_text(
        json.dumps(
            {
                "id": job_id,
                "createdAt": created,
                "status": "complete",
                "audio": audio,
            }
        ),
        encoding="utf-8",
    )


def test_list_jobs_keeps_newest_same_mix(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_old", "2026-12-01T00:00:00Z", "Lost_5-short.wav", 83.3)
    _write_job(root, "job_new", "2026-12-09T12:00:00Z", "Lost_5-short.wav", 83.35)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    rows = jobs.list_jobs()
    assert [row["id"] for row in rows] == ["job_new"]


def test_list_jobs_dedupes_same_id(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_a", "2026-12-09T00:00:00Z", "mix.wav", 10)
    duplicate = root / "job_a_copy"
    duplicate.mkdir()
    (duplicate / "analysis.json").write_text(
        json.dumps(
            {
                "id": "job_a",
                "createdAt": "2026-12-08T00:00:00Z",
                "status": "complete",
                "audio": {"filename": "other.wav", "durationSec": 4},
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    rows = jobs.list_jobs()
    assert [row["id"] for row in rows] == ["job_a"]


def test_list_jobs_keeps_different_mixes(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_a", "2026-12-09T12:00:00Z", "a.wav", 10)
    _write_job(root, "job_b", "2026-12-09T11:00:00Z", "b.wav", 10)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    assert [row["id"] for row in jobs.list_jobs()] == ["job_a", "job_b"]


def test_delete_job_removes_folder_and_list_row(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_keep", "2026-12-09T12:00:00Z", "keep.wav", 10)
    _write_job(root, "job_gone", "2026-12-09T11:00:00Z", "gone.wav", 10)
    (root / "job_gone" / "extra.txt").write_text("stem", encoding="utf-8")
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr("songist_analyze.jobs.DATA_DIR", root)
    assert delete_job("job_gone") is True
    assert not (root / "job_gone").exists()
    assert [row["id"] for row in jobs.list_jobs()] == ["job_keep"]
    assert delete_job("job_gone") is False
    assert delete_job("../jobs") is False
    assert delete_job("") is False


def test_delete_matching_jobs_removes_every_copy_of_the_mix(tmp_path, monkeypatch) -> None:
    """A visible row delete must drop every stored copy, not reveal an older one."""
    root = tmp_path / "jobs"
    _write_job(root, "job_keep", "2026-12-09T13:00:00Z", "keep.wav", 10)
    _write_job(root, "job_old", "2026-12-01T00:00:00Z", "Lost_5-short.wav", 83.3)
    _write_job(root, "job_new", "2026-12-09T12:00:00Z", "Lost_5-short.wav", 83.35)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr("songist_analyze.jobs.DATA_DIR", root)
    assert [row["id"] for row in jobs.list_jobs()] == ["job_keep", "job_new"]
    deleted = delete_matching_jobs("job_new")
    assert set(deleted) == {"job_new", "job_old"}
    assert not (root / "job_new").exists()
    assert not (root / "job_old").exists()
    assert [row["id"] for row in jobs.list_jobs()] == ["job_keep"]
    assert delete_matching_jobs("job_new") == []
    assert delete_matching_jobs("../jobs") == []
    assert delete_matching_jobs("") == []


def test_delete_matching_jobs_by_checksum(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_old", "2026-12-01T00:00:00Z", "take1.wav", 40, checksum="abc")
    _write_job(root, "job_new", "2026-12-09T12:00:00Z", "take2.wav", 41, checksum="ABC")
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr("songist_analyze.jobs.DATA_DIR", root)
    assert [row["id"] for row in jobs.list_jobs()] == ["job_new"]
    deleted = delete_matching_jobs("job_new")
    assert set(deleted) == {"job_new", "job_old"}
    assert jobs.list_jobs() == []


def test_delete_matching_jobs_removes_folder_without_analysis_json(tmp_path, monkeypatch) -> None:
    """Past Remove still rmtree a job folder if analysis.json is missing."""
    root = tmp_path / "jobs"
    folder = root / "job_orphan"
    folder.mkdir(parents=True)
    (folder / "stems").mkdir()
    (folder / "stems" / "drums.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr("songist_analyze.jobs.DATA_DIR", root)
    deleted = delete_matching_jobs("job_orphan")
    assert deleted == ["job_orphan"]
    assert not folder.exists()


def test_delete_matching_jobs_same_id_in_other_folder(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_a", "2026-12-09T00:00:00Z", "mix.wav", 10)
    duplicate = root / "job_a_copy"
    duplicate.mkdir()
    (duplicate / "analysis.json").write_text(
        json.dumps(
            {
                "id": "job_a",
                "createdAt": "2026-12-08T00:00:00Z",
                "status": "complete",
                "audio": {"filename": "other.wav", "durationSec": 4},
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr("songist_analyze.jobs.DATA_DIR", root)
    deleted = delete_matching_jobs("job_a")
    assert set(deleted) == {"job_a", "job_a_copy"}
    assert jobs.list_jobs() == []


def test_list_jobs_skips_demo_fixtures(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_other", "2026-12-15T12:00:00Z", "other.wav", 40)
    _write_job(root, "job_verse", "2026-12-15T11:00:00Z", "verse-take.wav", 22)
    _write_job(root, "job_chorus", "2026-12-15T10:00:00Z", "chorus-ref.wav", 18)
    _write_job(root, "job_demo", "2026-12-15T09:00:00Z", "demo-mix.wav", 95)
    _write_job(root, "job_cut", "2026-12-15T08:00:00Z", "older-cut.wav", 30)
    _write_job(root, "job_real", "2026-12-15T07:00:00Z", "Lost_5-short.wav", 83.3)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr(jobs, "is_cloud_agent", lambda: False)
    payload = jobs.jobs_payload()
    assert [row["id"] for row in payload["jobs"]] == ["job_real"]
    assert [row["filename"] for row in jobs.list_jobs()] == ["Lost_5-short.wav"]
    assert (root / "job_real").is_dir()
    assert not (root / "job_other").exists()
    assert not (root / "job_verse").exists()
    assert not (root / "job_chorus").exists()
    assert not (root / "job_demo").exists()
    assert not (root / "job_cut").exists()


def test_purge_demo_jobs_keeps_real_mix(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_other", "2026-12-15T12:00:00Z", "other.wav", 40)
    _write_job(root, "job_real", "2026-12-15T07:00:00Z", "Lost_5-short.wav", 83.3)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    deleted = jobs.purge_demo_jobs()
    assert set(deleted) == {"job_other"}
    assert not (root / "job_other").exists()
    assert (root / "job_real").is_dir()
    assert [row["filename"] for row in jobs.list_jobs()] == ["Lost_5-short.wav"]


def test_list_jobs_dedupes_by_checksum(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_old", "2026-12-01T00:00:00Z", "take1.wav", 40, checksum="abc")
    _write_job(root, "job_new", "2026-12-09T12:00:00Z", "take2.wav", 41, checksum="ABC")
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    assert [row["id"] for row in jobs.list_jobs()] == ["job_new"]


def test_jobs_payload_empty_on_cloud_vm(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_cloud", "2026-12-15T00:00:00Z", "c-major-120bpm.wav", 8)
    _write_job(root, "job_other", "2026-12-14T00:00:00Z", "agent-mix.wav", 12)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr(jobs, "is_cloud_agent", lambda: True)
    payload = jobs.jobs_payload()
    assert payload["thisComputer"] is False
    assert payload["dataPath"] is None
    assert payload["jobs"] == []


def test_jobs_payload_lists_this_computer(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_new", "2026-12-09T12:00:00Z", "Lost_5-short.wav", 83.35)
    _write_job(root, "job_old", "2026-12-01T00:00:00Z", "Lost_5-short.wav", 83.3)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr(jobs, "is_cloud_agent", lambda: False)
    payload = jobs.jobs_payload()
    assert payload["thisComputer"] is True
    assert payload["dataPath"] == str(root)
    assert [row["id"] for row in payload["jobs"]] == ["job_new"]


def test_delete_matching_jobs_removes_folder_without_analysis_json(tmp_path, monkeypatch) -> None:
    """Past Remove still rmtree a mix folder if analysis.json is missing."""
    root = tmp_path / "jobs"
    folder = root / "job_orphan"
    folder.mkdir(parents=True)
    (folder / "original.wav").write_bytes(b"RIFF")
    (folder / "stems").mkdir()
    (folder / "stems" / "drums.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    monkeypatch.setattr("songist_analyze.jobs.DATA_DIR", root)
    deleted = delete_matching_jobs("job_orphan")
    assert deleted == ["job_orphan"]
    assert not folder.exists()
