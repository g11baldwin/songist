from __future__ import annotations

import librosa
import numpy as np
import soundfile as sf

DISCLAIMER = (
    "Estimated melody tab from the stem’s pitch track. Not a transcription to gig from. "
    "Octaves, fret choices, and unpitched hits will be wrong sometimes."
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
    "vocals": ("guitar", GUITAR_STRINGS, "C3", "C6"),
    "other": ("guitar", GUITAR_STRINGS, "E2", "E6"),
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


def _notes_from_f0(times: np.ndarray, midi: np.ndarray, hop_sec: float) -> list[dict]:
    notes: list[dict] = []
    if times.size == 0:
        return notes
    start = float(times[0])
    current = int(midi[0])
    last_t = float(times[0])
    for t, m in zip(times[1:], midi[1:]):
        m_i = int(m)
        if m_i != current:
            notes.append(
                {
                    "startSec": round(start, 3),
                    "endSec": round(float(t), 3),
                    "midi": current,
                    "name": midi_name(current),
                }
            )
            start = float(t)
            current = m_i
        last_t = float(t)
    notes.append(
        {
            "startSec": round(start, 3),
            "endSec": round(last_t + hop_sec, 3),
            "midi": current,
            "name": midi_name(current),
        }
    )
    cleaned: list[dict] = []
    for note in notes:
        dur = note["endSec"] - note["startSec"]
        if cleaned and dur < 0.06:
            cleaned[-1]["endSec"] = note["endSec"]
            continue
        if cleaned and note["midi"] == cleaned[-1]["midi"]:
            cleaned[-1]["endSec"] = note["endSec"]
            continue
        cleaned.append(note)
    return cleaned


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
    f0, voiced, _probs = librosa.pyin(
        y,
        fmin=float(librosa.note_to_hz(fmin_note)),
        fmax=float(librosa.note_to_hz(fmax_note)),
        sr=sr,
        hop_length=hop,
    )
    times = librosa.times_like(f0, sr=sr, hop_length=hop)
    voiced_mask = np.asarray(voiced, dtype=bool) & np.isfinite(f0)
    if not np.any(voiced_mask):
        return {
            "status": "complete",
            "stem": name,
            "instrument": instrument,
            "strings": list(strings),
            "notes": [],
            "confidence": 0.2,
            "error": None,
        }

    midi = np.rint(librosa.hz_to_midi(f0[voiced_mask])).astype(int)
    midi = np.clip(midi, 0, 127)
    hop_sec = hop / float(sr)
    notes = _notes_from_f0(times[voiced_mask], midi, hop_sec)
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
