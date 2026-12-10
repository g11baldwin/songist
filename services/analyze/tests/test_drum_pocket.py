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
    assert "meter" in result["payload"]["disclaimer"].lower()
    assert "pitch" in result["payload"]["disclaimer"].lower()
    assert "smear" in result["payload"]["disclaimer"].lower()


def test_empty_beats_keep_onset_times() -> None:
    sr = 22050
    y = _clicks(sr, [0.4])
    result = drum_pocket.analyze(y, sr, [])
    assert result["status"] == "complete"
    assert result["payload"]["beatCount"] == 0
    assert result["payload"]["onsets"]
    hit = result["payload"]["onsets"][0]
    assert hit["timeSec"] == hit["nearestBeatSec"]
