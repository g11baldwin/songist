#!/usr/bin/env python3
"""Download Whisper checkpoints into WHISPER_CACHE without using openai-whisper's urllib.

Does not disable TLS for the analyze API. Optional --insecure applies only to this script.
"""

from __future__ import annotations

import argparse
import ssl
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from songist_analyze.modules import whisper_weights  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch Whisper weights into the Songist cache")
    parser.add_argument("--model", default="base", choices=sorted(whisper_weights.WHISPER_MODELS))
    parser.add_argument(
        "--ca-bundle",
        help="PEM file used only for this download (same as SONGIST_SSL_CA_FILE)",
    )
    parser.add_argument(
        "--insecure",
        action="store_true",
        help="Skip TLS verify for this download only. Last resort; do not export this to uvicorn.",
    )
    args = parser.parse_args()
    if args.ca_bundle:
        import os

        os.environ["SONGIST_SSL_CA_FILE"] = args.ca_bundle

    name = args.model
    existing = whisper_weights.find_checkpoint(name)
    if existing is not None:
        print(f"Already present: {existing}")
        return 0

    dest = whisper_weights.write_cache_dir() / whisper_weights.WHISPER_MODELS[name]["filename"]
    info = whisper_weights.WHISPER_MODELS[name]
    if args.insecure:
        context = ssl._create_unverified_context()
        print("TLS verify disabled for this fetch only.", file=sys.stderr)
    else:
        context = whisper_weights.ssl_context()
    try:
        whisper_weights._download(info["url"], dest, context)
    except Exception as exc:
        print(whisper_weights.missing_weights_message(name, str(exc)), file=sys.stderr)
        return 1
    if whisper_weights._sha256_file(dest) != info["sha256"]:
        dest.unlink(missing_ok=True)
        print(whisper_weights.missing_weights_message(name, "downloaded file failed SHA256"), file=sys.stderr)
        return 1
    print(dest)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
