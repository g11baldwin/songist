from __future__ import annotations

import numpy as np
import pyloudnorm as pyln
from scipy.signal import resample_poly

from ..config import MODULE_VERSION


def _true_peak_dbtp(samples: np.ndarray, sr: int) -> float:
    peak = 0.0
    up_factor = 4
    for ch in range(samples.shape[1]):
        oversampled = resample_poly(samples[:, ch], up_factor, 1)
        peak = max(peak, float(np.max(np.abs(oversampled))))
    if peak <= 0:
        return -np.inf
    return float(20.0 * np.log10(peak + 1e-12))


def analyze(samples: np.ndarray, sr: int) -> dict:
    data = np.asarray(samples, dtype=np.float64)
    meter = pyln.Meter(sr)
    try:
        integrated = float(meter.integrated_loudness(data))
    except Exception:
        integrated = float("-inf")
    if not np.isfinite(integrated):
        integrated_out = None
    else:
        integrated_out = round(integrated, 2)

    true_peak = _true_peak_dbtp(data, sr)
    true_peak_out = None if not np.isfinite(true_peak) else round(true_peak, 2)

    rms = float(np.sqrt(np.mean(np.square(data))))
    rms_db = 20.0 * np.log10(rms + 1e-12)
    rms_out = None if rms <= 0 else round(rms_db, 2)
    crest_out = None
    if true_peak_out is not None and rms_out is not None:
        crest_out = round(true_peak_out - rms_out, 2)

    return {
        "status": "complete",
        "confidence": 1.0,
        "engine": {"name": "pyloudnorm", "version": getattr(pyln, "__version__", "0.2.0")},
        "payload": {
            "integratedLufs": integrated_out,
            "truePeakDbtp": true_peak_out,
            "rmsDb": rms_out,
            "crestDb": crest_out,
        },
    }
