from __future__ import annotations

import json

from songist_analyze import library as jobs


def _write_job(root, job_id: str, created: str, filename: str, duration) -> None:
    path = root / job_id
    path.mkdir(parents=True, exist_ok=True)
    (path / "analysis.json").write_text(
        json.dumps(
            {
                "id": job_id,
                "createdAt": created,
                "status": "complete",
                "audio": {"filename": filename, "durationSec": duration},
            }
        ),
        encoding="utf-8",
    )


def test_list_jobs_purges_demo_fixtures(tmp_path, monkeypatch) -> None:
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


def test_migrate_checkout_jobs_copies_into_stable_dir(tmp_path, monkeypatch) -> None:
    checkout = tmp_path / "checkout" / "jobs"
    stable = tmp_path / "Songist-Data" / "jobs"
    _write_job(checkout, "job_lost", "2026-12-16T12:00:00Z", "Lost_5-short.wav", 83.3)
    (checkout.parent / "compare-library.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(jobs, "CHECKOUT_JOBS_DIR", checkout)
    monkeypatch.setattr(jobs, "DATA_DIR", stable)
    copied = jobs.migrate_checkout_jobs()
    assert copied == ["job_lost"]
    assert (stable / "job_lost" / "analysis.json").is_file()
    assert (stable.parent / "compare-library.json").is_file()
    again = jobs.migrate_checkout_jobs()
    assert again == []


def test_migrate_checkout_jobs_skips_when_same_dir(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_lost", "2026-12-16T12:00:00Z", "Lost_5-short.wav", 83.3)
    monkeypatch.setattr(jobs, "CHECKOUT_JOBS_DIR", root)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    assert jobs.migrate_checkout_jobs() == []


def test_purge_demo_jobs_keeps_lost5(tmp_path, monkeypatch) -> None:
    root = tmp_path / "jobs"
    _write_job(root, "job_other", "2026-12-15T12:00:00Z", "other.wav", 40)
    _write_job(root, "job_real", "2026-12-15T07:00:00Z", "Lost_5-short.wav", 83.3)
    monkeypatch.setattr(jobs, "DATA_DIR", root)
    deleted = jobs.purge_demo_jobs()
    assert set(deleted) == {"job_other"}
    assert not (root / "job_other").exists()
    assert (root / "job_real").is_dir()
    assert [row["filename"] for row in jobs.list_jobs()] == ["Lost_5-short.wav"]
