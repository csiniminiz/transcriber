#!/usr/bin/env bash
# Start the optional speaker-diarization service on http://127.0.0.1:8765.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/server/.venv/bin/python"

if [[ ! -x "$PY" ]]; then
  echo "Diarization environment missing (server/.venv)." >&2
  echo "See 'Speaker diarization' in README.md to install it." >&2
  exit 1
fi

if [[ -z "${HF_TOKEN:-}" && ! -f "$HOME/.cache/huggingface/token" ]]; then
  echo "No Hugging Face token found. Log in first:" >&2
  echo "  $ROOT/server/.venv/bin/huggingface-cli login" >&2
  exit 1
fi

echo "Starting speaker diarization on 127.0.0.1:8765 (Ctrl+C to stop) ..."
exec "$PY" "$ROOT/server/diarize.py"
