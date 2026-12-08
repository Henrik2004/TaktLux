# Arbeitsbereiche: AUTO & SHOW

TAKTLUX trennt klar zwischen vier Arbeitsbereichen in der oberen Navigationsleiste:

- **AUTO** — Vollautomatische, audio-reaktive DJ-Lichtshow
- **SHOW** — Manuelles Live-Lichtpult für direkte Kontrolle über jedes Rig
- **EDITOR** — 1:1 Bühnen-Layout, Fixture-Bibliothek, Inspector & DMX-Patch (siehe [Rig-Editor & Fixtures](Rig-Editor-und-Fixtures))
- **SETUP** — DMX-Ausgänge, Audio-Quelle, Bühnen-Presets, Backup & Wolfmix-Bridge

---

## 1. AUTO-Modus (Audio-reaktive DJ-Show)

### Standby by Default
Nach dem Start befindet sich TAKTLUX im **STANDBY** — alle 512 DMX-Kanäle bleiben auf `0`, bis oben links **▶ Show starten** geklickt wird. So lassen sich Lampen gefahrlos patchen und testen.

### Live-Steuerung
- **Tempo / BPM:** Automatische Beat-Erkennung, manuelles `TAP` (`T`), `½`, `2×` und `Lock` zum Einfrieren der BPM.
- **Live Performance Pads:** Sofortzugriff auf `DROP IMPACT`, `STROBE (Hold)`, `BLINDER (Hold)`, `NEXT LOOK`, `NEUER SONG`, `FREEZE` und `BLACKOUT`.
- **Live Cues (Favoriten):** 6 frei belegbare Favoriten-Slots (`1`–`6`) für schnelle Look-/Farbwechsel. Über **Speichern** lässt sich der aktuelle Look in einen Slot sichern.
- **Live Farben (1–3 Farben):** Wahl zwischen `Auto` (neue tiefe Bühnen-Farbpalette pro Song ohne Weiß-Auswaschung) oder festen 1–3 Live-Farben sowie Schnell-Paletten.
- **Bewegung, Farb-Effekte & Visuals:** Regler für *Master Intensität*, *Strobo-Stärke*, *Beamer / LED-Wand Muster*, *MH Bewegung* (8 3D-Choreografien), *MH Tempo*, *MH Radius / Umfang* sowie **Farb-Effekt** (11 beat-synchrone Lauflicht-/Farbwechsel-Muster + Automatik), **Farb-Verteilung** (Wash & PAR gemischt, inkl. LED-Bars, inkl. Moving Heads oder getrennt pro Gruppe), **Max. Farben** (`2`, `3`, `4` oder `Unbegrenzt`) und **Effekt-Tempo**.

### Verhalten bei Stille / Musikpause (`Bei Stille / Pause`)
Wenn im Live-Audio-Modus Pause zwischen Songs herrscht, verhindert TAKTLUX ungewollte Dunkelheit über vier Modi:
1. **Ruhiges Zufallsprogramm (Slow Demo / `chill`)** — Standard: sanfte Ambient-Bewegung ohne Strobe.
2. **Weiterlaufen (`continue`)** — Show läuft ruhig weiter.
3. **Statisches Ambiente (`static`)** — Ruhiger statischer Fächer mit wählbarer Pause-Farbe.
4. **Ausblenden (`blackout`)** — Blendet bei Stille sauber auf Schwarz aus.

> Ein manuelles **BLACKOUT** übersteuert jederzeit jeden Pause-Modus sofort.

### Live-Hotkeys (AUTO)
| Taste | Aktion |
| --- | --- |
| `Space` | **DROP Impact** (Blinder + Strobo-Burst + Drop-Wechsel) |
| `S` (halten) | **Strobe** (Reinweiß auf LEDs, Halogen-Blinder geschützt) |
| `F` (halten) | **Blinder** (Halogen-Blinder mit 85%-Schutzcap) |
| `N` | **Next Look** |
| `G` | **Neuer Song** (neue Farbpalette & Looks) |
| `P` | **Freeze** |
| `B` | **Blackout** |
| `T` | **Tap BPM** |
| `1`–`6` | **Live Cues** abrufen |

---

## 2. SHOW-Modus (Manuelles Live-Lichtpult)

Der **SHOW**-Modus verwandelt TAKTLUX in ein rig-unabhängiges Live-Lichtpult — vollständig synchronisiert mit der Handy-/Tablet-WLAN-Fernsteuerung:

- **Action Bar:** `▶ DMX LIVE` (Standby ↔ Live), `BLACKOUT`, `HOLD BLINDER`, `HOLD STROBE`, `FREEZE` sowie direkte Rig-Auswahl.
- **Fader-Bank:** **Grand Master**, **Gruppen A / B / C / D** (jeweils Fader + `M` Mute, `F` Flash, `Sel` Auswahl) sowie eine automatisch erzeugte **Einzel-Dimmer-Bank** für alle 1-Kanal-Dimmer im aktiven Rig.
- **Fixture-Auswahl:** Schnelle Auswahl über *Alle*, *Gruppe A–D*, *Ungerade*, *Gerade*, *Keine*, nach Fixture-Modell oder per Einzelklick (mit `Test-Flash` und `Home / Offen`).
- **4-Tab-Programmer:**
  1. **Licht & Farbe:** Dimmer (inkl. Presets 0–100 %), Shutter Auf/Zu, Strobe, Farbfelder, freier Farbwähler, Weiß-LED, CTO (Warm) und Farbrad-Slot.
  2. **Bewegung:** Pan/Tilt XY-Pad, Positions-Presets, Bewegungs-FX mit Tempo, Größe, Fan-Versatz und optionalem BPM-Sync.
  3. **Optik & Modus:** Zoom, Focus, Frost, Iris, Gobo, Gobo-Rotation, Prisma, Prisma-Rotation, PT-Speed und Control/Lamp.
  4. **DMX Raw:** Direkte Kanal-Fader (0–255) für jeden einzelnen DMX-Kanal des markierten Geräts (z. B. für Lamp-On, Reset oder Sonder-Modi beim Soundcheck).
- **Szenen / Cues mit Crossfade:** Beliebig viele Szenen mit einstellbarer Fade-Zeit (`0s`, `0.5s`, `1.5s`, `3s`, `5s`), Speichern, Umbenennen, Verschieben (`◀` / `▶`), Überschreiben, Löschen und Abwählen (`Szene aus`). Szenen speichern sowohl Fixture-Zustände als auch generische Gruppen-Fallbacks (`byGroup`) für andere Rigs.
