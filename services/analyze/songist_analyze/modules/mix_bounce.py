"""Mid/side width and L/R balance for an evaluation bounce.

These processors do not rewrite analysis.json. The stereo card still
describes the uploaded mix. ``widthGain`` 1 and ``lrBalance`` 0 leave
the image unchanged (aside from optional peak protection).
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

WIDTH_GAIN_MIN = 0.0
WIDTH_GAIN_MAX = 3.0
LR_MIN = -1.0
LR_MAX = 1.0


def clamp_width_gain(value: float) -> float:
    return float(min(WIDTH_GAIN_MAX, max(WIDTH_GAIN_MIN, value)))


def clamp_lr_balance(value: float) -> float:
    return float(min(LR_MAX, max(LR_MIN, value)))


def bounce_wav_path(job: Path) -> Path | None:
    mix = job / "analysis.wav"
    if mix.is_file():
        return mix
    return None


def _rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x))))


def snapshot(samples: np.ndarray) -> dict:
    """Whole-file width / L/R / phase — same identities as the stereo card."""
    if samples.ndim != 2 or samples.shape[1] < 2:
        return {"width": None, "lrBalance": None, "phaseCorrelation": None, "channels": int(samples.shape[1] if samples.ndim == 2 else 1)}
    left = samples[:, 0].astype(np.float32, copy=False)
    right = samples[:, 1].astype(np.float32, copy=False)
    mid = 0.5 * (left + right)
    side = 0.5 * (left - right)
    mid_e = float(np.mean(np.square(mid)))
    side_e = float(np.mean(np.square(side)))
    width = side_e / (side_e + mid_e + 1e-12)
    l_rms = _rms(left)
    r_rms = _rms(right)
    lr_balance = (r_rms - l_rms) / (l_rms + r_rms + 1e-12)
    if left.size > 1 and l_rms > 1e-12 and r_rms > 1e-12:
        corr = float(np.corrcoef(left, right)[0, 1])
        if not np.isfinite(corr):
            corr = 0.0
    elif l_rms <= 1e-12 and r_rms <= 1e-12:
        corr = 1.0
    else:
        corr = 0.0
    return {
        "width": round(width, 3),
        "lrBalance": round(lr_balance, 3),
        "phaseCorrelation": round(corr, 3),
        "channels": 2,
    }


def apply_stereo(
    samples: np.ndarray,
    width_gain: float = 1.0,
    lr_balance: float = 0.0,
    *,
    peak_protect: bool = True,
) -> tuple[np.ndarray, dict]:
    """Return processed stereo PCM and bounce metadata.

    ``width_gain`` multiplies side: 0 is dual-mono, 1 is unchanged, 2 doubles side.
    ``lr_balance`` extra lean in ``[-1, 1]``: 0 unchanged, -1 mute right, +1 mute left.
    """
    if samples.ndim != 2 or samples.shape[1] < 2:
        raise ValueError("Need a stereo mix to bounce")
    gain = clamp_width_gain(float(width_gain))
    balance = clamp_lr_balance(float(lr_balance))
    left = samples[:, 0].astype(np.float32, copy=True)
    right = samples[:, 1].astype(np.float32, copy=True)
    mid = 0.5 * (left + right)
    side = 0.5 * (left - right)
    left_p = mid + gain * side
    right_p = mid - gain * side
    gain_l = 1.0 - max(balance, 0.0)
    gain_r = 1.0 + min(balance, 0.0)
    left_p *= gain_l
    right_p *= gain_r
    out = np.stack([left_p, right_p], axis=1)
    peak = float(np.max(np.abs(out))) if out.size else 0.0
    scale = 1.0
    peak_scaled = False
    if peak_protect and peak > 1.0:
        scale = 1.0 / peak
        out *= scale
        peak_scaled = True
        peak = 1.0
    info = {
        "widthGain": round(gain, 4),
        "lrBalance": round(balance, 4),
        "peakScaled": peak_scaled,
        "peak": round(peak, 4),
        "scale": round(scale, 4),
    }
    return out.astype(np.float32), info
