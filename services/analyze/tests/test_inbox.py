from __future__ import annotations

from pathlib import Path

from songist_analyze import config, inbox


def test_inbox_dir_uses_env(tmp_path, monkeypatch) -> None:
    box = tmp_path / "Songist-Uploads"
    monkeypatch.setenv("SONGIST_INBOX", str(box))
    assert config.inbox_dir() == box


def test_inbox_dir_defaults_to_home(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_INBOX", raising=False)
    assert config.inbox_dir() == Path.home() / "Songist-Uploads"


def test_project_uploads_absent_when_try_live_missing(tmp_path, monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_PROJECT_UPLOADS", raising=False)
    monkeypatch.setattr(config, "_TRY_LIVE_UPLOADS", tmp_path / "missing-try-live")
    assert config.project_uploads() is None


def test_project_uploads_from_env_only_if_dir_exists(tmp_path, monkeypatch) -> None:
    missing = tmp_path / "nope"
    monkeypatch.setenv("SONGIST_PROJECT_UPLOADS", str(missing))
    assert config.project_uploads() is None
    missing.mkdir()
    assert config.project_uploads() == missing


def test_ensure_dirs_does_not_mkdir_try_live_path(tmp_path, monkeypatch) -> None:
    box = tmp_path / "Songist-Uploads"
    ghost = tmp_path / "cursor" / "stores" / "media" / "uploads"
    monkeypatch.setenv("SONGIST_INBOX", str(box))
    monkeypatch.delenv("SONGIST_PROJECT_UPLOADS", raising=False)
    monkeypatch.setattr(config, "_TRY_LIVE_UPLOADS", ghost)
    inbox.ensure_dirs()
    assert box.is_dir()
    assert not ghost.exists()


def test_list_tracks_reads_local_inbox(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    box.mkdir()
    (box / "mix.wav").write_bytes(b"RIFF")
    (box / "notes.txt").write_text("ignore")
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "project_uploads", lambda: None)
    monkeypatch.setattr(inbox, "FIXTURES_DIR", tmp_path / "no-fixtures")
    tracks = inbox.list_tracks()
    assert [track["filename"] for track in tracks] == ["mix.wav"]


def test_sync_copies_optional_project_uploads(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    drop = tmp_path / "project"
    drop.mkdir()
    (drop / "song.mp3").write_bytes(b"id3")
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "project_uploads", lambda: drop)
    monkeypatch.setattr(inbox, "FIXTURES_DIR", tmp_path / "no-fixtures")
    inbox.sync_inbox()
    assert (box / "song.mp3").is_file()


def test_inbox_payload_paths_are_this_machine(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    data = tmp_path / "jobs"
    monkeypatch.setenv("SONGIST_INBOX", str(box))
    monkeypatch.setattr(inbox, "DATA_DIR", data)
    monkeypatch.setattr(inbox, "FIXTURES_DIR", tmp_path / "no-fixtures")
    monkeypatch.setattr(inbox, "project_uploads", lambda: None)
    payload = inbox.inbox_payload()
    assert payload["inboxPath"] == str(box)
    assert payload["dropPath"] == str(box)
    assert payload["dataPath"] == str(data)
    assert "/cursor/stores/" not in payload["dropPath"]
    assert payload["tracks"] == []
