from __future__ import annotations

import hashlib
import ssl
from pathlib import Path

import pytest

from songist_analyze.modules import whisper_weights


def test_cache_dirs_prefer_whisper_cache(tmp_path, monkeypatch) -> None:
    cache = tmp_path / "wcache"
    monkeypatch.setenv("WHISPER_CACHE", str(cache))
    monkeypatch.delenv("SONGIST_WHISPER_CACHE", raising=False)
    assert whisper_weights.write_cache_dir() == cache
    assert cache in whisper_weights.cache_dirs()


def test_find_checkpoint_uses_local_file_without_sha_name(tmp_path, monkeypatch) -> None:
    model = tmp_path / "base.pt"
    payload = b"not-a-real-model"
    model.write_bytes(payload)
    monkeypatch.setenv("SONGIST_WHISPER_MODEL", str(model))
    assert whisper_weights.find_checkpoint("base") == model
    assert whisper_weights.peek_checkpoint("base") == model


def test_find_checkpoint_accepts_matching_cache_file(tmp_path, monkeypatch) -> None:
    cache = tmp_path / "cache"
    cache.mkdir()
    dest = cache / "base.pt"
    dest.write_bytes(b"songist-whisper-fixture")
    digest = hashlib.sha256(b"songist-whisper-fixture").hexdigest()
    monkeypatch.setenv("WHISPER_CACHE", str(cache))
    monkeypatch.delenv("SONGIST_WHISPER_CACHE", raising=False)
    monkeypatch.delenv("SONGIST_WHISPER_MODEL", raising=False)
    monkeypatch.delenv("WHISPER_MODEL", raising=False)
    monkeypatch.setitem(whisper_weights.WHISPER_MODELS["base"], "sha256", digest)
    assert whisper_weights.find_checkpoint("base") == dest


def test_find_checkpoint_skips_wrong_hash(tmp_path, monkeypatch) -> None:
    cache = tmp_path / "cache"
    cache.mkdir()
    (cache / "base.pt").write_bytes(b"corrupt")
    monkeypatch.setattr(whisper_weights, "cache_dirs", lambda: [cache])
    monkeypatch.delenv("SONGIST_WHISPER_MODEL", raising=False)
    monkeypatch.delenv("WHISPER_MODEL", raising=False)
    assert whisper_weights.find_checkpoint("base") is None


def test_ensure_checkpoint_ssl_error_mentions_cache_path(tmp_path, monkeypatch) -> None:
    cache = tmp_path / "cache"
    monkeypatch.setenv("WHISPER_CACHE", str(cache))
    monkeypatch.setattr(whisper_weights, "cache_dirs", lambda: [cache])
    monkeypatch.delenv("SONGIST_WHISPER_MODEL", raising=False)
    monkeypatch.delenv("WHISPER_MODEL", raising=False)

    def boom(url, dest, context):
        raise ssl.SSLError("CERTIFICATE_VERIFY_FAILED self-signed certificate in certificate chain")

    monkeypatch.setattr(whisper_weights, "_download", boom)
    with pytest.raises(RuntimeError, match="WHISPER_CACHE") as exc:
        whisper_weights.ensure_checkpoint("base")
    message = str(exc.value)
    assert "self-signed" in message
    assert str(cache / "base.pt") in message
    assert "PYTHONHTTPSVERIFY=0" in message
    assert "fetch_whisper_model.py" in message


def test_ssl_context_loads_scoped_ca(tmp_path, monkeypatch) -> None:
    # A truncated PEM is enough to prove load_verify_locations is called with our file.
    # Use the default context path: missing file should raise.
    missing = tmp_path / "no-such.pem"
    monkeypatch.setenv("SONGIST_SSL_CA_FILE", str(missing))
    with pytest.raises(OSError):
        whisper_weights.ssl_context()
