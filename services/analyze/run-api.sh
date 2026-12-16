#!/usr/bin/env bash
# Start the analyze API with env from a gitignored .env next to this script.
# Copy .env.example to .env and set OPENAI_API_KEY. Do not put a real key in git.
set -euo pipefail

cd "$(dirname "$0")"

if [[ ! -f .env ]]; then
  echo "Missing .env next to run-api.sh." >&2
  echo "Copy .env.example to .env and set OPENAI_API_KEY (straight quotes, or leave the value unquoted)." >&2
  exit 1
fi

if [[ ! -x .venv/bin/python ]]; then
  echo "Missing .venv. From services/analyze run: python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

exec .venv/bin/python -m uvicorn songist_analyze.main:app --reload --port 8000
