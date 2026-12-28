from __future__ import annotations

import json
import os
import re
import ssl
import urllib.error
import urllib.request
from typing import Any, Callable

MODULE_VERSION = "0.1.3"

_SECRET_RE = re.compile(
    r"(?i)(?:sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+|SONGIST_LLM_API_KEY\s*=\s*\S+|OPENAI_API_KEY\s*=\s*\S+)"
)
_WRAP_QUOTES = frozenset("\"'“”‘’«»‹›")
_SSL_HINT = (
    "Coach could not verify HTTPS to OpenAI (certificate verify failed). "
    "In the analyze venv run pip install certifi, then restart uvicorn. "
    "If this network uses a private CA, also set SONGIST_SSL_CA_FILE to that PEM. "
    "Do not set PYTHONHTTPSVERIFY=0."
)
_HEADER_HINT = (
    "The API key cannot be sent as an HTTP header (often leftover curly quotes). "
    "Re-export OPENAI_API_KEY or SONGIST_LLM_API_KEY without quotes, then restart uvicorn."
)


CRITIQUE_PROMPT = """You are doing a structured critique of the user's own mix.

For each area, say whether it is a weakness or a strength and WHY, citing the JSON numbers and the user's transcribed lines:
- Lyrics: clarity, emotion, specificity (Whisper lines only — never another artist's published lyrics)
- Melody / top line: range, repetition, interest (tab summary if present)
- Rhythm section: pocket/sync (drumPocket) and whether drums, bass, and the rest feel complementary
- Arrangement / instrumentation: missing or crowded stems

Be specific. Do not give a hit-score. Do not invent facts that are not in the JSON."""

SUGGEST_PROMPT = """You are suggesting enhancements so THIS mix can move toward the user's chosen reference metrics (or the genre lane if none).

Cover, with a what / why / how for each:
- Melody line (contour, range, space)
- Lead vocal tonality and presence
- Filter and EQ
- Arrangement

These are mix and writing notes, not a bounced master. Do not invent the reference's lyrics. Do not claim the song will chart."""


class CoachConfigError(RuntimeError):
    """Local env/key problem. The API should return 4xx, not 500."""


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


def unwrap_env_value(raw: str) -> str:
    """Strip BOM, whitespace, and wrapping ascii/unicode quotes from a pasted env value."""
    text = (raw or "").replace("\ufeff", "").strip()
    while text and text[0] in _WRAP_QUOTES:
        text = text[1:].strip()
    while text and text[-1] in _WRAP_QUOTES:
        text = text[:-1].strip()
    return text.replace("\r", "").replace("\n", "").strip()


def llm_api_key() -> str:
    raw = os.environ.get("SONGIST_LLM_API_KEY") or os.environ.get("OPENAI_API_KEY") or ""
    text = unwrap_env_value(raw)
    return "".join(ch for ch in text if ch not in _WRAP_QUOTES)


def llm_base_url() -> str:
    override = unwrap_env_value(os.environ.get("SONGIST_LLM_BASE_URL") or "")
    return (override or "https://api.openai.com/v1").rstrip("/")


def llm_model() -> str:
    return unwrap_env_value(os.environ.get("SONGIST_LLM_MODEL") or "") or "gpt-4o-mini"


def _latin1_ok(value: str) -> bool:
    try:
        value.encode("latin-1")
        return True
    except UnicodeEncodeError:
        return False


def coach_ssl_context() -> ssl.SSLContext:
    """Trust certifi's CA bundle (Mac framework Python often has none). Never disable verify."""
    extra = unwrap_env_value(os.environ.get("SONGIST_SSL_CA_FILE") or "")
    try:
        import certifi

        context = ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        context = ssl.create_default_context()
    if extra:
        context.load_verify_locations(cafile=extra)
    context.verify_mode = ssl.CERT_REQUIRED
    context.check_hostname = True
    return context


def coach_runtime() -> dict[str, Any]:
    key = llm_api_key()
    available = bool(key)
    return {
        "available": available,
        "provider": "openai-compatible",
        "model": llm_model() if available else None,
        "warning": None
        if available
        else "Set SONGIST_LLM_API_KEY (or OPENAI_API_KEY) on the analyze API to enable Coach, then restart uvicorn.",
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
    pocket = (analyses.get("drumPocket") or {}).get("payload") or {}
    tabs = ((analyses.get("tabs") or {}).get("payload") or {}).get("stems") or {}
    melody = None
    for stem_name in ("vocals", "guitar", "other", "bass"):
        notes = ((tabs.get(stem_name) or {}).get("notes") or []) if isinstance(tabs, dict) else []
        if notes:
            midis = [int(n["midi"]) for n in notes if isinstance(n, dict) and "midi" in n]
            if midis:
                melody = {
                    "stem": stem_name,
                    "noteCount": len(midis),
                    "midiLow": min(midis),
                    "midiHigh": max(midis),
                }
                break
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
        "drumPocketMs": pocket.get("meanAbsOffsetMs"),
        "melody": melody,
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
        "melody",
        "drumPocketMs",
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
    mode: str | None = None,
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
    if mode == "critique":
        messages.append({"role": "system", "content": CRITIQUE_PROMPT})
    elif mode == "suggest":
        messages.append({"role": "system", "content": SUGGEST_PROMPT})
    for item in history[-12:]:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if role in {"user", "assistant"} and content:
            messages.append({"role": role, "content": content})
    return messages


FetchFn = Callable[[str, dict[str, Any], dict[str, str]], dict[str, Any]]


def redact_secrets(text: str) -> str:
    return _SECRET_RE.sub("***", text)


def public_error(exc: BaseException) -> str:
    """User-facing Coach failure. Never includes the API key."""
    if isinstance(exc, CoachConfigError):
        return str(exc) or _HEADER_HINT
    if isinstance(exc, (UnicodeEncodeError, UnicodeDecodeError)):
        return _HEADER_HINT
    if _is_ssl_failure(exc):
        return _SSL_HINT
    if isinstance(exc, TimeoutError):
        return "Coach timed out waiting for the model."
    if isinstance(exc, json.JSONDecodeError):
        return "Coach model returned a non-JSON response."
    if isinstance(exc, urllib.error.URLError):
        reason = redact_secrets(str(exc.reason if exc.reason else exc))[:200]
        return f"Coach could not reach the model API ({reason})."
    raw = redact_secrets(str(exc) or exc.__class__.__name__)
    return raw[:400] or "Coach request failed"


def _assert_latin1_headers(headers: dict[str, str]) -> None:
    for name, value in headers.items():
        if not _latin1_ok(name) or not _latin1_ok(value):
            raise CoachConfigError(_HEADER_HINT)


def _is_ssl_failure(exc: BaseException) -> bool:
    if isinstance(exc, ssl.SSLError):
        return True
    reason = getattr(exc, "reason", None)
    if isinstance(reason, (ssl.SSLError, OSError)) and "CERTIFICATE" in str(reason).upper():
        return True
    if isinstance(reason, ssl.SSLError):
        return True
    blob = f"{exc} {reason or ''}".upper()
    return "CERTIFICATE" in blob or "SSL:" in blob or "SSLV3" in blob or "SSL CERT" in blob


def _urlopen(req: urllib.request.Request, context: ssl.SSLContext, timeout: int = 60):
    opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=context))
    return opener.open(req, timeout=timeout)


def _default_fetch(url: str, body: dict[str, Any], headers: dict[str, str]) -> dict[str, Any]:
    _assert_latin1_headers(headers)
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        context = coach_ssl_context()
        with _urlopen(req, context=context, timeout=60) as res:
            return json.loads(res.read().decode("utf-8"))
    except CoachConfigError:
        raise
    except urllib.error.HTTPError as exc:
        detail = redact_secrets(exc.read().decode("utf-8", errors="replace"))
        raise RuntimeError(f"Coach model HTTP {exc.code}: {detail[:400]}") from exc
    except json.JSONDecodeError as exc:
        raise RuntimeError(public_error(exc)) from exc
    except UnicodeEncodeError:
        raise CoachConfigError(_HEADER_HINT) from None
    except (urllib.error.URLError, ssl.SSLCertVerificationError, ssl.SSLError, TimeoutError, OSError) as exc:
        raise RuntimeError(public_error(exc)) from exc
    except Exception as exc:
        raise RuntimeError(public_error(exc)) from exc


def complete_chat(messages: list[dict[str, str]], fetch: FetchFn | None = None) -> str:
    key = llm_api_key()
    if not key:
        raise CoachConfigError(coach_runtime()["warning"] or "Coach is not configured")
    if not _latin1_ok(key):
        raise CoachConfigError(_HEADER_HINT)
    url = f"{llm_base_url()}/chat/completions"
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    }
    _assert_latin1_headers(headers)
    body = {
        "model": llm_model(),
        "temperature": 0.4,
        "messages": messages,
    }
    try:
        payload = (fetch or _default_fetch)(url, body, headers)
    except CoachConfigError:
        raise
    except RuntimeError:
        raise
    except Exception as exc:
        raise RuntimeError(public_error(exc)) from exc
    choices = payload.get("choices") or []
    if not choices:
        raise RuntimeError("Coach model returned no choices")
    content = ((choices[0].get("message") or {}).get("content") or "").strip()
    if not content:
        raise RuntimeError("Coach model returned an empty reply")
    return content
