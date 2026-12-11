from songist_analyze.modules import coach


def test_runtime_without_key(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    runtime = coach.coach_runtime()
    assert runtime["available"] is False
    assert "SONGIST_LLM_API_KEY" in runtime["warning"]
    assert "ANTHROPIC_API_KEY" in runtime["warning"]
    assert "restart" in runtime["warning"].lower()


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
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("SONGIST_LLM_API_KEY", "sk-test")
    monkeypatch.delenv("SONGIST_LLM_PROVIDER", raising=False)
    monkeypatch.delenv("SONGIST_LLM_BASE_URL", raising=False)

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


def test_anthropic_key_enables_runtime(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_LLM_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("SONGIST_LLM_PROVIDER", raising=False)
    monkeypatch.delenv("SONGIST_LLM_BASE_URL", raising=False)
    monkeypatch.delenv("SONGIST_LLM_MODEL", raising=False)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test")
    runtime = coach.coach_runtime()
    assert runtime["available"] is True
    assert runtime["provider"] == "anthropic"
    assert runtime["model"] == "claude-sonnet-4-5"


def test_complete_chat_anthropic_messages(monkeypatch) -> None:
    monkeypatch.setenv("SONGIST_LLM_API_KEY", "sk-ant-test")
    monkeypatch.delenv("SONGIST_LLM_PROVIDER", raising=False)
    monkeypatch.delenv("SONGIST_LLM_BASE_URL", raising=False)
    monkeypatch.delenv("SONGIST_LLM_MODEL", raising=False)

    def fake_fetch(url, body, headers):
        assert url.endswith("/messages")
        assert "anthropic.com" in url
        assert headers["x-api-key"] == "sk-ant-test"
        assert "Authorization" not in headers
        assert headers["anthropic-version"] == "2023-06-01"
        assert body["model"] == "claude-sonnet-4-5"
        assert body["messages"][0]["role"] == "user"
        assert "sys" in body["system"]
        return {"content": [{"type": "text", "text": "Talk arrangement, not a hit sheet."}]}

    reply = coach.complete_chat(
        [{"role": "system", "content": "sys"}, {"role": "user", "content": "hello"}],
        fetch=fake_fetch,
    )
    assert "arrangement" in reply
