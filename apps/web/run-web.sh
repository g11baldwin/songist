#!/usr/bin/env bash
# Kill leftover Vite on 5174, then start a fresh apps/web npm run dev.
# Pair with services/analyze/run-api.sh, or use repo-root ./run.sh for both.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"

"$ROOT/scripts/stop-listen-port.sh" 5174

cd "$HERE"

if [[ ! -d node_modules ]]; then
  echo "Installing apps/web dependencies..."
  npm install
fi

echo "Starting Vite. Open the Local URL it prints (http://127.0.0.1:5174)."
echo "Do not reuse a leftover :5173 or Cursor/Try Live tab."
exec npm run dev:fresh
