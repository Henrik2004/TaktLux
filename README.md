# TAKTLUX — DJ Light & Visual Controller

Audio-reaktive Lichtshow- und Visual-Software für beliebige DJ-Setups (**Rekordbox, Serato DJ, VirtualDJ, Traktor, djay, Engine DJ, Ableton, CDJs & Mischpulte**) mit Ausgabe über **USB-DMX**, **Art-Net UDP**, **Wolfmix W1 (OS2L & MIDI)** sowie synchronen **Vollbild-Visuals** für Beamer, LED-Wände und OBS Studio.

## Schnellstart
1. Doppelklick auf **`start.bat`** (oder im Terminal `node server.js` starten).
2. Der Browser öffnet das **Live-Dashboard** auf `http://localhost:8765`.
3. **Vollbild-Visual für Beamer / LED-Wand:** Klicke auf **„Beamer-Visual (LED-Wand)“** (`http://localhost:8765/backdrop`) und ziehe das Fenster auf den zweiten Monitor / Beamer (Doppelklick oder `F` = randloses Vollbild).
4. **Virtuelle Bühne (Stream / OBS):** Klicke auf **„Virtuelle Bühne“** (`http://localhost:8765/visual`) oder füge `/backdrop` bzw. `/visual` direkt als **OBS Browser-Quelle** (1920×1080) hinzu.

## Audio-Quellen (alle DJ-Apps & Hardware-Mixer)
- **Auf demselben PC:** Klicke auf **„System- / DJ-Audio aufnehmen“**, wähle im Browser-Dialog den Bildschirm und aktiviere **„Systemaudio teilen“**.
- **2. Laptop / Mischpult / Audio-Interface:** AUX- oder Booth-Out vom Mischpult / Controller per Line-In oder USB-Audio-Interface verbinden, Gerät im Dropdown wählen und **„Eingang starten“** klicken.
- **Demo-Modus:** Mit **„Demo 128 BPM“** oder **„Demo 142 BPM“** läuft eine realistische Show (Groove → Break → Build-Up → Drop → Songwechsel) zum Testen aller Lampen und Visuals.

## Lichtsteuerung & Hardware-Ausgänge

### 1. Direktes USB-DMX & Art-Net (1:1 Show-Ausgabe)
- Unterstützt **Enttec Open DMX / FTDI RS485** USB-DMX-Adapter (COM-Port, ohne externe Treiberpakete), **Enttec DMX USB Pro** sowie **Art-Net UDP** (Port 6454).
- Im Tab **USB-DMX & Art-Net**: `COM suchen` → COM-Port wählen → `Verbinden` → Fixtures patchen (oder eine Vorlage wie *Mobile DJ*, *Club* oder *Kompakt* laden) und mit **Test** jede Adresse prüfen.
- Enthält Fixture-Profile für Moving Heads (8ch / 11ch), LED PARs/Washes (3ch / 4ch / 5ch), 4er-KLS-Bars (15ch), LED-Bars, Strobos, Laser, Nebel sowie **Halogen-Blinder mit 6 % Pre-Heat & Lampenschutz**.

### 2. Wolfmix W1 (USB-B OS2L & MK2 MIDI)
- **MK1 & MK2 (USB-B via WTOOLS):** In WTOOLS unter *Live → OS2L* aktivieren (Port 5000) und in TAKTLUX verbinden → BPM-/Beat-Sync synchron zum Audio.
- **MK2 Auto-Show (USB-A MIDI):** Über eine USB-MIDI-Brücke an den USB-A-Port des Wolfmix MK2 sendet TAKTLUX 24-PPQN MIDI-Clock, automatische Preset-Wechsel (*Chill, Groove, Energy, Build-Up, DROP, Strobe, Blinder, Blackout*) und Gruppen-Dimmer per CC — inklusive integriertem **MIDI-Learn**.

## Live-Hotkeys
- `Space` — **DROP Impact** (Blinder + Strobo-Burst + Drop-Wechsel)
- `S` (halten) — **Strobe** (Weißlicht auf LED-Fixtures)
- `F` (halten) — **Blinder** (Warmes Halogen / Blinder-Flash)
- `N` — **Next Look**
- `G` — **Neuer Song** (neue Farbpalette & Looks)
- `P` — **Freeze**
- `B` — **Blackout**
- `T` — **Tap BPM**
