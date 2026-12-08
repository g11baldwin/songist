from __future__ import annotations

import librosa
import numpy as np

from ..config import HOP_LENGTH

BPM_MIN = 50.0
BPM_MAX = 220.0
GROOVE_MIN = 70.0
GROOVE_MAX = 100.0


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


def _pick_bpm(onset: np.ndarray, fps: float, seed: float) -> tuple[float, float, list[tuple[float, float]]]:
    """Keep librosa’s BPM unless another pulse is clearly better.

    Busy drums often report 2×. If a 70–100 BPM candidate scores nearly as
    well, take that groove (these songs sit ~83).
    """
    scored: list[tuple[float, float]] = []
    for bpm in _candidates(seed, onset, fps):
        scored.append((_grid_score(onset, fps, bpm), bpm))
    scored.sort(key=lambda item: item[0], reverse=True)
    seed_score = next((score for score, bpm in scored if abs(bpm - seed) < 0.4), scored[0][0])
    best_score, best = scored[0]
    if best_score < seed_score * 1.12:
        chosen, chosen_score = float(seed), float(seed_score)
    else:
        chosen, chosen_score = float(best), float(best_score)
    # Busy drums often lock onto 2× (~166). These songs groove ~83.
    if 140.0 <= chosen <= 200.0:
        for score, bpm in scored:
            if not (GROOVE_MIN <= bpm <= GROOVE_MAX):
                continue
            if abs(chosen - bpm * 2.0) / chosen > 0.08:
                continue
            if score >= chosen_score / 1.12:
                return float(bpm), float(score), scored
    return chosen, chosen_score, scored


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


def _groove_slice(y: np.ndarray, sr: int) -> tuple[np.ndarray, float]:
    """Skip quiet intro/outro on longer mixes so free-time openings don't steal the BPM."""
    if sr <= 0 or y.size / sr < 12.0:
        return y, 0.0
    hop = max(1, int(sr * 0.25))
    n = max(1, 1 + (int(y.size) - hop) // hop)
    rms = np.empty(n, dtype=np.float64)
    for i in range(n):
        sl = y[i * hop : (i + 1) * hop]
        rms[i] = float(np.sqrt(np.mean(np.square(sl)))) if sl.size else 0.0
    peak = float(np.percentile(rms, 85))
    if peak < 1e-5:
        return y, 0.0
    mask = rms >= 0.22 * peak
    best_len = 0
    best = (0, n)
    i = 0
    while i < n:
        if not mask[i]:
            i += 1
            continue
        j = i
        while j < n and mask[j]:
            j += 1
        if j - i > best_len:
            best_len = j - i
            best = (i, j)
        i = j
    if best_len * hop / sr < 6.0:
        return y, 0.0
    start = best[0] * hop
    end = min(int(y.size), best[1] * hop)
    return y[start:end], start / float(sr)


def _is_octave(a: float, b: float) -> bool:
    lo, hi = (a, b) if a <= b else (b, a)
    if lo <= 0:
        return False
    return 1.88 <= (hi / lo) <= 2.12


def refine_with_drums(mix_result: dict, drums: np.ndarray, sr: int) -> dict:
    """Prefer a drums-stem BPM when the mix was confused, but don't octave-flip a tie."""
    if drums.size == 0 or sr <= 0:
        return mix_result
    if drums.ndim > 1:
        drums = np.mean(drums, axis=1)
    rms = float(np.sqrt(np.mean(np.square(drums))))
    if rms < 10 ** (-38 / 20):
        return mix_result
    drum = analyze(drums, sr)
    mix_payload = mix_result.get("payload") or {}
    mix_bpm = float(mix_payload.get("bpm") or 0.0)
    drum_bpm = float((drum.get("payload") or {}).get("bpm") or 0.0)
    if drum_bpm <= 0:
        return mix_result
    if mix_bpm <= 0:
        drum["payload"]["source"] = "drums"
        return drum
    if _is_octave(mix_bpm, drum_bpm):
        mix_result = {**mix_result, "payload": {**mix_payload, "source": mix_payload.get("source") or "mix"}}
        return mix_result
    if abs(drum_bpm - mix_bpm) / mix_bpm > 0.06:
        drum["payload"]["source"] = "drums"
        return drum
    return {**mix_result, "payload": {**mix_payload, "source": mix_payload.get("source") or "mix"}}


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
    y_work, offset_sec = _groove_slice(y_mono, sr)
    onset_env = librosa.onset.onset_strength(y=y_work, sr=sr, hop_length=HOP_LENGTH)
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
    nudged = _nudge_bpm(onset_env, fps, bpm)
    kept_seed = abs(bpm - seed) / max(seed, 1e-6) < 0.03
    if kept_seed and abs(nudged - seed) <= 2.0:
        bpm = round(float(seed), 2)
    else:
        bpm = nudged
    duration = float(y_work.size) / float(sr) if sr else 0.0
    beats_arr = _metronome_beats(onset_env, sr, HOP_LENGTH, bpm, duration) + offset_sec
    full_duration = float(y_mono.size) / float(sr) if sr else duration
    if offset_sec > 0.05 and beats_arr.size:
        period = 60.0 / max(bpm, 1e-6)
        first = float(beats_arr[0])
        extra = np.arange(first - period, 0.04, -period)[::-1]
        tail = float(beats_arr[-1]) + period
        after = np.arange(tail, max(full_duration - 0.02, tail), period)
        beats_arr = np.concatenate([extra, beats_arr, after]) if extra.size or after.size else beats_arr
    beats_arr = beats_arr[(beats_arr >= 0.04) & (beats_arr < max(full_duration - 0.01, 0.05))]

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
            "source": "mix",
        },
    }
