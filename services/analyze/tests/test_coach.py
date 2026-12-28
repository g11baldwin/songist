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


def test_build_messages_critique_mode_asks_why() -> None:
    messages = coach.build_messages(
        {"filename": "mine.wav", "bpm": 90, "melody": {"stem": "vocals", "noteCount": 12, "midiLow": 60, "midiHigh": 72}},
        [{"startSec": 0.2, "text": "only my line"}],
        "pop",
        [],
        [{"role": "user", "content": "Critique this mix"}],
        "critique",
    )
    blob = "\n".join(item["content"] for item in messages)
    assert "WHY" in blob or "why" in blob
    assert "Rhythm section" in blob
    assert "melody" in blob.lower()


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


def test_llm_api_key_strips_ascii_and_unicode_quotes(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", f"“{SECRET_KEY}”")
    assert coach.llm_api_key() == SECRET_KEY
    monkeypatch.setenv("OPENAI_API_KEY", f'"{SECRET_KEY}"')
    assert coach.llm_api_key() == SECRET_KEY
    monkeypatch.setenv("OPENAI_API_KEY", f"'{SECRET_KEY}'")
    assert coach.llm_api_key() == SECRET_KEY
    monkeypatch.setenv("SONGIST_LLM_API_KEY", f"“{SECRET_KEY}”")
    assert coach.llm_api_key() == SECRET_KEY


def test_complete_chat_authorization_is_latin1_after_curly_quotes(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", f"“{SECRET_KEY}”")

    def fake_fetch(url, body, headers):
        headers["Authorization"].encode("latin-1")
        assert headers["Authorization"] == f"Bearer {SECRET_KEY}"
        assert "\u201d" not in headers["Authorization"]
        return {"choices": [{"message": {"content": "ok"}}]}

    reply = coach.complete_chat([{"role": "user", "content": "hello"}], fetch=fake_fetch)
    assert reply == "ok"


def test_default_fetch_rejects_non_latin1_headers() -> None:
    with pytest.raises(coach.CoachConfigError) as exc:
        coach._default_fetch(
            "https://api.openai.com/v1/chat/completions",
            {},
            {"Authorization": "Bearer sk-abc\u201d"},
        )
    message = str(exc.value)
    assert "curly quotes" in message
    assert "sk-abc" not in message
    assert "\u201d" not in message


def test_post_coach_curly_quoted_key_does_not_500(monkeypatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", f"“{SECRET_KEY}”")
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.setattr("songist_analyze.main.read_document", lambda _job_id: SAMPLE_DOC)

    def fake_fetch(url, body, headers):
        headers["Authorization"].encode("latin-1")
        assert headers["Authorization"] == f"Bearer {SECRET_KEY}"
        return {"choices": [{"message": {"content": "Chorus after the second lift."}}]}

    monkeypatch.setattr(coach, "_default_fetch", fake_fetch)
    result = post_coach(
        "job_b79afb30e0db",
        CoachBody(messages=[{"role": "user", "content": "Where should the chorus sit?"}]),
    )
    assert result["reply"].startswith("Chorus")


def test_post_coach_non_latin1_key_is_400_not_500(monkeypatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-abc\u2603key")
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.setattr("songist_analyze.main.read_document", lambda _job_id: SAMPLE_DOC)
    with pytest.raises(HTTPException) as exc:
        post_coach("job_x", CoachBody(messages=[{"role": "user", "content": "hello"}]))
    assert exc.value.status_code == 400
    assert "sk-abc" not in str(exc.value.detail)
    assert "\u2603" not in str(exc.value.detail)
    assert "Internal Server Error" not in str(exc.value.detail)


def test_redact_secrets_strips_keys() -> None:
    blob = (
        f"Incorrect API key provided: {SECRET_KEY}. "
        "Authorization: Bearer sk-proj-ANOTHERSECRETKEY88"
    )
    clean = coach.redact_secrets(blob)
    assert SECRET_KEY not in clean
    assert "sk-proj-ANOTHERSECRETKEY88" not in clean
    assert "***" in clean


def test_coach_ssl_context_uses_certifi_and_verifies(monkeypatch) -> None:
    import certifi

    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)
    recorded: dict[str, str | None] = {}
    real = ssl.create_default_context

    def spy(purpose=ssl.Purpose.SERVER_AUTH, *, cafile=None, capath=None, cadata=None):
        recorded["cafile"] = cafile
        return real(purpose, cafile=cafile, capath=capath, cadata=cadata)

    monkeypatch.setattr(coach.ssl, "create_default_context", spy)
    context = coach.coach_ssl_context()
    assert recorded["cafile"] == certifi.where()
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname is True
    assert context.verify_mode != ssl.CERT_NONE


def test_default_fetch_http_error_redacts_key(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)
    body = json.dumps({"error": {"message": f"Incorrect API key provided: {SECRET_KEY}"}}).encode()

    def boom(req, context=None, timeout=60):
        assert context is not None
        assert context.verify_mode == ssl.CERT_REQUIRED
        raise urllib.error.HTTPError(
            "https://api.openai.com/v1/chat/completions",
            401,
            "Unauthorized",
            hdrs=None,
            fp=io.BytesIO(body),
        )

    monkeypatch.setattr(coach, "_urlopen", boom)
    with pytest.raises(RuntimeError) as exc:
        coach._default_fetch("https://api.openai.com/v1/chat/completions", {}, {})
    message = str(exc.value)
    assert "401" in message
    assert SECRET_KEY not in message
    assert "Bearer" not in message


def test_default_fetch_ssl_error_is_runtimeerror(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)

    def boom(req, context=None, timeout=60):
        raise urllib.error.URLError(ssl.SSLError("CERTIFICATE_VERIFY_FAILED self-signed certificate"))

    monkeypatch.setattr(coach, "_urlopen", boom)
    with pytest.raises(RuntimeError, match="SONGIST_SSL_CA_FILE") as exc:
        coach._default_fetch("https://api.openai.com/v1/chat/completions", {}, {})
    message = str(exc.value)
    assert "Internal Server Error" not in message
    assert SECRET_KEY not in message
    assert "PYTHONHTTPSVERIFY=0" in message


def test_default_fetch_ssl_cert_verify_failed_is_runtimeerror(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)

    def boom(req, context=None, timeout=60):
        assert context is not None
        assert context.verify_mode == ssl.CERT_REQUIRED
        raise urllib.error.URLError(
            ssl.SSLCertVerificationError(
                "CERTIFICATE_VERIFY_FAILED unable to get local issuer certificate"
            )
        )

    monkeypatch.setattr(coach, "_urlopen", boom)
    with pytest.raises(RuntimeError) as exc:
        coach._default_fetch("https://api.openai.com/v1/chat/completions", {}, {})
    message = str(exc.value)
    assert "certifi" in message
    assert SECRET_KEY not in message
    assert "Bearer" not in message
    assert "Internal Server Error" not in message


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

    def boom(req, context=None, timeout=60):
        raise urllib.error.URLError(
            ssl.SSLCertVerificationError(
                "CERTIFICATE_VERIFY_FAILED unable to get local issuer certificate"
            )
        )

    monkeypatch.setattr(coach, "_urlopen", boom)
    with pytest.raises(HTTPException) as exc:
        post_coach(
            "job_x",
            CoachBody(messages=[{"role": "user", "content": "Where should the chorus sit?"}]),
        )
    assert exc.value.status_code == 502
    assert SECRET_KEY not in str(exc.value.detail)
    assert "SONGIST_SSL_CA_FILE" in str(exc.value.detail)
    assert "certifi" in str(exc.value.detail)
    assert "Internal Server Error" not in str(exc.value.detail)


def test_post_coach_http_error_does_not_leak_key(monkeypatch) -> None:
    monkeypatch.setenv("SONGIST_LLM_API_KEY", SECRET_KEY)
    monkeypatch.delenv("SONGIST_SSL_CA_FILE", raising=False)
    monkeypatch.setattr("songist_analyze.main.read_document", lambda _job_id: SAMPLE_DOC)
    payload = json.dumps({"error": {"message": f"Incorrect API key provided: {SECRET_KEY}"}}).encode()

    def boom(req, context=None, timeout=60):
        raise urllib.error.HTTPError(
            "https://api.openai.com/v1/chat/completions",
            401,
            "Unauthorized",
            hdrs=None,
            fp=io.BytesIO(payload),
        )

    monkeypatch.setattr(coach, "_urlopen", boom)
    with pytest.raises(HTTPException) as exc:
        post_coach("job_x", CoachBody(messages=[{"role": "user", "content": "hello"}]))
    assert exc.value.status_code == 502
    assert SECRET_KEY not in str(exc.value.detail)
    assert "401" in str(exc.value.detail)
