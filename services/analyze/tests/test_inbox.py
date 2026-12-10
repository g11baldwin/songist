from __future__ import annotations

import json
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


def test_inbox_payload_hides_cloud_vm_path(monkeypatch) -> None:
    monkeypatch.setenv("SONGIST_INBOX", "/home/ubuntu/Songist-Uploads")
    monkeypatch.setattr(inbox, "DATA_DIR", Path("/tmp/songist-jobs"))
    monkeypatch.setattr(inbox, "FIXTURES_DIR", Path("/tmp/no-fixtures"))
    monkeypatch.setattr(inbox, "list_tracks", lambda: [])
    payload = inbox.inbox_payload()
    assert payload["inboxPath"] == "~/Songist-Uploads"
    assert payload["inboxLabel"] == "~/Songist-Uploads"
    assert "/home/ubuntu" not in json.dumps(payload)


def test_folder_label_never_leaks_cloud_vm_home() -> None:
    mac_home = Path("/Users/gary")
    assert inbox.folder_label("/home/ubuntu/Songist-Uploads", home=mac_home) == "~/Songist-Uploads"
    assert inbox.folder_label("/Users/gary/Songist-Uploads", home=mac_home) == "~/Songist-Uploads"
    assert inbox.folder_label(mac_home / "Songist-Uploads", home=mac_home) == "~/Songist-Uploads"
    leaked = inbox.folder_label("/home/ubuntu/Songist-Uploads", home=mac_home)
    assert "/home/ubuntu" not in leaked


def test_inbox_payload_paths_are_this_machine(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    data = tmp_path / "jobs"
    monkeypatch.setenv("SONGIST_INBOX", str(box))
    monkeypatch.setattr(inbox, "DATA_DIR", data)
    monkeypatch.setattr(inbox, "FIXTURES_DIR", tmp_path / "no-fixtures")
    monkeypatch.setattr(inbox, "project_uploads", lambda: None)
    payload = inbox.inbox_payload()
    label = inbox.folder_label(box)
    assert payload["inboxPath"] == label
    assert payload["dropPath"] == label
    assert payload["inboxLabel"] == label
    assert "/home/ubuntu" not in payload["inboxPath"]
    assert "/home/ubuntu" not in payload["inboxLabel"]
    assert payload["dataPath"] == str(data)
    assert "/cursor/stores/" not in payload["dropPath"]
    assert payload["tracks"] == []
