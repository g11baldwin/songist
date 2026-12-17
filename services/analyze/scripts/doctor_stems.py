#!/usr/bin/env python3
"""Print the interpreter uvicorn uses, demucs/torch import, GET /health and /jobs.

Same binary as run-api.sh:

  cd services/analyze
  .venv/bin/python scripts/doctor_stems.py
"""
from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request


def _import_one(name: str) -> str:
    try:
        mod = __import__(name)
        version = getattr(mod, "__version__", "?")
        return f"{name} ok {version}"
    except Exception as exc:
        return f"{name} {type(exc).__name__}: {exc}"


def _get(url: str) -> str:
    try:
        with urllib.request.urlopen(url, timeout=5) as response:
            body = json.loads(response.read().decode())
            return json.dumps(body, indent=2)[:8000]
    except urllib.error.URLError as exc:
        return f"{url} unreachable ({exc}). Start ./run-api.sh first."
    except Exception as exc:
        return f"{url} {type(exc).__name__}: {exc}"


def main() -> None:
    print("executable", sys.executable)
    print("version", sys.version.replace("\n", " "))
    print("sys.path")
    for entry in sys.path[:8]:
        print(" ", entry)
    for name in ("demucs", "torch", "torchaudio"):
        print(_import_one(name))
    health = _get("http://127.0.0.1:8000/health")
    print("GET /health")
    print(health)
    jobs = _get("http://127.0.0.1:8000/jobs")
    print("GET /jobs")
    try:
        payload = json.loads(jobs)
        print("dataPath", payload.get("dataPath"))
        print("thisComputer", payload.get("thisComputer"))
        rows = payload.get("jobs") or []
        print("jobs", len(rows))
        for row in rows[:5]:
            print(" ", row.get("id"), row.get("filename"))
    except json.JSONDecodeError:
        print(jobs)


if __name__ == "__main__":
    main()
