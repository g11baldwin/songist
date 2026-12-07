from __future__ import annotations

import numpy as np

from songist_analyze.modules.stems import (
    delay_ms_vs_reference,
    instrumentation_from_stems,
    pan_from_samples,
    reverb_amount,
    spectral_height,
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


def test_delayed_click_has_positive_delay_ms() -> None:
    sr = 44100
    n = sr
    click = np.zeros((n, 2), dtype=np.float32)
    click[1000:1200] = 0.8
    delayed = np.zeros_like(click)
    lag = int(0.02 * sr)
    delayed[1000 + lag : 1200 + lag] = 0.8
    ms = delay_ms_vs_reference(delayed, click, sr)
    assert 12.0 < ms < 28.0


def test_reverb_tail_is_wetter_than_dry_click() -> None:
    sr = 44100
    n = sr
    dry = np.zeros((n, 2), dtype=np.float32)
    dry[2000:2100] = 0.9
    wet = dry.copy()
    t = np.arange(n - 2100) / sr
    tail = (0.35 * np.exp(-t * 8.0) * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    wet[2100:, 0] += tail
    wet[2100:, 1] += tail
    assert reverb_amount(wet, sr) > reverb_amount(dry, sr) + 0.08


def test_high_sine_is_taller_than_bass_sine() -> None:
    sr = 44100
    n = sr
    t = np.arange(n) / sr
    bass = np.stack([0.3 * np.sin(2 * np.pi * 80 * t)] * 2, axis=1).astype(np.float32)
    air = np.stack([0.3 * np.sin(2 * np.pi * 4000 * t)] * 2, axis=1).astype(np.float32)
    assert spectral_height(air, sr) > spectral_height(bass, sr) + 0.25


def test_instrumentation_includes_stage_axes() -> None:
    n = 22050
    rng = np.random.default_rng(4)
    stems = {
        name: 0.1 * rng.standard_normal((n, 2)).astype(np.float32)
        for name in ("vocals", "drums", "bass", "other")
    }
    mix = sum(stems.values())
    payload = instrumentation_from_stems(stems, mix=mix, sr=22050)["payload"]
    item = payload["present"][0]
    assert "pan" in item and "depth" in item and "height" in item and "delayMs" in item
    assert payload["stage"]["z"] == "depth"


def test_delayed_click_has_positive_delay_ms() -> None:
    sr = 44100
    n = sr
    click = np.zeros((n, 2), dtype=np.float32)
    click[1000:1200] = 0.8
    delayed = np.zeros_like(click)
    lag = int(0.02 * sr)
    delayed[1000 + lag : 1200 + lag] = 0.8
    ms = delay_ms_vs_reference(delayed, click, sr)
    assert 12.0 < ms < 28.0


def test_reverb_tail_is_wetter_than_dry_click() -> None:
    sr = 44100
    n = sr
    dry = np.zeros((n, 2), dtype=np.float32)
    dry[2000:2100] = 0.9
    wet = dry.copy()
    t = np.arange(n - 2100) / sr
    tail = (0.35 * np.exp(-t * 8.0) * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    wet[2100:, 0] += tail
    wet[2100:, 1] += tail
    assert reverb_amount(wet, sr) > reverb_amount(dry, sr) + 0.08


def test_high_sine_is_taller_than_bass_sine() -> None:
    sr = 44100
    n = sr
    t = np.arange(n) / sr
    bass = np.stack([0.3 * np.sin(2 * np.pi * 80 * t)] * 2, axis=1).astype(np.float32)
    air = np.stack([0.3 * np.sin(2 * np.pi * 4000 * t)] * 2, axis=1).astype(np.float32)
    assert spectral_height(air, sr) > spectral_height(bass, sr) + 0.25


def test_instrumentation_includes_stage_axes() -> None:
    n = 22050
    rng = np.random.default_rng(4)
    stems = {
        name: 0.1 * rng.standard_normal((n, 2)).astype(np.float32)
        for name in ("vocals", "drums", "bass", "other")
    }
    mix = sum(stems.values())
    payload = instrumentation_from_stems(stems, mix=mix, sr=22050)["payload"]
    item = payload["present"][0]
    assert "pan" in item and "depth" in item and "height" in item and "delayMs" in item
    assert payload["stage"]["z"] == "depth"
