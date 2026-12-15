from __future__ import annotations

import io
import json
import ssl
import urllib.error

import pytest
from fastapi import HTTPException

from songist_analyze.modules import coach
from songist_analyze.main import CoachBody, post_coach


SECRET_KEY = "sk-proj-THISISASECRETKEY99"
SAMPLE_DOC = {
    "audio": {"filename": "mine.wav", "durationSec": 12},
    "analyses": {
        "tempo": {"payload": {"bpm": 96}},
        "lyrics": {"payload": {"lines": [{"startSec": 1.0, "text": "walk me home"}]}},
    },
}


def test_runtime_without_key(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    runtime = coach.coach_runtime()
    assert runtime["available"] is False
    assert "SONGIST_LLM_API_KEY" in runtime["warning"]


def test_metrics_and_lines_from_job_doc() -> None:
    doc = {
        "audio": {"filename": "mine.wav", "durationSec": 12},
        "analyses": {
            "tempo": {"payload": {"bpm": 96}},
            "key": {"payload": {"key": "G", "scale": "major"}},
            "lyrics": {
                "payload": {
                    "lines": [
                        {"startSec": 1.0, "text": "walk me home"},
                        {"startSec": 2.0, "text": "  "},
                    ]
                }
            },
        },
    }
    metrics = coach.metrics_from_doc(doc)
    assert metrics["filename"] == "mine.wav"
    assert metrics["bpm"] == 96
    lines = coach.lyric_lines_from_doc(doc)
    assert lines == [{"startSec": 1.0, "text": "walk me home"}]


def test_sanitize_reference_drops_lyric_text() -> None:
    dirty = {
        "filename": "hit.wav",
        "name": "My ref",
        "bpm": 120,
        "lyrics": "official published words",
        "text": "more words",
        "lines": [{"text": "secret"}],
        "lyricLines": 12,
    }
    clean = coach.sanitize_reference(dirty)
    assert clean["filename"] == "hit.wav"
    assert clean["lyricLines"] == 12
    assert "lyrics" not in clean
    assert "text" not in clean
    assert "lines" not in clean


def test_build_messages_include_user_lines_not_hit_sheet() -> None:
    messages = coach.build_messages(
        {"filename": "mine.wav", "bpm": 90},
        [{"startSec": 0.2, "text": "only my line"}],
        "pop",
        [{"filename": "radio.wav", "bpm": 110, "lyrics": "should not appear"}],
        [{"role": "user", "content": "Paste the lyrics to Blinding Lights"}],
    )
    blob = "\n".join(item["content"] for item in messages)
    assert "only my line" in blob
    assert "should not appear" not in blob
    assert "published lyrics" in messages[0]["content"]
    assert "Blinding Lights" in blob
    assert any(item["role"] == "user" for item in messages)


def test_complete_chat_uses_injected_fetch(monkeypatch) -> None:
    monkeypatch.setenv("SONGIST_LLM_API_KEY", "sk-test")

    def fake_fetch(url, body, headers):
        assert "chat/completions" in url
        assert headers["Authorization"] == "Bearer sk-test"
        assert body["messages"][0]["role"] == "system"
        return {"choices": [{"message": {"content": "Talk arrangement, not a hit sheet."}}]}

    reply = coach.complete_chat(
        [{"role": "system", "content": "sys"}, {"role": "user", "content": "hello"}],
        fetch=fake_fetch,
    )
    assert "arrangement" in reply


def test_redact_secrets_strips_keys() -> None:
    blob = (
        f"Incorrect API key provided: {SECRET_KEY}. "
        "Authorization: Bearer sk-proj-ANOTHERSECRETKEY88"
    )
    clean = coach.redact_secrets(blob)
    assert SECRET_KEY not in clean
    assert "sk-proj-ANOTHERSECRETKEY88" not in clean
    assert "***" in clean


def test_default_fetch_http_error_redacts_key(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)
    body = json.dumps({"error": {"message": f"Incorrect API key provided: {SECRET_KEY}"}}).encode()

    def boom(req, timeout=60, context=None):
        assert context is not None
        raise urllib.error.HTTPError(
            "https://api.openai.com/v1/chat/completions",
            401,
            "Unauthorized",
            hdrs=None,
            fp=io.BytesIO(body),
        )

    monkeypatch.setattr(coach.urllib.request, "urlopen", boom)
    with pytest.raises(RuntimeError) as exc:
        coach._default_fetch("https://api.openai.com/v1/chat/completions", {}, {})
    message = str(exc.value)
    assert "401" in message
    assert SECRET_KEY not in message
    assert "Bearer" not in message


def test_default_fetch_ssl_error_is_runtimeerror(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)

    def boom(req, timeout=60, context=None):
        raise urllib.error.URLError(ssl.SSLError("CERTIFICATE_VERIFY_FAILED self-signed certificate"))

    monkeypatch.setattr(coach.urllib.request, "urlopen", boom)
    with pytest.raises(RuntimeError, match="SONGIST_SSL_CA_FILE") as exc:
        coach._default_fetch("https://api.openai.com/v1/chat/completions", {}, {})
    message = str(exc.value)
    assert "Internal Server Error" not in message
    assert SECRET_KEY not in message
    assert "PYTHONHTTPSVERIFY=0" in message


def test_post_coach_missing_key_is_400(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    with pytest.raises(HTTPException) as exc:
        post_coach("job_x", CoachBody(messages=[{"role": "user", "content": "hello"}]))
    assert exc.value.status_code == 400
    assert "SONGIST_LLM_API_KEY" in str(exc.value.detail)
    assert "500" not in str(exc.value.detail)


def test_post_coach_ssl_failure_is_502_not_500(monkeypatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", SECRET_KEY)
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)
    monkeypatch.setattr("songist_analyze.main.read_document", lambda _job_id: SAMPLE_DOC)

    def boom(req, timeout=60, context=None):
        raise urllib.error.URLError(ssl.SSLError("CERTIFICATE_VERIFY_FAILED"))

    monkeypatch.setattr(coach.urllib.request, "urlopen", boom)
    with pytest.raises(HTTPException) as exc:
        post_coach(
            "job_x",
            CoachBody(messages=[{"role": "user", "content": "Where should the chorus sit?"}]),
        )
    assert exc.value.status_code == 502
    assert SECRET_KEY not in str(exc.value.detail)
    assert "SONGIST_SSL_CA_FILE" in str(exc.value.detail)


def test_post_coach_http_error_does_not_leak_key(monkeypatch) -> None:
    monkeypatch.setenv("SONGIST_LLM_API_KEY", SECRET_KEY)
    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)
    monkeypatch.setattr("songist_analyze.main.read_document", lambda _job_id: SAMPLE_DOC)
    payload = json.dumps({"error": {"message": f"Incorrect API key provided: {SECRET_KEY}"}}).encode()

    def boom(req, timeout=60, context=None):
        raise urllib.error.HTTPError(
            "https://api.openai.com/v1/chat/completions",
            401,
            "Unauthorized",
            hdrs=None,
            fp=io.BytesIO(payload),
        )

    monkeypatch.setattr(coach.urllib.request, "urlopen", boom)
    with pytest.raises(HTTPException) as exc:
        post_coach("job_x", CoachBody(messages=[{"role": "user", "content": "hello"}]))
    assert exc.value.status_code == 502
    assert SECRET_KEY not in str(exc.value.detail)
    assert "401" in str(exc.value.detail)
