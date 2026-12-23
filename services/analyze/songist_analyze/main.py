from __future__ import annotations

import secrets
import shutil
import sys
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from typing import Any

from fastapi import Body, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .compare_library import (
    delete_ref,
    library_path,
    pin_ref,
    read_library,
    rename_ref,
    set_on_for,
)
from .config import (
    ALLOWED_EXTENSIONS,
    DATA_DIR,
    ENGINE_VERSION,
    MAX_UPLOAD_BYTES,
    STEMS_MISSING_WARNING,
    is_cloud_agent,
)
from .decode import extension_ok
from .inbox import inbox_payload, resolve_track, sync_inbox
from .chord_edit import replace_chord_segments
from .sheet_meta import apply_sheet_meta
from .sheet_voicings import apply_sheet_voicings
from .jobs import (
    analysis_path,
    delete_matching_jobs,
    job_dir,
    mix_playback_path,
    new_document,
    read_document,
    set_module_engine_status,
    update_document,
    utc_now,
    write_document,
)
from .library import is_demo_fixture, jobs_payload, migrate_checkout_jobs, purge_demo_jobs
from .modules import frequency
from .modules import stem_sound as stem_sound_mod
from .modules import coach as coach_mod
from .modules import drum_pocket as drum_pocket_mod
from .modules.lyrics import lyrics_runtime
from .modules.stems import known_stem, requested_stem_model, stem_names_for, stems_runtime
from .pipeline import (
    fail_lyrics_unavailable,
    fail_stems_unavailable,
    save_lyric_edits,
    skip_stems,
    start_lyrics,
    start_stem_tab,
)
from .workers import shutdown_workers, submit_fast, submit_lyrics, submit_stems, submit_tab

CONTENT_TYPES = {
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".aac": "audio/aac",
}

_stop_watch = threading.Event()


def _watch_uploads() -> None:
    while not _stop_watch.wait(1.5):
        try:
            sync_inbox()
        except Exception:
            pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    _stop_watch.clear()
    try:
        migrate_checkout_jobs()
    except Exception:
        pass
    try:
        purge_demo_jobs()
    except Exception:
        pass
    try:
        sync_inbox()
    except Exception:
        pass
    thread = threading.Thread(target=_watch_uploads, name="songist-inbox", daemon=True)
    thread.start()
    yield
    _stop_watch.set()
    shutdown_workers()


app = FastAPI(title="Songist analyze", version=ENGINE_VERSION, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class InboxJobRequest(BaseModel):
    filename: str


class PinRefBody(BaseModel):
    snapshot: dict[str, Any]
    name: str | None = None
    sourceJobId: str | None = None


class RenameRefBody(BaseModel):
    name: str


class OnForBody(BaseModel):
    refIds: list[str]


class StemStartBody(BaseModel):
    model: str | None = None


class ChordSegmentBody(BaseModel):
    startSec: float
    endSec: float
    label: str
    root: str | None = None
    quality: str
    confidence: float = 1.0


class ChordsEditBody(BaseModel):
    segments: list[ChordSegmentBody]


class CoachTurn(BaseModel):
    role: str
    content: str


class CoachBody(BaseModel):
    messages: list[CoachTurn] = []
    genre: str | None = None
    references: list[dict[str, Any]] = []
    mode: str | None = None


class LyricLineEdit(BaseModel):
    startSec: float = 0
    endSec: float = 0
    text: str = ""


class LyricEditBody(BaseModel):
    lines: list[LyricLineEdit] = []
    text: str | None = None


class SheetMetaBody(BaseModel):
    authors: str = ""
    dateCreated: str = ""
    copyrighted: bool = False
    pro: str = "none"
    proName: str = ""


class SheetVoicingsBody(BaseModel):
    voicings: dict[str, str] = {}


def _create_job_from_file(source: Path, filename: str) -> dict:
    job_id = "job_" + secrets.token_hex(6)
    dest_dir = job_dir(job_id)
    dest_dir.mkdir(parents=True, exist_ok=True)
    original = dest_dir / f"original{source.suffix.lower()}"
    if source.resolve() != original.resolve():
        shutil.copy2(source, original)
    if original.stat().st_size == 0:
        raise HTTPException(status_code=400, detail="Empty file")
    doc = new_document(job_id, filename)
    write_document(job_id, doc)
    submit_fast(job_id, original)
    return doc


@app.get("/health")
def health() -> dict:
    runtime = stems_runtime()
    lyrics = lyrics_runtime()
    return {
        "ok": True,
        "engine": "songist-analyze",
        "version": ENGINE_VERSION,
        "thisComputer": not is_cloud_agent(),
        "python": sys.executable,
        "dataDir": None if is_cloud_agent() else str(DATA_DIR),
        "stems": runtime,
        "lyrics": lyrics,
        "coach": coach_mod.coach_runtime(),
    }


@app.get("/inbox")
def get_inbox() -> dict:
    return inbox_payload()


@app.post("/jobs/from-inbox")
def create_job_from_inbox(body: InboxJobRequest) -> dict:
    if is_cloud_agent():
        raise HTTPException(
            status_code=409,
            detail="Inbox is only on the computer running this app. Use Drop mix on your Mac.",
        )
    try:
        source = resolve_track(body.filename)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Track not found on this computer") from None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    return _create_job_from_file(source, source.name)


@app.get("/jobs")
def get_jobs() -> dict:
    return jobs_payload()


@app.get("/compare-library")
def get_compare_library() -> dict:
    data = read_library()
    return {**data, "path": str(library_path())}


@app.post("/compare-library/refs")
def post_compare_ref(body: PinRefBody) -> dict:
    try:
        return pin_ref(body.snapshot, name=body.name, source_job_id=body.sourceJobId)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@app.patch("/compare-library/refs/{ref_id}")
def patch_compare_ref(ref_id: str, body: RenameRefBody) -> dict:
    row = rename_ref(ref_id, body.name)
    if row is None:
        raise HTTPException(status_code=404, detail="Reference not found")
    return row


@app.delete("/compare-library/refs/{ref_id}")
def remove_compare_ref(ref_id: str) -> dict:
    if not delete_ref(ref_id):
        raise HTTPException(status_code=404, detail="Reference not found")
    return {"ok": True, "id": ref_id}


@app.put("/compare-library/on/{job_id}")
def put_compare_on(job_id: str, body: OnForBody) -> dict:
    try:
        data = set_on_for(job_id, body.refIds)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    return {**data, "path": str(library_path())}


@app.post("/jobs")
async def create_job(file: UploadFile = File(...)) -> dict:
    filename = Path(file.filename or "upload").name
    if not filename or filename in {".", ".."}:
        raise HTTPException(status_code=400, detail="Missing filename")
    if is_demo_fixture(filename):
        raise HTTPException(
            status_code=400,
            detail="That filename is a seed/demo file, not a mix from this computer",
        )
    if not extension_ok(filename):
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type. Use {allowed}",
        )

    job_id = "job_" + secrets.token_hex(6)
    dest_dir = job_dir(job_id)
    dest_dir.mkdir(parents=True, exist_ok=True)
    suffix = Path(filename).suffix.lower()
    original = dest_dir / f"original{suffix}"

    size = 0
    with original.open("wb") as handle:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > MAX_UPLOAD_BYTES:
                handle.close()
                original.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=400,
                    detail="File is larger than 80 MB",
                )
            handle.write(chunk)

    if size == 0:
        raise HTTPException(status_code=400, detail="Empty file")

    doc = new_document(job_id, filename)
    write_document(job_id, doc)
    submit_fast(job_id, original)
    return doc


@app.get("/jobs/{job_id}")
def get_job(job_id: str) -> dict:
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return doc


@app.patch("/jobs/{job_id}/sheet-meta")
def patch_job_sheet_meta(job_id: str, body: SheetMetaBody) -> dict:
    if read_document(job_id) is None:
        raise HTTPException(status_code=404, detail="Job not found")
    try:
        return update_document(job_id, lambda doc: apply_sheet_meta(doc, body.model_dump()))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@app.patch("/jobs/{job_id}/sheet-voicings")
def patch_job_sheet_voicings(job_id: str, body: SheetVoicingsBody) -> dict:
    if read_document(job_id) is None:
        raise HTTPException(status_code=404, detail="Job not found")
    try:
        return update_document(job_id, lambda doc: apply_sheet_voicings(doc, body.voicings))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@app.patch("/jobs/{job_id}/chords")
def patch_job_chords(job_id: str, body: ChordsEditBody) -> dict:
    if read_document(job_id) is None:
        raise HTTPException(status_code=404, detail="Job not found")
    payload = [
        {
            "startSec": seg.startSec,
            "endSec": seg.endSec,
            "label": seg.label,
            "root": seg.root,
            "quality": seg.quality,
            "confidence": seg.confidence,
        }
        for seg in body.segments
    ]
    try:
        return update_document(job_id, lambda doc: replace_chord_segments(doc, payload))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None


@app.delete("/jobs/{job_id}")
def remove_job(job_id: str) -> dict:
    deleted = delete_matching_jobs(job_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Job not found")
    return {"ok": True, "id": job_id, "deleted": deleted}


@app.post("/jobs/{job_id}/stems/start")
def start_stems(
    job_id: str,
    model: str = "htdemucs",
    body: StemStartBody | None = Body(default=None),
) -> dict:
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    try:
        requested = requested_stem_model(model, body.model if body else None)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    stems = (doc.get("analyses") or {}).get("stems") or {}
    status = stems.get("status")
    current_model = ((stems.get("payload") or {}).get("model")) or "htdemucs"
    if status == "running":
        return doc
    if status == "complete" and (current_model == requested or current_model == "htdemucs_6s"):
        return doc
    if doc.get("status") not in {"complete", "running"}:
        raise HTTPException(status_code=409, detail="Fast analysis has not finished")
    runtime = stems_runtime()
    if not runtime["available"]:
        return fail_stems_unavailable(
            job_id,
            runtime["warning"] or STEMS_MISSING_WARNING,
            requested,
        )

    def stamp(current: dict) -> None:
        stem_n = len(stem_names_for(requested))
        for name in ("stems", "instrumentation", "vocals"):
            module = dict(current["analyses"].get(name) or {})
            module["status"] = "running"
            module["error"] = None
            module["startedAt"] = utc_now()
            if name == "stems":
                module["progress"] = f"Starting {stem_n}-stem {requested}…"
            current["analyses"][name] = module
            set_module_engine_status(current, name, "running")
        current["analyses"]["stems"]["requestedModel"] = requested
        engine = dict(current["analyses"]["stems"].get("engine") or {})
        engine["name"] = requested
        current["analyses"]["stems"]["engine"] = engine

    update_document(job_id, stamp)
    submit_stems(job_id)
    return read_document(job_id) or doc


@app.post("/jobs/{job_id}/lyrics/start")
def start_lyrics_endpoint(job_id: str) -> dict:
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    lyrics = (doc.get("analyses") or {}).get("lyrics") or {}
    if lyrics.get("status") in {"running", "complete"}:
        return doc
    stems = (doc.get("analyses") or {}).get("stems") or {}
    if stems.get("status") != "complete":
        raise HTTPException(status_code=409, detail="Stems have not finished")
    vocals = (doc.get("analyses") or {}).get("vocals") or {}
    if not (vocals.get("payload") or {}).get("present"):
        raise HTTPException(status_code=409, detail="No singing detected on the vocal stem")
    runtime = lyrics_runtime()
    if not runtime["available"]:
        return fail_lyrics_unavailable(
            job_id,
            runtime["warning"] or "openai-whisper is not installed",
        )
    start_lyrics(job_id)
    submit_lyrics(job_id)
    return read_document(job_id) or doc


@app.put("/jobs/{job_id}/lyrics")
def save_lyrics_endpoint(job_id: str, body: LyricEditBody) -> dict:
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    try:
        return save_lyric_edits(
            job_id,
            [{"startSec": item.startSec, "endSec": item.endSec, "text": item.text} for item in body.lines],
            body.text,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.post("/jobs/{job_id}/stems/skip")
def skip_stems_endpoint(job_id: str) -> dict:
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    stems = (doc.get("analyses") or {}).get("stems") or {}
    if stems.get("status") == "complete":
        return doc
    return skip_stems(job_id)


@app.get("/jobs/{job_id}/audio")
def get_audio(job_id: str):
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    path = mix_playback_path(job_id)
    if path is None:
        raise HTTPException(status_code=404, detail="Original audio missing")
    media = CONTENT_TYPES.get(path.suffix.lower(), "application/octet-stream")
    return FileResponse(
        path,
        media_type=media,
        headers={"Accept-Ranges": "bytes", "Content-Disposition": "inline"},
    )


@app.post("/jobs/{job_id}/stems/{name}/tab")
def start_stem_tab_endpoint(job_id: str, name: str) -> dict:
    if not known_stem(name):
        raise HTTPException(status_code=404, detail="Unknown stem")
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    stems = (doc.get("analyses") or {}).get("stems") or {}
    if stems.get("status") != "complete":
        raise HTTPException(status_code=409, detail="Separate stems before calculating tab")
    existing = (((doc.get("analyses") or {}).get("tabs") or {}).get("payload") or {}).get("stems") or {}
    if (existing.get(name) or {}).get("status") == "running":
        return doc
    path = job_dir(job_id) / "stems" / f"{name}.wav"
    if not path.exists() and name != "drums":
        raise HTTPException(status_code=404, detail="Stem WAV is not on disk")
    next_doc = start_stem_tab(job_id, name)
    submit_tab(job_id, name)
    return next_doc


@app.get("/jobs/{job_id}/drum-pocket")
def get_drum_pocket(job_id: str) -> dict:
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    wav, want = drum_pocket_mod.timing_audio(job_dir(job_id))
    existing = (doc.get("analyses") or {}).get("drumPocket") or {}
    payload = existing.get("payload") or {}
    if (
        existing.get("status") == "complete"
        and payload
        and payload.get("source") == want
        and payload.get("maxNudgeSec") == drum_pocket_mod.MAX_NUDGE_SEC
    ):
        return existing
    if wav is None:
        raise HTTPException(status_code=404, detail="Audio missing")
    beats = ((doc.get("analyses") or {}).get("tempo") or {}).get("payload") or {}
    beat_times = beats.get("beatTimesSec") or []
    if not beat_times:
        raise HTTPException(status_code=409, detail="Beat grid is missing — wait for tempo analysis")
    try:
        import soundfile as sf

        samples, sr = sf.read(str(wav), always_2d=True, dtype="float32")
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Could not read audio for hit timing") from exc
    result = drum_pocket_mod.analyze(samples, int(sr), list(beat_times), source=want)

    def save(current: dict, module=result) -> None:
        current["analyses"]["drumPocket"] = module

    update_document(job_id, save)
    return result


@app.post("/jobs/{job_id}/coach")
def post_coach(job_id: str, body: CoachBody) -> dict:
    runtime = coach_mod.coach_runtime()
    if not runtime["available"]:
        raise HTTPException(status_code=400, detail=runtime["warning"] or "Coach is not configured")
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    try:
        history = [{"role": turn.role, "content": turn.content} for turn in body.messages]
        messages = coach_mod.build_messages(
            coach_mod.metrics_from_doc(doc),
            coach_mod.lyric_lines_from_doc(doc),
            body.genre,
            list(body.references or []),
            history,
            body.mode,
        )
        reply = coach_mod.complete_chat(messages)
    except HTTPException:
        raise
    except coach_mod.CoachConfigError as exc:
        raise HTTPException(status_code=400, detail=coach_mod.public_error(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=coach_mod.public_error(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=coach_mod.public_error(exc)) from exc
    return {
        "reply": reply,
        "model": runtime.get("model"),
        "usedLyricLines": len(coach_mod.lyric_lines_from_doc(doc)),
    }


@app.get("/jobs/{job_id}/stems/{name}.wav")
def get_stem_wav(job_id: str, name: str):
    if not known_stem(name):
        raise HTTPException(status_code=404, detail="Unknown stem")
    path = job_dir(job_id) / "stems" / f"{name}.wav"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stem not ready")
    return FileResponse(
        path,
        media_type="audio/wav",
        headers={"Accept-Ranges": "bytes", "Content-Disposition": "inline"},
    )


@app.get("/jobs/{job_id}/spectrogram.png")
def get_spectrogram(job_id: str):
    path = job_dir(job_id) / "spectrogram.png"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Spectrogram not ready")
    return FileResponse(path, media_type="image/png")


@app.get("/jobs/{job_id}/stems/{name}/spectrogram.png")
def get_stem_spectrogram(job_id: str, name: str):
    if not known_stem(name):
        raise HTTPException(status_code=404, detail="Unknown stem")
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    path = job_dir(job_id) / "stems" / f"{name}.spectrogram.png"
    wav = job_dir(job_id) / "stems" / f"{name}.wav"
    if not path.exists():
        if not wav.exists():
            raise HTTPException(status_code=404, detail="Stem spectrogram not ready")
        try:
            result = frequency.analyze_stem_wav(wav, path, name)
        except Exception as exc:
            raise HTTPException(status_code=500, detail="Could not build stem spectrogram") from exc

        def save(current: dict, stem=name, payload=result["payload"]) -> None:
            current["analyses"]["frequencyTimeline"] = frequency.merge_stem_payloads(
                current["analyses"].get("frequencyTimeline"),
                {stem: payload},
            )

        update_document(job_id, save)
    return FileResponse(path, media_type="image/png")


@app.get("/jobs/{job_id}/surface")
def get_surface(
    job_id: str,
    start: float = 0.0,
    end: float | None = None,
    stem: str | None = None,
    maxHz: float | None = None,
    nFft: int | None = None,
):
    import numpy as np
    import soundfile as sf

    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    job = job_dir(job_id)
    if stem:
        if not known_stem(stem):
            raise HTTPException(status_code=404, detail="Unknown stem")
        path = job / "stems" / f"{stem}.wav"
        if not path.exists():
            raise HTTPException(status_code=404, detail="Stem not ready")
    else:
        pcm = job / "analysis.wav"
        originals = list(job.glob("original.*"))
        path = pcm if pcm.exists() else (originals[0] if originals else None)
        if path is None:
            raise HTTPException(status_code=404, detail="Audio missing")
    try:
        samples, sr = sf.read(str(path), always_2d=False, dtype="float32")
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Could not read audio") from exc
    y = frequency._to_mono(np.asarray(samples))
    duration = float(y.size / sr) if sr else 0.0
    end_sec = duration if end is None else float(end)
    return frequency.surface_window(y, int(sr), float(start), end_sec, max_hz=maxHz, n_fft=nFft)


@app.get("/jobs/{job_id}/stems/{name}/sound")
def get_stem_sound(job_id: str, name: str, start: float = 0.0, end: float | None = None):
    if not known_stem(name):
        raise HTTPException(status_code=404, detail="Unknown stem")
    if read_document(job_id) is None:
        raise HTTPException(status_code=404, detail="Job not found")
    path = job_dir(job_id) / "stems" / f"{name}.wav"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Stem not ready")
    try:
        return stem_sound_mod.analyze_stem_file(path, name, start_sec=start, end_sec=end)
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Could not analyze stem sound") from exc


@app.get("/jobs/{job_id}/analysis.json")
def get_analysis_file(job_id: str):
    path = analysis_path(job_id)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Job not found")
    return FileResponse(path, media_type="application/json", filename="analysis.json")
