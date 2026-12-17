from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from .config import ANALYSIS_SAMPLE_RATE, ENGINE_VERSION, STEMS_MISSING_WARNING
from .decode import DecodeError, decode_to_pcm, ensure_duration, probe, sha256_file
from .jobs import (
    job_dir,
    read_document,
    set_module_engine_status,
    set_module_progress,
    update_document,
    utc_now,
)
from .modules import chords, frequency, key, loudness, stereo, tempo
from .modules import lyrics as lyrics_mod
from .modules import stems as stems_mod
from .modules import tab as tab_mod


FAST_PROGRESS = {
    "frequencyTimeline": "Building spectrogram…",
    "tempo": "Estimating tempo…",
    "key": "Estimating key…",
    "stereo": "Measuring stereo image…",
    "loudness": "Measuring loudness…",
    "chords": "Estimating chords…",
}


def _fail_module(doc: dict, name: str, message: str) -> None:
    current = doc["analyses"].get(name) or {}
    doc["analyses"][name] = {
        **current,
        "status": "failed",
        "confidence": None,
        "payload": None,
        "error": message,
        "progress": None,
    }
    set_module_engine_status(doc, name, "failed")


def _start_module(doc: dict, name: str, progress: str | None = None) -> None:
    current = dict(doc["analyses"].get(name) or {})
    current["status"] = "running"
    current["error"] = None
    current["startedAt"] = utc_now()
    current["progress"] = progress
    doc["analyses"][name] = current
    set_module_engine_status(doc, name, "running")


def _note_progress(job_id: str, name: str, label: str) -> None:
    def mutator(doc: dict, name=name, label=label) -> None:
        module = dict(doc["analyses"].get(name) or {})
        if module.get("status") != "running":
            return
        set_module_progress(doc, name, label)

    update_document(job_id, mutator)


def _apply_stem_bundle(doc: dict, bundle: dict[str, dict]) -> None:
    for name, module in bundle.items():
        doc["analyses"][name] = module
        set_module_engine_status(doc, name, module.get("status", "failed"))


def run_job(job_id: str, original_path: Path) -> None:
    def mark_running(doc: dict) -> None:
        doc["status"] = "running"
        _start_module(doc, "decode", "Decoding mix to PCM…")

    update_document(job_id, mark_running)

    try:
        info = probe(original_path)
        if info.get("durationSec") and info["durationSec"] > 8 * 60:
            raise DecodeError(
                f"Track is {info['durationSec']:.1f}s; this demo analyzes up to 8 minutes"
            )
        channels = info.get("channels") or 2
        pcm_path = job_dir(job_id) / "analysis.wav"
        decode_to_pcm(original_path, pcm_path, channels)
        duration = ensure_duration(info, pcm_path)
        samples, sr = sf.read(str(pcm_path), always_2d=True, dtype="float32")
        if sr != ANALYSIS_SAMPLE_RATE:
            raise DecodeError(f"Unexpected sample rate {sr}")
        checksum = sha256_file(original_path)
        out_channels = samples.shape[1]

        def write_audio(doc: dict) -> None:
            doc["audio"].update(
                {
                    "durationSec": round(duration, 3),
                    "sampleRate": int(sr),
                    "channels": int(out_channels),
                    "checksumSha256": checksum,
                }
            )
            decode = dict(doc["analyses"].get("decode") or {})
            decode.update(
                {
                    "status": "complete",
                    "confidence": 1.0,
                    "engine": decode.get("engine") or {"name": "ffmpeg", "version": ENGINE_VERSION},
                    "payload": {"durationSec": round(duration, 3)},
                    "error": None,
                    "progress": None,
                }
            )
            doc["analyses"]["decode"] = decode
            set_module_engine_status(doc, "decode", "complete")

        update_document(job_id, write_audio)
    except DecodeError as exc:
        message = str(exc)

        def fail_decode(doc: dict, message=message) -> None:
            doc["status"] = "failed"
            doc["error"] = message
            _fail_module(doc, "decode", message)
            _apply_stem_bundle(doc, stems_mod.failed_stems_modules(message))

        update_document(job_id, fail_decode)
        return
    except Exception as exc:
        message = f"Decode failed: {exc}"

        def fail_decode(doc: dict, message=message) -> None:
            doc["status"] = "failed"
            doc["error"] = message
            _fail_module(doc, "decode", message)
            _apply_stem_bundle(doc, stems_mod.failed_stems_modules(message))

        update_document(job_id, fail_decode)
        return

    y_mono = np.mean(samples, axis=1)

    def run_named(name: str, fn) -> None:
        update_document(job_id, lambda doc, n=name: _start_module(doc, n, FAST_PROGRESS.get(n)))
        try:
            result = fn()

            def save(doc: dict, result=result, name=name) -> None:
                doc["analyses"][name] = result
                set_module_engine_status(doc, name, result.get("status", "complete"))

            update_document(job_id, save)
        except Exception as exc:
            update_document(job_id, lambda doc: _fail_module(doc, name, str(exc)))

    image_path = job_dir(job_id) / "spectrogram.png"
    run_named("frequencyTimeline", lambda: frequency.analyze(y_mono, sr, image_path))

    tempo_result: dict | None = None

    def run_tempo() -> dict:
        nonlocal tempo_result
        tempo_result = tempo.analyze(y_mono, sr)
        return tempo_result

    run_named("tempo", run_tempo)

    key_result: dict | None = None

    def run_key() -> dict:
        nonlocal key_result
        key_result = key.analyze(y_mono, sr)
        return key_result

    run_named("key", run_key)
    run_named("stereo", lambda: stereo.analyze(samples, sr))
    run_named("loudness", lambda: loudness.analyze(samples, sr))

    beat_times = []
    tonic = None
    scale = None
    if tempo_result and isinstance(tempo_result.get("payload"), dict):
        beat_times = tempo_result["payload"].get("beatTimesSec") or []
    if key_result and isinstance(key_result.get("payload"), dict):
        tonic = key_result["payload"].get("key")
        scale = key_result["payload"].get("scale")

    run_named(
        "chords",
        lambda: chords.analyze(
            y_mono,
            sr,
            beat_times_sec=beat_times,
            key_tonic=tonic,
            key_scale=scale,
        ),
    )

    def finish_fast(doc: dict) -> None:
        doc["status"] = "complete"
        doc["error"] = None

    update_document(job_id, finish_fast)

    runtime = stems_mod.stems_runtime()
    if runtime["available"] and runtime["device"] == "cuda":
        from .workers import submit_stems

        submit_stems(job_id)


def fail_stems_unavailable(job_id: str, message: str, requested_model: str | None = None) -> dict:
    bundle = stems_mod.failed_stems_modules(message)
    if requested_model:
        bundle["stems"]["requestedModel"] = requested_model

    def mutator(doc: dict) -> None:
        _apply_stem_bundle(doc, bundle)

    return update_document(job_id, mutator)


def fail_lyrics_unavailable(job_id: str, message: str) -> dict:
    def mutator(doc: dict) -> None:
        _apply_lyrics(doc, lyrics_mod.failed_lyrics_module(message))

    return update_document(job_id, mutator)


def _edited_lyrics_payload(current: dict, lines: list[dict], text: str | None) -> dict:
    payload = dict(current)
    cleaned: list[dict] = []
    for item in lines:
        start = float(item.get("startSec") or 0.0)
        end = float(item.get("endSec") or start)
        if end < start:
            end = start
        cleaned.append(
            {
                "startSec": round(start, 3),
                "endSec": round(end, 3),
                "text": str(item.get("text") or "").replace("\n", " ").strip(),
            }
        )
    payload["lines"] = cleaned
    joined = " ".join(line["text"] for line in cleaned if line["text"]).strip()
    payload["text"] = (text or "").strip() or joined or str(payload.get("text") or "")
    payload["edited"] = True
    return payload


def _stamp_edited_lyrics(doc: dict, payload: dict) -> bool:
    lyrics = dict(doc.get("analyses", {}).get("lyrics") or {})
    if lyrics.get("status") != "complete" or not isinstance(lyrics.get("payload"), dict):
        return False
    lyrics["payload"] = {**lyrics["payload"], **payload, "edited": True}
    lyrics["error"] = None
    _apply_lyrics(doc, lyrics)
    return True


def save_lyric_edits(job_id: str, lines: list[dict], text: str | None = None) -> dict:
    """Write Whisper-line fixes onto this job and every stored copy of the same mix."""
    doc = read_document(job_id)
    if doc is None:
        raise KeyError(job_id)
    lyrics = (doc.get("analyses") or {}).get("lyrics") or {}
    if lyrics.get("status") != "complete" or not isinstance(lyrics.get("payload"), dict):
        raise ValueError("Lyrics are not captured yet")
    payload = _edited_lyrics_payload(lyrics["payload"], lines, text)

    def mutator(current: dict, payload=payload) -> None:
        if not _stamp_edited_lyrics(current, payload):
            raise ValueError("Lyrics are not captured yet")

    update_document(job_id, mutator)
    from .library import matching_job_dir_names

    for name in matching_job_dir_names(job_id):
        if name == job_id:
            continue
        copy = read_document(name)
        if copy is None:
            continue
        copy_lyrics = (copy.get("analyses") or {}).get("lyrics") or {}
        if copy_lyrics.get("status") != "complete" or not isinstance(copy_lyrics.get("payload"), dict):
            continue
        update_document(name, lambda current, payload=payload: _stamp_edited_lyrics(current, payload))
    saved = read_document(job_id)
    if saved is None:
        raise KeyError(job_id)
    return saved


def skip_stems(job_id: str, reason: str = "Skipped by user") -> dict:
    stems_mod.request_skip(job_id)

    def mutator(doc: dict, reason=reason) -> None:
        stems = doc["analyses"].get("stems") or {}
        if stems.get("status") in {"complete", "running"}:
            return
        _apply_stem_bundle(doc, stems_mod.skipped_stems_modules(reason))
        _skip_lyrics_if_open(doc, "Stems were skipped")

    return update_document(job_id, mutator)


def _skip_lyrics_if_open(doc: dict, reason: str) -> None:
    lyrics = doc["analyses"].get("lyrics") or {}
    if lyrics.get("status") in {"complete", "running"}:
        return
    doc["analyses"]["lyrics"] = lyrics_mod.skipped_lyrics_module(reason)
    set_module_engine_status(doc, "lyrics", "skipped")


def _prepare_lyrics_after_vocals(doc: dict, vocals: dict) -> None:
    lyrics = doc["analyses"].get("lyrics") or lyrics_mod.pending_lyrics_module()
    if lyrics.get("status") in {"complete", "running"}:
        return
    present = bool((vocals.get("payload") or {}).get("present"))
    if not present:
        _skip_lyrics_if_open(doc, "No singing detected on the vocal stem")
        return
    runtime = lyrics_mod.lyrics_runtime()
    if not runtime["available"]:
        _apply_lyrics(doc, lyrics_mod.failed_lyrics_module(runtime["warning"] or "Whisper is not installed"))
        return
    doc["analyses"]["lyrics"] = lyrics
    lyrics["status"] = "running"
    lyrics["error"] = None
    lyrics["startedAt"] = utc_now()
    lyrics["progress"] = "Transcribing sung lyrics with Whisper…"
    lyrics["engine"] = lyrics_mod.pending_lyrics_module()["engine"]
    set_module_engine_status(doc, "lyrics", "running")


def skip_lyrics(job_id: str, reason: str) -> dict:
    def mutator(doc: dict, reason=reason) -> None:
        _skip_lyrics_if_open(doc, reason)

    return update_document(job_id, mutator)


def start_lyrics(job_id: str) -> dict:
    def mark(doc: dict) -> None:
        lyrics = dict(doc["analyses"].get("lyrics") or lyrics_mod.pending_lyrics_module())
        if lyrics.get("status") in {"complete", "running"}:
            return
        lyrics["status"] = "running"
        lyrics["error"] = None
        lyrics["startedAt"] = utc_now()
        lyrics["progress"] = "Transcribing sung lyrics with Whisper…"
        lyrics["engine"] = lyrics_mod.pending_lyrics_module()["engine"]
        doc["analyses"]["lyrics"] = lyrics
        set_module_engine_status(doc, "lyrics", "running")

    return update_document(job_id, mark)


def run_stems_job(job_id: str) -> None:
    if stems_mod.skip_requested(job_id):
        skip_stems(job_id)
        return

    doc = None

    def mark_running(current: dict) -> None:
        nonlocal doc
        doc = current
        stems = current["analyses"].get("stems") or {}
        requested = stems.get("requestedModel") or stems_mod.STEMS_MODEL
        current_model = ((stems.get("payload") or {}).get("model")) or stems_mod.STEMS_MODEL
        if stems.get("status") == "complete" and current_model == requested:
            return
        stem_n = len(stems_mod.stem_names_for(requested))
        for name in ("stems", "instrumentation", "vocals"):
            label = f"Starting {stem_n}-stem {requested}…" if name == "stems" else None
            _start_module(current, name, label)
        current["analyses"]["stems"]["requestedModel"] = requested
        engine = dict(current["analyses"]["stems"].get("engine") or {})
        engine["name"] = requested
        current["analyses"]["stems"]["engine"] = engine

    update_document(job_id, mark_running)
    if doc is None:
        return
    stems = doc["analyses"].get("stems") or {}
    if stems.get("status") == "complete":
        return
    if stems_mod.skip_requested(job_id):
        skip_stems(job_id)
        return

    runtime = stems_mod.stems_runtime()
    if not runtime["available"]:
        bundle = stems_mod.failed_stems_modules(
            runtime["warning"] or STEMS_MISSING_WARNING
        )
        update_document(job_id, lambda current: _apply_stem_bundle(current, bundle))
        return

    pcm_path = job_dir(job_id) / "analysis.wav"
    if not pcm_path.exists():
        bundle = stems_mod.failed_stems_modules("Decoded analysis.wav is missing")
        update_document(job_id, lambda current: _apply_stem_bundle(current, bundle))
        return

    try:
        out_dir = job_dir(job_id) / "stems"
        if stems_mod.skip_requested(job_id):
            skip_stems(job_id)
            return
        model_name = stems.get("requestedModel") or stems_mod.STEMS_MODEL
        names = stems_mod.stem_names_for(model_name)

        def note(label: str) -> None:
            _note_progress(job_id, "stems", label)

        paths = stems_mod.separate_to_wavs(
            pcm_path,
            out_dir,
            runtime["device"],
            model_name,
            on_progress=note,
        )
        note("Measuring stem energy…")
        arrays = stems_mod.load_stem_arrays(paths)
        _sr = sf.info(str(paths["vocals"])).samplerate
        stems_module = stems_mod.complete_stems_module(paths, int(_sr), model_name)
        stems_module["requestedModel"] = model_name
        instrumentation = stems_mod.instrumentation_from_stems(
            arrays,
            names,
            label_other=model_name != stems_mod.STEMS_MODEL_6,
            sample_rate=int(_sr),
        )
        vocals = stems_mod.vocals_from_instrumentation(instrumentation)
        note("Building stem spectrograms…")
        try:
            stem_specs = frequency.spectrograms_for_stems(arrays, int(_sr), out_dir)
        except Exception:
            stem_specs = {}

        queued_lyrics = {"go": False}

        def save(current: dict) -> None:
            current["analyses"]["stems"] = stems_module
            current["analyses"]["instrumentation"] = instrumentation
            current["analyses"]["vocals"] = vocals
            if stem_specs:
                current["analyses"]["frequencyTimeline"] = frequency.merge_stem_payloads(
                    current["analyses"].get("frequencyTimeline"),
                    stem_specs,
                )
            drums_item = next(
                (item for item in (instrumentation.get("payload") or {}).get("present") or [] if item.get("id") == "drums"),
                None,
            )
            mix_tempo = current["analyses"].get("tempo")
            drums = arrays.get("drums")
            if (
                drums_item
                and drums_item.get("present")
                and mix_tempo
                and mix_tempo.get("status") == "complete"
                and drums is not None
            ):
                current["analyses"]["tempo"] = tempo.refine_with_drums(mix_tempo, drums, int(_sr))
                set_module_engine_status(current, "tempo", current["analyses"]["tempo"].get("status", "complete"))
            set_module_engine_status(current, "stems", "complete")
            set_module_engine_status(current, "instrumentation", "complete")
            set_module_engine_status(current, "vocals", "complete")
            before = (current["analyses"].get("lyrics") or {}).get("status")
            _prepare_lyrics_after_vocals(current, vocals)
            after = (current["analyses"].get("lyrics") or {}).get("status")
            queued_lyrics["go"] = before != "running" and after == "running"

        update_document(job_id, save)
        stems_mod.clear_skip(job_id)
        if queued_lyrics["go"]:
            from .workers import submit_lyrics

            submit_lyrics(job_id)
    except Exception as exc:
        bundle = stems_mod.failed_stems_modules(str(exc))

        def fail(current: dict, bundle=bundle) -> None:
            _apply_stem_bundle(current, bundle)
            _skip_lyrics_if_open(current, "Stems failed")

        update_document(job_id, fail)


def start_stem_tab(job_id: str, name: str) -> dict:
    def mark(doc: dict) -> None:
        tabs = doc["analyses"].get("tabs") or tab_mod.empty_tabs_module()
        payload = tabs.get("payload") or {"disclaimer": tab_mod.DISCLAIMER, "stems": {}}
        stem_map = dict(payload.get("stems") or {})
        previous = stem_map.get(name) or {}
        stem_map[name] = {**previous, "status": "running", "stem": name, "error": None}
        tabs["status"] = "running"
        tabs["engine"] = tab_mod.empty_tabs_module()["engine"]
        tabs["startedAt"] = utc_now()
        tabs["progress"] = f"Estimating {name} tab…"
        tabs["payload"] = {"disclaimer": tab_mod.DISCLAIMER, "stems": stem_map}
        doc["analyses"]["tabs"] = tabs
        set_module_engine_status(doc, "tabs", "running")

    return update_document(job_id, mark)


def _store_stem_tab(doc: dict, name: str, result: dict) -> None:
    tabs = doc["analyses"].get("tabs") or tab_mod.empty_tabs_module()
    payload = tabs.get("payload") or {"disclaimer": tab_mod.DISCLAIMER, "stems": {}}
    stems = {**(payload.get("stems") or {}), name: result}
    still_running = any((item or {}).get("status") == "running" for item in stems.values())
    confs = [
        item.get("confidence")
        for item in stems.values()
        if isinstance(item, dict) and item.get("status") == "complete" and isinstance(item.get("confidence"), (int, float))
    ]
    tabs["payload"] = {"disclaimer": tab_mod.DISCLAIMER, "stems": stems}
    tabs["status"] = "running" if still_running else "complete"
    tabs["confidence"] = round(float(sum(confs) / len(confs)), 3) if confs else None
    tabs["engine"] = tab_mod.empty_tabs_module()["engine"]
    doc["analyses"]["tabs"] = tabs
    set_module_engine_status(doc, "tabs", tabs["status"])


def run_stem_tab(job_id: str, name: str) -> None:
    path = job_dir(job_id) / "stems" / f"{name}.wav"
    try:
        current = read_document(job_id) or {}
        beat_times: list[float] = []
        tempo = (current.get("analyses") or {}).get("tempo") or {}
        if isinstance(tempo.get("payload"), dict):
            beat_times = tempo["payload"].get("beatTimesSec") or []
        if not path.exists():
            result = tab_mod.skipped_stem(name, "Stem WAV is not on disk")
        else:
            result = tab_mod.analyze_stem_file(path, name, beat_times_sec=beat_times)
    except Exception as exc:
        result = {
            "status": "failed",
            "stem": name,
            "instrument": None,
            "strings": [],
            "notes": [],
            "error": str(exc),
        }
    update_document(job_id, lambda doc, n=name, r=result: _store_stem_tab(doc, n, r))


def run_lyrics_job(job_id: str) -> None:
    def mark_running(doc: dict) -> None:
        lyrics = doc["analyses"].get("lyrics") or lyrics_mod.pending_lyrics_module()
        if lyrics.get("status") == "complete":
            return
        doc["analyses"]["lyrics"] = lyrics
        _start_module(doc, "lyrics", "Transcribing sung lyrics with Whisper…")

    update_document(job_id, mark_running)
    doc = read_document(job_id) or {}
    lyrics = (doc.get("analyses") or {}).get("lyrics") or {}
    if lyrics.get("status") == "complete":
        return

    vocals = (doc.get("analyses") or {}).get("vocals") or {}
    present = bool((vocals.get("payload") or {}).get("present"))
    if vocals.get("status") != "complete" or not present:
        skip_lyrics(job_id, "No singing detected on the vocal stem")
        return

    path = job_dir(job_id) / "stems" / "vocals.wav"
    if not path.exists():
        update_document(
            job_id,
            lambda current: _apply_lyrics(current, lyrics_mod.failed_lyrics_module("Vocal stem WAV is not on disk")),
        )
        return

    runtime = lyrics_mod.lyrics_runtime()
    try:
        result = lyrics_mod.transcribe_vocal_wav(path, runtime["device"])
        payload = result.get("payload") or {}
        if not payload.get("text") and not payload.get("lines"):
            result = lyrics_mod.skipped_lyrics_module("No words transcribed from the vocal stem")
    except Exception as exc:
        result = lyrics_mod.failed_lyrics_module(str(exc))
    update_document(job_id, lambda current, r=result: _apply_lyrics(current, r))


def _apply_lyrics(doc: dict, module: dict) -> None:
    doc["analyses"]["lyrics"] = module
    set_module_engine_status(doc, "lyrics", module.get("status", "failed"))
