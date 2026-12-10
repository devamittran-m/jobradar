#!/usr/bin/env bash
# macOS/Linux: install (first run) and start Job Radar (browser-only version) on http://localhost:3000
set -euo pipefail
cd "$(dirname "$0")/../frontend"
[ -d node_modules ] || npm install
npm run dev
