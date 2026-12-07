# Handy, WLAN & Sicherheit

TAKTLUX lässt sich live vom Smartphone oder Tablet im selben WLAN steuern — ohne App-Store-Installation und ohne Cloud.

---

## Handy- & Tablet-Fernsteuerung

1. Klicke am PC oben rechts auf **„Handy / WLAN“**.
2. Scanne den angezeigten **Offline-QR-Code** mit der Handy-Kamera (Handy und PC müssen im selben WLAN sein).
3. **Automatische Master/Remote-Synchronisation:**
   - Der PC bleibt der **Master** (Audio-Analyse, DMX-, MIDI-, OS2L-Ausgabe).
   - Das Handy schaltet automatisch in den Modus **Fernsteuerung (PC)** und synchronisiert AUTO-Pads, Live-Cues, Farben, Intensität, BPM, SHOW-Lichtpult-Fader/Szenen und Editor-Änderungen in Echtzeit.
   - Remote-Clients dürfen niemals direkt konkurrierende DMX-Frames senden (serverseitige Master-Isolation).
4. **PWA & Wachhalter:** Über das Browser-Menü *„Zum Startbildschirm hinzufügen“* lässt sich TAKTLUX wie eine native App starten; der Button **Wach** nutzt die Screen Wake Lock API (wo vom Browser unterstützt).

---

## Zugriffsschutz (PIN & QR-Code-Token)

Standardmäßig schützt TAKTLUX alle **WLAN-/Remote-Zugriffe** auf `/api/*`, `/data/*` und WebSockets:

- **Automatische Zugangsdaten:** Beim ersten Start erzeugt der Server eine zufällige **6-stellige PIN** sowie einen kryptografisch zufälligen **128-Bit-Token** (gespeichert in der lokalen SQLite-DB `data/taktlux.db`, **nicht** in `/api/config` oder Projekt-Exports sichtbar).
- **QR-Code & Visual-Links:**
  - Der QR-Code (und die Kopier-Buttons für Beamer-/Bühnen-URL) enthält `?token=...`.
  - Beim Aufruf tauscht der Server den Token per `302`-Redirect gegen ein **`HttpOnly; SameSite=Lax`-Session-Cookie** aus und entfernt `?token=` sofort aus der Adresszeile und dem Browserverlauf. WebSockets authentifizieren sich über dieses Cookie (niemals per Token in der WebSocket-URL).
- **Manuelle PIN-Eingabe:** Wer `http://<PC-IP>:8765` ohne QR-Code öffnet, bekommt automatisch den nativen PIN-Dialog (`#authPinDialog`) angezeigt.
- **Verwaltung im Dialog „Handy / WLAN“:**
  - Schutz ein-/ausschalten (`WLAN-Zugriffsschutz (PIN & QR-Token)`)
  - Aktuelle PIN anzeigen & kopieren (wird beim Serverstart auch im Terminal angezeigt)
  - **Neu generieren:** Erzeugt sofort neue PIN + neuen Token und meldet alle bestehenden Remote-Sitzungen und WebSockets direkt ab.
- **Brute-Force-Schutz:** Nach 10 Fehlversuchen innerhalb von 5 Minuten pro IP antwortet der Server mit `429 Too Many Requests`.
- **Lokal erzwingen:** Mit `TAKTLUX_REQUIRE_AUTH=1` wird der Login auch auf `localhost` verlangt.

---

## Origin-Prüfung & Web-Sicherheit

- **HTTP & WebSocket Origin-Check:** Sowohl HTTP-Anfragen als auch WebSocket-Upgrades prüfen `Origin` (sowie `Sec-Fetch-Site` und `Referer`-Fallback bei schreibenden Requests) gegen die lokalen/LAN-Hosts auf dem aktiven Port. Fremde Websites (`https://evil.example`, fremde Ports, `Origin: null` oder fehlender `Origin` bei WebSockets) werden mit `403 Forbidden` abgewiesen — Schutz vor Cross-Site WebSocket Hijacking (CSWSH) und CSRF.
- **Sicherheits-Header:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Cross-Origin-Resource-Policy: same-origin`, `Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'none'`.
- **XSS-Schutz im Frontend:** Dynamische Namen und Labels (Fixtures, MIDI-Ports, Audio-Geräte, COM-Ports, Kanalrollen, Szenen) werden vor `innerHTML` mit `escHtml()` escaped.
- **Datenschutz auf `/data/`:** Nur das hochgeladene DJ-Logo (`dj-logo.{png,jpg,jpeg,webp,svg}`) wird ausgeliefert — `data/taktlux.db`, `data/config.json` und Cache-Dateien sind gesperrt (`404`).

---

## Windows-Firewall freigeben

Falls die Seite auf dem Handy im selben WLAN nicht lädt, muss der Port (`8765`) im Privaten Netzwerk freigegeben werden. Im Dialog **Handy / WLAN** gibt es dafür den Button **„Windows-Firewall-Befehl kopieren“** (in PowerShell als Administrator ausführen):

```powershell
New-NetFirewallRule -DisplayName "TaktLux WLAN (Port 8765)" -Direction Inbound -Protocol TCP -LocalPort 8765 -Profile Private -Action Allow
```
