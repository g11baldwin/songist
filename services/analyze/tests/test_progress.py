from __future__ import annotations

from songist_analyze import jobs as jobs_mod
from songist_analyze.jobs import new_document, set_module_progress, write_document
from songist_analyze.pipeline import _start_module


def test_new_document_includes_decode(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    doc = new_document("job_progress", "mix.wav")
    assert doc["analyses"]["decode"]["status"] == "pending"
    names = [module["name"] for module in doc["engine"]["modules"]]
    assert names[0] == "decode"
    assert "frequencyTimeline" in names
    assert "stems" in names
    assert "lyrics" in names


def test_start_module_stamps_running_progress(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    doc = new_document("job_progress", "mix.wav")
    write_document("job_progress", doc)
    _start_module(doc, "decode", "Decoding mix to PCM…")
    assert doc["analyses"]["decode"]["status"] == "running"
    assert doc["analyses"]["decode"]["progress"] == "Decoding mix to PCM…"
    assert doc["analyses"]["decode"]["startedAt"]
    engine = next(module for module in doc["engine"]["modules"] if module["name"] == "decode")
    assert engine["status"] == "running"


def test_set_module_progress_only_writes_label(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    doc = new_document("job_progress", "mix.wav")
    _start_module(doc, "stems", "Starting 4-stem htdemucs…")
    set_module_progress(doc, "stems", "Separating 4 stems with htdemucs…")
    assert doc["analyses"]["stems"]["status"] == "running"
    assert doc["analyses"]["stems"]["progress"] == "Separating 4 stems with htdemucs…"
