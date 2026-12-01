/**
 * TAKTLUX — Lightweight Zero-Dependency DE / EN Internationalization
 */

'use strict';

export const TRANSLATIONS = {
  de: {
    // Topbar
    'top.lock': 'Lock',
    'top.backdrop': 'Beamer-Visual (LED-Wand)',
    'top.virtual_stage': 'Virtuelle Bühne',
    'top.beamer_url': 'Beamer-URL',
    'top.guide': 'Setup-Guide',

    // Stage monitor & Live output
    'stage.edit_hint': 'Edit-Modus: Ziehen = Verschieben • Rechtsklick = Neu/Löschen • Rad = Drehen',
    'meter.energy': 'Energie',
    'meter.bass': 'Bass',
    'meter.build': 'Build-Up',
    'live.output_title': 'Live Output & LED-Wand',
    'live.master_intensity': 'Master Intensität',
    'live.strobe_amt': 'Strobo-Stärke',
    'live.backdrop_label': 'Beamer / LED-Wand:',
    'live.move_label': 'MH Bewegung:',

    // Tabs
    'tab.live': 'Live',
    'tab.setup': 'Setup',
    'tab.wolfmix': 'Wolfmix',
    'tab.dmx': 'DMX',

    // Live tab
    'live.pads_title': 'Live Performance Pads',
    'live.hotkeys_active': 'Hotkeys aktiv',
    'live.colors_title': 'Live Farben (1–3 Farben)',
    'live.color_auto': 'Auto',
    'live.color_1': '1 Farbe',
    'live.color_2': '2 Farben',
    'live.color_3': '3 Farben',
    'live.quick_palettes': 'Schnell-Paletten',
    'live.slot_1': 'Farbe 1 (Primär)',
    'live.slot_2': 'Farbe 2 (Sekundär)',
    'live.slot_3': 'Farbe 3 (Akzent)',
    'live.mode_auto': 'Auto (pro Song)',
    'live.mode_1': 'Live: 1 Farbe',
    'live.mode_n': 'Live: {n} Farben',

    // Setup tab
    'setup.audio_title': 'Audio-Quelle (steuert Lichtshow + Visuals)',
    'setup.system_audio': 'System- / DJ-Audio aufnehmen',
    'setup.start_input': 'Eingang starten',
    'setup.rig_title': 'Bühnen-Preset & Rig-Editor',
    'setup.save_rig': 'Rig speichern',
    'setup.delete': 'Löschen',
    'setup.edit_rig': 'Rig bearbeiten',
    'setup.edit_done': 'Edit beenden',
    'setup.haze': 'Nebel / Haze',
    'setup.sensitivity': 'Beat-Empfindlichkeit',
    'setup.reflect': 'Bodenreflexion',
    'setup.stage_elements': 'Bühnenelemente, DJ-Logo & Cam',
    'setup.ledwall': 'LED-Wand',
    'setup.truss': 'Traversen',
    'setup.booth': 'DJ-Pult',
    'setup.crowd': 'Publikum',
    'setup.autostrobe': 'Auto-Strobos',
    'setup.webcam': 'DJ-Webcam',
    'setup.clear_logo': 'Logo entfernen',
    'setup.export_show': 'Show exportieren (.taktlux.json)',
    'setup.import_show': 'Show importieren',

    // Wolfmix tab
    'wolfmix.os2l_title': '1. Wolfmix USB-B (WTOOLS / OS2L — MK1 & MK2)',
    'wolfmix.os2l_connect': 'OS2L verbinden',
    'wolfmix.os2l_disconnect': 'OS2L trennen',
    'wolfmix.midi_title': '2. Wolfmix MK2 Auto-Show via MIDI (USB-A)',
    'wolfmix.midi_on': 'MIDI an',
    'wolfmix.midi_off': 'MIDI aus',
    'wolfmix.midi_clock': 'MIDI Clock (BPM)',
    'wolfmix.midi_presets': 'Auto-Presets (Drop/Build)',
    'wolfmix.midi_dimmers': 'Gruppen-Dimmer (CC)',
    'wolfmix.midi_learn_title': 'Wolfmix MK2 MIDI-Learn (SHIFT + Preset/Encoder am Wolfmix)',
    'wolfmix.midi_cc_title': 'Gruppen-Dimmer CCs',

    // DMX tab
    'dmx.usb_title': 'Direktes USB-DMX Interface (FTDI / Enttec)',
    'dmx.scan_ports': 'Ports suchen',
    'dmx.connect': 'Verbinden',
    'dmx.disconnect': 'Trennen',
    'dmx.artnet_title': 'Art-Net UDP (DMX über Netzwerk / Node)',
    'dmx.artnet_on': 'Art-Net an',
    'dmx.artnet_off': 'Art-Net aus',
    'dmx.sacn_title': 'sACN / E1.31 UDP (Multicast oder Unicast)',
    'dmx.sacn_on': 'sACN an',
    'dmx.sacn_off': 'sACN aus',
    'dmx.sacn_host_ph': 'Leer = Multicast (239.255.0.x)',
    'dmx.rig_title': 'Unified Rig & DMX Patch (1:1 Bühne = DMX)',
    'dmx.builder_btn': 'Fixture-Builder / OFL',
    'dmx.load_template': 'Laden',
    'dmx.add_fx_btn': '+ Fixture auf Bühne & DMX',
    'dmx.new_fx_ph': 'Neues Fixture (z. B. Spot Links)',
    'dmx.visual_only': 'Nur Visual',

    // Inspector
    'insp.test_flash': 'Test-Flash (2s)',
    'insp.name': 'Name',
    'insp.profile': 'DMX-Profil',
    'insp.addr': 'Startadresse (1–512)',
    'insp.free_btn': 'Frei',
    'insp.color_role': 'Farbrolle',
    'insp.pan_range': 'Pan-Bereich % (Min / Max)',
    'insp.tilt_range': 'Tilt-Bereich % (Min / Max)',
    'insp.dim_limit': 'Dimmer-Limit (%)',
    'insp.dmx_active': 'DMX aktiv',
    'insp.inv_pan': 'Inv Pan',
    'insp.inv_tilt': 'Inv Tilt',

    // Fixture Builder Dialog
    'bld.title': 'Fixture-Builder & OFL / QLC+ Importer',
    'bld.close': 'Schließen',
    'bld.tab_custom': 'Eigener Kanal-Editor',
    'bld.tab_import': 'Import: OFL (.json) / QLC+ (.qxf)',
    'bld.manuf_ph': 'Hersteller (z. B. Eurolite, Cameo)',
    'bld.name_ph': 'Modellname (z. B. TMH-X4 15ch)',
    'bld.add_ch': '+ Kanal hinzufügen',
    'bld.export_json': 'Als JSON exportieren (für GitHub PR)',
    'bld.save_profile': 'Profil speichern',
    'bld.import_btn': 'Modus in Bibliothek importieren',
    'bld.saved_profiles': 'Eigene / importierte Profile',
    'guide.title': 'Setup & Hardware-Guide',
  },

  en: {
    // Topbar
    'top.lock': 'Lock',
    'top.backdrop': 'Projector Visual (LED Wall)',
    'top.virtual_stage': 'Virtual Stage',
    'top.beamer_url': 'Visual URL',
    'top.guide': 'Setup Guide',

    // Stage monitor & Live output
    'stage.edit_hint': 'Edit Mode: Drag = Move • Right-Click = Add/Delete • Wheel = Rotate',
    'meter.energy': 'Energy',
    'meter.bass': 'Bass',
    'meter.build': 'Build-Up',
    'live.output_title': 'Live Output & LED Wall',
    'live.master_intensity': 'Master Intensity',
    'live.strobe_amt': 'Strobe Intensity',
    'live.backdrop_label': 'Projector / LED Wall:',
    'live.move_label': 'MH Movement:',

    // Tabs
    'tab.live': 'Live',
    'tab.setup': 'Setup',
    'tab.wolfmix': 'Wolfmix',
    'tab.dmx': 'DMX',

    // Live tab
    'live.pads_title': 'Live Performance Pads',
    'live.hotkeys_active': 'Hotkeys active',
    'live.colors_title': 'Live Colors (1–3 Colors)',
    'live.color_auto': 'Auto',
    'live.color_1': '1 Color',
    'live.color_2': '2 Colors',
    'live.color_3': '3 Colors',
    'live.quick_palettes': 'Quick Palettes',
    'live.slot_1': 'Color 1 (Primary)',
    'live.slot_2': 'Color 2 (Secondary)',
    'live.slot_3': 'Color 3 (Accent)',
    'live.mode_auto': 'Auto (per song)',
    'live.mode_1': 'Live: 1 Color',
    'live.mode_n': 'Live: {n} Colors',

    // Setup tab
    'setup.audio_title': 'Audio Source (drives Lightshow + Visuals)',
    'setup.system_audio': 'Capture System / DJ Audio',
    'setup.start_input': 'Start Input',
    'setup.rig_title': 'Stage Preset & Rig Editor',
    'setup.save_rig': 'Save Rig',
    'setup.delete': 'Delete',
    'setup.edit_rig': 'Edit Rig',
    'setup.edit_done': 'Finish Edit',
    'setup.haze': 'Haze / Fog',
    'setup.sensitivity': 'Beat Sensitivity',
    'setup.reflect': 'Floor Reflection',
    'setup.stage_elements': 'Stage Elements, DJ Logo & Cam',
    'setup.ledwall': 'LED Wall',
    'setup.truss': 'Truss',
    'setup.booth': 'DJ Booth',
    'setup.crowd': 'Crowd',
    'setup.autostrobe': 'Auto Strobes',
    'setup.webcam': 'DJ Webcam',
    'setup.clear_logo': 'Remove Logo',
    'setup.export_show': 'Export Show (.taktlux.json)',
    'setup.import_show': 'Import Show',

    // Wolfmix tab
    'wolfmix.os2l_title': '1. Wolfmix USB-B (WTOOLS / OS2L — MK1 & MK2)',
    'wolfmix.os2l_connect': 'Connect OS2L',
    'wolfmix.os2l_disconnect': 'Disconnect OS2L',
    'wolfmix.midi_title': '2. Wolfmix MK2 Auto-Show via MIDI (USB-A)',
    'wolfmix.midi_on': 'Enable MIDI',
    'wolfmix.midi_off': 'Disable MIDI',
    'wolfmix.midi_clock': 'MIDI Clock (BPM)',
    'wolfmix.midi_presets': 'Auto Presets (Drop/Build)',
    'wolfmix.midi_dimmers': 'Group Dimmers (CC)',
    'wolfmix.midi_learn_title': 'Wolfmix MK2 MIDI Learn (SHIFT + Preset/Encoder on Wolfmix)',
    'wolfmix.midi_cc_title': 'Group Dimmer CCs',

    // DMX tab
    'dmx.usb_title': 'Direct USB-DMX Interface (FTDI / Enttec)',
    'dmx.scan_ports': 'Scan Ports',
    'dmx.connect': 'Connect',
    'dmx.disconnect': 'Disconnect',
    'dmx.artnet_title': 'Art-Net UDP (DMX over Network / Node)',
    'dmx.artnet_on': 'Enable Art-Net',
    'dmx.artnet_off': 'Disable Art-Net',
    'dmx.sacn_title': 'sACN / E1.31 UDP (Multicast or Unicast)',
    'dmx.sacn_on': 'Enable sACN',
    'dmx.sacn_off': 'Disable sACN',
    'dmx.sacn_host_ph': 'Empty = Multicast (239.255.0.x)',
    'dmx.rig_title': 'Unified Rig & DMX Patch (1:1 Stage = DMX)',
    'dmx.builder_btn': 'Fixture Builder / OFL',
    'dmx.load_template': 'Load',
    'dmx.add_fx_btn': '+ Add Fixture to Stage & DMX',
    'dmx.new_fx_ph': 'New Fixture (e.g. Spot Left)',
    'dmx.visual_only': 'Visual Only',

    // Inspector
    'insp.test_flash': 'Test Flash (2s)',
    'insp.name': 'Name',
    'insp.profile': 'DMX Profile',
    'insp.addr': 'Start Address (1–512)',
    'insp.free_btn': 'Auto',
    'insp.color_role': 'Color Role',
    'insp.pan_range': 'Pan Range % (Min / Max)',
    'insp.tilt_range': 'Tilt Range % (Min / Max)',
    'insp.dim_limit': 'Dimmer Limit (%)',
    'insp.dmx_active': 'DMX Active',
    'insp.inv_pan': 'Inv Pan',
    'insp.inv_tilt': 'Inv Tilt',

    // Fixture Builder Dialog
    'bld.title': 'Fixture Builder & OFL / QLC+ Importer',
    'bld.close': 'Close',
    'bld.tab_custom': 'Custom Channel Editor',
    'bld.tab_import': 'Import: OFL (.json) / QLC+ (.qxf)',
    'bld.manuf_ph': 'Manufacturer (e.g. Eurolite, Cameo)',
    'bld.name_ph': 'Model Name (e.g. TMH-X4 15ch)',
    'bld.add_ch': '+ Add Channel',
    'bld.export_json': 'Export JSON (for GitHub PR)',
    'bld.save_profile': 'Save Profile',
    'bld.import_btn': 'Import Mode into Library',
    'bld.saved_profiles': 'Custom / Imported Profiles',
    'guide.title': 'Setup & Hardware Guide',
  },
};

const STORAGE_KEY = 'taktlux_lang';
let currentLang = 'de';

if (typeof localStorage !== 'undefined') {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'en' || saved === 'de') currentLang = saved;
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  currentLang = lang === 'en' ? 'en' : 'de';
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(STORAGE_KEY, currentLang); } catch (_) {}
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentLang;
  }
  return currentLang;
}

export function t(key, vars = null) {
  const dict = TRANSLATIONS[currentLang] || TRANSLATIONS.de;
  let str = dict[key] ?? TRANSLATIONS.de[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replace(`{${k}}`, String(v));
    }
  }
  return str;
}

export function applyI18n(root = typeof document !== 'undefined' ? document : null) {
  if (!root) return;
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (key) el.setAttribute('title', t(key));
  });
}
