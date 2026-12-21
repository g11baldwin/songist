from songist_analyze import jobs


def test_mix_playback_prefers_original(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs, "DATA_DIR", tmp_path)
    folder = tmp_path / "job_x"
    folder.mkdir()
    (folder / "original.mp3").write_bytes(b"abc")
    (folder / "analysis.wav").write_bytes(b"xyz")
    path = jobs.mix_playback_path("job_x")
    assert path is not None
    assert path.name == "original.mp3"


def test_mix_playback_falls_back_to_analysis_wav(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs, "DATA_DIR", tmp_path)
    folder = tmp_path / "job_x"
    folder.mkdir()
    (folder / "analysis.wav").write_bytes(b"xyz")
    path = jobs.mix_playback_path("job_x")
    assert path is not None
    assert path.name == "analysis.wav"


def test_mix_playback_missing_is_none(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs, "DATA_DIR", tmp_path)
    (tmp_path / "job_x").mkdir()
    assert jobs.mix_playback_path("job_x") is None
