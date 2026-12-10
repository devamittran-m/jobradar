#!/usr/bin/env bash
# macOS/Linux: set up (first run) and start both servers. Ctrl+C stops both.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -d backend/.venv ]; then
  python3 -m venv backend/.venv
  backend/.venv/bin/pip install -r backend/requirements.txt
fi
[ -d frontend/node_modules ] || (cd frontend && npm install)

(cd backend && .venv/bin/uvicorn app.main:app --port 8000) &
API=$!
trap 'kill $API 2>/dev/null' EXIT
cd frontend && NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev
