@echo off
title TAKTLUX - DJ Light & Visual Controller
cd /d "%~dp0"
if not exist "node_modules\ws" (
  echo Installiere Abhaengigkeiten (einmalig)...
  call npm install --omit=dev
)
echo Starte TAKTLUX Server auf http://localhost:8765 (und im WLAN fuer Handy/Tablet) ...
start "" "http://localhost:8765"
node server.js
pause
