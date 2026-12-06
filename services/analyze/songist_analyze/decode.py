from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

from .config import ALLOWED_EXTENSIONS, ANALYSIS_SAMPLE_RATE, MAX_DURATION_SEC


class DecodeError(Exception):
    pass


def extension_ok(filename: str) -> bool:
    return Path(filename).suffix.lower() in ALLOWED_EXTENSIONS


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def probe(path: Path) -> dict:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration,format_name",
        "-show_entries",
        "stream=codec_type,codec_name,sample_rate,channels,duration",
        "-of",
        "json",
        str(path),
    ]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, check=True)
    except subprocess.CalledProcessError as exc:
        raise DecodeError(exc.stderr.strip() or "ffprobe failed") from exc
    data = json.loads(result.stdout or "{}")
    streams = [s for s in data.get("streams", []) if s.get("codec_type") == "audio"]
    if not streams:
        raise DecodeError("No audio stream in file")
    stream = streams[0]
    duration = stream.get("duration") or data.get("format", {}).get("duration")
    try:
        duration_sec = float(duration) if duration is not None else None
    except (TypeError, ValueError):
        duration_sec = None
    channels = int(stream["channels"]) if stream.get("channels") else None
    sample_rate = int(stream["sample_rate"]) if stream.get("sample_rate") else None
    return {
        "durationSec": duration_sec,
        "channels": channels,
        "sampleRate": sample_rate,
        "codec": stream.get("codec_name"),
        "formatName": data.get("format", {}).get("format_name"),
    }


def decode_to_pcm(src: Path, dest: Path, channels: int) -> None:
    out_channels = 1 if channels == 1 else 2
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(src),
        "-vn",
        "-ac",
        str(out_channels),
        "-ar",
        str(ANALYSIS_SAMPLE_RATE),
        "-sample_fmt",
        "s16",
        "-f",
        "wav",
        str(dest),
    ]
    try:
        subprocess.run(cmd, capture_output=True, text=True, check=True)
    except subprocess.CalledProcessError as exc:
        raise DecodeError(exc.stderr.strip() or "ffmpeg decode failed") from exc


def ensure_duration(info: dict, pcm_path: Path) -> float:
    duration = info.get("durationSec")
    if duration is None:
        import soundfile as sf

        data, sr = sf.read(str(pcm_path), always_2d=True)
        duration = len(data) / float(sr)
    if duration > MAX_DURATION_SEC:
        raise DecodeError(
            f"Track is {duration:.1f}s; this demo analyzes up to {MAX_DURATION_SEC // 60} minutes"
        )
    if duration <= 0.2:
        raise DecodeError("Audio is too short to analyze")
    return float(duration)
