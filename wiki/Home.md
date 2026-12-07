# TAKTLUX Wiki

Willkommen in der Dokumentation von **TAKTLUX** — der lokalen Open-Source-Software für audio-reaktive DJ-Lichtshows, manuelle Live-Lichtpult-Steuerung (Multi-Universe DMX512), Hardware-Bridges und synchrone Beamer-/LED-Wand-Visuals.

> **Hinweis zur Pflege:** Dieses Wiki wird direkt aus dem Ordner `wiki/` im Haupt-Repository gepflegt und automatisch per GitHub Action synchronisiert. Änderungen bitte per Commit oder Pull Request in `wiki/` vornehmen.

---

## Schnell-Navigation

| Thema | Inhalt |
| --- | --- |
| [Installation & Start](Installation-und-Start) | Voraussetzungen (`Node.js >= 22.18`), `npm install`, Start unter Windows/macOS/Linux, Env-Vars, TypeCheck & Tests |
| [Arbeitsbereiche: AUTO & SHOW](Arbeitsbereiche-AUTO-und-SHOW) | Audio-reaktive DJ-Show, Live-Cues, Farben-Mixer, manuelles SHOW-Lichtpult & Hotkeys |
| [Rig-Editor & Fixtures](Rig-Editor-und-Fixtures) | 1:1 Bühne = DMX, Pan/Tilt-Limits, Testbilder, Fixture-Builder, OFL-Suche & QLC+ Import |
| [Audio & Browser](Audio-und-Browser) | System-/DJ-Audio (Chrome/Edge vs. Firefox/Safari), Line-In / USB-Interface, Demo-Modus |
| [DMX, Hardware & Visuals](DMX-und-Hardware) | Multi-Universe Art-Net & sACN, USB-DMX (FTDI/Enttec), Wolfmix W1 (OS2L & MIDI), Beamer & OBS |
| [Handy, WLAN & Sicherheit](Handy-WLAN-und-Sicherheit) | QR-Code-Fernsteuerung, Master/Remote-Sync, PIN-/Token-Schutz, Origin-Prüfung, Firewall |
| [API & Architektur](API-und-Architektur) | Modulares TypeScript-Backend (`src/server/*.ts`), SQLite WAL-DB, `ws`, Headless Node-Engine & Browser-Module |

---

## Kurz-Überblick

- **100 % lokal & minimal-dependency:** Modulares TypeScript-Backend (`src/server/*.ts`, nativ ausführbar auf Node.js >= 22.18 ohne Bundler) mit **`ws`** für WebSockets und eingebautem **`node:sqlite`** (WAL-Modus) für Cues, Szenen, Effekte, Rigs & Profile — keine Cloud, keine Accounts.
- **4 Arbeitsbereiche:** `AUTO` (audio-reaktive Show), `SHOW` (manuelles Lichtpult), `EDITOR` (Bühnen- & DMX-Patch-Editor), `SETUP` (DMX, Audio, Rig & Wolfmix).
- **Multi-Universe-Ausgänge & Headless Engine:** Parallele Universen `0–15` über Art-Net UDP (`6454`) und sACN / ANSI E1.31 (`5568`), USB-DMX (Windows FTDI D2XX / Win32, macOS/Linux `pyserial`), Wolfmix W1 (`OS2L` & `Web MIDI`), Beamer-Visual (`/backdrop`), Virtuelle Bühne (`/visual`) sowie Headless Node-Engine-Steuerung (`/api/engine/*`).
- **WLAN-Fernsteuerung mit Schutz:** QR-Code-Login per `HttpOnly`-Session-Cookie, 6-stellige PIN, strenge Origin-Prüfung für HTTP & WebSocket.
