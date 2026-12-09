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

``widthByBand`` is the same width metric inside each frequency band. A common
great-mix pattern is near-mono sub/bass and more side in presence/air.

These numbers describe the uploaded mix. They are not processors.
"""

from __future__ import annotations

import librosa
import numpy as np

from ..config import BAND_POINTS, BANDS, FFT_SIZE, HOP_LENGTH, MODULE_VERSION

GONIO_SIZE = 36
GONIO_SAMPLES = 12000


def _rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(x))))


def _downsample(arr: np.ndarray, max_points: int) -> np.ndarray:
    if arr.size <= max_points:
        return arr
    idx = np.linspace(0, arr.size - 1, max_points).astype(np.int32)
    return arr[idx]


def _downsample_list(arr: np.ndarray, max_points: int, digits: int = 3) -> list[float]:
    return [round(float(v), digits) for v in _downsample(arr, max_points)]


def _framed(channel: np.ndarray, hop: int) -> np.ndarray:
    n_frames = max(1, 1 + (len(channel) - 1) // hop)
    pad = n_frames * hop - len(channel)
    if pad > 0:
        channel = np.pad(channel, (0, pad))
    return channel[: n_frames * hop].reshape(n_frames, hop)


def _series(left: np.ndarray, right: np.ndarray, hop: int) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    lf = _framed(left, hop)
    rf = _framed(right, hop)
    l_e = np.mean(np.square(lf), axis=1)
    r_e = np.mean(np.square(rf), axis=1)
    mid_e = np.mean(np.square(0.5 * (lf + rf)), axis=1)
    side_e = np.mean(np.square(0.5 * (lf - rf)), axis=1)
    pan = (r_e - l_e) / (r_e + l_e + 1e-12)
    width = side_e / (side_e + mid_e + 1e-12)
    corr = np.mean(lf * rf, axis=1) / (np.sqrt(l_e * r_e) + 1e-12)
    phase = np.clip(corr, -1.0, 1.0)
    rms = np.sqrt(0.5 * (l_e + r_e) + 1e-12)
    level_db = 20.0 * np.log10(rms + 1e-12)
    return pan.astype(np.float32), width.astype(np.float32), phase.astype(np.float32), level_db.astype(np.float32)


def _goniometer(mid: np.ndarray, side: np.ndarray) -> dict:
    step = max(1, len(mid) // GONIO_SAMPLES)
    m = mid[::step][:GONIO_SAMPLES]
    s = side[::step][:GONIO_SAMPLES]
    peak = float(max(np.max(np.abs(m)) if m.size else 0.0, np.max(np.abs(s)) if s.size else 0.0, 1e-9))
    m = m / peak
    s = s / peak
    size = GONIO_SIZE
    xi = np.clip(np.round((s + 1.0) * 0.5 * (size - 1)).astype(np.int32), 0, size - 1)
    yi = np.clip(np.round((1.0 - m) * 0.5 * (size - 1)).astype(np.int32), 0, size - 1)
    dens = np.zeros((size, size), dtype=np.float32)
    if xi.size:
        np.add.at(dens, (yi, xi), 1.0)
        mx = float(np.max(dens))
        if mx > 0:
            dens /= mx
    return {
        "size": size,
        "axis": "mid-side",
        "density": [[round(float(v), 3) for v in row] for row in dens],
    }


def _band_widths(mid: np.ndarray, side: np.ndarray, sr: int) -> list[dict]:
    if mid.size < 16:
        mid = np.pad(mid, (0, 16 - int(mid.size)))
        side = np.pad(side, (0, 16 - int(side.size)))
    m_stft = librosa.stft(mid.astype(np.float32), n_fft=FFT_SIZE, hop_length=HOP_LENGTH, center=False)
    s_stft = librosa.stft(side.astype(np.float32), n_fft=FFT_SIZE, hop_length=HOP_LENGTH, center=False)
    m_pow = np.square(np.abs(m_stft))
    s_pow = np.square(np.abs(s_stft))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=FFT_SIZE)
    nyquist = sr / 2.0
    bands: list[dict] = []
    for name, lo_hz, hi_hz in BANDS:
        mask = (freqs >= lo_hz) & (freqs < min(hi_hz, nyquist))
        if not np.any(mask):
            width_t = np.zeros(m_pow.shape[1], dtype=np.float32)
            overall = 0.0
        else:
            m_b = np.mean(m_pow[mask], axis=0)
            s_b = np.mean(s_pow[mask], axis=0)
            width_t = (s_b / (s_b + m_b + 1e-12)).astype(np.float32)
            m_all = float(np.mean(m_pow[mask]))
            s_all = float(np.mean(s_pow[mask]))
            overall = s_all / (s_all + m_all + 1e-12)
        bands.append(
            {
                "name": name,
                "hz": [lo_hz, hi_hz],
                "width": round(float(overall), 3),
                "widthOverTime": _downsample_list(width_t, BAND_POINTS),
            }
        )
    return bands


def _empty_payload(channels: int) -> dict:
    return {
        "width": None,
        "lrBalance": None,
        "phaseCorrelation": None,
        "panOverTime": None,
        "widthOverTime": None,
        "phaseOverTime": None,
        "levelDbOverTime": None,
        "timeHopSec": None,
        "bands": None,
        "goniometer": None,
        "channels": channels,
    }


def analyze(samples: np.ndarray, sr: int) -> dict:
    channels = samples.shape[1]
    engine = {"name": "ms-lr", "version": MODULE_VERSION}
    if channels < 2:
        return {
            "status": "complete",
            "confidence": 1.0,
            "engine": engine,
            "payload": _empty_payload(1),
        }

    left = samples[:, 0].astype(np.float32, copy=False)
    right = samples[:, 1].astype(np.float32, copy=False)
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
    pan, width_t, phase_t, level_db = _series(left, right, hop)
    n_points = min(BAND_POINTS, max(1, pan.size))
    duration = len(left) / float(sr) if sr else 0.0
    time_hop_sec = duration / max(1, n_points - 1) if n_points > 1 else duration

    return {
        "status": "complete",
        "confidence": 0.9,
        "engine": engine,
        "payload": {
            "width": round(width, 3),
            "lrBalance": round(lr_balance, 3),
            "phaseCorrelation": round(corr, 3),
            "panOverTime": _downsample_list(pan, BAND_POINTS),
            "widthOverTime": _downsample_list(width_t, BAND_POINTS),
            "phaseOverTime": _downsample_list(phase_t, BAND_POINTS),
            "levelDbOverTime": _downsample_list(level_db, BAND_POINTS, digits=2),
            "timeHopSec": round(float(time_hop_sec), 4),
            "bands": _band_widths(mid, side, sr),
            "goniometer": _goniometer(mid, side),
            "channels": 2,
        },
    }
