@echo off
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0"

set "NO_PAUSE=0"
if /i "%~1"=="--no-pause" set "NO_PAUSE=1"

echo ======================================================
echo  TAKTLUX - Automatische System-Einrichtung (Windows)
echo ======================================================
echo.

rem ------------------------------------------------------
rem 1. Node.js (>= 22) pruefen / installieren
rem ------------------------------------------------------
call :find_node
if not defined NODE_EXE (
  echo [1/3] Node.js ^>= 22 nicht gefunden - versuche automatische Installation via winget...
  where winget >nul 2>&1
  if !errorlevel! equ 0 (
    winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-source-agreements --accept-package-agreements
    call :refresh_node_path
    call :find_node
  )
)

if not defined NODE_EXE (
  echo.
  echo [FEHLER] Node.js ^>= 22.18 konnte nicht automatisch installiert werden.
  echo          Bitte installiere Node.js LTS von: https://nodejs.org/
  echo          und starte danach setup.bat oder start.bat erneut.
  if "%NO_PAUSE%"=="0" pause
  exit /b 1
)

for /f "delims=" %%v in ('"%NODE_EXE%" -v 2^>nul') do set "NODE_VER=%%v"
echo [OK]  Node.js gefunden: !NODE_VER! ^(!NODE_EXE!^)

rem ------------------------------------------------------
rem 2. Python 3 (fuer USB-DMX Bridge) pruefen / installieren
rem ------------------------------------------------------
call :find_python
if not defined PY_EXE (
  echo [2/3] Python 3 nicht gefunden - versuche automatische Installation via winget...
  where winget >nul 2>&1
  if !errorlevel! equ 0 (
    winget install --id Python.Python.3.12 -e --source winget --accept-source-agreements --accept-package-agreements
    call :find_python
  )
)

if defined PY_EXE (
  echo [OK]  Python 3 gefunden: !PY_VER! ^(!PY_EXE!^)
) else (
  echo [WARN] Python 3 nicht installiert - USB-DMX benoetigt Python 3.
  echo        Art-Net, sACN, Wolfmix und Visuals funktionieren trotzdem.
  echo        Download: https://www.python.org/downloads/
)

rem ------------------------------------------------------
rem 3. Node-Abhaengigkeiten installieren
rem ------------------------------------------------------
if not exist "node_modules\ws" (
  echo [3/3] Installiere Node-Abhaengigkeiten ^(einmalig^)...
  call :find_npm
  if not defined NPM_CMD (
    echo [FEHLER] npm wurde nicht gefunden.
    if "%NO_PAUSE%"=="0" pause
    exit /b 1
  )
  call "!NPM_CMD!" install --omit=dev
  if !errorlevel! neq 0 (
    echo [FEHLER] npm install ist fehlgeschlagen.
    if "%NO_PAUSE%"=="0" pause
    exit /b 1
  )
) else (
  echo [OK]  Node-Abhaengigkeiten bereits installiert.
)

echo.
echo [OK]  TAKTLUX ist startbereit.
if "%NO_PAUSE%"=="0" pause
exit /b 0

rem ======================================================
rem Hilfsfunktionen
rem ======================================================

:refresh_node_path
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "PATH=%ProgramFiles(x86)%\nodejs;%PATH%"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
exit /b 0

:find_node
set "NODE_EXE="
for /f "delims=" %%i in ('where node 2^>nul') do (
  if not defined NODE_EXE (
    "%%i" -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" >nul 2>&1
    if !errorlevel! equ 0 set "NODE_EXE=%%i"
  )
)
if defined NODE_EXE exit /b 0

for %%d in ("%ProgramFiles%\nodejs\node.exe" "%ProgramFiles(x86)%\nodejs\node.exe" "%LOCALAPPDATA%\Programs\nodejs\node.exe") do (
  if not defined NODE_EXE if exist "%%~d" (
    "%%~d" -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" >nul 2>&1
    if !errorlevel! equ 0 (
      set "NODE_EXE=%%~d"
      set "PATH=%%~dpd;!PATH!"
    )
  )
)
exit /b 0

:find_npm
set "NPM_CMD="
for /f "delims=" %%i in ('where npm.cmd 2^>nul') do (
  if not defined NPM_CMD set "NPM_CMD=%%i"
)
if not defined NPM_CMD if exist "%ProgramFiles%\nodejs\npm.cmd" set "NPM_CMD=%ProgramFiles%\nodejs\npm.cmd"
if not defined NPM_CMD if exist "%ProgramFiles(x86)%\nodejs\npm.cmd" set "NPM_CMD=%ProgramFiles(x86)%\nodejs\npm.cmd"
if not defined NPM_CMD if exist "%LOCALAPPDATA%\Programs\nodejs\npm.cmd" set "NPM_CMD=%LOCALAPPDATA%\Programs\nodejs\npm.cmd"
exit /b 0

:find_python
set "PY_EXE="
set "PY_VER="

rem 1. Lokales venv / eingebettetes Python
for %%p in ("%~dp0.venv\Scripts\python.exe" "%~dp0python\python.exe") do (
  if not defined PY_EXE if exist "%%~p" call :probe_python "%%~p"
)
if defined PY_EXE exit /b 0

rem 2. Python Launcher (py -3)
where py >nul 2>&1
if !errorlevel! equ 0 (
  for /f "usebackq tokens=1,2" %%a in (`py -3 --version 2^>nul`) do (
    if not defined PY_EXE if /i "%%a"=="Python" (
      echo %%b| findstr /r "^3\.[0-9]" >nul 2>&1
      if !errorlevel! equ 0 (
        set "PY_EXE=py -3"
        set "PY_VER=%%b"
      )
    )
  )
)
if defined PY_EXE exit /b 0

rem 3. Standard-Installationsordner (auch wenn nicht im PATH)
for %%b in ("%LOCALAPPDATA%\Programs\Python" "%ProgramFiles%" "%ProgramFiles(x86)%" "C:") do (
  if not defined PY_EXE if exist "%%~b" (
    for /f "delims=" %%d in ('dir /b /ad /o-n "%%~b\Python*" 2^>nul') do (
      if not defined PY_EXE if exist "%%~b\%%d\python.exe" (
        call :probe_python "%%~b\%%d\python.exe"
      )
    )
  )
)
if defined PY_EXE exit /b 0

rem 4. Fallback: python im PATH (ignoriert WindowsApps-Stubs automatisch)
for /f "delims=" %%i in ('where python 2^>nul') do (
  if not defined PY_EXE call :probe_python "%%i"
)
exit /b 0

:probe_python
for /f "usebackq tokens=1,2" %%a in (`"%~1" --version 2^>nul`) do (
  if not defined PY_EXE if /i "%%a"=="Python" (
    echo %%b| findstr /r "^3\.[0-9]" >nul 2>&1
    if !errorlevel! equ 0 (
      set "PY_EXE=%~1"
      set "PY_VER=%%b"
    )
  )
)
exit /b 0
