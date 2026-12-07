#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Fehler: Node.js (>= 22.18) wurde nicht gefunden. Bitte unter https://nodejs.org/ installieren."
  exit 1
fi

if [ ! -d "node_modules/ws" ]; then
  echo "Installiere Abhaengigkeiten (einmalig)..."
  npm install --omit=dev
fi

PORT="${PORT:-8765}"
URL="http://localhost:${PORT}"
echo "Starte TAKTLUX Server auf ${URL} (und im WLAN fuer Handy/Tablet) ..."

# Open browser slightly delayed so server is listening
(
  sleep 1
  if command -v open >/dev/null 2>&1; then
    open "${URL}" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "${URL}" >/dev/null 2>&1 || true
  fi
) &

exec node server.js
