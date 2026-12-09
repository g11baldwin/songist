from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from .config import ANALYSIS_SAMPLE_RATE
from .decode import DecodeError, decode_to_pcm, ensure_duration, probe, sha256_file
from .jobs import job_dir, read_document, set_module_engine_status, update_document
from .modules import chords, frequency, key, loudness, stereo, tempo
from .modules import stems as stems_mod
from .modules import tab as tab_mod


def _fail_module(doc: dict, name: str, message: str) -> None:
    current = doc["analyses"].get(name) or {}
    doc["analyses"][name] = {
        **current,
        "status": "failed",
        "confidence": None,
        "payload": None,
        "error": message,
    }
    set_module_engine_status(doc, name, "failed")


def _start_module(doc: dict, name: str) -> None:
    doc["analyses"][name]["status"] = "running"
    set_module_engine_status(doc, name, "running")


def _apply_stem_bundle(doc: dict, bundle: dict[str, dict]) -> None:
    for name, module in bundle.items():
        doc["analyses"][name] = module
        set_module_engine_status(doc, name, module.get("status", "failed"))


def run_job(job_id: str, original_path: Path) -> None:
    def mark_running(doc: dict) -> None:
        doc["status"] = "running"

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

        update_document(job_id, write_audio)
    except DecodeError as exc:
        message = str(exc)

        def fail_decode(doc: dict, message=message) -> None:
            doc["status"] = "failed"
            doc["error"] = message
            _apply_stem_bundle(doc, stems_mod.failed_stems_modules(message))

        update_document(job_id, fail_decode)
        return
    except Exception as exc:
        message = f"Decode failed: {exc}"

        def fail_decode(doc: dict, message=message) -> None:
            doc["status"] = "failed"
            doc["error"] = message
            _apply_stem_bundle(doc, stems_mod.failed_stems_modules(message))

        update_document(job_id, fail_decode)
        return

    y_mono = np.mean(samples, axis=1)

    def run_named(name: str, fn) -> None:
        update_document(job_id, lambda doc: _start_module(doc, name))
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


def skip_stems(job_id: str, reason: str = "Skipped by user") -> dict:
    stems_mod.request_skip(job_id)

    def mutator(doc: dict, reason=reason) -> None:
        stems = doc["analyses"].get("stems") or {}
        if stems.get("status") in {"complete", "running"}:
            return
        _apply_stem_bundle(doc, stems_mod.skipped_stems_modules(reason))

    return update_document(job_id, mutator)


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
        for name in ("stems", "instrumentation", "vocals"):
            _start_module(current, name)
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
            "Demucs is not installed. pip install -r requirements-stems.txt"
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
        paths = stems_mod.separate_to_wavs(pcm_path, out_dir, runtime["device"], model_name)
        arrays = stems_mod.load_stem_arrays(paths)
        _sr = sf.info(str(paths["vocals"])).samplerate
        names = stems_mod.stem_names_for(model_name)
        stems_module = stems_mod.complete_stems_module(paths, int(_sr), model_name)
        stems_module["requestedModel"] = model_name
        instrumentation = stems_mod.instrumentation_from_stems(
            arrays,
            names,
            label_other=model_name != stems_mod.STEMS_MODEL_6,
            sample_rate=int(_sr),
        )
        vocals = stems_mod.vocals_from_instrumentation(instrumentation)
        try:
            stem_specs = frequency.spectrograms_for_stems(arrays, int(_sr), out_dir)
        except Exception:
            stem_specs = {}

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

        update_document(job_id, save)
        stems_mod.clear_skip(job_id)
    except Exception as exc:
        bundle = stems_mod.failed_stems_modules(str(exc))
        update_document(job_id, lambda current: _apply_stem_bundle(current, bundle))


def start_stem_tab(job_id: str, name: str) -> dict:
    def mark(doc: dict) -> None:
        tabs = doc["analyses"].get("tabs") or tab_mod.empty_tabs_module()
        payload = tabs.get("payload") or {"disclaimer": tab_mod.DISCLAIMER, "stems": {}}
        stem_map = dict(payload.get("stems") or {})
        previous = stem_map.get(name) or {}
        stem_map[name] = {**previous, "status": "running", "stem": name, "error": None}
        tabs["status"] = "running"
        tabs["engine"] = tab_mod.empty_tabs_module()["engine"]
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
