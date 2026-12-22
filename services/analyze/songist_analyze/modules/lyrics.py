from __future__ import annotations

import threading
from pathlib import Path
from typing import Any, Callable

import soundfile as sf

from ..config import MODULE_VERSION
from . import whisper_weights

DISCLAIMER = (
    "Speech-to-text from the vocal stem, not a licensed lyric sheet. "
    "Words, language, and timing will be wrong sometimes — especially stacked vocals."
)

WHISPER_MODEL_CPU = "base"
WHISPER_MODEL_CUDA = "small"

_model = None
_model_name: str | None = None
_model_lock = threading.Lock()


def pending_lyrics_module() -> dict[str, Any]:
    return {
        "status": "pending",
        "confidence": None,
        "engine": {"name": "whisper", "version": MODULE_VERSION},
        "payload": None,
    }


def skipped_lyrics_module(reason: str) -> dict[str, Any]:
    return {
        "status": "skipped",
        "confidence": None,
        "engine": {"name": "whisper", "version": MODULE_VERSION},
        "payload": None,
        "error": reason,
    }


def failed_lyrics_module(message: str) -> dict[str, Any]:
    return {
        "status": "failed",
        "confidence": None,
        "engine": {"name": "whisper", "version": MODULE_VERSION},
        "payload": None,
        "error": message,
    }


def words_from_segment(item: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for raw in item.get("words") or []:
        if not isinstance(raw, dict):
            continue
        text = str(raw.get("word") or raw.get("text") or "").strip()
        if not text:
            continue
        if raw.get("start") is None:
            continue
        start = float(raw["start"])
        end = float(raw["end"]) if raw.get("end") is not None else start
        if end < start:
            end = start
        out.append({"startSec": round(start, 3), "endSec": round(end, 3), "text": text})
    return out


def lines_from_segments(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    lines: list[dict[str, Any]] = []
    for item in segments:
        text = str(item.get("text") or "").strip()
        if not text:
            continue
        start = float(item.get("start") or 0.0)
        end = float(item.get("end") or start)
        if end < start:
            end = start
        line: dict[str, Any] = {"startSec": round(start, 3), "endSec": round(end, 3), "text": text}
        words = words_from_segment(item)
        if words:
            line["words"] = words
        lines.append(line)
    return lines


def lyrics_runtime() -> dict[str, Any]:
    try:
        import whisper  # noqa: F401  # type: ignore
        available = True
    except ImportError:
        available = False
    from .stems import stems_runtime

    device = stems_runtime()["device"]
    model = WHISPER_MODEL_CUDA if device == "cuda" else WHISPER_MODEL_CPU
    weights = whisper_weights.peek_checkpoint(model)
    warning = None
    if not available:
        warning = "openai-whisper is not installed. pip install -r requirements-stems.txt"
    elif weights is None:
        warning = whisper_weights.missing_weights_message(model)
    return {
        "available": available,
        "device": device,
        "model": model,
        "cacheDir": str(whisper_weights.write_cache_dir()),
        "weightsPath": str(weights) if weights else None,
        "weightsReady": weights is not None,
        "warning": warning,
    }


def _load_whisper(device: str):
    global _model, _model_name
    name = WHISPER_MODEL_CUDA if device == "cuda" else WHISPER_MODEL_CPU
    with _model_lock:
        if _model is not None and _model_name == name:
            return _model, name
        try:
            import whisper  # type: ignore
        except ImportError as exc:
            raise RuntimeError(
                "openai-whisper is not installed. pip install -r requirements-stems.txt"
            ) from exc

        try:
            checkpoint = whisper_weights.ensure_checkpoint(name)
            _model = whisper.load_model(str(checkpoint), device=device)
        except RuntimeError:
            raise
        except Exception as exc:
            text = str(exc)
            if "CERTIFICATE" in text or "urlopen" in text or "SSL" in text:
                raise RuntimeError(whisper_weights.missing_weights_message(name, text)) from exc
            raise
        _model_name = name
        return _model, name


def transcribe_vocal_wav(
    path: Path,
    device: str,
    transcribe_fn: Callable[..., dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if transcribe_fn is None:
        model, model_name = _load_whisper(device)
        result = model.transcribe(
            str(path),
            word_timestamps=True,
            condition_on_previous_text=False,
            fp16=device == "cuda",
        )
    else:
        model_name = "test"
        result = transcribe_fn(str(path))

    raw_segments = list(result.get("segments") or [])
    lines = lines_from_segments(raw_segments)
    try:
        duration = float(sf.info(str(path)).duration)
    except Exception:
        duration = 0.0
    if duration > 0:
        cap = round(duration, 3)
        for line in lines:
            line["endSec"] = min(line["endSec"], cap)
            line["startSec"] = min(max(0.0, line["startSec"]), line["endSec"])
            words = line.get("words") or []
            clipped: list[dict[str, Any]] = []
            for word in words:
                end = min(float(word["endSec"]), cap)
                start = min(max(0.0, float(word["startSec"])), end)
                clipped.append({**word, "startSec": start, "endSec": end})
            if clipped:
                line["words"] = clipped
    text = str(result.get("text") or "").strip()
    if not text:
        text = " ".join(line["text"] for line in lines).strip()
    language = result.get("language") or None
    avg_logprob = [
        float(seg["avg_logprob"])
        for seg in raw_segments
        if isinstance(seg, dict) and isinstance(seg.get("avg_logprob"), (int, float))
    ]
    if avg_logprob:
        # Whisper logprobs are typically around -0.2 to -1.2 for decent speech.
        mean = sum(avg_logprob) / len(avg_logprob)
        confidence = round(float(min(0.92, max(0.35, 0.55 + mean * 0.2))), 3)
    else:
        confidence = 0.55 if lines else 0.2
    return {
        "status": "complete",
        "confidence": confidence,
        "engine": {"name": model_name, "version": MODULE_VERSION, "device": device},
        "payload": {
            "text": text,
            "language": language,
            "source": "vocals",
            "disclaimer": DISCLAIMER,
            "lines": lines,
        },
        "error": None,
    }
