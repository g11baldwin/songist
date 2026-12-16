from __future__ import annotations

import shutil
from pathlib import Path

from .config import ALLOWED_EXTENSIONS, DATA_DIR, inbox_dir, is_cloud_agent, project_uploads
from .library import is_demo_fixture

# Cloud-agent home. Never print this in UI copy; Gary's Mac does not have it.
CLOUD_VM_HOME = "/home/ubuntu"


def folder_label(path: Path | str, *, home: Path | None = None) -> str:
    """Short local label for the inbox. Never returns /home/ubuntu/..."""
    home = Path(home or Path.home()).expanduser()
    text = str(path).strip() or str(home / "Songist-Uploads")
    posix = Path(text).expanduser().as_posix()
    if posix == CLOUD_VM_HOME or posix.startswith(f"{CLOUD_VM_HOME}/"):
        rest = posix[len(CLOUD_VM_HOME) :].lstrip("/") or "Songist-Uploads"
        return f"~/{rest}"
    home_posix = home.as_posix()
    if posix == home_posix:
        return "~"
    if posix.startswith(f"{home_posix}/"):
        return f"~/{posix[len(home_posix) + 1 :]}"
    if Path(posix).name == "Songist-Uploads":
        return "~/Songist-Uploads"
    if CLOUD_VM_HOME in posix:
        return "~/Songist-Uploads"
    return posix


def _is_audio(path: Path) -> bool:
    return path.is_file() and path.suffix.lower() in ALLOWED_EXTENSIONS


def _safe_name(name: str) -> str:
    cleaned = Path(name).name
    if not cleaned or cleaned in {".", ".."}:
        raise ValueError("Invalid filename")
    return cleaned


def ensure_dirs() -> None:
    inbox_dir().mkdir(parents=True, exist_ok=True)


def _copy_if_needed(src: Path, dest: Path) -> None:
    if not _is_audio(src):
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        src_stat = src.stat()
        dest_stat = dest.stat()
        if src_stat.st_size == dest_stat.st_size and int(src_stat.st_mtime) <= int(dest_stat.st_mtime):
            return
    shutil.copy2(src, dest)


def _sweep_demo_files(folder: Path) -> None:
    """Remove leftover seed/demo wavs so they cannot be analyzed into Past."""
    if not folder.is_dir():
        return
    for path in folder.iterdir():
        if _is_audio(path) and is_demo_fixture(path.name):
            path.unlink(missing_ok=True)


def sync_inbox() -> None:
    """Copy optional project-upload drops into the inbox.

    Do not seed fixtures or demo tones into inbox or the live job list.
    Past analyses and Files ready are only mixes on this computer.
    """
    ensure_dirs()
    dest_root = inbox_dir()
    extra = project_uploads()
    if extra is not None and extra.is_dir():
        for src in extra.iterdir():
            if not _is_audio(src):
                continue
            if is_demo_fixture(src.name):
                continue
            _copy_if_needed(src, dest_root / _safe_name(src.name))
    _sweep_demo_files(dest_root)


def list_tracks() -> list[dict]:
    if is_cloud_agent():
        return []
    sync_inbox()
    tracks = []
    for path in sorted(inbox_dir().iterdir(), key=lambda p: p.name.lower()):
        if not _is_audio(path):
            continue
        if is_demo_fixture(path.name):
            continue
        stat = path.stat()
        tracks.append(
            {
                "filename": path.name,
                "bytes": stat.st_size,
                "mtime": int(stat.st_mtime),
            }
        )
    return tracks


def inbox_payload() -> dict:
    if is_cloud_agent():
        return {
            "thisComputer": False,
            "dropPath": None,
            "inboxPath": None,
            "inboxLabel": None,
            "dataPath": None,
            "tracks": [],
        }
    box = inbox_dir()
    label = folder_label(box)
    return {
        "thisComputer": True,
        "dropPath": label,
        "inboxPath": label,
        "inboxLabel": label,
        "dataPath": str(DATA_DIR),
        "tracks": list_tracks(),
    }


def resolve_track(filename: str) -> Path:
    if is_cloud_agent():
        raise FileNotFoundError("Inbox is not available on a cloud VM")
    name = _safe_name(filename)
    if Path(name).suffix.lower() not in ALLOWED_EXTENSIONS:
        raise FileNotFoundError(name)
    if is_demo_fixture(name):
        raise ValueError("That filename is a seed/demo file, not a mix from this computer")
    inbox = inbox_dir().resolve()
    path = (inbox / name).resolve()
    if path.parent != inbox or not path.is_file():
        raise FileNotFoundError(name)
    return path
