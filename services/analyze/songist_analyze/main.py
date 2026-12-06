from __future__ import annotations

import secrets
import shutil
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .config import ALLOWED_EXTENSIONS, DATA_DIR, INBOX_DIR, MAX_UPLOAD_BYTES, PROJECT_UPLOADS
from .decode import extension_ok
from .inbox import list_tracks, resolve_track, sync_inbox
from .jobs import analysis_path, job_dir, new_document, read_document, write_document
from .pipeline import run_job

CONTENT_TYPES = {
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".aac": "audio/aac",
}

executor = ThreadPoolExecutor(max_workers=1)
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
        sync_inbox()
    except Exception:
        pass
    thread = threading.Thread(target=_watch_uploads, name="songist-inbox", daemon=True)
    thread.start()
    yield
    _stop_watch.set()
    executor.shutdown(wait=False)


app = FastAPI(title="Songist analyze", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class InboxJobRequest(BaseModel):
    filename: str


@app.get("/health")
def health() -> dict:
    return {"ok": True, "engine": "songist-analyze", "version": "0.1.0"}


@app.get("/inbox")
def get_inbox() -> dict:
    return {
        "dropPath": str(PROJECT_UPLOADS),
        "inboxPath": str(INBOX_DIR),
        "tracks": list_tracks(),
    }


@app.post("/jobs/from-inbox")
def create_job_from_inbox(body: InboxJobRequest) -> dict:
    try:
        source = resolve_track(body.filename)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Track not found in the VM inbox") from None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None

    filename = source.name
    job_id = "job_" + secrets.token_hex(6)
    dest_dir = job_dir(job_id)
    dest_dir.mkdir(parents=True, exist_ok=True)
    original = dest_dir / f"original{source.suffix.lower()}"
    shutil.copy2(source, original)
    if original.stat().st_size == 0:
        raise HTTPException(status_code=400, detail="Empty file")
    doc = new_document(job_id, filename)
    write_document(job_id, doc)
    executor.submit(run_job, job_id, original)
    return doc


@app.post("/jobs")
async def create_job(file: UploadFile = File(...)) -> dict:
    filename = Path(file.filename or "upload").name
    if not filename or filename in {".", ".."}:
        raise HTTPException(status_code=400, detail="Missing filename")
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
    executor.submit(run_job, job_id, original)
    return doc


@app.get("/jobs/{job_id}")
def get_job(job_id: str) -> dict:
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return doc


@app.get("/jobs/{job_id}/audio")
def get_audio(job_id: str):
    doc = read_document(job_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Job not found")
    matches = list(job_dir(job_id).glob("original.*"))
    if not matches:
        raise HTTPException(status_code=404, detail="Original audio missing")
    path = matches[0]
    media = CONTENT_TYPES.get(path.suffix.lower(), "application/octet-stream")
    return FileResponse(
        path,
        media_type=media,
        filename=doc["audio"]["filename"],
    )


@app.get("/jobs/{job_id}/spectrogram.png")
def get_spectrogram(job_id: str):
    path = job_dir(job_id) / "spectrogram.png"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Spectrogram not ready")
    return FileResponse(path, media_type="image/png")


@app.get("/jobs/{job_id}/analysis.json")
def get_analysis_file(job_id: str):
    path = analysis_path(job_id)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Job not found")
    return FileResponse(path, media_type="application/json", filename="analysis.json")
