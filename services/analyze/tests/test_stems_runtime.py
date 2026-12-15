from __future__ import annotations

from songist_analyze.config import CPU_STEMS_WARNING, STEMS_MISSING_WARNING
from songist_analyze.jobs import new_document, write_document
from songist_analyze.modules.stems import allow_stem_restart, describe_stems_runtime
from songist_analyze.pipeline import fail_lyrics_unavailable, fail_stems_unavailable
from songist_analyze import jobs as jobs_mod


def test_describe_missing_demucs_is_not_cpu_slow() -> None:
    runtime = describe_stems_runtime(
        demucs_ok=False,
        torch_ok=False,
        cuda=False,
        demucs_version=None,
    )
    assert runtime["available"] is False
    assert runtime["cpuSlow"] is False
    assert runtime["device"] == "cpu"
    assert runtime["warning"] == STEMS_MISSING_WARNING
    assert runtime["warning6"] == STEMS_MISSING_WARNING
    assert CPU_STEMS_WARNING not in (runtime["warning"] or "")


def test_describe_cpu_torch_is_slow_not_missing() -> None:
    runtime = describe_stems_runtime(
        demucs_ok=True,
        torch_ok=True,
        cuda=False,
        demucs_version="4.0.1",
    )
    assert runtime["available"] is True
    assert runtime["cpuSlow"] is True
    assert runtime["warning"] == CPU_STEMS_WARNING
    assert runtime["demucsVersion"] == "4.0.1"


def test_describe_cuda_has_no_warning() -> None:
    runtime = describe_stems_runtime(
        demucs_ok=True,
        torch_ok=True,
        cuda=True,
        demucs_version="4.0.1",
    )
    assert runtime["available"] is True
    assert runtime["cpuSlow"] is False
    assert runtime["device"] == "cuda"
    assert runtime["warning"] is None
    assert runtime["warning6"] is None


def test_fail_stems_unavailable_stamps_failed(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    doc = new_document("job_stems", "mix.wav")
    write_document("job_stems", doc)
    out = fail_stems_unavailable("job_stems", STEMS_MISSING_WARNING, "htdemucs_6s")
    assert out["analyses"]["stems"]["status"] == "failed"
    assert out["analyses"]["stems"]["error"] == STEMS_MISSING_WARNING
    assert out["analyses"]["stems"]["requestedModel"] == "htdemucs_6s"
    assert out["analyses"]["instrumentation"]["status"] == "failed"
    assert out["analyses"]["vocals"]["status"] == "failed"


def test_allow_stem_restart_complete_jobs() -> None:
    assert allow_stem_restart("complete") is True
    assert allow_stem_restart("pending") is True
    assert allow_stem_restart("failed") is True
    assert allow_stem_restart("skipped") is True
    assert allow_stem_restart(None) is True
    assert allow_stem_restart("running") is False


def test_start_stems_reruns_when_already_complete(tmp_path, monkeypatch) -> None:
    from songist_analyze import main as main_mod
    from songist_analyze.modules import stems as stems_mod

    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    submitted: list[str] = []
    monkeypatch.setattr(main_mod, "submit_stems", lambda job_id: submitted.append(job_id))
    monkeypatch.setattr(
        main_mod,
        "stems_runtime",
        lambda: {"available": True, "warning": None, "cpuSlow": True, "device": "cpu", "model": "htdemucs"},
    )
    doc = new_document("job_old", "Lost_5-short.wav")
    doc["status"] = "complete"
    bundle = stems_mod.pending_stems_modules()
    bundle["stems"]["status"] = "complete"
    bundle["stems"]["payload"] = {
        "model": "htdemucs_6s",
        "names": ["vocals", "drums", "bass", "guitar", "piano", "other"],
        "files": {},
        "disclaimer": "Six-stem",
    }
    doc["analyses"].update(bundle)
    write_document("job_old", doc)

    out = main_mod.start_stems("job_old", model="htdemucs", body=None)
    assert out["analyses"]["stems"]["status"] == "running"
    assert out["analyses"]["stems"]["requestedModel"] == "htdemucs"
    assert submitted == ["job_old"]

    blocked = main_mod.start_stems("job_old", model="htdemucs", body=None)
    assert blocked["analyses"]["stems"]["status"] == "running"
    assert submitted == ["job_old"]


def test_fail_lyrics_unavailable_stamps_failed(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    doc = new_document("job_lyrics", "mix.wav")
    write_document("job_lyrics", doc)
    out = fail_lyrics_unavailable("job_lyrics", "openai-whisper is not installed")
    assert out["analyses"]["lyrics"]["status"] == "failed"
    assert "whisper" in (out["analyses"]["lyrics"]["error"] or "").lower()
