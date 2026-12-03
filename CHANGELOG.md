# Changelog

All notable changes to **TaktLux** are documented in this file.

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
