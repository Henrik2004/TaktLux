# Audio & Browser

TAKTLUX analysiert das Audiosignal in Echtzeit im Browser (16-Band-FFT, Bass/Energie/Build-Up/Drop-Erkennung) und taktet DMX, MIDI, OS2L und Visuals über einen hintergrund-stabilen **40-Hz Web-Worker** (`public/js/ticker-worker.js`), sodass die Ausgabe auch bei minimiertem oder im Hintergrund liegendem Browser-Fenster stabil weiterläuft.

---

## Audio-Quellen (`SETUP → Audio & Takt`)

### 1. System- / DJ-Audio aufnehmen (derselbe PC)
Funktioniert mit jeder DJ-Software (**Rekordbox, Serato DJ, VirtualDJ, Traktor, djay, Engine DJ, Ableton**):
1. Klicke auf **„System- / DJ-Audio aufnehmen“**.
2. Wähle im Browser-Dialog den Bildschirm, das Fenster oder den Tab und aktiviere **„Systemaudio teilen“** bzw. **„Tab-/App-Audio teilen“**.
3. TAKTLUX greift nur die Audiospur ab (Videospur wird auf Chromium direkt gestoppt) und startet die Show.

### 2. Audio-Eingang / Line-In (Mischpult, 2. Laptop, Virtual Cable)
Ideal für externe Mixer (CDJs/DJM, Booth-/REC-Out) oder wenn der Browser kein System-Audio über Bildschirmfreigabe unterstützt:
1. Mischpult per USB-Audio-Interface/Line-In verbinden (oder auf demselben PC **Stereo Mix** / **VB-Cable** / **BlackHole** nutzen).
2. Gerät im Dropdown *Audio-Eingang / Line-In* wählen und **„Eingang starten“** klicken.
3. Echo-Cancellation, Noise-Suppression und Auto-Gain-Control werden automatisch deaktiviert, damit die Bass-/Beat-Dynamik unverfälscht ankommt.

### 3. Demo-Modus (`Demo 128 BPM` / `Demo 142 BPM`)
Erzeugt eine realistische Musik-Simulation (Groove → Break → Build-Up → Drop → Songwechsel) zum Testen von Rigs, DMX-Adressen und Visuals ohne laufende Musik.

---

## Browser-Kompatibilität im Überblick

| Feature | Chrome / Edge | Firefox | Safari (macOS) |
| --- | --- | --- | --- |
| Dashboard, Editor, DMX, Visuals, WLAN-Remote | Voll unterstützt | Voll unterstützt | Voll unterstützt |
| **System- / App-Audio** (`getDisplayMedia`) | **Ja** (Windows/ChromeOS/macOS je nach Quelle) | **Nein** *(Firefox liefert über `getDisplayMedia` keinen Audio-Track)* | **Nein** |
| **Line-In / Stereo Mix / VB-Cable / BlackHole** (`getUserMedia`) | **Ja** | **Ja** | **Ja** |
| **Web MIDI (Wolfmix MK2 USB-A)** | **Ja** | Eingeschränkt / je nach OS & Berechtigung | Nein |
| **Screen Wake Lock** | **Ja** (auf `localhost` / HTTPS) | **Ja** (auf `localhost` / HTTPS) | **Ja** (auf `localhost` / HTTPS) |

> **Tipp für Firefox-Nutzer:** Nutze für direktes System-Audio **Chrome oder Microsoft Edge**, oder wähle in Firefox einfach **Audio-Eingang / Line-In** (z. B. Windows *Stereo Mix* oder *VB-Cable*). Wenn du in Firefox auf „System- / DJ-Audio aufnehmen“ klickst, weist TAKTLUX direkt im Toast und in der Audio-Karte darauf hin.
>
> **Hinweis zu LAN-URLs (`http://192.168.x.x:8765`):** Browser sperren `getDisplayMedia` und `getUserMedia` auf unverschlüsselten Nicht-Localhost-Adressen (Secure-Context-Regel). Audio wird daher immer direkt am **PC (`localhost`)** aufgenommen, während Handy/Tablet über WLAN als Fernsteuerung arbeiten.
