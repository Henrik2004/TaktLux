@echo off
title TAKTLUX - DJ Light ^& Visual Controller
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Fehler: Node.js ^(ab 22.18^) wurde nicht gefunden. Bitte unter https://nodejs.org/ installieren.
  pause
  exit /b 1
)

if not exist "node_modules\ws" (
  echo Installiere Abhaengigkeiten ^(einmalig^)...
  call npm install --omit=dev
  if errorlevel 1 (
    echo Fehler beim Installieren der Abhaengigkeiten.
    pause
    exit /b 1
  )
)

echo Starte TAKTLUX Server auf http://localhost:8765 (und im WLAN fuer Handy/Tablet) ...
start "" "http://localhost:8765"
node server.js
pause
