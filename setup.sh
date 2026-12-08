#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

# Ensure Homebrew & common user paths are searchable right after install
for p in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin"; do
  if [ -d "$p" ] && [[ ":$PATH:" != *":$p:"* ]]; then
    export PATH="$p:$PATH"
  fi
done

# Load nvm if installed and node is not yet in PATH
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi

echo "======================================================"
echo " TAKTLUX — Automatische System-Einrichtung (macOS/Linux)"
echo "======================================================"
echo ""

node_ok() {
  command -v node >/dev/null 2>&1 && node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >/dev/null 2>&1
}

# 1. Ensure Node.js >= 22
if ! node_ok; then
  echo "[1/3] Node.js >= 22 nicht gefunden — versuche automatische Installation..."
  if [ "$(uname -s)" = "Darwin" ] && command -v brew >/dev/null 2>&1; then
    brew install node@22 || brew install node || true
    if [ -d "/opt/homebrew/opt/node@22/bin" ]; then
      export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
    elif [ -d "/usr/local/opt/node@22/bin" ]; then
      export PATH="/usr/local/opt/node@22/bin:$PATH"
    fi
  elif command -v apt-get >/dev/null 2>&1 && [ "$(id -u)" -eq 0 ]; then
    apt-get update -y && apt-get install -y nodejs npm || true
  elif command -v dnf >/dev/null 2>&1 && [ "$(id -u)" -eq 0 ]; then
    dnf install -y nodejs npm || true
  elif command -v pacman >/dev/null 2>&1 && [ "$(id -u)" -eq 0 ]; then
    pacman -Sy --noconfirm nodejs npm || true
  fi
fi

if ! node_ok; then
  echo "[FEHLER] Node.js >= 22.18 wird benoetigt."
  echo "         Installation: https://nodejs.org/ (oder z. B. 'brew install node' / nvm)"
  exit 1
fi
echo "[OK]  Node.js gefunden: $(node -v) ($(command -v node))"

# 2. Ensure Python 3 & pyserial (for USB-DMX on macOS/Linux)
if ! command -v python3 >/dev/null 2>&1; then
  echo "[2/3] Python 3 nicht gefunden — versuche Installation (optional fuer USB-DMX)..."
  if [ "$(uname -s)" = "Darwin" ] && command -v brew >/dev/null 2>&1; then
    brew install python3 || true
  elif command -v apt-get >/dev/null 2>&1 && [ "$(id -u)" -eq 0 ]; then
    apt-get install -y python3 python3-venv python3-serial || true
  elif command -v dnf >/dev/null 2>&1 && [ "$(id -u)" -eq 0 ]; then
    dnf install -y python3 python3-pyserial || true
  elif command -v pacman >/dev/null 2>&1 && [ "$(id -u)" -eq 0 ]; then
    pacman -Sy --noconfirm python python-pyserial || true
  fi
fi

if command -v python3 >/dev/null 2>&1; then
  echo "[OK]  Python 3 gefunden: $(python3 --version 2>&1)"
  if [ -x ".venv/bin/python3" ] && .venv/bin/python3 -c "import serial" >/dev/null 2>&1; then
    echo "[OK]  pyserial in .venv bereits installiert."
  elif python3 -c "import serial" >/dev/null 2>&1; then
    echo "[OK]  pyserial im System-Python verfuegbar."
  else
    echo "[2/3] Installiere pyserial in lokaler .venv fuer USB-DMX..."
    if python3 -m venv .venv >/dev/null 2>&1 && .venv/bin/pip install --quiet pyserial >/dev/null 2>&1; then
      echo "[OK]  pyserial erfolgreich in .venv installiert."
    elif python3 -m pip install --user --quiet pyserial >/dev/null 2>&1; then
      echo "[OK]  pyserial erfolgreich installiert."
    else
      echo "[WARN] pyserial konnte nicht automatisch installiert werden (USB-DMX benoetigt 'pip install pyserial')."
      echo "       Art-Net, sACN, Wolfmix und Visuals funktionieren trotzdem."
    fi
  fi
else
  echo "[WARN] Python 3 nicht gefunden — USB-DMX benoetigt Python 3 + pyserial."
  echo "       Art-Net, sACN, Wolfmix und Visuals funktionieren trotzdem."
fi

# 3. Install Node dependencies
if [ ! -d "node_modules/ws" ]; then
  echo "[3/3] Installiere Node-Abhaengigkeiten (einmalig)..."
  npm install --omit=dev
else
  echo "[OK]  Node-Abhaengigkeiten bereits installiert."
fi

echo ""
echo "[OK]  TAKTLUX ist startbereit!"
