#!/bin/bash
# One-time setup. Safe to run again.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

PY=""
for c in python3.12 python3.13 python3.11 python3; do
  if command -v "$c" >/dev/null && "$c" -c 'import sys; sys.exit(not (3,11) <= sys.version_info[:2] <= (3,13))'; then PY="$c"; break; fi
done
[ -n "$PY" ] || { echo "Python 3.11, 3.12 or 3.13 is needed. Install it with: brew install python@3.12"; exit 1; }
command -v npm >/dev/null || { echo "Node.js is needed. Install it with: brew install node"; exit 1; }

echo "==> Backend ($($PY --version))"
[ -d "$ROOT/backend/.venv" ] || "$PY" -m venv "$ROOT/backend/.venv"
"$ROOT/backend/.venv/bin/python" -m pip install -q --disable-pip-version-check -r "$ROOT/backend/requirements.txt"
[ -f "$ROOT/backend/.env" ] || { cp "$ROOT/backend/.env.example" "$ROOT/backend/.env"; chmod 600 "$ROOT/backend/.env"; echo "    Created backend/.env (add your Gemini key there, optional)"; }

echo "==> Local search model (64 MB, first time only)"
(cd "$ROOT/backend" && .venv/bin/python -c "
from fastembed import TextEmbedding
from app.config import MODELS, settings
TextEmbedding(settings.embedding_model, cache_dir=str(MODELS))" 2>/dev/null) || echo "    Could not download it. The app will use keyword search instead."

echo "==> Frontend"
(cd "$ROOT/frontend" && npm install --no-fund --no-audit)
echo "Done. Start the app with: ./scripts/start.sh"
