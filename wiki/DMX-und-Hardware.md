# DMX, Hardware & Visuals

Alle Hardware-Ausgänge werden unter **`SETUP → DMX & Ausgänge`** bzw. **`SETUP → Wolfmix Bridge`** konfiguriert.

---

## 1. Direktes USB-DMX (`dmx-bridge.py`)

Unterstützte Protokolle:
- **Enttec Open DMX / generische FTDI RS485 USB-DMX Adapter** (`250000 baud, 8N2 + DMX Break`)
- **Enttec DMX USB Pro** (`57600 baud, 8N1`, gerahmte Label-6-Pakete)

Plattform-Unterstützung:
- **Windows:** Zero-Dependency — nutzt nativ **FTDI D2XX (`ftd2xx.dll`)** mit automatischem Fallback auf Win32 `kernel32.dll` (keine `pip`-Pakete nötig).
- **macOS / Linux:** Erkennt `/dev/cu.usbserial*`, `/dev/ttyUSB*`, `/dev/ttyACM*` über `pyserial` (`pip install pyserial`).

Einrichtung:
1. Adapter anschließen → in TAKTLUX **Ports suchen** klicken.
2. COM-/Serial-Port und Protokoll (`Enttec Open DMX` oder `Enttec DMX USB Pro`) auswählen.
3. **Verbinden** klicken.

---

## 2. Art-Net UDP — Multi-Universe (Port 6454)

Sendet standardkonforme Art-Net-`OpDmx`-Pakete (`0x5000`, ProtVer 14, 512 Kanäle) direkt aus `src/server/dmx-output.ts` — mit unabhängigen Sequence-Countern für jedes aktive Universe (`0`–`15`):
- **Ziel-IP:** `255.255.255.255` (Broadcast) oder Unicast-IP des Art-Net-Nodes / Visualizers.
- **Basis-Universe:** `0`–`15` (Fixtures auf `universe: u` werden auf `basisUniverse + u` gesendet).

---

## 3. sACN / ANSI E1.31 UDP — Multi-Universe (Port 5568)

Sendet normgerechte 638-Byte ANSI E1.31-2016 Pakete (`ASC-E1.17`, Source Name `TaktLux`, konfigurierbare Priorität) parallel für alle aktiven Universen:
- **Ziel-IP leer lassen (oder `multicast`):** Sendet automatisch pro Universe an die passende sACN-Multicast-Adresse `239.255.<hi>.<lo>` für `basisUniverse + u` (`1`–`63999`).
- **Unicast:** Einfach die Ziel-IP des Empfängers eintragen.

> **Hinweis zu USB-DMX:** Ein einzelner USB-DMX-Adapter gibt hardwarebedingt immer Universe `0` aus; weitere Universen (`1`–`15`) laufen parallel über Art-Net und/oder sACN.

---

## 4. Hardware-Schutz in der DMX-Engine

- **Halogen-Blinder:** Automatische **6 % Vorheizung (Pre-Heat)** (DMX-Wert `15`) und **85 % Lampenschutz-Cap** (max. DMX-Wert `217`); werden bei LED-Strobe nicht mitgeflackert.
- **LED-Strobe:** Blitzt bei aktivem Strobe reinweiß (inkl. Multi-Segment-Bars).
- **Reine RGBW-Farben:** Der Weißkanal wird sättigungsbewusst gesteuert, sodass reines Rot/Grün/Blau nicht durch W-LEDs blass/rosa wirkt.

---

## 5. Wolfmix W1 (MK1 & MK2)

### USB-B via WTOOLS (OS2L — MK1 & MK2)
1. **WTOOLS** öffnen → *Live → OS2L* aktivieren (Standard: `127.0.0.1:5000`).
2. In TAKTLUX unter `SETUP → Wolfmix Bridge` **OS2L verbinden** klicken.
3. TAKTLUX sendet exakte Beat- & BPM-Events (`evt: "beat"` / `"btn"`) synchron zum Audio.

### USB-A via Web MIDI (MK2 Auto-Show)
Über eine USB-MIDI-Brücke an den USB-A-Port des Wolfmix MK2 sendet TAKTLUX:
- **MIDI Clock (24 PPQN)** passend zur Live-BPM
- **Auto-Presets per Note** (*Chill, Groove, Energy, Build-Up, DROP, Strobe, Blinder, Blackout*)
- **Gruppen-Dimmer per CC** (*Master, Heads, Wash, Bars, Strobe*)
- Integriertes **MIDI-Learn** (`SHIFT + Preset/Encoder` am Wolfmix → **Learn**-Button in TAKTLUX).

---

## 6. Beamer-Visual, Virtuelle Bühne & OBS Studio

| Route | Zweck |
| --- | --- |
| `/backdrop` *(oder `/wall`)* | Reines Vollbild-Visual für Beamer / LED-Wand (inkl. DJ-Logo) |
| `/visual` | Virtuelle Festival-Bühne mit Traversen, Lampen, DJ-Pult & Publikum |

- **Vollbild:** Doppelklick auf die Fläche oder Taste `F` (HUD und Mauszeiger blenden automatisch aus).
- **OBS Studio:** Route als **Browser-Quelle** (`1920×1080`) einbinden. Auf einem 2. PC/Tablet im WLAN einfach die kopierte URL aus dem **Handy / WLAN**-Dialog nutzen (enthält den Zugriffstoken).
