from __future__ import annotations

import numpy as np

from songist_analyze.modules.other_labels import label_other_stem
from songist_analyze.modules.stems import instrumentation_from_stems


def _pluck(sr: int, n: int, f0: float, period: float) -> np.ndarray:
    t = np.arange(n) / sr
    y = np.zeros(n, dtype=np.float32)
    starts = np.arange(0.12, n / sr - 0.2, period)
    for start in starts:
        i0 = int(start * sr)
        env = np.exp(-np.arange(n - i0) / (0.18 * sr))
        burst = np.zeros(n - i0, dtype=np.float32)
        for k in range(1, 8):
            burst += (0.7**k) * np.sin(2 * np.pi * f0 * k * np.arange(n - i0) / sr)
        y[i0:] += (env * burst).astype(np.float32)
    stereo = np.stack([y, y], axis=1)
    peak = np.max(np.abs(stereo)) + 1e-9
    return (0.25 * stereo / peak).astype(np.float32)


def _pad(sr: int, n: int, f0: float) -> np.ndarray:
    t = np.arange(n) / sr
    attack = 1.0 / (1.0 + np.exp(-(t - 0.55) * 10.0))
    y = attack * (
        np.sin(2 * np.pi * f0 * t)
        + 0.35 * np.sin(2 * np.pi * 2 * f0 * t)
        + 0.18 * np.sin(2 * np.pi * 3 * f0 * t)
    )
    stereo = np.stack([y, y], axis=1).astype(np.float32)
    peak = np.max(np.abs(stereo)) + 1e-9
    return (0.22 * stereo / peak).astype(np.float32)


def _noise_hits(sr: int, n: int) -> np.ndarray:
    rng = np.random.default_rng(4)
    y = 0.02 * rng.standard_normal(n)
    for start in np.arange(0.1, n / sr - 0.05, 0.28):
        i0 = int(start * sr)
        hit = rng.standard_normal(int(0.04 * sr))
        env = np.exp(-np.arange(hit.size) / (0.012 * sr))
        y[i0 : i0 + hit.size] += 0.4 * hit * env
    stereo = np.stack([y, y], axis=1).astype(np.float32)
    peak = np.max(np.abs(stereo)) + 1e-9
    return (0.3 * stereo / peak).astype(np.float32)


def _ids(labels: list[dict]) -> list[str]:
    return [item["id"] for item in labels]


def test_plucked_harmonics_label_guitar_or_piano() -> None:
    sr = 22050
    y = _pluck(sr, sr * 4, 110.0, 0.45)
    ids = _ids(label_other_stem(y, sr))
    assert ids, "expected at least one label"
    assert ids[0] in {"guitar", "piano"}


def test_sustained_pad_labels_synth() -> None:
    sr = 22050
    y = _pad(sr, sr * 4, 220.0)
    ids = _ids(label_other_stem(y, sr))
    assert ids, "expected at least one label"
    assert ids[0] in {"synth", "strings"}


def test_noise_hits_label_percussion() -> None:
    sr = 22050
    y = _noise_hits(sr, sr * 3)
    ids = _ids(label_other_stem(y, sr))
    assert ids, "expected at least one label"
    assert ids[0] == "percussion"


def test_four_stem_instrumentation_attaches_other_labels() -> None:
    sr = 22050
    quiet = 0.004 * np.random.default_rng(0).standard_normal((sr * 3, 2)).astype(np.float32)
    other = _pad(sr, sr * 3, 196.0)
    stems = {"vocals": quiet, "drums": quiet, "bass": quiet, "other": other}
    result = instrumentation_from_stems(stems, label_other=True, sample_rate=sr)
    other_item = next(item for item in result["payload"]["present"] if item["id"] == "other")
    assert other_item["labels"]
    assert result["payload"]["otherDisclaimer"]


def test_six_stem_instrumentation_skips_other_labels() -> None:
    n = 2048
    rng = np.random.default_rng(1)
    noise = 0.05 * rng.standard_normal((n, 2)).astype(np.float32)
    stems = {
        "vocals": noise,
        "drums": noise,
        "bass": noise,
        "guitar": noise,
        "piano": noise,
        "other": noise,
    }
    names = ("vocals", "drums", "bass", "guitar", "piano", "other")
    result = instrumentation_from_stems(stems, names, label_other=False, sample_rate=22050)
    ids = [item["id"] for item in result["payload"]["present"]]
    assert ids == list(names)
    other_item = next(item for item in result["payload"]["present"] if item["id"] == "other")
    assert "labels" not in other_item
    assert "otherDisclaimer" not in result["payload"]
