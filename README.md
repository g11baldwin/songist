# Songist

Local song analyzer. Python listens; TypeScript presents.

Upload a mix (`wav`, `flac`, `mp3`, `m4a`, `ogg`, `aac`, up to 30 minutes). The analyzer decodes it with ffmpeg and reports a zoomable log-frequency spectrogram, constant tempo, key, stereo image, and integrated loudness. Optionally it then separates four Hybrid Demucs stems (`vocals`, `drums`, `bass`, `other`) with mute/solo playback, an L–R pan stage, a 3D mix cube (pan / height / depth from delay and reverb-ish tails), and vocal-present from vocal-stem energy.

## Run locally

Do this **on your computer**, in your own Chrome (or Safari). Try Live is a picture of a VM: it has no speakers, and Download stays in that VM’s `~/Downloads`.

Until [PR #1](https://github.com/g11baldwin/songist/pull/1) is merged, clone the stems branch:

```bash
git clone https://github.com/g11baldwin/songist.git
cd songist
git checkout cursor/stems-per-stem-pan-7316
```

Install `ffmpeg` (macOS: `brew install ffmpeg`). Python 3.11+ and Node 18+ are enough.

Terminal 1 — analysis API:

```bash
cd services/analyze
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# Optional stems (heavy). CPU torch wheel if you have no CUDA:
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-stems.txt
uvicorn songist_analyze.main:app --host 127.0.0.1 --port 8000
```

Terminal 2 — web UI:

```bash
cd apps/web
npm install
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). The Vite dev server proxies `/api` to the FastAPI process on port 8000.

Fast analysis finishes without waiting on Demucs. On a CUDA GPU, stems start on their own worker after the fast path. On CPU the UI warns that separation often takes 5–20 minutes for a real mix and lets you skip. Failures stay `failed` / `skipped`; stems are never faked.

On Try Live, drop a song into the Project folder `media/uploads/` (full path `/cursor/stores/bc-644e54a2-d94c-4379-ae4f-cd8684fd374f/media/uploads`). The app copies it to `/home/ubuntu/Songist-Uploads` and lists it. **Open file on this VM** uses the browser file picker on that same inbox.

A known-tempo fixture lives at `services/analyze/fixtures/c-major-120bpm.wav` (120 BPM, C major, stereo). Generate it with:

```bash
cd services/analyze
.venv/bin/python scripts/make_fixture.py
```

Stem metrics (no Demucs) from `services/analyze`:

```bash
PYTHONPATH=. .venv/bin/python -m pytest tests/test_stem_metrics.py
```

## Out of this slice

Chords, lyrics lookup, Whisper, vocal-effect labels, microphone input, accounts, and cloud GPU productization are not in this slice.
