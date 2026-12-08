#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

for p in /opt/homebrew/bin /usr/local/bin /opt/homebrew/opt/node@22/bin /usr/local/opt/node@22/bin; do
  if [ -d "$p" ] && [[ ":$PATH:" != *":$p:"* ]]; then
    export PATH="$p:$PATH"
  fi
done

if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi

NEED_SETUP=0
if ! command -v node >/dev/null 2>&1; then
  NEED_SETUP=1
elif ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >/dev/null 2>&1; then
  NEED_SETUP=1
elif [ ! -d "node_modules/ws" ]; then
  NEED_SETUP=1
fi

if [ "$NEED_SETUP" -eq 1 ]; then
  bash ./setup.sh
  for p in /opt/homebrew/bin /usr/local/bin /opt/homebrew/opt/node@22/bin /usr/local/opt/node@22/bin; do
    if [ -d "$p" ] && [[ ":$PATH:" != *":$p:"* ]]; then
      export PATH="$p:$PATH"
    fi
  done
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
