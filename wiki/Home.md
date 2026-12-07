# TAKTLUX Wiki

Willkommen in der Dokumentation von **TAKTLUX** — der lokalen, Zero-Dependency Open-Source-Software für audio-reaktive DJ-Lichtshows, manuelle Live-Lichtpult-Steuerung (DMX512), Hardware-Bridges und synchrone Beamer-/LED-Wand-Visuals.

> **Hinweis zur Pflege:** Dieses Wiki wird direkt aus dem Ordner `wiki/` im Haupt-Repository gepflegt und automatisch per GitHub Action synchronisiert. Änderungen bitte per Commit oder Pull Request in `wiki/` vornehmen.

---

## Schnell-Navigation

| Thema | Inhalt |
| --- | --- |
| [Installation & Start](Installation-und-Start) | Voraussetzungen, Start unter Windows/macOS/Linux, Umgebungsvariablen, Tests |
| [Arbeitsbereiche: AUTO & SHOW](Arbeitsbereiche-AUTO-und-SHOW) | Audio-reaktive DJ-Show, Live-Cues, Farben-Mixer, manuelles SHOW-Lichtpult & Hotkeys |
| [Rig-Editor & Fixtures](Rig-Editor-und-Fixtures) | 1:1 Bühne = DMX, Pan/Tilt-Limits, Testbilder, Fixture-Builder, OFL-Suche & QLC+ Import |
| [Audio & Browser](Audio-und-Browser) | System-/DJ-Audio (Chrome/Edge vs. Firefox/Safari), Line-In / USB-Interface, Demo-Modus |
| [DMX, Hardware & Visuals](DMX-und-Hardware) | USB-DMX (FTDI/Enttec), Art-Net, sACN, Wolfmix W1 (OS2L & MIDI), Beamer & OBS |
| [Handy, WLAN & Sicherheit](Handy-WLAN-und-Sicherheit) | QR-Code-Fernsteuerung, Master/Remote-Sync, PIN-/Token-Schutz, Origin-Prüfung, Firewall |
| [API & Architektur](API-und-Architektur) | Projektstruktur, HTTP- & Auth-Endpunkte, WebSocket-Protokoll, Verifikations-Suite |

---

## Kurz-Überblick

- **100 % lokal & Zero Dependencies:** Läuft direkt auf Node.js (>= 18) ohne Cloud, ohne Accounts und ohne externe `npm`-Pakete.
- **4 Arbeitsbereiche:** `AUTO` (audio-reaktive Show), `SHOW` (manuelles Lichtpult), `EDITOR` (Bühnen- & DMX-Patch-Editor), `SETUP` (DMX, Audio, Rig & Wolfmix).
- **Ausgänge:** USB-DMX (Windows FTDI D2XX / Win32, macOS/Linux `pyserial`), Art-Net UDP (`6454`), sACN / ANSI E1.31 (`5568`), Wolfmix W1 (`OS2L` & `Web MIDI`), Beamer-Visual (`/backdrop`) und Virtuelle Bühne (`/visual`).
- **WLAN-Fernsteuerung mit Schutz:** QR-Code-Login per `HttpOnly`-Session-Cookie, 6-stellige PIN, strenge Origin-Prüfung für HTTP & WebSocket.
