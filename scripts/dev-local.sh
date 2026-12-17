#!/usr/bin/env bash
# Uses the prepared local virtualenv and, if needed, Codex's bundled Node.
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -x "$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node" ]]; then
  export PATH="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
fi
cleanup() { kill "${BACK_PID:-}" "${WEB_PID:-}" 2>/dev/null || true; }
trap cleanup EXIT
(cd "$PROJECT_DIR/backend" && .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000) &
BACK_PID=$!
(cd "$PROJECT_DIR/web" && node node_modules/vite/bin/vite.js --host 127.0.0.1) &
WEB_PID=$!
wait
