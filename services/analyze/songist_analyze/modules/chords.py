from __future__ import annotations

import librosa
import numpy as np

from ..config import HOP_LENGTH

PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

DISCLAIMER = (
    "Estimated from chroma. Relatives, inversions, and dense mixes will be wrong sometimes. "
    "Sevenths (G7, Gm7) show when the 7th is clear in the spectrum; otherwise the triad is kept."
)

# Root / third / fifth weights (Fujishima-style). Sevenths add m7 / M7.
_MAJ = np.array([1.0, 0.0, 0.0, 0.0, 0.8, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0])
_MIN = np.array([1.0, 0.0, 0.0, 0.8, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0])
_DOM7 = np.array([1.0, 0.0, 0.0, 0.0, 0.8, 0.0, 0.0, 1.0, 0.0, 0.0, 0.8, 0.0])
_MIN7 = np.array([1.0, 0.0, 0.0, 0.8, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.8, 0.0])
_MAJ7 = np.array([1.0, 0.0, 0.0, 0.0, 0.8, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.8])

# Seventh template must beat the matching triad by this cosine margin.
MARGIN_7 = 0.035
MARGIN_MAJ7 = 0.08
# 7th chroma vs the third — weak 7ths stay triads rather than fake G7s.
SEVENTH_VS_THIRD = 0.40

# Diatonic scale degrees from the tonic: (semitone offset, quality).
_DIATONIC = {
    "major": ((0, "maj"), (2, "min"), (4, "min"), (5, "maj"), (7, "maj"), (9, "min")),
    "minor": ((0, "min"), (3, "maj"), (5, "min"), (7, "maj"), (8, "maj"), (10, "maj")),
}

SILENCE_DB = -45.0


def _normalize(vec: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(vec))
    if n < 1e-9:
        return vec
    return vec / n


def _label(root: str, quality: str) -> str:
    if quality == "none":
        return "N.C."
    if quality == "maj":
        return root
    if quality == "min":
        return f"{root}m"
    if quality == "7":
        return f"{root}7"
    if quality == "min7":
        return f"{root}m7"
    if quality == "maj7":
        return f"{root}maj7"
    return f"{root}{quality}"


def _templates() -> tuple[list[dict], np.ndarray]:
    entries: list[dict] = []
    rows: list[np.ndarray] = []
    for i, root in enumerate(PITCH_CLASSES):
        for quality, profile in (("maj", _MAJ), ("min", _MIN)):
            entries.append({"root": root, "quality": quality, "label": _label(root, quality)})
            rows.append(_normalize(np.roll(profile, i)))
    return entries, np.stack(rows, axis=0)


TEMPLATES, TEMPLATE_MATRIX = _templates()
N_STATES = len(TEMPLATES)
QUALITY_TEMPLATES = {
    "maj": _normalize(_MAJ),
    "min": _normalize(_MIN),
    "7": _normalize(_DOM7),
    "min7": _normalize(_MIN7),
    "maj7": _normalize(_MAJ7),
}


def _tonic_triad_pcs(tonic: str | None, scale: str | None) -> set[int]:
    """Pitch classes of the estimated key's tonic triad (pedal / mix bleed)."""
    if not tonic or tonic not in PITCH_CLASSES:
        return set()
    t = PITCH_CLASSES.index(tonic)
    third = 3 if scale == "minor" else 4
    return {t, (t + third) % 12, (t + 7) % 12}


def upgrade_seventh(
    chroma_vec: np.ndarray,
    root: str,
    triad_quality: str,
    key_tonic: str | None = None,
    key_scale: str | None = None,
) -> str:
    """Promote a triad to 7 / min7 / maj7 only when the extra tone is clear.

    Root matching stays 24 major/minor templates. A seventh label requires the
    seventh template to beat that triad, a 7th chroma bin comparable to the
    third, and that the 7th is not already explained by the key's tonic triad
    (otherwise every Am in G major looks like Am7 from the G pedal).
    """
    if triad_quality not in ("maj", "min") or root not in PITCH_CLASSES:
        return triad_quality
    root_i = PITCH_CLASSES.index(root)
    rot = _normalize(np.roll(np.asarray(chroma_vec, dtype=np.float64), -root_i))
    third_i = 4 if triad_quality == "maj" else 3
    third_e = float(rot[third_i])
    m7_e = float(rot[10])
    maj7_e = float(rot[11])
    pedal = _tonic_triad_pcs(key_tonic, key_scale)
    m7_pc = (root_i + 10) % 12
    maj7_pc = (root_i + 11) % 12
    third_floor = SEVENTH_VS_THIRD * max(third_e, 1e-6)
    if triad_quality == "maj":
        d7 = float(QUALITY_TEMPLATES["7"] @ rot - QUALITY_TEMPLATES["maj"] @ rot)
        dmaj7 = float(QUALITY_TEMPLATES["maj7"] @ rot - QUALITY_TEMPLATES["maj"] @ rot)
        if d7 >= MARGIN_7 and m7_e >= third_floor and m7_e > maj7_e and m7_pc not in pedal:
            return "7"
        # Imaj7 in a major-key mix is usually the leading tone in the melody, not a maj7 voicing.
        tonic_imaj7 = key_scale == "major" and key_tonic == root
        if (
            dmaj7 >= MARGIN_MAJ7
            and maj7_e >= third_floor
            and maj7_e > m7_e * 1.2
            and maj7_pc not in pedal
            and not tonic_imaj7
        ):
            return "maj7"
        return "maj"
    dm7 = float(QUALITY_TEMPLATES["min7"] @ rot - QUALITY_TEMPLATES["min"] @ rot)
    if dm7 >= MARGIN_7 and m7_e >= third_floor and m7_e > maj7_e and m7_pc not in pedal:
        return "min7"
    return "min"


def _diatonic_boost(tonic: str | None, scale: str | None) -> np.ndarray:
    boost = np.ones(N_STATES, dtype=np.float64)
    if not tonic or tonic not in PITCH_CLASSES or scale not in _DIATONIC:
        return boost
    tonic_i = PITCH_CLASSES.index(tonic)
    allowed = {(PITCH_CLASSES[(tonic_i + offset) % 12], quality) for offset, quality in _DIATONIC[scale]}
    for i, entry in enumerate(TEMPLATES):
        boost[i] = 1.18 if (entry["root"], entry["quality"]) in allowed else 0.9
    return boost


def _smooth_path(path: np.ndarray, window: int) -> np.ndarray:
    if window <= 1 or path.size == 0:
        return path
    pad = window // 2
    padded = np.pad(path, (pad, pad), mode="edge")
    out = np.empty_like(path)
    for i in range(path.size):
        sl = padded[i : i + window]
        values, counts = np.unique(sl, return_counts=True)
        out[i] = values[int(np.argmax(counts))]
    return out


def _frame_times(n_frames: int, sr: int, hop: int, duration: float) -> tuple[np.ndarray, np.ndarray]:
    starts = librosa.frames_to_time(np.arange(n_frames), sr=sr, hop_length=hop)
    ends = np.empty(n_frames, dtype=np.float64)
    if n_frames == 0:
        return starts, ends
    if n_frames > 1:
        ends[:-1] = starts[1:]
    ends[-1] = duration
    return starts, ends


def _beat_boundaries(beat_times: list[float] | None, duration: float) -> np.ndarray | None:
    if not beat_times:
        return None
    beats = [t for t in beat_times if 0.05 < t < duration - 0.05]
    if len(beats) < 2:
        return None
    return np.unique(np.concatenate(([0.0], beats, [duration])))


def _sync_chroma(
    chroma: np.ndarray, sr: int, hop: int, bounds: np.ndarray, duration: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    frames = librosa.time_to_frames(bounds, sr=sr, hop_length=hop)
    frames = np.clip(frames, 0, chroma.shape[1])
    frames = np.unique(frames)
    if frames.size < 3:
        starts, ends = _frame_times(chroma.shape[1], sr, hop, duration)
        return chroma, starts, ends
    synced = librosa.util.sync(chroma, frames[1:-1], aggregate=np.median)
    starts = librosa.frames_to_time(frames[:-1], sr=sr, hop_length=hop)
    ends = librosa.frames_to_time(frames[1:], sr=sr, hop_length=hop)
    n = min(synced.shape[1], starts.size, ends.size)
    return synced[:, :n], starts[:n], ends[:n]


def _rms_per_span(y: np.ndarray, sr: int, starts: np.ndarray, ends: np.ndarray) -> np.ndarray:
    peak = float(np.max(np.abs(y))) + 1e-9
    out = np.zeros(len(starts), dtype=np.float64)
    for i, (start, end) in enumerate(zip(starts, ends)):
        a = int(max(0, start) * sr)
        b = int(min(len(y), max(end, start + hop_sec(sr)) * sr))
        if b <= a:
            continue
        out[i] = 20.0 * np.log10(float(np.sqrt(np.mean(y[a:b] ** 2))) / peak + 1e-12)
    return out


def hop_sec(sr: int) -> float:
    return HOP_LENGTH / float(sr)


def _merge(
    path: np.ndarray,
    starts: np.ndarray,
    ends: np.ndarray,
    corr: np.ndarray,
    silent: np.ndarray,
    chroma_n: np.ndarray,
    key_tonic: str | None = None,
    key_scale: str | None = None,
) -> list[dict]:
    segments: list[dict] = []
    if path.size == 0:
        return segments
    labels: list[dict] = []
    for i, state in enumerate(path):
        if silent[i]:
            labels.append({"root": None, "quality": "none", "label": "N.C.", "state": -1})
        else:
            entry = TEMPLATES[int(state)]
            quality = upgrade_seventh(
                chroma_n[:, i],
                entry["root"],
                entry["quality"],
                key_tonic,
                key_scale,
            )
            labels.append(
                {
                    "root": entry["root"],
                    "quality": quality,
                    "label": _label(entry["root"], quality),
                    "state": int(state),
                }
            )
    i = 0
    while i < len(labels):
        j = i + 1
        while j < len(labels) and labels[j]["label"] == labels[i]["label"]:
            j += 1
        state = labels[i]["state"]
        if state < 0:
            conf = 0.4
        else:
            conf = float(np.mean(corr[i:j, state]))
        segments.append(
            {
                "startSec": round(float(starts[i]), 3),
                "endSec": round(float(ends[j - 1]), 3),
                "label": labels[i]["label"],
                "root": labels[i]["root"],
                "quality": labels[i]["quality"],
                "confidence": round(float(np.clip(conf, 0.0, 1.0)), 3),
            }
        )
        i = j
    cleaned: list[dict] = []
    for seg in segments:
        dur = seg["endSec"] - seg["startSec"]
        if cleaned and dur < 0.12:
            cleaned[-1]["endSec"] = seg["endSec"]
            continue
        cleaned.append(seg)
    return cleaned


def analyze(
    y_mono: np.ndarray,
    sr: int,
    beat_times_sec: list[float] | None = None,
    key_tonic: str | None = None,
    key_scale: str | None = None,
) -> dict:
    duration = float(len(y_mono) / sr) if sr else 0.0
    engine = {"name": "librosa.chroma_cqt+triads+sevenths", "version": librosa.__version__}
    if duration <= 0 or y_mono.size == 0:
        return {
            "status": "failed",
            "confidence": None,
            "engine": engine,
            "payload": None,
            "error": "Empty audio",
        }

    chroma = librosa.feature.chroma_cqt(y=y_mono, sr=sr, hop_length=HOP_LENGTH)
    bounds = _beat_boundaries(beat_times_sec, duration)
    beat_sync = bounds is not None
    if beat_sync:
        chroma, starts, ends = _sync_chroma(chroma, sr, HOP_LENGTH, bounds, duration)
    else:
        starts, ends = _frame_times(chroma.shape[1], sr, HOP_LENGTH, duration)

    chroma_n = np.apply_along_axis(_normalize, 0, chroma)
    corr = np.clip(TEMPLATE_MATRIX @ chroma_n, 0.0, 1.0)
    boost = _diatonic_boost(key_tonic, key_scale)[:, None]
    scored = corr * boost
    path = np.argmax(scored, axis=0)
    path = _smooth_path(path, 1 if beat_sync else 9)
    silent = _rms_per_span(y_mono, sr, starts, ends) < SILENCE_DB
    segments = _merge(
        path,
        starts,
        ends,
        corr.T,
        silent,
        chroma_n,
        key_tonic=key_tonic,
        key_scale=key_scale,
    )

    if not segments:
        segments = [
            {
                "startSec": 0.0,
                "endSec": round(duration, 3),
                "label": "N.C.",
                "root": None,
                "quality": "none",
                "confidence": 0.0,
            }
        ]

    durs = np.array([max(s["endSec"] - s["startSec"], 1e-6) for s in segments])
    confs = np.array([s["confidence"] for s in segments])
    confidence = float(np.clip(np.average(confs, weights=durs), 0.0, 1.0))

    return {
        "status": "complete",
        "confidence": round(confidence, 3),
        "engine": engine,
        "payload": {
            "disclaimer": DISCLAIMER,
            "beatSynchronous": bool(beat_sync),
            "keyHint": {"key": key_tonic, "scale": key_scale} if key_tonic and key_scale else None,
            "segments": segments,
        },
    }
