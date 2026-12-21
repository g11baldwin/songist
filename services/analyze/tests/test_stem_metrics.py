from __future__ import annotations

import numpy as np

from songist_analyze.modules.stems import (
    instrumentation_from_stems,
    match_stem_length,
    normalize_stem_model,
    pan_from_samples,
    requested_stem_model,
    vocals_from_instrumentation,
)


def test_hard_pan_left_is_near_minus_one() -> None:
    n = 44100
    samples = np.zeros((n, 2), dtype=np.float32)
    samples[:, 0] = 0.2 * np.random.default_rng(0).standard_normal(n)
    assert pan_from_samples(samples) < -0.85


def test_centered_signal_is_near_zero() -> None:
    n = 44100
    tone = 0.2 * np.sin(2 * np.pi * 440 * np.arange(n) / 44100).astype(np.float32)
    samples = np.stack([tone, tone], axis=1)
    assert abs(pan_from_samples(samples)) < 0.05


def test_vocal_present_from_vocal_stem_energy() -> None:
    n = 22050
    rng = np.random.default_rng(1)
    vocals = 0.15 * rng.standard_normal((n, 2)).astype(np.float32)
    quiet = 0.005 * rng.standard_normal((n, 2)).astype(np.float32)
    stems = {
        "vocals": vocals,
        "drums": quiet,
        "bass": quiet,
        "other": quiet,
    }
    instrumentation = instrumentation_from_stems(stems)
    vocals_mod = vocals_from_instrumentation(instrumentation)
    assert vocals_mod["payload"]["present"] is True
    assert vocals_mod["payload"]["label"] == "vocal"
    vocal_item = instrumentation["payload"]["present"][0]
    assert vocal_item["id"] == "vocals"
    assert vocal_item["present"] is True


def test_instrumental_when_vocal_stem_is_leakage() -> None:
    n = 22050
    rng = np.random.default_rng(2)
    leakage = 0.004 * rng.standard_normal((n, 2)).astype(np.float32)
    drums = 0.12 * rng.standard_normal((n, 2)).astype(np.float32)
    bass = 0.08 * rng.standard_normal((n, 2)).astype(np.float32)
    other = 0.1 * rng.standard_normal((n, 2)).astype(np.float32)
    stems = {"vocals": leakage, "drums": drums, "bass": bass, "other": other}
    vocals_mod = vocals_from_instrumentation(instrumentation_from_stems(stems))
    assert vocals_mod["payload"]["present"] is False
    assert vocals_mod["payload"]["label"] == "instrumental"


def test_sparse_vocal_burst_counts_as_present() -> None:
    n = 44100
    rng = np.random.default_rng(3)
    vocals = 0.002 * rng.standard_normal((n, 2)).astype(np.float32)
    vocals[20000:32000] = 0.2 * rng.standard_normal((12000, 2)).astype(np.float32)
    quiet = 0.05 * rng.standard_normal((n, 2)).astype(np.float32)
    stems = {"vocals": vocals, "drums": quiet, "bass": quiet, "other": quiet}
    vocals_mod = vocals_from_instrumentation(instrumentation_from_stems(stems))
    assert vocals_mod["payload"]["present"] is True
    assert vocals_mod["payload"]["label"] == "vocal"


def test_match_stem_length_keeps_full_mix() -> None:
    sr = 44100
    mix_n = sr * 20
    audio = np.ones((mix_n, 2), dtype=np.float32)
    out = match_stem_length(audio, mix_n, sr)
    assert out.shape[0] == mix_n


def test_match_stem_length_rejects_one_htdemucs_chunk() -> None:
    sr = 44100
    chunk = np.ones((int(sr * 7.8), 2), dtype=np.float32)
    try:
        match_stem_length(chunk, sr * 83, sr)
    except RuntimeError as exc:
        assert "7.8s" in str(exc) or "transformer chunk" in str(exc)
    else:
        raise AssertionError("expected short stem to fail")


def test_match_stem_length_rejects_twenty_second_partial() -> None:
    sr = 44100
    chunk = np.ones((sr * 20, 2), dtype=np.float32)
    try:
        match_stem_length(chunk, sr * 83, sr)
    except RuntimeError as exc:
        assert "20.0s" in str(exc) or "transformer chunk" in str(exc)
    else:
        raise AssertionError("expected 20s stem vs full mix to fail")


def test_match_stem_length_trims_overrun() -> None:
    sr = 44100
    audio = np.ones((sr * 10 + 50, 2), dtype=np.float32)
    out = match_stem_length(audio, sr * 10, sr)
    assert out.shape[0] == sr * 10


def test_normalize_stem_model() -> None:
    assert normalize_stem_model(None) == "htdemucs"
    assert normalize_stem_model("htdemucs") == "htdemucs"
    assert normalize_stem_model("htdemucs_6s") == "htdemucs_6s"
    try:
        normalize_stem_model("mdx")
        raise AssertionError("expected ValueError")
    except ValueError:
        pass


def test_requested_stem_model_prefers_json_body() -> None:
    assert requested_stem_model("htdemucs", "htdemucs_6s") == "htdemucs_6s"
    assert requested_stem_model("htdemucs_6s", None) == "htdemucs_6s"
    assert requested_stem_model(None, None) == "htdemucs"

