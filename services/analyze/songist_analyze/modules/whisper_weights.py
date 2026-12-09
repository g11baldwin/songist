from __future__ import annotations

import hashlib
import os
import ssl
import urllib.error
import urllib.request
from pathlib import Path

from ..config import ROOT_DIR

# Official openai-whisper checkpoints. Filenames match ~/.cache/whisper.
WHISPER_MODELS: dict[str, dict[str, str]] = {
    "base": {
        "url": "https://openaipublic.azureedge.net/main/whisper/models/ed3a0b6b1c0edf879ad9b11b1af5a0e6ab5db9205f891f668f8b0e6c6326e34e/base.pt",
        "sha256": "ed3a0b6b1c0edf879ad9b11b1af5a0e6ab5db9205f891f668f8b0e6c6326e34e",
        "filename": "base.pt",
    },
    "small": {
        "url": "https://openaipublic.azureedge.net/main/whisper/models/9ecf779972d90ba49c06d968637d720dd632c55bbf19d441fb42bf17a411e794/small.pt",
        "sha256": "9ecf779972d90ba49c06d968637d720dd632c55bbf19d441fb42bf17a411e794",
        "filename": "small.pt",
    },
}

PROJECT_CACHE = ROOT_DIR / "models" / "whisper"


def _env_path(name: str) -> Path | None:
    raw = (os.environ.get(name) or "").strip()
    if not raw:
        return None
    return Path(raw).expanduser()


def cache_dirs() -> list[Path]:
    dirs: list[Path] = []
    for key in ("SONGIST_WHISPER_CACHE", "WHISPER_CACHE"):
        path = _env_path(key)
        if path is not None:
            dirs.append(path)
    dirs.append(PROJECT_CACHE)
    xdg = os.environ.get("XDG_CACHE_HOME")
    if xdg:
        dirs.append(Path(xdg) / "whisper")
    dirs.append(Path.home() / ".cache" / "whisper")
    seen: set[Path] = set()
    unique: list[Path] = []
    for item in dirs:
        resolved = item if item.is_absolute() else (Path.cwd() / item)
        key = resolved
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)
    return unique


def write_cache_dir() -> Path:
    return cache_dirs()[0]


def model_file_override() -> Path | None:
    for key in ("SONGIST_WHISPER_MODEL", "WHISPER_MODEL"):
        path = _env_path(key)
        if path is None:
            continue
        if path.is_file():
            return path
        # WHISPER_MODEL="base" is a size name, not a path.
        if path.suffix or "/" in str(path) or "\\" in str(path):
            return path
    return None


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def peek_checkpoint(name: str) -> Path | None:
    override = model_file_override()
    if override is not None:
        return override if override.is_file() else None
    if name not in WHISPER_MODELS:
        return None
    filename = WHISPER_MODELS[name]["filename"]
    for folder in cache_dirs():
        candidate = folder / filename
        if candidate.is_file():
            return candidate
    return None


def find_checkpoint(name: str) -> Path | None:
    override = model_file_override()
    if override is not None:
        if override.is_file():
            return override
        raise RuntimeError(f"SONGIST_WHISPER_MODEL / WHISPER_MODEL is not a file: {override}")
    if name not in WHISPER_MODELS:
        return None
    expected = WHISPER_MODELS[name]["sha256"]
    filename = WHISPER_MODELS[name]["filename"]
    for folder in cache_dirs():
        candidate = folder / filename
        if not candidate.is_file():
            continue
        try:
            if _sha256_file(candidate) == expected:
                return candidate
        except OSError:
            continue
    return None


def ssl_context() -> ssl.SSLContext:
    try:
        import certifi

        context = ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        context = ssl.create_default_context()
    extra = (os.environ.get("SONGIST_SSL_CA_FILE") or "").strip()
    if extra:
        context.load_verify_locations(cafile=extra)
    return context


def missing_weights_message(name: str, cause: str | None = None) -> str:
    info = WHISPER_MODELS[name]
    dest = write_cache_dir() / info["filename"]
    prefix = f"Whisper could not use {info['filename']}"
    if cause:
        prefix += f" ({cause})"
    return (
        f"{prefix}. Capture lyrics works offline once the checkpoint is local. "
        f"Copy {info['filename']} to {dest}, or set WHISPER_CACHE to that folder, "
        f"or SONGIST_WHISPER_MODEL to the .pt file. SHA256 {info['sha256']}. "
        "Fetch on a machine that can verify HTTPS: "
        "cd services/analyze && .venv/bin/python scripts/fetch_whisper_model.py "
        "Private CA for that download only: SONGIST_SSL_CA_FILE=/path/to/corp-root.pem "
        "Do not set PYTHONHTTPSVERIFY=0."
    )


def _download(url: str, dest: Path, context: ssl.SSLContext) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    try:
        with urllib.request.urlopen(url, context=context) as source, tmp.open("wb") as output:
            while True:
                buffer = source.read(1024 * 1024)
                if not buffer:
                    break
                output.write(buffer)
        tmp.replace(dest)
    except Exception:
        if tmp.exists():
            tmp.unlink(missing_ok=True)
        raise


def ensure_checkpoint(name: str) -> Path:
    existing = find_checkpoint(name)
    if existing is not None:
        return existing
    if name not in WHISPER_MODELS:
        raise RuntimeError(f"Unknown Whisper model {name!r}")
    info = WHISPER_MODELS[name]
    dest = write_cache_dir() / info["filename"]
    try:
        _download(info["url"], dest, ssl_context())
    except urllib.error.URLError as exc:
        raise RuntimeError(missing_weights_message(name, str(exc.reason) if exc.reason else str(exc))) from exc
    except ssl.SSLError as exc:
        raise RuntimeError(missing_weights_message(name, str(exc))) from exc
    except OSError as exc:
        raise RuntimeError(missing_weights_message(name, str(exc))) from exc
    if not dest.is_file() or _sha256_file(dest) != info["sha256"]:
        if dest.exists():
            dest.unlink(missing_ok=True)
        raise RuntimeError(missing_weights_message(name, "downloaded file failed SHA256"))
    return dest
