@echo off
setlocal EnableExtensions
title TAKTLUX - DJ Light ^& Visual Controller
cd /d "%~dp0"

rem Ensure standard Node.js install paths are on PATH (e.g. right after winget/installer)
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "PATH=%ProgramFiles(x86)%\nodejs;%PATH%"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"

set "NEED_SETUP=0"
where node >nul 2>&1
if errorlevel 1 (
  set "NEED_SETUP=1"
) else (
  node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" >nul 2>&1
  if errorlevel 1 set "NEED_SETUP=1"
)
if not exist "node_modules\ws" set "NEED_SETUP=1"

if "%NEED_SETUP%"=="1" (
  if exist "%~dp0setup.bat" (
    call "%~dp0setup.bat" --no-pause
    if errorlevel 1 (
      pause
      exit /b 1
    )
    if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
    if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "PATH=%ProgramFiles(x86)%\nodejs;%PATH%"
    if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
  )
)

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
