from __future__ import annotations

import librosa
import numpy as np

from ..config import HOP_LENGTH

BPM_MIN = 50.0
BPM_MAX = 220.0


def _as_float(value) -> float:
    arr = np.asarray(value)
    if arr.size == 0:
        return 0.0
    if arr.ndim == 0:
        return float(arr)
    return float(np.median(arr))


def _grid_score(onset: np.ndarray, fps: float, bpm: float) -> float:
    """How well a regular pulse at bpm lines up with the onset envelope."""
    if bpm <= 0:
        return 0.0
    period = 60.0 * fps / bpm
    if period < 1.5 or period > onset.size / 3:
        return 0.0
    env = np.asarray(onset, dtype=np.float64)
    env = np.maximum(env - np.min(env), 0.0)
    env = env / (np.mean(env) + 1e-9)
    t = np.arange(env.size, dtype=np.float64)
    best = 0.0
    for phase in np.linspace(0.0, period, 24, endpoint=False):
        pulse = (0.5 + 0.5 * np.cos(2.0 * np.pi * (t - phase) / period)) ** 2
        score = float(np.dot(env, pulse) / (np.linalg.norm(pulse) + 1e-9))
        if score > best:
            best = score
    return best


def _autocorr_bpms(onset: np.ndarray, fps: float, k: int = 6) -> list[float]:
    ac = librosa.autocorrelate(onset, max_size=min(int(onset.size), int(fps * 2.5)))
    if ac.size < 4:
        return []
    lags = np.arange(1, ac.size)
    bpms = 60.0 * fps / lags
    score = ac[1:]
    keep = (bpms >= BPM_MIN) & (bpms <= BPM_MAX)
    bpms = bpms[keep]
    score = score[keep]
    peaks = [
        i
        for i in range(1, score.size - 1)
        if score[i] >= score[i - 1] and score[i] >= score[i + 1]
    ]
    if not peaks:
        return []
    peak_i = np.asarray(peaks)
    order = np.argsort(score[peak_i])[::-1][:k]
    return [float(bpms[peak_i[i]]) for i in order]


def _candidates(seed: float, onset: np.ndarray, fps: float) -> list[float]:
    raw = {seed}
    for factor in (0.5, 2.0 / 3.0, 1.5, 2.0):
        raw.add(seed * factor)
    raw.update(_autocorr_bpms(onset, fps))
    out: list[float] = []
    for bpm in raw:
        if BPM_MIN <= bpm <= BPM_MAX:
            out.append(float(bpm))
    return out or [seed]


def _prefer_tappable(scored: list[tuple[float, float]]) -> tuple[float, float]:
    """If the winner is slow and its double scores almost as well, take the double."""
    best_score, best = scored[0]
    if best < 95:
        for score, bpm in scored:
            if not (100.0 <= bpm <= 185.0):
                continue
            if abs(bpm - best * 2.0) / max(bpm, 1e-6) > 0.08:
                continue
            if score >= 0.96 * best_score:
                return float(bpm), float(score)
    return float(best), float(best_score)


def _pick_bpm(onset: np.ndarray, fps: float, seed: float) -> tuple[float, float, list[tuple[float, float]]]:
    scored: list[tuple[float, float]] = []
    for bpm in _candidates(seed, onset, fps):
        scored.append((_grid_score(onset, fps, bpm), bpm))
    scored.sort(key=lambda item: item[0], reverse=True)
    best, best_score = _prefer_tappable(scored)
    return best, best_score, scored


def _nudge_bpm(onset: np.ndarray, fps: float, bpm: float) -> float:
    best = float(bpm)
    best_score = _grid_score(onset, fps, best)
    for cand in np.linspace(bpm - 4.0, bpm + 4.0, 17):
        cand_f = float(cand)
        if not (BPM_MIN <= cand_f <= BPM_MAX):
            continue
        score = _grid_score(onset, fps, cand_f)
        if score > best_score:
            best_score = score
            best = cand_f
    nearest = round(best)
    if abs(best - nearest) <= 0.45:
        return float(nearest)
    return round(best, 2)


def _metronome_beats(onset: np.ndarray, sr: int, hop: int, bpm: float, duration: float) -> np.ndarray:
    period = 60.0 / bpm
    fps = float(sr) / float(hop)
    period_f = period * fps
    env = np.asarray(onset, dtype=np.float64)
    t = np.arange(env.size, dtype=np.float64)
    best_phase = 0.0
    best = -1.0
    for phase in np.linspace(0.0, period_f, 32, endpoint=False):
        pulse = (0.5 + 0.5 * np.cos(2.0 * np.pi * (t - phase) / period_f)) ** 2
        score = float(np.dot(env, pulse))
        if score > best:
            best = score
            best_phase = phase
    start = (best_phase / fps) % period
    times = np.arange(start, max(duration - 0.02, 0.0), period, dtype=np.float64)
    return times[times >= 0.04]


def analyze(y_mono: np.ndarray, sr: int) -> dict:
    onset_env = librosa.onset.onset_strength(y=y_mono, sr=sr, hop_length=HOP_LENGTH)
    fps = float(sr) / float(HOP_LENGTH)
    tempo, _beats_seed = librosa.beat.beat_track(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=HOP_LENGTH,
        units="time",
    )
    seed = _as_float(tempo)
    if seed <= 0:
        seed = 120.0

    bpm, best_score, scored = _pick_bpm(onset_env, fps, seed)
    bpm = _nudge_bpm(onset_env, fps, bpm)
    duration = float(y_mono.size) / float(sr) if sr else 0.0
    beats_arr = _metronome_beats(onset_env, sr, HOP_LENGTH, bpm, duration)

    second = scored[1][0] if len(scored) > 1 else 0.0
    margin = (best_score - second) / (best_score + 1e-9)
    confidence = float(np.clip(0.4 + 0.55 * np.clip(margin * 4.0, 0.0, 1.0), 0.2, 0.95))

    tempo_curve = librosa.feature.tempo(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=HOP_LENGTH,
        aggregate=None,
    )
    curve = np.asarray(tempo_curve, dtype=np.float64).ravel()
    std = float(np.std(curve)) if curve.size else 0.0
    constant = std < 8.0

    candidates = []
    for factor in (0.5, 2.0):
        cand = round(bpm * factor, 2)
        if BPM_MIN <= cand <= BPM_MAX and abs(cand - bpm) > 1.0:
            candidates.append(cand)

    beat_times = [round(float(t), 3) for t in beats_arr.tolist()]

    return {
        "status": "complete",
        "confidence": round(confidence, 3),
        "engine": {"name": "librosa.beat.beat_track", "version": librosa.__version__},
        "payload": {
            "bpm": bpm,
            "constant": bool(constant),
            "tempoStd": round(std, 2),
            "octaveCandidates": candidates,
            "beatTimesSec": beat_times,
        },
    }
