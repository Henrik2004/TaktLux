# Changelog

All notable changes to **TaktLux** are documented in this file.

## [1.2.2] - 2026-12-12

### Added & Improved
- **One-Click Cross-Platform Setup (`setup.bat` & `setup.sh`):** Added automatic setup scripts for Windows, macOS, and Linux (installing Node.js `>= 22`, Python 3 + `pyserial` in `.venv`, and `npm` dependencies as needed), bundled them in the release archives (`.github/workflows/release.yml`), and upgraded `start.bat` / `start.sh` with automatic setup fallback, install-path detection (`winget`, Homebrew, `nvm`), and clearer error messages.
- **Robust Python 3 Runtime Resolution & USB-DMX Port Scanning:** Added `src/server/python-runtime.ts` (skipping Windows Store stubs, supporting `.venv`, `py -3`, `TAKTLUX_PYTHON`/`PYTHON`, and standard install paths), improved Windows COM-port detection in `dmx-bridge.py` (Registry + `QueryDosDeviceW` with dynamic buffer + `FTDI:<index>` D2XX fallback), and added automatic DMX bridge restart on port scans or activation.
- **Docs & Tests:** Updated Quick Start in `README.md` and added Python runtime resolution checks to `tests/verify.mjs`.

## [1.2.1] - 2026-12-08

### Added & Improved
- **Generic AUTO Color FX & Chase Engine:** Added 11 beat-synced color-change and running-light patterns (`Lauflicht`, `Ping-Pong`, `Mitte ↔ Außen`, `Farb-Lauflicht`, `Wechsel-Takt`, `Farbwelle`, `Regenbogen-Welle`, `Zufalls-Funkeln`, `Links / Rechts`, `Beat-Farbwechsel`, `Statisch`) plus phase-aware Auto selection, configurable **Color Spread** (`Wash & PAR mixed`, `Wash, PAR & LED-Bars`, `All Color Fixtures incl. Moving Heads`, `Separate per group`), configurable **Max Colors** (`2 / 3 / 4 / Unlimited`, default `3` to keep looks cohesive and non-muddy), **Color FX Speed** (`25–200%`), and 1:1 multi-segment DMX + stage preview rendering for multi-spot bars and LED bars.
- **Complete Portable Show Backup (`v3` `.taktlux.json`):** Project export/import now embeds uploaded DJ logos (`logoDataUrl`) and USB-DMX protocol settings alongside rigs, saved rigs, custom fixture profiles, live cues, SHOW desk scenes, custom effects, and network/MIDI configs (while keeping local Wi-Fi PIN/token secrets private).
- **Repo-Managed GitHub Wiki & README Screenshots:** Added `wiki/` documentation, `.github/workflows/wiki.yml`, and embedded UI screenshots in `README.md`.

### Security & Stability
- **Crash Fixes:** Rejected non-object WebSocket payloads (`null`, primitives, arrays) in `WsHub`, wrapped the HTTP router in a top-level `try/catch`, and handled malformed `DELETE /api/fixtures/%E0%A4%A` encodings with HTTP `400`.
- **Origin & Fetch Metadata Validation:** Enforced strict `Origin` checks on HTTP and WebSocket upgrades (plus `Sec-Fetch-Site`, `Referer` fallback, and security response headers) and restricted `/data/` strictly to uploaded DJ logos.
- **PIN & QR-Code Token Access Control:** Added 6-digit PIN + 128-bit QR token authentication for LAN access with `302` token-to-`HttpOnly; SameSite=Lax` cookie exchange, brute-force rate limiting, live PIN rotate/toggle in the Wi-Fi dialog, and native `<dialog id="authPinDialog">`.
- **XSS Hardening:** Escaped all dynamic fixture/MIDI/audio/COM names before `innerHTML` with `escHtml()` (including single quotes).
- **Cross-Browser Audio & UX:** Improved Firefox/Edge/Safari `getDisplayMedia` handling, pre-resumed `AudioContext` inside user gestures, added dynamic reading duration + hover-pause on toasts, and added a persistent audio hint box.

### Architecture & Performance
- **Modular TypeScript Backend & `ws`:** Split `server.js` into typed modules under `src/server/*.ts` + `src/types/models.ts` (natively runnable on Node.js >= 22.18 with `npm run typecheck`) and replaced custom RFC-6455 framing with `ws`.
- **Modular Frontend ES Modules:** Split `public/js/app.js` into focused modules under `public/js/modules/` (`ui-helpers`, `audio-capture`, `live-cues-colors-ui`, `hardware-ui`, `fixture-builder-ui`, `show-desk-ui`).
- **Local SQLite Database (`node:sqlite`, WAL Mode):** Replaced flat JSON writes with relational tables (`cues`, `scenes`, `effects`, `rigs`, `fixture_profiles`, `kv_settings`) in `data/taktlux.db`, automatic migration from `config.json`, and `/api/cues`, `/api/scenes`, `/api/effects` endpoints.
- **True Multi-Universe DMX512 Output (`0–15`):** Upgraded `DmxUniverseEngine` (`computeUniverses`) and `DmxOutputManager` to transmit independent Art-Net and sACN universes concurrently.
- **DOM-Free ShowEngine & Headless Node Engine Host:** Extracted browser audio capture into `BrowserAudioCapture`, added `feedExternalAudio()`, and added `ServerEngineHost` (`/api/engine/status`, `/api/engine/command`) to drive shows, multi-universe DMX, OS2L, and `/visual` streams directly from Node.js.

## [1.2.0] - 2026-12-06

### Added
- **SHOW Mode — Manual Live Lighting Desk (`AUTO | SHOW | EDITOR | SETUP`):** Full manual & hybrid lighting console for any DMX rig, featuring Grand Master, Group A/B/C/D masters (with Mute, Hold-Flash & Select), automatic 1-channel dimmer fader bank, multi-mode fixture selection (All, Group, Type/Model, Odd/Even, Individual), 16 color swatches + free color picker + White/CTO/Color Wheel, Pan/Tilt XY pad with position presets & movement FX, Optics controls (Zoom, Focus, Frost, Iris, Gobo/Prism + rotation), and direct **Raw DMX Channel Overrides**.
- **SHOW Mode Scene / Cue Management & Crossfade:** 8 neutral default scenes with smooth crossfade times (`0s`–`5s`), toggle-off / release fade, plus live save, rename, reorder (`◀` / `▶`), overwrite, delete, reset, `.taktlux.json` project export/import, and real-time PC ↔ Smartphone Wi-Fi sync.
- **Open Fixture Library (OFL) Online Search:** Search the complete Open Fixture Library catalog directly from the Fixture Builder modal by manufacturer or fixture name with local 24h index caching, mode preview, and 1-click import to the stage.
- **Extended DMX Channel Roles & Fixture Profiles:** Added support for subtractive CMY (`cyan`, `magenta`, `yellow`), `cto`, mechanical `shutter`, `focus`, `frost`, `iris`, `gobo_rot`, `prism`, `prism_rot`, `control`, and multi-effect roles (`fx_speed`, `fx_rotation`, `fx_program`), plus new generic `dimmer_1ch` and hardware fixture profiles (`showtec-dominator`, `up-b200m`, `futurelight-dmh300`, `ignition-co6`) and a neutral `live_stage` preset rig.
- **Native Windows FTDI D2XX USB-DMX Driver Path:** `dmx-bridge.py` now automatically uses `ftd2xx.dll` (2 ms latency timer, rock-solid 25 Hz DMX512-A framing, zero VCP jitter) when available on Windows, with automatic fallback to Win32 `kernel32.dll` and POSIX `pyserial`.

## [1.1.0] - 2026-12-04

### Added
- **Smartphone & Tablet Wi-Fi Remote Control:** Server now binds on `0.0.0.0:8765` (overridable via `HOST`), automatically detects real Wi-Fi/LAN IPv4 interfaces, and exposes `GET /api/network`.
- **Offline QR-Code & Wi-Fi Dialog (`Handy / WLAN`):** Zero-dependency ISO/IEC 18004 SVG QR code generator (`public/js/qrcode.js`) for instant phone scanning, copyable Dashboard/Beamer/Stage URLs, and a 1-click Windows Firewall PowerShell command copy button.
- **Conflict-Free Master / Remote Sync:** PC dashboard automatically holds Master authority (audio, ShowEngine, DMX, MIDI, OS2L) while connected phones sync live stage previews, meters, BPM, and control pads/colors/sliders/editor in real time without DMX collisions. Standalone phone mode works automatically if no PC browser is open.
- **6 One-Tap Live Cues (Favorite Looks):** Customizable live look slots (`1`–`6` hotkeys on desktop, 2-column touch grid on mobile) synced across PC & phone and included in `.taktlux.json` project export/import.
- **PWA & Mobile Ergonomics:** Added `manifest.webmanifest`, custom SVG app icon (`public/icon.svg`), touch-safe hold pads (`STROBE` / `BLINDER`), responsive phone layout, and Screen Wake Lock toggle.
- **Cross-Platform Launch & Release Automation:** Added `start.sh` for macOS/Linux, GitHub Release archive workflow (`.github/workflows/release.yml`), and GitHub Feature Request issue template.

## [1.0.1] - 2026-12-03

### Added
- **2-Column FOH Rig Editor (`LIVE | EDITOR`):** Drag-and-drop Fixture Library, Inspector, DMX Patch list, Undo, Mirror `L ↔ R`, Align/Distribute, and fixed Test Stage Scenes (`Mitte`, `Fächer`, `Kreuz`, `Hoch`, `Publikum`, `Farb-ID`).
- **Standby & Silence/Pause Modes:** Clean Standby startup (zero DMX until *Show starten*) and configurable pause behaviors (Slow Demo, Continue, Static Ambient, Blackout).
- **Pure RGBW Color Mixing & UP-MH1915 Profiles:** Saturation-aware white channel and 3-ring Moving Head profiles (`15ch` / `23ch`) with zoom & mounting presets.

## [1.0.0] - 2026-12-01

### Added
- Initial open-source release under **GNU GPL-3.0**.
- Zero-dependency Node.js server with WebSocket relay, 40 Hz Web-Worker show engine, Unified Stage = DMX model, Custom Fixture Builder + OFL/QLC+ Importer, USB-DMX (`dmx-bridge.py`), Art-Net UDP, sACN (E1.31) UDP, Wolfmix W1 (OS2L & MIDI), DE/EN i18n, and full-screen `/backdrop` & `/visual` outputs.
