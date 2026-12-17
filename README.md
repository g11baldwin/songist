# Songist

Local song analyzer. Python listens; TypeScript presents.

Upload a mix (`wav`, `flac`, `mp3`, `m4a`, `ogg`, `aac`). The analyzer decodes it with ffmpeg and reports a log-frequency spectrogram (3D waterfall Hz chips include **1 kHz** so bass/low mids fill the floor), constant tempo, key, a chord timeline, stereo image, a playhead-synced mix viewer (width/phase over time, stereo-by-band, mid/side goniometer, mix attributes — analysis only, not faders), and integrated loudness. **Compare** a song to mixes you have opened on this computer. Save a commercial file you already have as a named reference — this machine keeps the numbers in `services/analyze/data/compare-library.json`, not a hit catalog and not a second copy of the audio. Genre chips are typical commercial ranges. **Audition** is a temporary reverb/delay listen on the mix or a stem, plus hit timing closer to or farther from the song’s meter (not drumhead tension) — drums stem when Demucs has one, otherwise mix transients with a disclaimer that the whole mix (including vocals) will move; it does not bounce a new master. **Coach** talks story and arrangement from this mix’s numbers and Whisper lines — never a hit’s published lyrics (needs `SONGIST_LLM_API_KEY` or `OPENAI_API_KEY` on the analyze API; optional `SONGIST_LLM_BASE_URL` and `SONGIST_LLM_MODEL`, default `gpt-4o-mini`). Optionally it then separates Hybrid Demucs stems: four-stem (`vocals`, `drums`, `bass`, `other`) by default, with timbre labels on the leftover `other` row, or six-stem on request (`guitar` and `piano` pulled out of other). Mute/solo playback, stack two or more stems together, 0.5×–2× (pitch held), an L–R pan stage, and vocal-present from vocal-stem energy. If that vocal stem has singing, Whisper transcribes the sung words onto a timed lyric lane — speech-to-text, not a licensed lyric sheet.

The chord timeline is a CPU chroma estimate (major/minor triads, then G7 / Gm7 / Gmaj7 when the 7th is clear). Click a bubble to change its label, merge it with a neighbor, or split it in two — edits stay with last analysis. Chord lane controls sit in labeled groups: **Labels** (Concert key vs Nashville), **Bars** (measure numbers), and **Density** (Less / More passing chords). **Concert key** (default) keeps those chart labels; **Nashville** uses the same qualities as numbers from the detected tonic (`G7` → `57` in C, `4m` for four-minor). **Measures** draws bar numbers on that same lane from the analysis beat grid (4/4). The Concert vs Nashville choice is stored in the browser with last analysis. It will swap relatives, miss inversions, and smear on dense mixes — the UI always shows that disclaimer. A buried 7th stays a triad rather than a fake G7. Tempo uses the grooving section of the mix, then the drums stem if it disagrees (without flipping ½×/2× ties). After stems finish, **Calculate tab** on a row (vocals, bass, guitar, other) estimates a melody from that stem’s pitch. Vocals are sung note names on a pitch staff, not a guitar neck. Piano is pitched notes. Bass, guitar, and leftover other stay on frets. **Staff** (optional, next to **Note labels**) draws those same notes as sheet music: treble clef, bass clef for bass guitar, with durations, rests, and accidentals quantized from the pitch track — not a part to gig from. Staff 8th / 16th / 32nd flags are filled and colored so they stay distinct; **Zoom − / +** (or Ctrl+wheel) on the tab row stretches the line, and the playing stem’s tab follows the playhead. Use **More / Less sensitive** per stem. Drums are skipped. Fret choices are a guess. Labels on `other` are a timbre guess, not isolated parts.

## Run locally

Do this **on your computer**, in your own Chrome (or Safari). **Open file** or drag-and-drop a mix from your disk — the same picker you use in any web app. Jobs stay in `~/Songist-Data/jobs` on a Mac (`SONGIST_DATA_DIR`, default from `run-api.sh`) so Past survives uvicorn restart and a new git checkout. Older checkouts used `services/analyze/data/jobs`; the API copies those folders into the stable dir once. Try Live is a picture of a VM: it has no speakers, and a browser Download stays in that VM’s `~/Downloads`, not on your Mac.

Past analyses lists only mixes you opened on this computer (newest five, duplicates collapsed). Seed/demo names such as `other.wav`, `verse-take.wav`, `chorus-ref.wav`, `demo-mix.wav`, and `older-cut.wav` are not copied into the inbox or job list; leftover folders with those names are removed. Files ready and Past list on the Local URL `npm run dev` prints (this checkout uses http://127.0.0.1:5174) when the API is this computer — not on a leftover Cursor/Try Live tab. `Lost_5-short.wav` is a real mix and stays.

```bash
git clone https://github.com/g11baldwin/songist.git
cd songist
```

Install `ffmpeg` (macOS: `brew install ffmpeg`). Python 3.11+ and Node 18+ are enough.

Run the `cd` lines from the **repo root** (`songist/`). If the shell is already in `services/analyze`, `cd services/analyze` will print `no such file or directory` — skip it. If uvicorn says **address already in use** on port 8000, or Chrome still logs `GET http://localhost:5174/api/jobs` 502/404, an old process is still bound. `./run.sh` (or `run-api.sh` + `apps/web/run-web.sh`) kills those listeners and starts a fresh API + Vite:

```bash
./run.sh
```

That loads `services/analyze/.env` via `run-api.sh`, waits for `127.0.0.1:8000`, then starts Vite. Ctrl+C stops both. Two terminals still work; each script kills its own leftover port first. Open the Local URL Vite prints — do not type a port from memory.

Terminal 1 — analysis API (from the repo root):

```bash
cd services/analyze
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# Optional stems (heavy). Must be this .venv, then restart uvicorn.
# git pull does not uninstall Demucs; recreating .venv or skipping these lines does.
# macOS — default PyPI (not the Linux CPU wheel index):
pip install torch torchaudio
pip install -r requirements-stems.txt
# Linux CPU (no CUDA), instead of the torch line above:
# pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
# pip install -r requirements-stems.txt
# Whisper weights (~140MB). Copy base.pt here if HTTPS verify fails on your network:
#   services/analyze/models/whisper/base.pt
# or:  WHISPER_CACHE=/path/to/folder   SONGIST_WHISPER_MODEL=/path/to/base.pt
# Fetch (scoped CA: SONGIST_SSL_CA_FILE=/path/to/corp-root.pem):
#   .venv/bin/python scripts/fetch_whisper_model.py
# Coach HTTPS on Mac framework Python:
#   pip install certifi
```

Coach key — copy the example, then paste `OPENAI_API_KEY` with **straight** quotes (`"`), not curly `“ ”`. `.env` is gitignored; do not commit it.

```bash
cd services/analyze
cp .env.example .env
```

In `.env`:

```
OPENAI_API_KEY="paste-your-key"
# optional:
# SONGIST_LLM_MODEL="gpt-4o-mini"
```

Start (from the repo root; skip the `cd` if you are already in `services/analyze`):

```bash
cd services/analyze && ./run-api.sh
```

Terminal 2 — web UI (from the repo root, in a second terminal):

```bash
cd apps/web
./run-web.sh
```

npm 11.21+ / 12 may warn that `esbuild` and `fsevents` have install scripts (`./run-web.sh` runs `npm install` when `node_modules` is missing). **Do not** `npm install esbuild` or `fsevents`, and **do not** run `npm approve-scripts` (that writes `allowScripts` into `package.json` and then `git pull` diverges). esbuild already comes with Vite; fsevents is an optional Mac file watcher. If `apps/web/package.json` gained an `allowScripts` block, delete it — restore the file from git, then pull:

```bash
# from the repo root
git restore apps/web/package.json
git pull origin main
cd apps/web
./run-web.sh
```

If `git pull` says the branches have diverged because you already committed that block, and you have no other local commits you need:

```bash
git fetch origin
git reset --hard origin/main
```

Ignore the install-scripts warning. Vite still runs.

After `npm run dev`, open the **Local** URL Vite prints (this checkout: [http://127.0.0.1:5174](http://127.0.0.1:5174)). Do not reuse an old :5173 tab. The Vite dev server proxies `/api` to `http://127.0.0.1:8000` (IPv4). uvicorn is `--host 127.0.0.1`, not `localhost`/`::1`; Chrome on `http://localhost:5174` should still list Past from that 8000 JSON even if the proxy 502s. The top of the dashboard is two icons: **Drop a mix from this computer** and **Past analyses**. Click either to expand a short strip — not a large block. Past: pick a song, then Open or Remove, or step newer/older. The scroller shows the newest five, then scrolls. Remove (after confirm) deletes every stored copy of that mix. Songs you opened on Try Live or another computer stayed on that machine. Optional Files ready (`~/Songist-Uploads`) lists on that Vite URL when the API is this computer. Ignore leftover Cursor/Try Live tabs.

If stems still look missing, print the real probe (same binary as uvicorn) instead of guessing pip:

```bash
cd services/analyze
.venv/bin/python scripts/doctor_stems.py
```

`GET /health` includes `python`, `dataDir`, `stems.demucsError`, and `stems.torchError`.

Whisper weights live outside git (`services/analyze/models/whisper/base.pt`, ~140MB). Capture lyrics uses that file and does not need HTTPS once it is there. `WHISPER_CACHE` is a folder of `.pt` files; `SONGIST_WHISPER_MODEL` is a single checkpoint. If download fails with `CERTIFICATE_VERIFY_FAILED` (self-signed in the chain), copy `base.pt` into the cache or run `scripts/fetch_whisper_model.py` with `SONGIST_SSL_CA_FILE` pointing at your private CA. Coach uses the same PEM for HTTPS to OpenAI. Do not set `PYTHONHTTPSVERIFY=0`.

Fast analysis finishes without waiting on Demucs. If Demucs/PyTorch are not installed, the Stems card says so (it does not pretend CPU separation will run), the lyric timeline stays empty until a vocal stem exists, and hit timing vs the meter still runs on mix transients. Lyric **Edit / Save** writes onto that mix’s job on this computer, so Past → Open of that mix keeps the fix after you open another song. On a CUDA GPU, stems start on their own worker after the fast path. On CPU the UI warns that separation often takes 5–20 minutes for a real mix and lets you skip. Six-stem (guitar + piano) is a second, slower Demucs model — request it from the stems card. Failures stay `failed` / `skipped`; stems are never faked.

A known-tempo fixture lives at `services/analyze/fixtures/c-major-120bpm.wav` (120 BPM, C major, stereo). Generate it with:

```bash
cd services/analyze
.venv/bin/python scripts/make_fixture.py
```

Tests (fast, no Demucs). GitHub Actions runs these on every pull request and on `main`:

```bash
cd apps/web && npm test && npx tsc -b
cd services/analyze && .venv/bin/pip install -r requirements-dev.txt
PYTHONPATH=. .venv/bin/python -m pytest tests -q
```

The `tests` check on the Tests workflow fails if either job fails. Mark that check required on `main` so a red run cannot merge.

## Out of this slice

Licensed lyric lookup, vocal-effect labels, microphone input, accounts, and cloud GPU productization are not in this slice.
