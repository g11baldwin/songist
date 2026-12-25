from __future__ import annotations

from songist_analyze.config import CPU_STEMS_WARNING, STEMS_MISSING_WARNING
from songist_analyze.jobs import new_document, write_document
from songist_analyze.modules import stems as stems_mod
from songist_analyze.modules.stems import describe_stems_runtime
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
    assert "source .venv/bin/activate" in STEMS_MISSING_WARNING
    assert "pip install torch torchaudio" in STEMS_MISSING_WARNING
    assert "refresh the browser" in STEMS_MISSING_WARNING
    assert "whl/cpu" not in STEMS_MISSING_WARNING
    assert "--index-url" not in STEMS_MISSING_WARNING
    assert STEMS_MISSING_WARNING.startswith("Demucs is not installed")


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


def test_stems_runtime_reprobes_when_missing(monkeypatch) -> None:
    previous = stems_mod._runtime
    try:
        stems_mod._runtime = describe_stems_runtime(
            demucs_ok=False,
            torch_ok=False,
            cuda=False,
            demucs_version=None,
        )
        monkeypatch.setattr(
            stems_mod,
            "_probe_imports",
            lambda: (True, True, False, "4.0.1", None, None),
        )
        runtime = stems_mod.stems_runtime()
        assert runtime["available"] is True
        assert runtime["cpuSlow"] is True
        assert runtime["demucsVersion"] == "4.0.1"

        def _must_not_reprobe() -> tuple[bool, bool, bool, str | None, str | None, str | None]:
            raise AssertionError("available runtime should stay cached")

        monkeypatch.setattr(stems_mod, "_probe_imports", _must_not_reprobe)
        again = stems_mod.stems_runtime()
        assert again["available"] is True
    finally:
        stems_mod._runtime = previous


def test_describe_missing_includes_import_errors() -> None:
    runtime = describe_stems_runtime(
        demucs_ok=False,
        torch_ok=False,
        cuda=False,
        demucs_version=None,
        demucs_error="ModuleNotFoundError: No module named 'demucs'",
        torch_error="OSError: dlopen libomp.dylib",
        python="/Users/gary/songist/services/analyze/.venv/bin/python",
        sys_path=["/Users/gary/songist/services/analyze/.venv/lib/python3.12/site-packages"],
    )
    assert runtime["available"] is False
    assert runtime["demucsError"] == "ModuleNotFoundError: No module named 'demucs'"
    assert runtime["torchError"] == "OSError: dlopen libomp.dylib"
    assert runtime["python"].endswith("python")
    assert "Import:" in (runtime["warning"] or "")
    assert "libomp.dylib" in (runtime["warning"] or "")
    assert STEMS_MISSING_WARNING in (runtime["warning"] or "")
    assert runtime["sysPath"][0].endswith("site-packages")


def test_probe_imports_records_exception(monkeypatch) -> None:
    import builtins

    real_import = builtins.__import__

    def fake_import(name, *args, **kwargs):
        if name == "demucs" or name.startswith("demucs."):
            raise ModuleNotFoundError("No module named 'demucs'")
        if name == "torch" or name.startswith("torch."):
            raise OSError("libomp.dylib missing")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", fake_import)
    demucs_ok, torch_ok, cuda, version, demucs_error, torch_error = stems_mod._probe_imports()
    assert demucs_ok is False
    assert torch_ok is False
    assert cuda is False
    assert version is None
    assert demucs_error is not None and "ModuleNotFoundError" in demucs_error
    assert torch_error is not None and "OSError" in torch_error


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


def test_fail_lyrics_unavailable_stamps_failed(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    doc = new_document("job_lyrics", "mix.wav")
    write_document("job_lyrics", doc)
    out = fail_lyrics_unavailable("job_lyrics", "openai-whisper is not installed")
    assert out["analyses"]["lyrics"]["status"] == "failed"
    assert "whisper" in (out["analyses"]["lyrics"]["error"] or "").lower()
