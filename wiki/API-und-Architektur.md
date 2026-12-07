# API & Architektur

## Projektstruktur

```text
TaktLux/
├── server.js                 # Zero-Dependency HTTP + RFC-6455 WS + Art-Net + sACN + OS2L + Auth
├── dmx-bridge.py             # Cross-Platform USB-DMX Bridge (Win32 FTDI D2XX/kernel32, POSIX pyserial)
├── fixtures/*.json           # Eingebaute Fixture-Profile
├── data/                     # Lokale Laufzeitdaten (config.json, dj-logo.*, ofl-index-cache.json)
├── public/
│   ├── index.html            # Haupt-Dashboard (AUTO, SHOW, EDITOR, SETUP)
│   ├── backdrop.html         # Reines Vollbild-Visual (/backdrop, /wall)
│   ├── visual.html           # Virtuelle Festival-Bühne (/visual)
│   ├── css/app.css           # Stylesheet
│   └── js/
│       ├── app.js            # UI-Controller, Editor, SHOW-Pult, WS-Sync, Auth-Dialog
│       ├── show-engine.js    # Audio-Analyse (16-Band-FFT), Show-Choreografie & Presets
│       ├── show-desk.js      # SHOW-Lichtpult-Engine (Gruppen, Programmer, Crossfade-Szenen)
│       ├── hardware-bridges.js # DmxUniverseEngine (512ch Compiler) & WolfmixMidiController
│       ├── fixture-library.js  # OFL JSON / QLC+ .qxf Parser, Kollisionsprüfung, Migration
│       ├── visual-renderer.js  # Canvas-Bühnen- & Backdrop-Renderer
│       ├── qrcode.js         # Zero-Dependency ISO/IEC 18004 QR-Code-Generator (SVG)
│       ├── ticker-worker.js  # Hintergrund-stabiler 40-Hz Web-Worker
│       └── i18n.js           # DE / EN Übersetzungen
├── tests/verify.mjs          # Automatisierte Unit- & Live-Integrations-Testsuite
└── wiki/                     # Quelle für dieses GitHub Wiki (Sync per .github/workflows/wiki.yml)
```

---

## HTTP-API (Auszug)

> Alle `/api/*`-Endpunkte (außer `/api/auth/status`, `/api/auth/login`, `/api/auth/logout`) erfordern bei Remote-Zugriffen eine gültige Session (`taktlux_session`-Cookie oder `X-TaktLux-Token` / `Authorization: Bearer`) und unterliegen der Origin-Prüfung.

### Auth & Netzwerk
| Methode | Pfad | Beschreibung |
| --- | --- | --- |
| `GET` | `/?token=...` *(auch `/backdrop`, `/visual`)* | Tauscht Token per `302` gegen `HttpOnly`-Session-Cookie und entfernt `?token=` |
| `GET` | `/api/auth/status` | Liefert Auth-Status (`enabled`, `authRequired`, `authenticated`, `isLocal`; `pin`/`token` nur wenn authentifiziert) |
| `POST` | `/api/auth/login` | Login per `{ pin }` oder `{ token }` → setzt `taktlux_session`-Cookie |
| `POST` | `/api/auth/logout` | Beendet die aktuelle Session und löscht das Cookie |
| `POST` | `/api/auth/rotate` | Generiert neue PIN + neuen Token und invalidiert alte Sessions |
| `POST` | `/api/auth/config` | Aktiviert/deaktiviert den Zugriffsschutz (`{ enabled }`) |
| `GET` | `/api/network` | LAN-Adressen, QR-URLs (mit Token falls Schutz aktiv) und Port-Info |
| `GET` | `/api/status` | Hardware-Telemetrie (OS2L, Art-Net, sACN, USB-DMX, verbundene Clients) |

### Konfiguration, Fixtures & Projekt
| Methode | Pfad | Beschreibung |
| --- | --- | --- |
| `GET` / `POST` | `/api/config` | Öffentliche App-Konfiguration lesen / speichern (`security`-Secrets ausgeschlossen) |
| `POST` | `/api/logo` | DJ-Logo als Base64-Data-URL (`png`, `jpeg`, `webp`, `svg+xml`) speichern oder entfernen |
| `GET` / `POST` | `/api/fixtures` | Eingebaute & eigene Fixture-Profile abrufen / speichern |
| `DELETE` | `/api/fixtures/:id` | Eigenes Fixture-Profil löschen (validiert URI-Encoding, `400` bei ungültiger ID) |
| `GET` | `/api/ofl/search` | Open Fixture Library durchsuchen (`?q=&mfr=&refresh=&limit=`) |
| `GET` | `/api/ofl/fixture` | Einzelnes OFL-Profil laden (`?key=manufacturer/fixture`) |
| `GET` | `/api/project/export` | Projekt-Backup als `show.taktlux.json` herunterladen (ohne PIN/Token) |
| `POST` | `/api/project/import` | Projekt-Backup importieren |

---

## WebSocket-Protokoll

- **Verbindung:** `ws://<host>:<port>` mit verpflichtendem gültigen `Origin`-Header und (bei Remote) authentifiziertem Session-Cookie.
- **Robustheit:** Nicht-Objekte (z. B. `null`, Primitives, Arrays), defektes JSON und übergroße Frames (> 8 MB) werden sauber abgewiesen.
- **Nachrichtentypen (`msg.type`):**
  - `hello` (`role`: `'dashboard'` | `'visual'`, `preferRemote`) → Master-Wahl & `role_state`
  - `frame` → 40-Hz Visual-Relay an `visual`-Clients & ~25-Hz Vorschau-Relay an Remote-Dashboards (nur vom Master)
  - `sync_state` / `request_sync` → Zustandssynchronisation Master ↔ Remote
  - `remote_cmd` → Fernsteuerbefehle vom Handy an den PC-Master
  - `rig` → Bühnen-Rig- & Logo-Sync an alle Clients
  - `dmx_frame` → Base64-DMX512-Frame an Art-Net, sACN & USB-DMX (nur vom Master, ~45-Hz-Cap)
  - `os2l_beat` / `os2l_btn` → Wolfmix OS2L-Events (nur vom Master)
  - `hw_config` / `scan_ports` / `save_config` → Hardware- & Konfigurations-Updates

---

## Entwicklung & Qualitätssicherung

```bash
npm test
```

Die Suite in `tests/verify.mjs` läuft ohne externe Abhängigkeiten und prüft alle Kernmodule sowie isolierte Live-Server-Instanzen auf temporären Datenverzeichnissen.
