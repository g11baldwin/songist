from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from .config import ANALYSIS_SAMPLE_RATE
from .decode import DecodeError, decode_to_pcm, ensure_duration, probe, sha256_file
from .jobs import job_dir, set_module_engine_status, update_document
from .modules import chords, frequency, key, loudness, stereo, tempo


def _fail_module(doc: dict, name: str, message: str) -> None:
    doc["analyses"][name] = {
        "status": "failed",
        "confidence": None,
        "engine": None,
        "payload": None,
        "error": message,
    }
    set_module_engine_status(doc, name, "failed")


def _start_module(doc: dict, name: str) -> None:
    doc["analyses"][name]["status"] = "running"
    set_module_engine_status(doc, name, "running")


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
        update_document(
            job_id,
            lambda doc: doc.update({"status": "failed", "error": str(exc)}),
        )
        return
    except Exception as exc:
        update_document(
            job_id,
            lambda doc: doc.update({"status": "failed", "error": f"Decode failed: {exc}"}),
        )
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

    def finish(doc: dict) -> None:
        doc["status"] = "complete"
        doc["error"] = None

    update_document(job_id, finish)
