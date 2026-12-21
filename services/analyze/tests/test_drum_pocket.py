import numpy as np

from songist_analyze.modules import drum_pocket


def _clicks(sr: int, times: list[float], duration: float = 4.0) -> np.ndarray:
    y = np.zeros(int(sr * duration), dtype=np.float32)
    click = (0.95 * np.exp(-np.linspace(0, 12, int(0.008 * sr)))).astype(np.float32)
    for t in times:
        n = int(t * sr)
        y[n : n + click.size] += click
    return y


def test_onsets_report_offset_from_grid() -> None:
    sr = 22050
    beats = [0.0, 0.5, 1.0, 1.5, 2.0]
    # Hits 20 ms late of 0.5 and 1.0
    y = _clicks(sr, [0.52, 1.02])
    result = drum_pocket.analyze(y, sr, beats)
    assert result["status"] == "complete"
    offsets = [hit["offsetMs"] for hit in result["payload"]["onsets"]]
    assert any(off > 5 for off in offsets)
    assert result["payload"]["meanAbsOffsetMs"] > 0
    assert result["payload"]["source"] == "drums"
    assert result["payload"]["maxNudgeSec"] == 0.25
    assert "meter" in result["payload"]["disclaimer"].lower()
    assert "pitch" in result["payload"]["disclaimer"].lower()
    assert "smear" in result["payload"]["disclaimer"].lower()


def test_mix_source_disclaimer() -> None:
    sr = 22050
    y = _clicks(sr, [0.5])
    result = drum_pocket.analyze(y, sr, [0.0, 0.5, 1.0], source="mix")
    assert result["payload"]["source"] == "mix"
    assert "full mix" in result["payload"]["disclaimer"].lower()
    assert "demucs" in result["payload"]["disclaimer"].lower()
    assert "250" in result["payload"]["disclaimer"]


def test_timing_audio_prefers_drums(tmp_path) -> None:
    (tmp_path / "stems").mkdir()
    (tmp_path / "stems" / "drums.wav").write_bytes(b"x")
    (tmp_path / "analysis.wav").write_bytes(b"y")
    path, source = drum_pocket.timing_audio(tmp_path)
    assert source == "drums"
    assert path == tmp_path / "stems" / "drums.wav"


def test_timing_audio_falls_back_to_mix(tmp_path) -> None:
    (tmp_path / "analysis.wav").write_bytes(b"y")
    path, source = drum_pocket.timing_audio(tmp_path)
    assert source == "mix"
    assert path == tmp_path / "analysis.wav"


def test_timing_audio_falls_back_to_original_wav(tmp_path) -> None:
    (tmp_path / "original.wav").write_bytes(b"z")
    path, source = drum_pocket.timing_audio(tmp_path)
    assert source == "mix"
    assert path == tmp_path / "original.wav"


def test_empty_beats_keep_onset_times() -> None:
    sr = 22050
    y = _clicks(sr, [0.4])
    result = drum_pocket.analyze(y, sr, [])
    assert result["status"] == "complete"
    assert result["payload"]["beatCount"] == 0
    assert result["payload"]["onsets"]
    hit = result["payload"]["onsets"][0]
    assert hit["timeSec"] == hit["nearestBeatSec"]
