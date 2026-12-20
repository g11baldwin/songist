#!/usr/bin/env bash
# Start the analyze API with env from a gitignored .env next to this script.
# Copy .env.example to .env and set OPENAI_API_KEY. Do not put a real key in git.
# Kills leftover uvicorn on :8000 first. Vite is apps/web/run-web.sh or repo-root ./run.sh.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
"$ROOT/scripts/stop-listen-port.sh" 8000

cd "$HERE"

if [[ ! -f .env ]]; then
  echo "Missing .env next to run-api.sh." >&2
  echo "Copy .env.example to .env and set OPENAI_API_KEY (straight quotes, or leave the value unquoted)." >&2
  exit 1
fi

if [[ ! -x .venv/bin/python ]]; then
  echo "Missing .venv. From services/analyze run:" >&2
  echo "  python3 -m venv .venv && .venv/bin/pip install -r requirements.txt" >&2
  echo "Optional stems (htdemucs, 4-stem default):" >&2
  echo "  .venv/bin/pip install torch torchaudio && .venv/bin/pip install -r requirements-stems.txt" >&2
  echo "macOS uses those torch lines (PyPI). Linux CPU: add --index-url https://download.pytorch.org/whl/cpu on torch." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

# Past analyses. A new git checkout has an empty services/analyze/data/jobs.
# Default on a Mac is ~/Songist-Data (jobs in ~/Songist-Data/jobs). Override in .env.
if [[ -z "${SONGIST_DATA_DIR:-}" ]]; then
  case "$(uname -s)" in
    Darwin) export SONGIST_DATA_DIR="${HOME}/Songist-Data" ;;
  esac
fi

# Keep job writes out of the reload watcher (they used to live under this folder).
exec .venv/bin/python -m uvicorn songist_analyze.main:app --reload --reload-exclude data --host 127.0.0.1 --port 8000
