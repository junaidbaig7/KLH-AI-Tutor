#!/bin/bash
# Starts the backend and the frontend together. Ctrl+C stops both.
# Use --lan to let other laptops on the same network open the app.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -x "$ROOT/backend/.venv/bin/python" ] && [ -d "$ROOT/frontend/node_modules" ] || { echo "First run: ./scripts/setup.sh"; exit 1; }
for p in 8000 5173; do
  if lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $p is already in use. Stop that program first:"; lsof -nP -iTCP:$p -sTCP:LISTEN; exit 1
  fi
done
BACK=""; FRONT=""
stop() { trap - EXIT INT TERM; echo; echo "Stopping..."; [ -n "$FRONT" ] && kill "$FRONT" 2>/dev/null; [ -n "$BACK" ] && kill "$BACK" 2>/dev/null; wait 2>/dev/null; }
trap stop EXIT; trap 'exit 130' INT TERM

echo "==> Backend"
(cd "$ROOT/backend" && exec .venv/bin/python -W ignore::FutureWarning -m uvicorn app.main:app --port 8000) & BACK=$!
for _ in $(seq 1 90); do
  curl -fs -m 2 http://127.0.0.1:8000/health >/dev/null 2>&1 && break
  kill -0 "$BACK" 2>/dev/null || { echo "The backend stopped. See the error above."; exit 1; }
  sleep 1
done
curl -fs -m 2 http://127.0.0.1:8000/health >/dev/null || { echo "The backend did not answer in 90 seconds."; exit 1; }

echo "==> Frontend"
ARGS=(); [ "${1:-}" = "--lan" ] && ARGS=(-- --host)
(cd "$ROOT/frontend" && exec npm run dev "${ARGS[@]+"${ARGS[@]}"}") & FRONT=$!
sleep 2
echo
echo "  App       http://localhost:5173"
echo "  API       http://localhost:8000"
echo "  API docs  http://localhost:8000/docs"
echo "  Press Ctrl+C to stop."
while kill -0 "$BACK" 2>/dev/null && kill -0 "$FRONT" 2>/dev/null; do sleep 1; done
echo "One of the servers stopped. See the messages above."
exit 1
