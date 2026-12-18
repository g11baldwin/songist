#!/usr/bin/env bash
# Fresh Songist on this computer: kill leftover API/Vite, load .env via run-api.sh, start Vite.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

"$ROOT/scripts/stop-listen-port.sh" 8000
"$ROOT/scripts/stop-listen-port.sh" 5174

"$ROOT/services/analyze/run-api.sh" &
API_PID=$!

cleanup() {
  trap - EXIT INT TERM
  kill "$API_PID" 2>/dev/null || true
  wait "$API_PID" 2>/dev/null || true
  "$ROOT/scripts/stop-listen-port.sh" 8000 || true
}
trap cleanup EXIT INT TERM

ready=0
for ((i = 0; i < 80; i += 1)); do
  if curl -sf -o /dev/null --max-time 0.5 "http://127.0.0.1:8000/health" 2>/dev/null; then
    ready=1
    break
  fi
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "Analyze API exited before it was ready on 127.0.0.1:8000." >&2
    exit 1
  fi
  sleep 0.25
done
if [[ "$ready" != 1 ]]; then
  echo "Analyze API did not become ready on 127.0.0.1:8000." >&2
  exit 1
fi

"$ROOT/apps/web/run-web.sh"
