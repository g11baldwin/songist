#!/usr/bin/env bash
# Stop whatever is LISTEN on a TCP port (leftover uvicorn --reload or Vite).
# Usage: stop-listen-port.sh 8000
set -euo pipefail

port="${1:?port}"
if ! [[ "$port" =~ ^[0-9]+$ ]]; then
  echo "stop-listen-port.sh: port must be a number, got ${port}" >&2
  exit 1
fi

if ! command -v lsof >/dev/null 2>&1; then
  echo "stop-listen-port.sh needs lsof to free port ${port}." >&2
  exit 1
fi

listen_pids() {
  lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true
}

parent_looks_like_dev() {
  local ppid="$1"
  local args
  args="$(ps -o args= -p "$ppid" 2>/dev/null || ps -o command= -p "$ppid" 2>/dev/null || true)"
  case "$args" in
    *uvicorn*|*python*|*Python*|*node*|*vite*|*npm*) return 0 ;;
    *) return 1 ;;
  esac
}

pids="$(listen_pids | tr '\n' ' ' | sed 's/[[:space:]]*$//')"
if [[ -z "$pids" ]]; then
  exit 0
fi

echo "Stopping leftover listener on port ${port} (PID ${pids})"
for pid in $pids; do
  [[ -z "$pid" ]] && continue
  ppid="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ' || true)"
  kill "$pid" 2>/dev/null || true
  if [[ -n "${ppid:-}" ]] && parent_looks_like_dev "$ppid"; then
    kill "$ppid" 2>/dev/null || true
  fi
done

sleep 0.4
pids="$(listen_pids | tr '\n' ' ' | sed 's/[[:space:]]*$//')"
if [[ -n "$pids" ]]; then
  echo "Force-stopping leftover listener on port ${port} (PID ${pids})"
  for pid in $pids; do
    [[ -z "$pid" ]] && continue
    kill -9 "$pid" 2>/dev/null || true
  done
  sleep 0.2
fi
