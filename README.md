# TAKTLUX — Open-Source DJ Lightshow & Visual Controller

[![CI](https://github.com/Henrik2004/TaktLux/actions/workflows/ci.yml/badge.svg)](https://github.com/Henrik2004/TaktLux/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-amber.svg)](./LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-22c55e.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Modular-3178c6.svg)](./tsconfig.json)
[![SQLite](https://img.shields.io/badge/Storage-SQLite%20WAL-0f80cc.svg)](./src/server/db.ts)

Audio-reaktive Lichtshow- und Visual-Software für beliebige DJ-Setups (**Rekordbox, Serato DJ, VirtualDJ, Traktor, djay, Engine DJ, Ableton, CDJs & Mischpulte**) mit direkter **Multi-Universe-Ausgabe** über **USB-DMX**, **Art-Net UDP**, **sACN (E1.31)**, **Wolfmix W1 (OS2L & MIDI)**, **PIN-/QR-Code-geschützter Handy-/Tablet-WLAN-Fernsteuerung** sowie synchronen **Vollbild-Visuals** für Beamer, LED-Wände und OBS Studio.

> **Lizenz:** GNU General Public License v3.0 ([LICENSE](./LICENSE)) — 100 % lokal, modulares TypeScript-Backend (Node.js + `ws` + eingebautes `node:sqlite`), keine Cloud, keine Accounts. Siehe [CHANGELOG.md](./CHANGELOG.md) und das [Wiki](https://github.com/Henrik2004/TaktLux/wiki).

![TAKTLUX AUTO-Modus — Audio-reaktive Lichtshow, 1:1 Bühnen-Vorschau, 16-Band-Spektrum, Live Performance Pads, Live Cues und 1–3 Farben-Mixer](./docs/img/auto.webp)

---

## Screenshots

| **SHOW-Modus — Manuelles Live-Lichtpult** | **EDITOR-Modus — 1:1 Bühne = DMX** |
| :---: | :---: |
| ![TAKTLUX SHOW-Modus — Grand Master, Gruppen A–D, Einzel-Dimmer, Programmer, Farb-/Optik-Steuerung und Szenen mit Crossfade](./docs/img/show.webp) | ![TAKTLUX EDITOR-Modus — Bühne mit Symmetrie, Testbühnenbildern, DMX-Patch und Fixture-Bibliothek](./docs/img/editor.webp) |
| Grand Master, Gruppen A–D, 1-Kanal-Dimmer-Bank, XY-Pan/Tilt-Pad, Optik-Regler, DMX Raw Overrides und Szenen/Cues mit Crossfade (0–5 s). | Fixtures per Drag & Drop platzieren, spiegeln (`L ↔ R`), Pan/Tilt-Limits setzen und mit festen Testbühnenbildern ausrichten. |

### Vollbild-Visual für Beamer, LED-Wände & OBS (`/backdrop`)

![TAKTLUX Beamer-Visual — Audio-reaktive Vollbild-Projektion synchron zur Lichtshow](./docs/img/backdrop.webp)

---

## Features

- **AUTO & SHOW Arbeitsbereiche (`AUTO | SHOW | EDITOR | SETUP`):**
  - **AUTO:** Vollautomatische, audio-reaktive DJ-Lichtshow mit 16-Band-FFT, Beat-/Build-Up-/Drop-Erkennung, 6 speicherbaren Live-Cues (`1`–`6`), 1–3 Live-Farben-Mixer sowie generischen **Farb-Effekten & Lauflichtern** (11 Muster inkl. Multi-Segment-Bars, wählbare Farb-Verteilung, **Max. Farben**-Limit `2/3/4/Unbegrenzt` und Effekt-Tempo).
  - **SHOW (Manuelles Live-Lichtpult):** Direkte Lichtpult-Steuerung für beliebige Rigs — Grand Master, Gruppen A/B/C/D (Mute/Flash/Select), automatische Einzel-Dimmer-Bank für 1-Kanal-Dimmer, Auswahl nach Gruppe/Modell/Ungerade/Gerade/Einzeln, Farb-Swatches & CMY/CTO/Farbrad, Pan/Tilt XY-Pad & Bewegungs-FX, Optik-Regler (Zoom, Focus, Frost, Iris, Gobo, Prisma), **DMX Raw Overrides** sowie frei verwaltbare **Szenen / Cues mit Crossfade (0s–5s)**, Umbenennen, Sortieren und WLAN-Remote-Sync.
- **Handy- & Tablet-Fernsteuerung im WLAN (QR-Code, PIN-Schutz & PWA):** Steuere deine laufende PC-Show (AUTO & SHOW) live vom Smartphone/Tablet im selben WLAN — mit integriertem Offline-QR-Code (**Handy / WLAN**), automatischem **PIN- & QR-Token-Zugriffsschutz** (`HttpOnly`-Session-Cookie, Origin-Prüfung, PIN-Rotate), konfliktfreier Master/Remote-Synchronisation, Touch-optimierten Hold-Pads, Screen Wake Lock und *„Zum Startbildschirm hinzufügen“* (PWA).
- **Modulares TypeScript-Fundament, lokale SQLite-DB & Headless Node-Engine:** Relationale lokale Datenbank (`data/taktlux.db` über eingebautes `node:sqlite` im WAL-Modus inkl. automatischer Migration aus `config.json`) für Cues, Szenen, Effekte, Rigs & Profile, WebSockets über **`ws`**, DOM-freie `ShowEngine` und ein **Node.js Engine-Host** (`/api/engine/*`), der Shows & DMX auch komplett ohne geöffnetes Browser-Fenster treiben kann.
- **Echte Multi-Universe-DMX-Ausgabe (`Universe 0–15`):** `DmxUniverseEngine` kompiliert alle aktiven Universen getrennt und gibt sie parallel über **Art-Net UDP** (`Port 6454`) und **sACN / ANSI E1.31** (`Port 5568`, Multicast pro Universe oder Unicast) sowie Universe 0 über **USB-DMX** (Windows FTDI D2XX / `kernel32.dll`, macOS & Linux `pyserial`) aus.

- **Unified Stage = DMX Modell & 2-Spalten-FOH-Editor (`LIVE | EDITOR`):** Jedes platzierte Fixture auf der virtuellen Bühne ist direkt mit seinem DMX-Profil, seiner Startadresse, Universe, Farbgruppe sowie individuellen **Pan/Tilt-Limits (Min/Max %)**, **Aufstellungs-Presets (Stehend / Hängend)**, **Invert Pan/Tilt** und **Dimmer-Limit** verknüpft — inklusive Drag & Drop aus der Bibliothek, Symmetrie-Spiegelung (`L ↔ R`), Auto-Patch, Undo und **festen Testbühnenbildern** (`Mitte`, `Fächer`, `Kreuz`, `Hoch`, `Publikum`, `Farb-ID`) zum Ausrichten.
- **Standby & Pause-/Ambient-Modi („Bei Stille / Pause“):** Startet sauber im **Standby** (kein DMX-Signal bis zum Klick auf *Show starten* — ideal zum Patchen). Bei Musikpausen oder zwischen Songs wählst du zwischen *Ruhiges Zufallsprogramm (Slow Demo)*, *Letztes Programm weiterlaufen*, *Statisches Ambiente (mit Farbwechsel oder festen Farben)* oder *Ausblenden*.
- **Custom Fixture Builder + OFL Online-Suche & QLC+ Importer:**
  - Beliebige eigene Lampen per Kanal-Editor anlegen (42 Kanal-Rollen inkl. 16-bit Pan/Tilt/Dimmer Fine, RGBWAUV, **CMY & CTO**, **Zoom/Focus/Frost/Iris**, Mechanical Shutter, Strobe, Speed, Color Wheel, Gobo/Prisma + Rotation, Multi-Effekt-Kanäle, Multi-Segment Bars & **3-Ring RGBW Moving Heads**, Halogen-Blinder mit Pre-Heat, Laser, Nebel, Fixwerte).
  - **Open Fixture Library (OFL) Online-Suche** direkt im Browser (mit lokalem Cache) sowie Datei-Import für **OFL (`.json`)** & **QLC+ (`.qxf`)** inkl. Modus-Auswahl und Kanal-Vorschau.
  - Automatische **DMX-Adress-Kollisionsprüfung** + „Frei“-Button für die nächste freie Startadresse + **2s Locate/Test-Flash** & **Pan/Tilt Test-Pose** pro Lampe.
- **Show Export & Import (`.taktlux.json`):** Komplettes Rig, gespeicherte Rigs, benutzerdefinierte Fixtures, DMX-Patch, Live-Cues, SHOW-Szenen, Effekte, DJ-Logo, Farben & Hardware-Einstellungen als einzelne Datei sichern und 1:1 auf einem anderen Rechner wiederherstellen.
- **Hintergrund-stabiler 40-Hz Web-Worker-Ticker:** DMX512, MIDI, OS2L und das Beamer-Visual laufen unterbrechungsfrei weiter, auch wenn das Browser-Fenster hinter deiner DJ-Software im Hintergrund liegt.
- **3D-Bewegungsmuster, Tempo & Radius:** 8 echte Pan+Tilt-Choreografien (Kreis, Acht, Tilt-Welle, Cross-Fan, Diamant, Fan-Breathe, Beat-Step-Cues, Hall-Sweep) mit Live-Reglern für **MH Tempo** und **MH Radius / Umfang**, verzögerungsfreier Motorsteuerung und sauberer Links/Rechts-Spiegelsymmetrie.
- **Live 1–3 Farben Mixer & Reine RGBW-Farben:** Wähle 1, 2 oder 3 individuelle Live-Farben oder lass die Automatik beim Track-Wechsel neue Paletten wählen — mit sättigungsbewusstem Weißkanal (reines Rot/Blau/Grün bleibt ohne Rosa-Stich).
- **Hardware-Schutz:** LED-Strobe blitzt reinweiß, während klassische **Halogen-Blinder** automatisch mit 6 % Vorheizung (Pre-Heat) und 85 % Lampenschutz ohne Strobo-Geflacker angesteuert werden.
- **Cross-Platform & Netzwerk-DMX:** USB-DMX auf **Windows** (Zero-Dependency nativer **FTDI D2XX** Treiberpfad + `kernel32.dll` Fallback) sowie **macOS & Linux** (`pyserial`), natives **Art-Net UDP** (Port 6454) und **sACN / ANSI E1.31 UDP** (Multicast & Unicast, Port 5568).
- **DE / EN Oberfläche:** Direkter `DE | EN` Sprachumschalter in der Topbar (gespeichert in `localStorage`).

---

## Schnellstart

1. **Voraussetzungen:** [Node.js](https://nodejs.org/) (`>= 22.18` LTS), optional Python 3 für die USB-DMX-Bridge (auf Windows ohne `pip`-Pakete; auf macOS/Linux optional `pip install pyserial`).
2. **Abhängigkeiten installieren (einmalig — `start.bat` / `start.sh` erledigen das automatisch):**
   ```bash
   npm install
   ```
3. **Starten:**
   - **Windows:** Doppelklick auf **`start.bat`**
   - **macOS / Linux:** `./start.sh`
   - **Oder direkt im Terminal:**
     ```bash
     npm start
     # oder
     node server.js
     ```
4. Der Browser öffnet das **Live-Dashboard** auf `http://localhost:8765`.
5. **Handy / Tablet im selben WLAN:** Klicke oben auf **„Handy / WLAN“** und scanne den QR-Code (meldet automatisch per Token an) oder gib die angezeigte **6-stellige WLAN-PIN** ein.
6. **Vollbild-Visual für Beamer / LED-Wand:** Öffne `http://localhost:8765/backdrop` (oder `/wall`) und ziehe das Fenster auf den zweiten Monitor / Beamer (Doppelklick oder `F` = randloses Vollbild).
7. **Virtuelle Bühne (Stream / OBS):** Öffne `http://localhost:8765/visual` oder binde `/backdrop` bzw. `/visual` direkt als **OBS Browser-Quelle** (1920×1080) ein.

---

## Audio-Quellen (alle DJ-Apps & Hardware-Mixer)

- **Auf demselben PC:** Klicke auf **„System- / DJ-Audio aufnehmen“**, wähle im Browser-Dialog den Bildschirm und aktiviere **„Systemaudio teilen“**.
- **2. Laptop / Mischpult / Audio-Interface:** AUX- oder Booth-Out vom Mischpult / Controller per Line-In oder USB-Audio-Interface verbinden, Gerät im Dropdown wählen und **„Eingang starten“** klicken.
- **Demo-Modus:** Mit **„Demo 128 BPM“** oder **„Demo 142 BPM“** läuft eine realistische Show (Groove → Break → Build-Up → Drop → Songwechsel) zum Testen aller Lampen und Visuals.

---

## Lichtsteuerung & Hardware-Ausgänge

### 1. Direktes USB-DMX, Art-Net & sACN (1:1 Show-Ausgabe)
- Unterstützt **Enttec Open DMX / FTDI RS485** USB-DMX-Adapter (Windows COM-Port ohne externe Pakete; macOS `/dev/cu.usbserial*` & Linux `/dev/ttyUSB*` via `pyserial`), **Enttec DMX USB Pro**, **Art-Net UDP** (Port 6454) sowie **sACN / ANSI E1.31 UDP** (Multicast `239.255.0.x` oder Unicast, Port 5568).
- Im Tab **DMX** (bzw. **Setup → Rig-Editor**): Lampe anklicken → im **Fixture-Inspektor** Profil, Startadresse, Pan/Tilt-Limits und Dimmer-Cap einstellen → mit **Test-Flash (2s)** live prüfen.
- Eigene Lampen über **„+ Custom Fixture / OFL & QLC+ Import“** anlegen oder Community-Profile in [`fixtures/`](./fixtures/) ablegen.

### 2. Wolfmix W1 (USB-B OS2L & MK2 MIDI)
- **MK1 & MK2 (USB-B via WTOOLS):** In WTOOLS unter *Live → OS2L* aktivieren (Port 5000) und in TAKTLUX verbinden → BPM-/Beat-Sync synchron zum Audio.
- **MK2 Auto-Show (USB-A MIDI):** Über eine USB-MIDI-Brücke an den USB-A-Port des Wolfmix MK2 sendet TAKTLUX 24-PPQN MIDI-Clock, automatische Preset-Wechsel (*Chill, Groove, Energy, Build-Up, DROP, Strobe, Blinder, Blackout*) und Gruppen-Dimmer per CC — inklusive integriertem **MIDI-Learn**.

---

## Live-Hotkeys

- `Space` — **DROP Impact** (Blinder + Strobo-Burst + Drop-Wechsel)
- `S` (halten) — **Strobe** (Reinweiß auf LED-Fixtures, Halogen geschützt)
- `F` (halten) — **Blinder** (Warmes Halogen / Blinder-Flash)
- `N` — **Next Look**
- `G` — **Neuer Song** (neue Farbpalette & Looks)
- `P` — **Freeze**
- `B` — **Blackout**
- `T` — **Tap BPM**
- `1`–`6` — **Live Cues (Favoriten-Looks)** direkt abrufen

---

## Tests & Mitmachen

Automatisierte Prüfung (TypeScript-Typprüfung, Syntax, OFL/QLC+ Parser, Multi-Universe DMX-Compiler, SQLite-Datenbank, Node Engine-Host, Kollisionsprüfung, Origin-/PIN-Sicherheit & Live-Server-APIs):

```bash
npm run typecheck
npm test
```

**Jeder Beitrag ist herzlich willkommen — ausdrücklich auch neue Funktionen, Ideen und größere Erweiterungen!** Egal ob neue Show-/Bewegungsmuster, Visuals, Hardware-/Protokoll-Anbindungen, UI-/Mobile-Verbesserungen, neue Fixture-Profile in `fixtures/`, Übersetzungen, Dokumentation oder Bugfixes: Öffne einfach ein Issue oder einen Pull Request — alle Details findest du in [CONTRIBUTING.md](./CONTRIBUTING.md).
