# Songist

Local song analyzer. Python listens; TypeScript presents.

Upload a mix (`wav`, `flac`, `mp3`, `m4a`, `ogg`, `aac`). The analyzer decodes it with ffmpeg and reports a log-frequency spectrogram, constant tempo, key, a chord timeline, stereo image, and integrated loudness.

The chord timeline is a CPU chroma estimate (major/minor/dim triads). It will swap relatives, miss inversions, and smear on dense mixes — the UI always shows that disclaimer.

## Run locally

Terminal 1 — analysis API:

```bash
cd services/analyze
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn songist_analyze.main:app --host 127.0.0.1 --port 8000
```

Terminal 2 — web UI:

```bash
cd apps/web
npm install
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). The Vite dev server proxies `/api` to the FastAPI process on port 8000.

On Try Live, drop a song into the Project folder `media/uploads/` (full path `/cursor/stores/bc-644e54a2-d94c-4379-ae4f-cd8684fd374f/media/uploads`). The app copies it to `/home/ubuntu/Songist-Uploads` and lists it. **Open file on this VM** uses the browser file picker on that same inbox.

A known-tempo fixture lives at `services/analyze/fixtures/c-major-120bpm.wav` (120 BPM, C major, stereo). Generate it with:

```bash
cd services/analyze
.venv/bin/python scripts/make_fixture.py
```

## Out of this slice

Stem separation, lyrics, Whisper, vocal effects, microphone input, accounts, and cloud GPU jobs are not in this demo.
