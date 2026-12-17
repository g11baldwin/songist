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


def test_resolve_data_dir_env_parent(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("SONGIST_DATA_DIR", str(tmp_path / "Songist-Data"))
    assert config.resolve_data_dir() == tmp_path / "Songist-Data" / "jobs"


def test_resolve_data_dir_env_jobs_folder(tmp_path, monkeypatch) -> None:
    target = tmp_path / "Songist-Data" / "jobs"
    monkeypatch.setenv("SONGIST_DATA_DIR", str(target))
    assert config.resolve_data_dir() == target


def test_resolve_data_dir_mac_home(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_DATA_DIR", raising=False)
    monkeypatch.delenv("SONGIST_THIS_COMPUTER", raising=False)
    assert config.resolve_data_dir(home=Path("/Users/gary")) == Path("/Users/gary/Songist-Data/jobs")


def test_resolve_data_dir_cloud_home(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_DATA_DIR", raising=False)
    monkeypatch.delenv("SONGIST_THIS_COMPUTER", raising=False)
    assert config.resolve_data_dir(home=Path("/home/ubuntu")) == config.CHECKOUT_JOBS_DIR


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


def test_is_cloud_agent_ubuntu_home(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_THIS_COMPUTER", raising=False)
    monkeypatch.setattr(config, "DATA_DIR", Path("/tmp/songist-jobs"))
    assert config.is_cloud_agent(home=Path("/home/ubuntu")) is True
    assert config.is_cloud_agent(home=Path("/Users/gary")) is False


def test_is_cloud_agent_agent_repos_data(monkeypatch) -> None:
    monkeypatch.delenv("SONGIST_THIS_COMPUTER", raising=False)
    monkeypatch.setattr(config, "DATA_DIR", Path("/agent/repos/songist/services/analyze/data/jobs"))
    assert config.is_cloud_agent(home=Path("/Users/gary")) is True


def test_is_cloud_agent_env_override(monkeypatch) -> None:
    monkeypatch.setenv("SONGIST_THIS_COMPUTER", "1")
    assert config.is_cloud_agent(home=Path("/home/ubuntu")) is False
    monkeypatch.setenv("SONGIST_THIS_COMPUTER", "0")
    assert config.is_cloud_agent(home=Path("/Users/gary")) is True


def test_list_tracks_reads_local_inbox(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    box.mkdir()
    (box / "mix.wav").write_bytes(b"RIFF")
    (box / "notes.txt").write_text("ignore")
    monkeypatch.setattr(inbox, "is_cloud_agent", lambda: False)
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "project_uploads", lambda: None)
    tracks = inbox.list_tracks()
    assert [track["filename"] for track in tracks] == ["mix.wav"]


def test_list_tracks_skips_demo_fixtures(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    box.mkdir()
    (box / "demo-mix.wav").write_bytes(b"RIFF")
    (box / "verse-take.wav").write_bytes(b"RIFF")
    (box / "Lost_5-short.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(inbox, "is_cloud_agent", lambda: False)
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "project_uploads", lambda: None)
    tracks = inbox.list_tracks()
    assert [track["filename"] for track in tracks] == ["Lost_5-short.wav"]


def test_list_tracks_empty_on_cloud_vm(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    box.mkdir()
    (box / "Lost_5-short.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(inbox, "is_cloud_agent", lambda: True)
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    assert inbox.list_tracks() == []


def test_sync_copies_optional_project_uploads(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    drop = tmp_path / "project"
    drop.mkdir()
    (drop / "song.mp3").write_bytes(b"id3")
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "project_uploads", lambda: drop)
    inbox.sync_inbox()
    assert (box / "song.mp3").is_file()


def test_sync_does_not_copy_fixtures(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    fixtures = tmp_path / "fixtures"
    fixtures.mkdir()
    (fixtures / "c-major-120bpm.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(inbox, "is_cloud_agent", lambda: False)
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "project_uploads", lambda: None)
    inbox.sync_inbox()
    assert box.is_dir()
    assert not (box / "c-major-120bpm.wav").exists()
    assert inbox.list_tracks() == []


def test_sync_does_not_copy_demo_project_uploads(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    drop = tmp_path / "project"
    drop.mkdir()
    (drop / "other.wav").write_bytes(b"RIFF")
    (drop / "verse-take.wav").write_bytes(b"RIFF")
    (drop / "demo-mix.wav").write_bytes(b"RIFF")
    (drop / "Lost_5-short.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "project_uploads", lambda: drop)
    inbox.sync_inbox()
    assert (box / "Lost_5-short.wav").is_file()
    assert not (box / "other.wav").exists()
    assert not (box / "verse-take.wav").exists()
    assert not (box / "demo-mix.wav").exists()


def test_sync_removes_leftover_demo_inbox_files(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    box.mkdir()
    (box / "other.wav").write_bytes(b"RIFF")
    (box / "chorus-ref.wav").write_bytes(b"RIFF")
    (box / "Lost_5-short.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "project_uploads", lambda: None)
    inbox.sync_inbox()
    assert (box / "Lost_5-short.wav").is_file()
    assert not (box / "other.wav").exists()
    assert not (box / "chorus-ref.wav").exists()


def test_resolve_track_rejects_demo_fixture(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    box.mkdir()
    (box / "other.wav").write_bytes(b"RIFF")
    (box / "Lost_5-short.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(inbox, "is_cloud_agent", lambda: False)
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    try:
        inbox.resolve_track("other.wav")
        raise AssertionError("demo fixture should not resolve")
    except ValueError as exc:
        assert "seed/demo" in str(exc)
    assert inbox.resolve_track("Lost_5-short.wav").name == "Lost_5-short.wav"


def test_inbox_payload_hides_cloud_vm_path(monkeypatch) -> None:
    monkeypatch.setattr(inbox, "is_cloud_agent", lambda: False)
    monkeypatch.setenv("SONGIST_INBOX", "/home/ubuntu/Songist-Uploads")
    monkeypatch.setattr(inbox, "DATA_DIR", Path("/tmp/songist-jobs"))
    monkeypatch.setattr(inbox, "list_tracks", lambda: [])
    payload = inbox.inbox_payload()
    assert payload["thisComputer"] is True
    assert payload["inboxPath"] == "~/Songist-Uploads"
    assert payload["inboxLabel"] == "~/Songist-Uploads"
    assert "/home/ubuntu" not in json.dumps(payload)


def test_inbox_payload_cloud_vm_lists_no_files(tmp_path, monkeypatch) -> None:
    box = tmp_path / "Songist-Uploads"
    box.mkdir()
    (box / "Lost_5-short.wav").write_bytes(b"RIFF")
    (box / "other.wav").write_bytes(b"RIFF")
    monkeypatch.setattr(inbox, "is_cloud_agent", lambda: True)
    monkeypatch.setattr(inbox, "inbox_dir", lambda: box)
    monkeypatch.setattr(inbox, "DATA_DIR", Path("/agent/repos/songist/services/analyze/data/jobs"))
    payload = inbox.inbox_payload()
    dumped = json.dumps(payload)
    assert payload["thisComputer"] is False
    assert payload["tracks"] == []
    assert payload["inboxPath"] is None
    assert payload["dropPath"] is None
    assert payload["inboxLabel"] is None
    assert payload["dataPath"] is None
    assert "Lost_5-short" not in dumped
    assert "other.wav" not in dumped
    assert "/home/ubuntu" not in dumped
    assert "/agent/repos" not in dumped


def test_folder_label_never_leaks_cloud_vm_home() -> None:
    mac_home = Path("/Users/gary")
    assert inbox.folder_label("/home/ubuntu/Songist-Uploads", home=mac_home) == "~/Songist-Uploads"
    assert inbox.folder_label("/Users/gary/Songist-Uploads", home=mac_home) == "~/Songist-Uploads"
    leaked = inbox.folder_label("/home/ubuntu/Songist-Uploads", home=mac_home)
    assert "/home/ubuntu" not in leaked


def test_inbox_payload_paths_are_this_machine(tmp_path, monkeypatch) -> None:
    box = tmp_path / "inbox"
    data = tmp_path / "jobs"
    monkeypatch.setattr(inbox, "is_cloud_agent", lambda: False)
    monkeypatch.setenv("SONGIST_INBOX", str(box))
    monkeypatch.setattr(inbox, "DATA_DIR", data)
    monkeypatch.setattr(inbox, "project_uploads", lambda: None)
    payload = inbox.inbox_payload()
    label = inbox.folder_label(box)
    assert payload["inboxPath"] == label
    assert payload["dropPath"] == label
    assert payload["inboxLabel"] == label
    assert "/home/ubuntu" not in payload["inboxPath"]
    assert payload["dataPath"] == str(data)
    assert "/cursor/stores/" not in payload["dropPath"]
    assert payload["tracks"] == []
    assert payload["thisComputer"] is True
