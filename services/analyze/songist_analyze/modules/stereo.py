"""Overall mid/side stereo image of a mix.

``width`` is side energy as a fraction of mid + side energy::

    mid  = 0.5 * (L + R)
    side = 0.5 * (L - R)
    width = E[side²] / (E[side²] + E[mid²])

It is unitless in ``[0, 1]``:

- ``0`` — identical left and right (dual-mono)
- ``~0.02–0.15`` — typical commercial mix (kick, bass, vocal in the center)
- ``0.5`` — uncorrelated L/R at equal level, or a hard-panned mono source
- ``1`` — left is the inverted right (anti-phase)

Centered mixes correctly report near-zero width. That is not a bug: most of
the energy in a pop/rock mix is mid, so the side share is a few percent.

``lrBalance`` is overall loudness, not per-instrument pan::

    (R_rms - L_rms) / (R_rms + L_rms)

Range ``[-1, 1]``: ``-1`` only left, ``0`` even, ``+1`` only right. Typical mixes sit near ``0``.

``phaseCorrelation`` is Pearson correlation of L and R, range ``[-1, 1]``:
``+1`` same waveform, ``0`` unrelated, ``-1`` one channel inverted. Typical mixes
are ``+0.8`` to ``+1``. High phase and low width usually travel together.

These three numbers describe the uploaded mix. They are not processors.
"""

from __future__ import annotations

import numpy as np

from ..config import BAND_POINTS, HOP_LENGTH, MODULE_VERSION


def _rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x))))


def _downsample(arr: np.ndarray, max_points: int) -> list[float]:
    if arr.size <= max_points:
        values = arr
    else:
        idx = np.linspace(0, arr.size - 1, max_points).astype(np.int32)
        values = arr[idx]
    return [round(float(v), 3) for v in values]


def analyze(samples: np.ndarray, sr: int) -> dict:
    channels = samples.shape[1]
    engine = {"name": "ms-lr", "version": MODULE_VERSION}
    if channels < 2:
        return {
            "status": "complete",
            "confidence": 1.0,
            "engine": engine,
            "payload": {
                "width": None,
                "lrBalance": None,
                "phaseCorrelation": None,
                "panOverTime": None,
                "channels": 1,
            },
        }

    left = samples[:, 0]
    right = samples[:, 1]
    mid = 0.5 * (left + right)
    side = 0.5 * (left - right)
    mid_e = float(np.mean(np.square(mid)))
    side_e = float(np.mean(np.square(side)))
    width = side_e / (side_e + mid_e + 1e-12)

    l_rms = _rms(left)
    r_rms = _rms(right)
    lr_balance = (r_rms - l_rms) / (r_rms + l_rms + 1e-12)

    if left.size > 1:
        corr = float(np.corrcoef(left, right)[0, 1])
        if not np.isfinite(corr):
            corr = 0.0
    else:
        corr = 1.0

    hop = max(HOP_LENGTH, int(sr * 0.05))
    n_frames = 1 + (len(left) - 1) // hop
    pan = np.zeros(n_frames, dtype=np.float32)
    for i in range(n_frames):
        start = i * hop
        end = min(len(left), start + hop)
        l_e = float(np.mean(np.square(left[start:end])))
        r_e = float(np.mean(np.square(right[start:end])))
        pan[i] = (r_e - l_e) / (r_e + l_e + 1e-12)

    return {
        "status": "complete",
        "confidence": 0.9,
        "engine": engine,
        "payload": {
            "width": round(width, 3),
            "lrBalance": round(lr_balance, 3),
            "phaseCorrelation": round(corr, 3),
            "panOverTime": _downsample(pan, BAND_POINTS),
            "channels": 2,
        },
    }
