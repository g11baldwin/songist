from __future__ import annotations

from songist_analyze.modules.lyrics import lines_from_segments, transcribe_vocal_wav


def test_lines_from_segments_drops_empty_and_orders() -> None:
    lines = lines_from_segments(
        [
            {"start": 1.2, "end": 3.4, "text": "  Hello  "},
            {"start": 3.4, "end": 3.1, "text": "   "},
            {"start": 4.0, "end": 6.5, "text": "darkness my old friend"},
        ]
    )
    assert lines == [
        {"startSec": 1.2, "endSec": 3.4, "text": "Hello"},
        {"startSec": 4.0, "endSec": 6.5, "text": "darkness my old friend"},
    ]


def test_transcribe_uses_injected_whisper_result(tmp_path) -> None:
    wav = tmp_path / "vocals.wav"
    wav.write_bytes(b"fake")

    def fake_transcribe(_path: str) -> dict:
        return {
            "text": "Hello darkness my old friend",
            "language": "en",
            "segments": [
                {"start": 0.4, "end": 2.1, "text": "Hello darkness", "avg_logprob": -0.3},
                {"start": 2.1, "end": 4.8, "text": "my old friend", "avg_logprob": -0.4},
            ],
        }

    result = transcribe_vocal_wav(wav, "cpu", transcribe_fn=fake_transcribe)
    assert result["status"] == "complete"
    assert result["payload"]["text"] == "Hello darkness my old friend"
    assert result["payload"]["language"] == "en"
    assert result["payload"]["source"] == "vocals"
    assert len(result["payload"]["lines"]) == 2
    assert result["payload"]["lines"][0]["text"] == "Hello darkness"
    assert result["confidence"] > 0.4


def test_transcribe_empty_segments_still_complete(tmp_path) -> None:
    wav = tmp_path / "vocals.wav"
    wav.write_bytes(b"fake")

    def fake_transcribe(_path: str) -> dict:
        return {"text": "  ", "language": "en", "segments": [{"start": 0, "end": 1, "text": " "}]}

    result = transcribe_vocal_wav(wav, "cpu", transcribe_fn=fake_transcribe)
    assert result["payload"]["text"] == ""
    assert result["payload"]["lines"] == []
