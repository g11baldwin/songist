from __future__ import annotations

import shutil
from pathlib import Path

from .config import ALLOWED_EXTENSIONS, DATA_DIR, FIXTURES_DIR, inbox_dir, project_uploads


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


def sync_inbox() -> None:
    ensure_dirs()
    dest_root = inbox_dir()
    if FIXTURES_DIR.is_dir():
        for src in FIXTURES_DIR.iterdir():
            if _is_audio(src):
                _copy_if_needed(src, dest_root / src.name)
    extra = project_uploads()
    if extra is not None and extra.is_dir():
        for src in extra.iterdir():
            if _is_audio(src):
                _copy_if_needed(src, dest_root / _safe_name(src.name))


def list_tracks() -> list[dict]:
    sync_inbox()
    tracks = []
    for path in sorted(inbox_dir().iterdir(), key=lambda p: p.name.lower()):
        if not _is_audio(path):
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
    box = inbox_dir()
    return {
        "dropPath": str(box),
        "inboxPath": str(box),
        "dataPath": str(DATA_DIR),
        "tracks": list_tracks(),
    }


def resolve_track(filename: str) -> Path:
    name = _safe_name(filename)
    if Path(name).suffix.lower() not in ALLOWED_EXTENSIONS:
        raise FileNotFoundError(name)
    inbox = inbox_dir().resolve()
    path = (inbox / name).resolve()
    if path.parent != inbox or not path.is_file():
        raise FileNotFoundError(name)
    return path
