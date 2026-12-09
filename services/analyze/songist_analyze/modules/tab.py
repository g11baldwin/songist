from __future__ import annotations

import librosa
import numpy as np
import soundfile as sf

DISCLAIMER = (
    "Estimated melody from the stem’s pitch track. Not a transcription to gig from. "
    "Vocals are sung note names, not a guitar neck, and not lyrics. "
    "Octaves, fret choices, and unpitched hits will be wrong sometimes. "
    "Use sensitivity per stem: more notes can include leakage; fewer notes drop weak onsets."
)

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

GUITAR_STRINGS = (
    {"label": "e", "openMidi": 64},
    {"label": "B", "openMidi": 59},
    {"label": "G", "openMidi": 55},
    {"label": "D", "openMidi": 50},
    {"label": "A", "openMidi": 45},
    {"label": "E", "openMidi": 40},
)
BASS_STRINGS = (
    {"label": "G", "openMidi": 43},
    {"label": "D", "openMidi": 38},
    {"label": "A", "openMidi": 33},
    {"label": "E", "openMidi": 28},
)

INSTRUMENT = {
    "vocals": ("voice", (), "G2", "D6"),
    "other": ("guitar", GUITAR_STRINGS, "E2", "E6"),
    "guitar": ("guitar", GUITAR_STRINGS, "E2", "E6"),
    "piano": ("piano", (), "A1", "C7"),
    "bass": ("bass", BASS_STRINGS, "E1", "G3"),
}


def midi_name(midi: int) -> str:
    return f"{NOTE_NAMES[midi % 12]}{(midi // 12) - 1}"


def place_on_neck(midi: int, strings: tuple[dict, ...], max_fret: int = 14) -> tuple[int, int]:
    best: tuple[int, int] | None = None
    for index, string in enumerate(strings):
        fret = int(midi) - int(string["openMidi"])
        if 0 <= fret <= max_fret:
            if best is None or fret < best[1] or (fret == best[1] and index > best[0]):
                best = (index, fret)
    if best is not None:
        return best
    # Fall back to the nearest string, even if the fret is high or below open.
    nearest_i = 0
    nearest_fret = int(midi) - int(strings[0]["openMidi"])
    for index, string in enumerate(strings):
        fret = int(midi) - int(string["openMidi"])
        if abs(fret) < abs(nearest_fret):
            nearest_i = index
            nearest_fret = fret
    return nearest_i, max(0, nearest_fret)


# Capture floor — UI sensitivity hides weaker notes without re-running pYIN.
# Do not require pYIN’s binary voiced flag; it drops a lot of real onsets.
VOICED_MIN = 0.18
ENERGY_DB = -58.0
ABS_RMS_FLOOR = 10 ** (-50 / 20)
MIN_NOTE_SEC = 0.02
MIN_RUN_FRAMES = 1


def _median_finite(values: np.ndarray, k: int = 5) -> np.ndarray:
    pad = k // 2
    out = values.copy()
    for i in range(values.size):
        sl = values[max(0, i - pad) : i + pad + 1]
        sl = sl[np.isfinite(sl)]
        if sl.size:
            out[i] = float(np.median(sl))
    return out


def _notes_from_mask(
    times: np.ndarray,
    midi: np.ndarray,
    mask: np.ndarray,
    hop_sec: float,
    probs: np.ndarray,
    rms_db: np.ndarray,
) -> list[dict]:
    notes: list[dict] = []
    n = int(times.size)
    i = 0
    while i < n:
        if not mask[i] or not np.isfinite(midi[i]):
            i += 1
            continue
        j = i + 1
        while (
            j < n
            and mask[j]
            and np.isfinite(midi[j])
            and (float(times[j]) - float(times[j - 1])) <= hop_sec * 1.6
        ):
            j += 1
        run = midi[i:j]
        dur = float(times[j - 1] - times[i]) + hop_sec
        if dur >= MIN_NOTE_SEC and (j - i) >= MIN_RUN_FRAMES:
            current = int(np.rint(np.median(run)))
            notes.append(
                {
                    "startSec": round(float(times[i]), 3),
                    "endSec": round(float(times[j - 1]) + hop_sec, 3),
                    "midi": current,
                    "name": midi_name(current),
                    "voiced": round(float(np.nan_to_num(np.nanmedian(probs[i:j]), nan=0.0)), 3),
                    "rmsDb": round(float(np.nan_to_num(np.nanmedian(rms_db[i:j]), nan=-80.0)), 2),
                }
            )
        i = j
    merged: list[dict] = []
    for note in notes:
        if merged and note["midi"] == merged[-1]["midi"] and note["startSec"] - merged[-1]["endSec"] <= hop_sec * 1.6:
            prev = merged[-1]
            prev["endSec"] = note["endSec"]
            prev["voiced"] = max(prev.get("voiced", 0), note.get("voiced", 0))
            prev["rmsDb"] = max(prev.get("rmsDb", -80), note.get("rmsDb", -80))
            continue
        merged.append(note)
    return merged


def empty_tabs_module() -> dict:
    return {
        "status": "pending",
        "confidence": None,
        "engine": {"name": "librosa.pyin+tab", "version": librosa.__version__},
        "payload": {"disclaimer": DISCLAIMER, "stems": {}},
    }


def skipped_stem(name: str, reason: str) -> dict:
    return {
        "status": "skipped",
        "stem": name,
        "instrument": None,
        "strings": [],
        "notes": [],
        "error": reason,
    }


def analyze_stem_file(path, name: str, beat_times_sec: list[float] | None = None) -> dict:
    samples, sr = sf.read(str(path), always_2d=True, dtype="float32")
    y = np.mean(samples, axis=1)
    return analyze(y, int(sr), name, beat_times_sec=beat_times_sec)


def analyze(
    y: np.ndarray,
    sr: int,
    name: str,
    beat_times_sec: list[float] | None = None,
) -> dict:
    del beat_times_sec
    if name == "drums":
        return skipped_stem(name, "Drums are unpitched hits, not a melody to tab.")
    spec = INSTRUMENT.get(name)
    if spec is None:
        return skipped_stem(name, f"No tab mapping for {name}")
    instrument, strings, fmin_note, fmax_note = spec
    if y.size == 0 or sr <= 0:
        return {
            "status": "failed",
            "stem": name,
            "instrument": instrument,
            "strings": list(strings),
            "notes": [],
            "error": "Empty stem",
        }

    target_sr = 22050
    if sr != target_sr:
        y = librosa.resample(y, orig_sr=sr, target_sr=target_sr)
        sr = target_sr
    hop = 256
    f0, _voiced, probs = librosa.pyin(
        y,
        fmin=float(librosa.note_to_hz(fmin_note)),
        fmax=float(librosa.note_to_hz(fmax_note)),
        sr=sr,
        hop_length=hop,
    )
    times = librosa.times_like(f0, sr=sr, hop_length=hop)
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=hop)[0]
    n = min(f0.size, times.size, rms.size, np.asarray(probs).size)
    f0 = f0[:n]
    times = times[:n]
    rms = rms[:n]
    probs = np.asarray(probs, dtype=np.float64)[:n]
    peak = float(np.max(rms)) + 1e-12
    rms_db = 20.0 * np.log10(rms / peak + 1e-12)
    hop_sec = hop / float(sr)
    mask = (
        np.isfinite(f0)
        & (probs >= VOICED_MIN)
        & (rms_db >= ENERGY_DB)
        & (rms >= ABS_RMS_FLOOR)
    )
    midi = np.full(n, np.nan, dtype=np.float64)
    midi[mask] = np.clip(np.rint(librosa.hz_to_midi(f0[mask])), 0, 127)
    midi = _median_finite(midi, 5)
    mask = mask & np.isfinite(midi)
    if not np.any(mask):
        return {
            "status": "complete",
            "stem": name,
            "instrument": instrument,
            "strings": list(strings),
            "notes": [],
            "confidence": 0.2,
            "error": None,
        }

    notes = _notes_from_mask(times, midi, mask, hop_sec, probs, rms_db)
    if strings:
        for note in notes:
            string_i, fret = place_on_neck(int(note["midi"]), strings)
            note["string"] = string_i
            note["fret"] = fret

    durs = np.array([max(n["endSec"] - n["startSec"], 1e-6) for n in notes], dtype=np.float64)
    confidence = float(np.clip(0.35 + 0.5 * min(1.0, durs.sum() / max(len(y) / sr, 1e-6)), 0.2, 0.85))
    return {
        "status": "complete",
        "stem": name,
        "instrument": instrument,
        "strings": list(strings),
        "notes": notes,
        "confidence": round(confidence, 3),
        "error": None,
    }
