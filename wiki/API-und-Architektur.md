# API & Architektur

## Projektstruktur

```text
TaktLux/
├── server.js                      # Dünner Entry-Point -> src/server/index.ts
├── tsconfig.json                  # Schrittweises TypeScript (tsc --noEmit)
├── dmx-bridge.py                  # Cross-Platform USB-DMX Bridge (Win32 FTDI D2XX/kernel32, POSIX pyserial)
├── fixtures/*.json                # Eingebaute Fixture-Profile
├── data/                          # Lokale Laufzeitdaten (taktlux.db, dj-logo.*, ofl-index-cache.json)
├── src/
│   ├── types/models.ts            # Gemeinsame TypeScript-Domain- & Protokoll-Typen
│   └── server/
│       ├── index.ts               # Server-Bootstrap & Graceful Shutdown
│       ├── config.ts              # Pfade, Defaults, MIME-Typen & Builtin-Fixture-Loader
│       ├── db.ts                  # Lokale SQLite-Datenbank (node:sqlite, WAL-Modus) + config.json-Migration
│       ├── security.ts            # Origin-Check, PIN/Token-Auth, Sessions, Rate-Limit, LAN-Discovery
│       ├── dmx-output.ts          # Multi-Universe Art-Net, sACN (E1.31), OS2L & USB-DMX-Bridge
│       ├── ofl-proxy.ts           # Open Fixture Library GitHub-Suche & 24h-Cache
│       ├── engine-host.ts         # Headless Node.js Show-/Desk-/Multi-Universe-DMX-Engine-Host (40 Hz)
│       ├── ws-hub.ts              # WebSocket-Hub auf Basis von `ws` (Master/Remote, DMX, Engine-Relay)
│       └── http-routes.ts         # Modularer HTTP-Router (Auth, CRUD, Engine, Fixtures, OFL, Static)
├── public/
│   ├── index.html                 # Haupt-Dashboard (AUTO, SHOW, EDITOR, SETUP)
│   ├── backdrop.html              # Reines Vollbild-Visual (/backdrop, /wall)
│   ├── visual.html                # Virtuelle Festival-Bühne (/visual)
│   ├── css/app.css                # Stylesheet
│   └── js/
│       ├── app.js                 # Haupt-Orchestrator, WS-Sync, Rig-Editor & Render-Loop
│       ├── show-engine.js         # 100 % DOM-freie Show-Engine (läuft in Browser & Node.js)
│       ├── show-desk.js           # SHOW-Lichtpult-Engine (Gruppen, Programmer, Crossfade-Szenen)
│       ├── hardware-bridges.js    # Multi-Universe DmxUniverseEngine (0–15) & WolfmixMidiController
│       ├── fixture-library.js     # OFL JSON / QLC+ .qxf Parser, Kollisionsprüfung, Migration
│       ├── visual-renderer.js     # Canvas-Bühnen- & Backdrop-Renderer
│       ├── qrcode.js              # Zero-Dependency ISO/IEC 18004 QR-Code-Generator (SVG)
│       ├── ticker-worker.js       # Hintergrund-stabiler 40-Hz Web-Worker
│       ├── i18n.js                # DE / EN Übersetzungen
│       └── modules/
│           ├── ui-helpers.js          # @ts-check: escHtml, Toast, Clipboard, Dialog, Wake Lock, Auth-Modal
│           ├── audio-capture.js       # @ts-check: BrowserAudioCapture (getDisplayMedia/getUserMedia + FFT)
│           ├── live-cues-colors-ui.js # Live-Cues & 1–3 Live-Farben-Mixer
│           ├── hardware-ui.js         # MIDI-Learn, OS2L, Art-Net, sACN & USB-DMX UI
│           ├── fixture-builder-ui.js  # Kanal-Editor, OFL-Online-Suche & .json/.qxf-Importer
│           └── show-desk-ui.js        # Komplettes SHOW-Lichtpult-UI
├── tests/verify.mjs               # Automatisierte Unit- & Live-Integrations-Testsuite (37 Tests)
└── wiki/                          # Quelle für dieses GitHub Wiki (Sync per .github/workflows/wiki.yml)
```

---

## Lokale SQLite-Datenbank (`data/taktlux.db`)

`src/server/db.ts` nutzt Node's eingebautes `node:sqlite` (`DatabaseSync`) im **WAL-Modus** mit atomaren Transaktionen:
- `kv_settings` — Show-, Hardware-, MIDI- und Sicherheits-Einstellungen
- `cues` — 6+ speicherbare Live-Cues (`id`, `slot`, `name`, `data`)
- `scenes` — SHOW-Lichtpult-Szenen inkl. Reihenfolge & Fade-Zeiten (`id`, `sort_order`, `name`, `data`)
- `effects` — Eingebaute & eigene Effekt-Presets (`movement`, `color`, `strobe`, `backdrop`, `custom`)
- `rigs` — Gespeicherte eigene Bühnen-Rigs
- `fixture_profiles` — Benutzerdefinierte & importierte OFL-/QLC+-Profile

Beim ersten Start migriert `TaktLuxDatabase` automatisch bestehende `data/config.json`-Dateien verlustfrei in `taktlux.db`.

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
| `GET` | `/api/status` | Hardware-Telemetrie (OS2L, Art-Net, sACN, USB-DMX, aktive Universen, Engine-Status, Clients) |

### Datenbank-CRUD (Cues, Szenen, Effekte) & Headless Node Engine
| Methode | Pfad | Beschreibung |
| --- | --- | --- |
| `GET` / `POST` / `DELETE` | `/api/cues`, `/api/cues/:id` | Live-Cues in SQLite lesen, anlegen/ersetzen, löschen |
| `GET` / `POST` / `DELETE` | `/api/scenes`, `/api/scenes/:id` | SHOW-Szenen in SQLite lesen, anlegen/ersetzen, löschen |
| `GET` / `POST` / `DELETE` | `/api/effects`, `/api/effects/:id` | Effekt-Presets in SQLite lesen, speichern, löschen (`builtin` geschützt) |
| `GET` | `/api/engine/status` | Status des Headless Node.js `ServerEngineHost` (`running`, `serverDriven`, `bpm`, `activeUniverses`, `phaseLabel`) |
| `POST` | `/api/engine/command` | Steuert die Node-Engine direkt (`start`, `stop`, `blackout`, `drop`, `strobe`, `blinder`, `next_look`, `new_song`, `freeze`, `tap`, `desk_live`, `desk_recall_scene`, `set_test_scene`, `locate`) |

### Konfiguration, Fixtures, OFL & Projekt
| Methode | Pfad | Beschreibung |
| --- | --- | --- |
| `GET` / `POST` | `/api/config` | Öffentliche App-Konfiguration lesen / speichern (`security`-Secrets ausgeschlossen) |
| `POST` | `/api/logo` | DJ-Logo als Base64-Data-URL (`png`, `jpeg`, `webp`, `svg+xml`) speichern oder entfernen |
| `GET` / `POST` | `/api/fixtures` | Eingebaute & eigene Fixture-Profile abrufen / speichern |
| `DELETE` | `/api/fixtures/:id` | Eigenes Fixture-Profil löschen (validiert URI-Encoding, `400` bei ungültiger ID) |
| `GET` | `/api/ofl/search` | Open Fixture Library durchsuchen (`?q=&mfr=&refresh=&limit=`) |
| `GET` | `/api/ofl/fixture` | Einzelnes OFL-Profil laden (`?key=manufacturer/fixture`) |
| `GET` / `POST` | `/api/project/export`, `/api/project/import` | Projekt-Backup als `show.taktlux.json` exportieren (ohne PIN/Token) / importieren |

---

## WebSocket-Protokoll (`ws`)

- **Verbindung:** `ws://<host>:<port>` über `ws` (`WebSocketServer({ noServer: true })`) mit verpflichtendem gültigen `Origin`-Header, Session-Auth, Ping/Pong, Fragmentierung und Backpressure-Schutz.
- **Robustheit:** Nicht-Objekte (z. B. `null`, Primitives, Arrays), defektes JSON und übergroße Frames (> 8 MB) werden sauber abgewiesen.
- **Nachrichtentypen (`msg.type`):**
  - `hello` (`role`: `'dashboard'` | `'visual'`, `preferRemote`) → Master-Wahl & `role_state`
  - `frame` → 40-Hz Visual-Relay an `visual`-Clients & ~25-Hz Vorschau-Relay an Remote-Dashboards
  - `sync_state` / `request_sync` → Zustandssynchronisation Master ↔ Remote
  - `remote_cmd` → Fernsteuerbefehle vom Handy an den PC-Master
  - `rig` → Bühnen-Rig- & Logo-Sync an alle Clients
  - `dmx_frame` → Einzel-Universe (`dmx`) oder Multi-Universe (`universes: { "0": b64, "1": b64, ... }`) an Art-Net, sACN & USB-DMX
  - `audio_metrics` → Externe 16-Band-FFT-/Beat-Features vom Browser an die Node-Engine
  - `engine_cmd` → Steuerung des Node `ServerEngineHost` per WebSocket
  - `os2l_beat` / `os2l_btn` → Wolfmix OS2L-Events
  - `hw_config` / `scan_ports` / `save_config` → Hardware- & Konfigurations-Updates

---

## Entwicklung & Qualitätssicherung

```bash
npm install
npm run typecheck
npm test
```

`npm run typecheck` prüft alle TypeScript-Module (`src/**/*.ts`) und `@ts-check`-Browser-Module. `tests/verify.mjs` testet alle Kernmodule sowie isolierte Live-Server-Instanzen auf temporären Datenbankverzeichnissen.
