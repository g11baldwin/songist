# Songist

Local song analyzer. Python listens; TypeScript presents.

Upload a mix (`wav`, `flac`, `mp3`, `m4a`, `ogg`, `aac`). The analyzer decodes it with ffmpeg and reports a log-frequency spectrogram, constant tempo, key, a chord timeline, stereo image, a playhead-synced mix viewer (width/phase over time, stereo-by-band, mid/side goniometer, mix attributes — analysis only, not faders), and integrated loudness. **Compare** a song to mixes you have opened on this computer. Save a commercial file you already have as a named reference — this machine keeps the numbers in `services/analyze/data/compare-library.json`, not a hit catalog and not a second copy of the audio. Genre chips are typical commercial ranges. **Audition** is a temporary reverb/delay listen on the mix or a stem, plus hit timing closer to or farther from the song’s meter (not drumhead tension) — drums stem when Demucs has one, otherwise mix transients with a disclaimer that the whole mix (including vocals) will move; it does not bounce a new master. **Coach** talks story and arrangement from this mix’s numbers and Whisper lines — never a hit’s published lyrics. OpenAI-compatible chat needs `SONGIST_LLM_API_KEY` (or `OPENAI_API_KEY`). Anthropic uses `ANTHROPIC_API_KEY` or a `sk-ant-` key, `SONGIST_LLM_BASE_URL=https://api.anthropic.com/v1`, `SONGIST_LLM_MODEL=claude-sonnet-4-5`, and header `x-api-key` (not Bearer). Restart uvicorn after changing keys. Optionally it then separates Hybrid Demucs stems: four-stem (`vocals`, `drums`, `bass`, `other`) by default, with timbre labels on the leftover `other` row, or six-stem on request (`guitar` and `piano` pulled out of other). Mute/solo playback, stack two or more stems together, 0.5×–2× (pitch held), an L–R pan stage, and vocal-present from vocal-stem energy. If that vocal stem has singing, Whisper transcribes the sung words onto a timed lyric lane — speech-to-text, not a licensed lyric sheet.

The chord timeline is a CPU chroma estimate (major/minor triads, then G7 / Gm7 / Gmaj7 when the 7th is clear). It will swap relatives, miss inversions, and smear on dense mixes — the UI always shows that disclaimer. A buried 7th stays a triad rather than a fake G7. Tempo uses the grooving section of the mix, then the drums stem if it disagrees (without flipping ½×/2× ties). After stems finish, **Calculate tab** on a row (vocals, bass, guitar, other) estimates a melody from that stem’s pitch. Vocals are sung note names on a pitch staff, not a guitar neck. Piano is pitched notes. Bass, guitar, and leftover other stay on frets. Use **More / Less sensitive** per stem. Drums are skipped. Fret choices are a guess. Labels on `other` are a timbre guess, not isolated parts.

## Run locally

Do this **on your computer**, in your own Chrome (or Safari). **Open file** or drag-and-drop a mix from your disk — the same picker you use in any web app. Jobs stay in `services/analyze/data/jobs` on the machine running the API. Try Live is a picture of a VM: it has no speakers, and a browser Download stays in that VM’s `~/Downloads`, not on your Mac.

If the header still says **Open file on this VM**, you are on `main` or an old Vite session. Check out this branch, stop `npm run dev` (Ctrl+C), start it again, then hard-refresh the browser.

```bash
git clone https://github.com/g11baldwin/songist.git
cd songist
git checkout cursor/saved-reference-library-131e
```

Install `ffmpeg` (macOS: `brew install ffmpeg`). Python 3.11+ and Node 18+ are enough.

Run the `cd` lines from the **repo root** (`songist/`). If the shell is already in `services/analyze`, `cd services/analyze` will print `no such file or directory` — skip it. If uvicorn says **address already in use** on port 8000, an old API is still running (that is the process you want to replace after a branch change):

```bash
lsof -nP -iTCP:8000 -sTCP:LISTEN
kill <PID>
```

Same idea for Vite on 5173. Then start both terminals again.

Terminal 1 — analysis API:

```bash
cd services/analyze
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# Optional stems (heavy). CPU torch wheel if you have no CUDA:
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-stems.txt
# Whisper weights (~140MB). Copy base.pt here if HTTPS verify fails on your network:
#   services/analyze/models/whisper/base.pt
# or:  WHISPER_CACHE=/path/to/folder   SONGIST_WHISPER_MODEL=/path/to/base.pt
# Fetch (scoped CA: SONGIST_SSL_CA_FILE=/path/to/corp-root.pem):
#   .venv/bin/python scripts/fetch_whisper_model.py
# Coach — export in this same shell, then start (or restart) uvicorn. Do not paste keys into chat.
# Anthropic:
#   export ANTHROPIC_API_KEY=…          # or SONGIST_LLM_API_KEY with a sk-ant- key
#   export SONGIST_LLM_PROVIDER=anthropic
#   export SONGIST_LLM_BASE_URL=https://api.anthropic.com/v1
#   export SONGIST_LLM_MODEL=claude-sonnet-4-5
# OpenAI-compatible:
#   export SONGIST_LLM_API_KEY=…        # or OPENAI_API_KEY
#   export SONGIST_LLM_BASE_URL=https://api.openai.com/v1
#   export SONGIST_LLM_MODEL=gpt-4o-mini
.venv/bin/python -m uvicorn songist_analyze.main:app --host 127.0.0.1 --port 8000
```

Terminal 2 — web UI (from the repo root, in a second terminal):

```bash
cd apps/web
npm install
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173) in a browser on this computer. The Vite dev server proxies `/api` to the FastAPI process on port 8000. You should see **Drop a mix from this computer** (the big drop zone hides only while a previous analysis is restoring). Choose a file from your disk, or drop it on the page. Past analyses on this machine list from `services/analyze/data/jobs` after reload. Songs you opened on Try Live or another computer stayed on that machine — they do not follow you to a Mac. Optional: copy audio into `~/Songist-Uploads` and it will list as not-yet-analyzed files.

Whisper weights live outside git (`services/analyze/models/whisper/base.pt`, ~140MB). Capture lyrics uses that file and does not need HTTPS once it is there. `WHISPER_CACHE` is a folder of `.pt` files; `SONGIST_WHISPER_MODEL` is a single checkpoint. If download fails with `CERTIFICATE_VERIFY_FAILED` (self-signed in the chain), copy `base.pt` into the cache or run `scripts/fetch_whisper_model.py` with `SONGIST_SSL_CA_FILE` pointing at your private CA. That env var applies only to the Whisper fetch, not to Python globally. Do not set `PYTHONHTTPSVERIFY=0`.

Fast analysis finishes without waiting on Demucs. If Demucs/PyTorch are not installed, the Stems card says so (it does not pretend CPU separation will run), the lyric timeline stays empty until a vocal stem exists, and hit timing vs the meter still runs on mix transients. On a CUDA GPU, stems start on their own worker after the fast path. On CPU the UI warns that separation often takes 5–20 minutes for a real mix and lets you skip. Six-stem (guitar + piano) is a second, slower Demucs model — request it from the stems card. Failures stay `failed` / `skipped`; stems are never faked.

A known-tempo fixture lives at `services/analyze/fixtures/c-major-120bpm.wav` (120 BPM, C major, stereo). Generate it with:

```bash
cd services/analyze
.venv/bin/python scripts/make_fixture.py
```

Stem metrics (no Demucs) from `services/analyze`:

```bash
PYTHONPATH=. .venv/bin/python -m pytest tests/test_inbox.py tests/test_jobs.py tests/test_compare_library.py tests/test_stem_metrics.py tests/test_other_labels.py tests/test_chords.py tests/test_tab.py tests/test_tempo.py tests/test_lyrics.py tests/test_whisper_weights.py tests/test_stems_runtime.py tests/test_drum_pocket.py tests/test_coach.py
```

## Out of this slice

Licensed lyric lookup, vocal-effect labels, microphone input, accounts, and cloud GPU productization are not in this slice.
