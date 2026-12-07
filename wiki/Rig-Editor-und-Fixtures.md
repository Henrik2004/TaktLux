# Rig-Editor & Fixtures

TAKTLUX nutzt ein **Unified Stage = DMX Modell**: Jede Lampe auf der virtuellen Bühne ist gleichzeitig ihr DMX-Patch-Eintrag — ohne doppelte Pflege.

---

## Bühnen- & Rig-Editor (`EDITOR`)

### Werkzeuge auf der Bühne
- **Drag & Drop:** Lampen direkt aus der rechten *Bibliothek* auf die Bühne ziehen oder per **+ Hinzufügen** platzieren.
- **Ausrichten:** Lampe ziehen zum Verschieben, gelber Griff zum Drehen, `Entf` zum Löschen, `Strg+D` zum Duplizieren, `Strg+Z` für **Undo**.
- **Magnet-Raster & Symmetrie:** `Raster`, `Mitte` (50%-Achse), `Ruhig` (Setup-Licht ohne Flackern), **Spiegeln L↔R**, **Reihe** (gleiche Höhe pro Typ) und **Verteilen** (symmetrische X-Verteilung).
- **Feste Testbühnenbilder:** Funktionieren auch im **Standby** (wenn die Show gestoppt ist) zum Ausrichten der Moving Heads und Prüfen der Farben: `Aus`, `Mitte`, `Fächer`, `Kreuz`, `Hoch`, `Publikum`, `Farb-ID`.

### Fixture-Inspector
Für jede markierte Lampe lassen sich konfigurieren:
- **Name, DMX-Profil, DMX-Ausgabe aktiv, Startadresse (1–512), Universe (0–15)** sowie der Button **Nächste freie** für kollisionsfreie Adressierung.
- **Farbrolle:** `Auto (Symmetrie)`, `Farbe 1`, `Farbe 2`, `Farbe 3 / Akzent`, `Weiß`.
- **Dimmer-Limit (%):** Begrenzt die maximale Helligkeit pro Lampe.
- **Pan/Tilt-Ausrichtung & Symmetrie:**
  - Aufstellungs-Presets für 540°/270°-Moving-Heads (*Stehend / Hängend*, *Display nach vorn / hinten*, *Voller Bereich*)
  - Pan-Mitte (Home), Pan-Schwenkbereich (±%), Min/Max-Grenzen (%) sowie *Pan/Tilt invertieren*
  - **Auf alle Heads anwenden** überträgt Montage & Limits auf alle Moving Heads im Rig
  - **Limit-Test (`Min`, `Mitte`, `Max`, `Aus`)** und **Test-Flash (2 s Locate)**
- **DMX-Kanalbelegung (Live-Werte):** Zeigt alle belegten DMX-Kanäle inkl. aktueller Live-Werte (0–255).

### DMX-Patch & Kollisionsprüfung
Im Tab **DMX-Patch** zeigt TAKTLUX alle belegten Kanäle, warnt automatisch bei Überlappungen pro Universe und bietet **Auto-Patch**, um alle DMX-aktiven Lampen lückenlos ab Kanal 1 neu zu adressieren.

---

## Eigene Fixtures, OFL Online-Suche & QLC+ Import

Über **+ Eigenes Fixture** oder **OFL-Suche / Import** öffnet sich der **Fixture-Builder**:

1. **Eigener Kanal-Editor:**
   - Vorlage/Profil laden oder frei zusammenstellen mit Schnellblöcken (`+ Kanal`, `+ Pan/Tilt 16-bit`, `+ RGBW`, `+ 4× Seg RGB`).
   - Unterstützt über 40 Kanal-Rollen: `pan`, `pan_fine`, `tilt`, `tilt_fine`, `dimmer`, `dimmer_fine`, `r`, `g`, `b`, `w`, `amber`, `uv`, `cyan`, `magenta`, `yellow`, `cto`, `zoom`, `focus`, `frost`, `iris`, `strobe`, `shutter`, `color_wheel`, `gobo`, `gobo_rot`, `prism`, `prism_rot`, `speed`, `control`, `halogen_dim`, `halogen_dim_2`, `seg_r/g/b/w`, `laser_mode`, `laser_pattern`, `fx_speed`, `fx_rotation`, `fx_program`, `fog`, `fixed`.
   - Profile lassen sich als `.json` exportieren (z. B. für Pull Requests unter `fixtures/`).
2. **OFL Online-Suche:**
   - Durchsucht die **Open Fixture Library (GitHub)** direkt nach Hersteller oder Modellname.
   - Der Katalog wird lokal unter `data/ofl-index-cache.json` für 24 Stunden zwischengespeichert.
3. **Datei-Import (`.json` / `.qxf`):**
   - Importiert OFL-`.json`-Dateien und **QLC+ `.qxf`**-XML-Profile inklusive Modus-Auswahl, Kanal-Vorschau und optionaler Nachbearbeitung im Kanal-Editor.

---

## Rig-Presets & Projekt-Backup (`.taktlux.json`)

- **Eingebaute Presets:** `Festival-Mainstage`, `Mobile DJ-Rig`, `Live-Bühne / Show-Rig`, `Club-Setup`, `Warehouse Techno`, `Beam & Lasershow`, `Underground`, `Kompakt-Setup (Minimal)` — plus beliebig viele eigene gespeicherte Rigs.
- **Export / Import (`SETUP → Bühne, Rig & Backup`):** Sichert Show-Einstellungen, Rig, gespeicherte Rigs, eigene Profile, Live-Cues, SHOW-Szenen und Hardware-Settings als `.taktlux.json`. Sicherheitsdaten (`PIN`/`Token`) werden **niemals** exportiert.
