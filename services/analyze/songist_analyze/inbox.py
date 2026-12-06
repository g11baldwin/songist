from __future__ import annotations

import shutil
from pathlib import Path

from .config import ALLOWED_EXTENSIONS, FIXTURES_DIR, INBOX_DIR, PROJECT_UPLOADS


def _is_audio(path: Path) -> bool:
    return path.is_file() and path.suffix.lower() in ALLOWED_EXTENSIONS


def _safe_name(name: str) -> str:
    cleaned = Path(name).name
    if not cleaned or cleaned in {".", ".."}:
        raise ValueError("Invalid filename")
    return cleaned


def ensure_dirs() -> None:
    PROJECT_UPLOADS.mkdir(parents=True, exist_ok=True)
    INBOX_DIR.mkdir(parents=True, exist_ok=True)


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
    if FIXTURES_DIR.is_dir():
        for src in FIXTURES_DIR.iterdir():
            if _is_audio(src):
                _copy_if_needed(src, INBOX_DIR / src.name)
    if PROJECT_UPLOADS.is_dir():
        for src in PROJECT_UPLOADS.iterdir():
            if _is_audio(src):
                _copy_if_needed(src, INBOX_DIR / _safe_name(src.name))


def list_tracks() -> list[dict]:
    sync_inbox()
    tracks = []
    for path in sorted(INBOX_DIR.iterdir(), key=lambda p: p.name.lower()):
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


def resolve_track(filename: str) -> Path:
    name = _safe_name(filename)
    if Path(name).suffix.lower() not in ALLOWED_EXTENSIONS:
        raise FileNotFoundError(name)
    inbox = INBOX_DIR.resolve()
    path = (inbox / name).resolve()
    if path.parent != inbox or not path.is_file():
        raise FileNotFoundError(name)
    return path
