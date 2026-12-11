from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from typing import Any, Callable

MODULE_VERSION = "0.2.0"
ANTHROPIC_VERSION = "2023-06-01"
DEFAULT_OPENAI_BASE = "https://api.openai.com/v1"
DEFAULT_ANTHROPIC_BASE = "https://api.anthropic.com/v1"
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"
DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-5"

SYSTEM_PROMPT = """You are Songist Coach, a songwriting and arrangement assistant.

You only know:
- numeric analysis of the user's mix (tempo, key, loudness, stereo, bands, chords, stem presence)
- optional typical commercial ranges for a user-chosen genre. Those ranges are teaching envelopes, not a named chart hit.
- optional numeric snapshots of reference files the user opened on this computer (filenames they chose, not a licensed catalog)
- the user's transcribed sung lines from Whisper on their vocal stem. That is speech-to-text of their performance. It may be wrong.

You may talk about story, structure, arrangement, and how the numbers sit next to typical ranges or the user's own references.

You must not:
- paste, complete, quote, or reconstruct published lyrics of any other song
- look up or invent a hit's official lyric sheet
- give a hit-score or claim the song will chart
- treat Whisper lines as licensed lyrics

If asked for another artist's lyrics, refuse and discuss the user's own transcribed lines or the metrics instead.
Keep replies short. Be honest about uncertainty.
"""


def llm_api_key() -> str:
    return (
        os.environ.get("SONGIST_LLM_API_KEY")
        or os.environ.get("ANTHROPIC_API_KEY")
        or os.environ.get("OPENAI_API_KEY")
        or ""
    ).strip()


def llm_provider() -> str:
    explicit = (os.environ.get("SONGIST_LLM_PROVIDER") or "").strip().lower()
    if explicit in {"anthropic", "claude"}:
        return "anthropic"
    if explicit in {"openai", "openai-compatible"}:
        return "openai"
    base = (os.environ.get("SONGIST_LLM_BASE_URL") or "").lower()
    if "anthropic.com" in base:
        return "anthropic"
    if llm_api_key().startswith("sk-ant-"):
        return "anthropic"
    return "openai"


def llm_base_url() -> str:
    override = (os.environ.get("SONGIST_LLM_BASE_URL") or "").strip().rstrip("/")
    if override:
        return override
    if llm_provider() == "anthropic":
        return DEFAULT_ANTHROPIC_BASE
    return DEFAULT_OPENAI_BASE


def llm_model() -> str:
    override = (os.environ.get("SONGIST_LLM_MODEL") or "").strip()
    if override:
        return override
    if llm_provider() == "anthropic":
        return DEFAULT_ANTHROPIC_MODEL
    return DEFAULT_OPENAI_MODEL


def coach_runtime() -> dict[str, Any]:
    key = llm_api_key()
    available = bool(key)
    provider = "anthropic" if llm_provider() == "anthropic" else "openai-compatible"
    return {
        "available": available,
        "provider": provider if available else None,
        "model": llm_model() if available else None,
        "warning": None
        if available
        else (
            "Set SONGIST_LLM_API_KEY (or ANTHROPIC_API_KEY / OPENAI_API_KEY) on the analyze API, "
            "then restart uvicorn."
        ),
    }


def metrics_from_doc(doc: dict[str, Any]) -> dict[str, Any]:
    analyses = doc.get("analyses") or {}
    audio = doc.get("audio") or {}
    tempo = (analyses.get("tempo") or {}).get("payload") or {}
    key = (analyses.get("key") or {}).get("payload") or {}
    loud = (analyses.get("loudness") or {}).get("payload") or {}
    stereo = (analyses.get("stereo") or {}).get("payload") or {}
    bands = ((analyses.get("frequencyTimeline") or {}).get("payload") or {}).get("bands") or []
    chords = ((analyses.get("chords") or {}).get("payload") or {}).get("segments") or []
    labels: list[str] = []
    seen: set[str] = set()
    for seg in chords:
        if seg.get("quality") == "none":
            continue
        label = seg.get("label")
        if label and label not in seen:
            seen.add(label)
            labels.append(label)
    present = ((analyses.get("instrumentation") or {}).get("payload") or {}).get("present") or []
    vocals = (analyses.get("vocals") or {}).get("payload") or {}
    band_db = []
    for band in bands:
        series = band.get("dbOverTime") or []
        mean = float(sum(series) / len(series)) if series else None
        band_db.append({"name": band.get("name"), "db": None if mean is None else round(mean, 1)})
    return {
        "filename": audio.get("filename"),
        "durationSec": audio.get("durationSec"),
        "bpm": tempo.get("bpm"),
        "key": key.get("key"),
        "scale": key.get("scale"),
        "lufs": loud.get("integratedLufs"),
        "crestDb": loud.get("crestDb"),
        "truePeakDbtp": loud.get("truePeakDbtp"),
        "width": stereo.get("width"),
        "lrBalance": stereo.get("lrBalance"),
        "phase": stereo.get("phaseCorrelation"),
        "bandDb": band_db,
        "chordLabels": labels,
        "stemsPresent": [
            {"id": item.get("id"), "present": item.get("present"), "pan": item.get("pan")}
            for item in present
        ],
        "vocalPresent": vocals.get("present") if vocals else None,
    }


def lyric_lines_from_doc(doc: dict[str, Any]) -> list[dict[str, Any]]:
    payload = ((doc.get("analyses") or {}).get("lyrics") or {}).get("payload") or {}
    lines = payload.get("lines") or []
    out: list[dict[str, Any]] = []
    for line in lines:
        text = str(line.get("text") or "").strip()
        if not text:
            continue
        out.append({"startSec": line.get("startSec"), "text": text})
    return out


def sanitize_reference(snapshot: dict[str, Any]) -> dict[str, Any]:
    """Drop anything that could carry another song's words. Metrics only."""
    allowed = {
        "filename",
        "name",
        "durationSec",
        "bpm",
        "key",
        "scale",
        "lufs",
        "crestDb",
        "truePeakDbtp",
        "width",
        "lrBalance",
        "phase",
        "bandDb",
        "chordLabels",
        "stemsPresent",
        "lyricLines",
        "vocalPresent",
    }
    clean = {key: snapshot[key] for key in allowed if key in snapshot}
    clean.pop("lines", None)
    clean.pop("lyrics", None)
    clean.pop("text", None)
    return clean


def build_messages(
    metrics: dict[str, Any],
    lines: list[dict[str, Any]],
    genre: str | None,
    references: list[dict[str, Any]],
    history: list[dict[str, str]],
) -> list[dict[str, str]]:
    context = {
        "yourMix": metrics,
        "genreLane": genre or "unspecified",
        "yourTranscribedLines": lines,
        "userSuppliedReferenceMetrics": [sanitize_reference(item) for item in references],
        "notes": [
            "yourTranscribedLines are Whisper guesses of this mix, not a published lyric sheet.",
            "userSuppliedReferenceMetrics are numbers only. Do not invent that reference's lyrics.",
        ],
    }
    messages: list[dict[str, str]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {
            "role": "system",
            "content": "Analysis context (JSON):\n" + json.dumps(context, ensure_ascii=False),
        },
    ]
    for item in history[-12:]:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if role in {"user", "assistant"} and content:
            messages.append({"role": role, "content": content})
    return messages


FetchFn = Callable[[str, dict[str, Any], dict[str, str]], dict[str, Any]]


def _redact(text: str) -> str:
    return re.sub(r"sk-[A-Za-z0-9_-]+", "sk-…", text)


def _default_fetch(url: str, body: dict[str, Any], headers: dict[str, str]) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = _redact(exc.read().decode("utf-8", errors="replace"))
        raise RuntimeError(f"Coach model HTTP {exc.code}: {detail[:400]}") from exc


def _split_system(messages: list[dict[str, str]]) -> tuple[str, list[dict[str, str]]]:
    system_parts: list[str] = []
    turns: list[dict[str, str]] = []
    for item in messages:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if not content:
            continue
        if role == "system":
            system_parts.append(content)
        elif role in {"user", "assistant"}:
            turns.append({"role": role, "content": content})
    return "\n\n".join(system_parts), turns


def _anthropic_turns(turns: list[dict[str, str]]) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for turn in turns:
        if not out and turn["role"] != "user":
            continue
        if out and out[-1]["role"] == turn["role"]:
            out[-1]["content"] += "\n\n" + turn["content"]
        else:
            out.append({"role": turn["role"], "content": turn["content"]})
    if not out or out[0]["role"] != "user":
        out.insert(0, {"role": "user", "content": "Please advise on this mix."})
    return out


def _text_from_anthropic(payload: dict[str, Any]) -> str:
    blocks = payload.get("content") or []
    parts: list[str] = []
    for block in blocks:
        if not isinstance(block, dict):
            continue
        text = block.get("text")
        if text:
            parts.append(str(text))
    return "".join(parts).strip()


def complete_chat(messages: list[dict[str, str]], fetch: FetchFn | None = None) -> str:
    key = llm_api_key()
    if not key:
        raise RuntimeError(coach_runtime()["warning"])
    do_fetch = fetch or _default_fetch
    if llm_provider() == "anthropic":
        system, turns = _split_system(messages)
        url = f"{llm_base_url()}/messages"
        headers = {
            "x-api-key": key,
            "anthropic-version": ANTHROPIC_VERSION,
            "Content-Type": "application/json",
        }
        body: dict[str, Any] = {
            "model": llm_model(),
            "max_tokens": 1024,
            "temperature": 0.4,
            "messages": _anthropic_turns(turns),
        }
        if system:
            body["system"] = system
        payload = do_fetch(url, body, headers)
        content = _text_from_anthropic(payload)
        if not content:
            raise RuntimeError("Coach model returned an empty reply")
        return content
    url = f"{llm_base_url()}/chat/completions"
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    body = {
        "model": llm_model(),
        "temperature": 0.4,
        "messages": messages,
    }
    payload = do_fetch(url, body, headers)
    choices = payload.get("choices") or []
    if not choices:
        raise RuntimeError("Coach model returned no choices")
    content = ((choices[0].get("message") or {}).get("content") or "").strip()
    if not content:
        raise RuntimeError("Coach model returned an empty reply")
    return content
