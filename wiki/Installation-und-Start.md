# Installation & Start

## Voraussetzungen

- **Node.js >= 22.18 (LTS)** ([nodejs.org](https://nodejs.org/)) — bringt natives TypeScript-Ausführen und eingebautes `node:sqlite` mit. Einmaliges `npm install` lädt `ws` (und Dev-Typen); `start.bat` / `start.sh` erledigen das beim ersten Start automatisch.
- **Optional: Python 3** für direktes USB-DMX (`dmx-bridge.py`):
  - **Windows:** Keine zusätzlichen `pip`-Pakete nötig (nutzt nativ `ftd2xx.dll` bzw. `kernel32.dll`).
  - **macOS / Linux:** `pip install pyserial` für serielle USB-DMX-Ports.
- **Browser:** Empfohlen **Google Chrome** oder **Microsoft Edge** (unterstützen System-Audio-Capture und Web MIDI). Firefox und Safari funktionieren ebenfalls für Dashboard, DMX, Visuals und Line-In-Audio (siehe [Audio & Browser](Audio-und-Browser)).

---

## Starten

### Windows
Doppelklick auf `start.bat` (installiert bei Bedarf einmalig `ws`, öffnet `http://localhost:8765` und startet `node server.js`).

### macOS / Linux
```bash
chmod +x start.sh
./start.sh
```

### Direkt im Terminal (alle Systeme)
```bash
npm install
npm start
# oder
node server.js
```

Nach dem Start gibt der Server alle Adressen, den Pfad zur lokalen SQLite-Datenbank (`data/taktlux.db`) sowie die aktuelle 6-stellige WLAN-PIN im Terminal aus:
- **Dashboard (PC):** `http://localhost:8765`
- **Handy / WLAN:** `http://<PC-IP>:8765` (inkl. 6-stelliger `WLAN-PIN`)
- **Beamer-Visual:** `http://localhost:8765/backdrop` (Alias `/wall`)
- **Virtuelle Bühne:** `http://localhost:8765/visual`

---

## Umgebungsvariablen

| Variable | Standard | Beschreibung |
| --- | --- | --- |
| `PORT` | `8765` | HTTP- & WebSocket-Port |
| `HOST` | `0.0.0.0` | Bind-Adresse (`127.0.0.1` deaktiviert WLAN-Zugriff) |
| `TAKTLUX_DATA_DIR` | `./data` | Verzeichnis für `taktlux.db` (SQLite WAL), DJ-Logo und OFL-Cache |
| `TAKTLUX_REQUIRE_AUTH` | `false` | Bei `1` / `true` wird PIN-/Token-Login auch auf `localhost` erzwungen |
| `TAKTLUX_PIN` | *(auto)* | Feste 6-stellige PIN (überschreibt generierte PIN in `taktlux.db`) |
| `TAKTLUX_TOKEN` | *(auto)* | Fester Zugriffstoken für QR-/Link-Login |
| `TAKTLUX_ALLOWED_ORIGINS` | *(leer)* | Kommagetrennte Zusatz-Origins (z. B. hinter einem Reverse Proxy) |

---

## TypeCheck & Tests ausführen

Die Testsuite prüft TypeScript-Typen, Syntax, OFL/QLC+-Parser, Multi-Universe DMX-Compiler, SQLite-Datenbank, DOM-freie Show-Engine, Headless Node-Engine-Host, Live-HTTP/`ws`/sACN/OS2L-Integration, Absturzsicherheit, Origin-Prüfung, PIN/QR-Auth und XSS-Escaping:

```bash
npm run typecheck
npm test
# oder direkt:
node tests/verify.mjs
```
