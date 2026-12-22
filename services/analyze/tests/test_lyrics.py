from __future__ import annotations

from songist_analyze import library as library_mod
from songist_analyze.jobs import new_document, read_document, write_document
from songist_analyze.modules.lyrics import DISCLAIMER, lines_from_segments, transcribe_vocal_wav
from songist_analyze.pipeline import save_lyric_edits
from songist_analyze import jobs as jobs_mod


def _complete_lyrics_payload() -> dict:
    return {
        "status": "complete",
        "confidence": 0.7,
        "engine": {"name": "base", "version": "0.2.0"},
        "payload": {
            "text": "Hello darkness my old friend",
            "language": "en",
            "source": "vocals",
            "disclaimer": DISCLAIMER,
            "lines": [
                {"startSec": 0.4, "endSec": 2.1, "text": "Hello darkness"},
                {"startSec": 2.1, "endSec": 4.8, "text": "my old friend"},
            ],
        },
        "error": None,
    }


def test_lines_from_segments_keeps_word_times() -> None:
    lines = lines_from_segments(
        [
            {
                "start": 0.4,
                "end": 2.1,
                "text": "Hello darkness",
                "words": [
                    {"word": " Hello", "start": 0.42, "end": 0.8},
                    {"word": "darkness", "start": 0.9, "end": 1.6},
                ],
            }
        ]
    )
    assert lines[0]["words"][0]["text"] == "Hello"
    assert lines[0]["words"][0]["startSec"] == 0.42
    assert lines[0]["words"][1]["startSec"] == 0.9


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


def test_save_lyric_edits_writes_this_job_and_same_mix(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    monkeypatch.setattr(library_mod, "DATA_DIR", tmp_path)
    first = new_document("job_a", "Lost_5-short.wav")
    first["audio"]["checksumSha256"] = "abc123"
    first["audio"]["durationSec"] = 11.0
    first["analyses"]["lyrics"] = _complete_lyrics_payload()
    write_document("job_a", first)
    second = new_document("job_b", "Lost_5-short.wav")
    second["audio"]["checksumSha256"] = "abc123"
    second["audio"]["durationSec"] = 11.0
    second["analyses"]["lyrics"] = _complete_lyrics_payload()
    write_document("job_b", second)
    other = new_document("job_c", "other.wav")
    other["audio"]["checksumSha256"] = "zzz"
    other["analyses"]["lyrics"] = _complete_lyrics_payload()
    write_document("job_c", other)

    out = save_lyric_edits(
        "job_a",
        [
            {"startSec": 0.4, "endSec": 2.1, "text": "Hello darkness"},
            {"startSec": 2.1, "endSec": 4.8, "text": "my old pal"},
        ],
    )
    assert out["analyses"]["lyrics"]["payload"]["edited"] is True
    assert out["analyses"]["lyrics"]["payload"]["lines"][1]["text"] == "my old pal"
    assert out["analyses"]["lyrics"]["payload"]["text"] == "Hello darkness my old pal"
    copy = read_document("job_b")
    assert copy["analyses"]["lyrics"]["payload"]["lines"][1]["text"] == "my old pal"
    untouched = read_document("job_c")
    assert untouched["analyses"]["lyrics"]["payload"]["lines"][1]["text"] == "my old friend"


def test_save_lyric_edits_requires_captured_lyrics(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(jobs_mod, "DATA_DIR", tmp_path)
    write_document("job_pending", new_document("job_pending", "mix.wav"))
    try:
        save_lyric_edits("job_pending", [{"startSec": 0, "endSec": 1, "text": "hi"}])
    except ValueError as exc:
        assert "not captured" in str(exc)
    else:
        raise AssertionError("expected ValueError")
