/**
 * TAKTLUX — Lightweight Zero-Dependency DE / EN Internationalization
 */

'use strict';

export const TRANSLATIONS = {
  de: {
    // Topbar & Navigation
    'nav.live': 'LIVE',
    'nav.editor': 'EDITOR',
    'top.show_start': '▶ Show starten',
    'top.show_stop': '■ Show stoppen',
    'top.lock': 'Lock',
    'top.backdrop': 'Beamer-Visual',
    'top.virtual_stage': 'Bühne',
    'top.beamer_url': 'URL',
    'top.guide': 'Guide',

    // Stage monitor & Live output
    'stage.edit_hint': 'Ziehen = Bewegen • Gelber Punkt = Drehen • Entf = Löschen • Explorer → Bühne ziehen',
    'meter.energy': 'Energie',
    'meter.bass': 'Bass',
    'meter.build': 'Build-Up',
    'live.output_title': 'Live Output & LED-Wand',
    'live.master_intensity': 'Master Intensität',
    'live.strobe_amt': 'Strobo-Stärke',
    'live.backdrop_label': 'Beamer / LED-Wand:',
    'live.move_label': 'MH Bewegung:',
    'live.move_speed': 'MH Tempo',
    'live.move_size': 'MH Radius / Umfang',
    'live.idle_mode_label': 'Bei Stille / Pause:',
    'live.idle_color_label': 'Pause-Farben:',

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
    'setup.open_editor': 'Im Editor öffnen →',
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
    'dmx.live_monitor_title': 'DMX Live-Monitor & Rig-Patch',
    'dmx.open_editor_btn': 'Rig & DMX im Editor →',
    'dmx.no_active_fixtures': 'Noch keine DMX-aktiven Lampen gepatcht — im EDITOR hinzufügen.',

    // Editor Workspace
    'ed.tab_library': 'Bibliothek',
    'ed.tab_inspector': 'Inspector',
    'ed.tab_patch': 'DMX-Patch',
    'ed.explorer_title': 'Fixture-Bibliothek',
    'ed.search_ph': 'Suchen (z. B. Moving Head, PAR, KLS, 8ch)...',
    'ed.cat_all': 'Alle',
    'ed.cat_head': 'Heads',
    'ed.cat_wash': 'Wash / PAR',
    'ed.cat_bars': 'Bars',
    'ed.cat_strobe': 'Strobe / FX',
    'ed.cat_custom': 'Eigene',
    'ed.drag_hint': 'Auf die Bühne ziehen oder „+ Hinzufügen“ klicken',
    'ed.stage_tip': 'Lampe anklicken zum Verschieben & Ausrichten — oder rechts in der Bibliothek neue Lampen hinzufügen.',
    'ed.new_fixture_btn': '+ Eigenes Fixture',
    'ed.import_ofl_btn': 'OFL / QLC+ Import',
    'ed.empty_rig': 'Leeres Rig',
    'ed.snap_grid': 'Raster',
    'ed.symmetry': 'Mitte',
    'ed.setup_light': 'Ruhig',
    'ed.duplicate': 'Duplizieren',
    'ed.mirror_lr': 'Spiegeln L↔R',
    'ed.align_y': 'Reihe',
    'ed.distribute_x': 'Verteilen',
    'ed.undo': 'Undo',
    'ed.delete_fx': 'Entfernen',
    'ed.dmx_map_title': 'DMX Universe Map (1–512)',
    'ed.dmx_patch_title': 'Rig & DMX-Patch',
    'ed.view_map': 'Adress-Map',
    'ed.view_list': 'Patch-Liste',
    'ed.auto_patch': 'Auto-Patch',
    'ed.insp_empty_title': 'Keine Lampe ausgewählt',
    'ed.insp_empty_desc': 'Klicke links auf eine Lampe auf der Bühne, um DMX-Adresse, Profil, Ausrichtung und Limits einzustellen.',
    'ed.go_library': '+ Lampe aus Bibliothek',
    'ed.back_to_live': 'Zurück zu LIVE',
    'ed.explorer_empty': 'Keine passenden Profile gefunden — lege unten ein eigenes Fixture an.',
    'ed.add_to_stage': '+ Hinzufügen',
    'ed.edit_clone_profile': 'Profil bearbeiten / klonen',
    'ed.stat_fixtures': 'Lampen auf Bühne',
    'ed.stat_dmx_on': 'DMX aktiv',
    'ed.stat_channels': 'Belegte Kanäle',
    'ed.stat_collisions': 'Kollisionen',
    'ed.toast_undone': 'Letzte Rig-Änderung rückgängig gemacht',
    'ed.toast_empty': 'Rig geleert — füge rechts in der Bibliothek neue Lampen hinzu',
    'ed.test_scenes_label': 'Testbild:',
    'ed.ts_off': 'Aus',
    'ed.ts_center': 'Mitte',
    'ed.ts_fan': 'Fächer',
    'ed.ts_cross': 'Kreuz',
    'ed.ts_high': 'Hoch',
    'ed.ts_crowd': 'Publikum',
    'ed.ts_colors': 'Farb-ID',
    'toast.show_started': 'Show gestartet — DMX-Ausgabe aktiv',
    'toast.show_stopped': 'Show gestoppt — Standby (kein Show-Signal)',
    'toast.test_scene_off': 'Testbild ausgeschaltet',

    // Inspector
    'insp.sec_identity': 'Fixture & Darstellung',
    'insp.edit_profile_btn': 'Bearbeiten',
    'insp.visual_type': 'Bühnen-Typ',
    'insp.group': 'Gruppe',
    'insp.sec_dmx': 'DMX-Mapping',
    'insp.universe': 'DMX Universe (0–15)',
    'insp.sec_stage': 'Position & Ausrichtung',
    'insp.pos_x': 'Position X (%)',
    'insp.pos_y': 'Position Y (%)',
    'insp.angle': 'Ausrichtung auf der Bühne (°)',
    'insp.sec_limits': 'Farbe, Dimmer & Pan/Tilt-Limits',
    'insp.adv_limits': 'Pan/Tilt-Ausrichtung & Symmetrie (Home / Limits)',
    'insp.mount_mode': 'Aufstellung / Montage (540° Pan / 270° Tilt)',
    'insp.pan_home': 'Pan-Mitte (Geradeaus / Home)',
    'insp.pan_span': 'Pan-Schwenkbereich (±%)',
    'insp.apply_all_heads': 'Auf alle Heads anwenden',
    'insp.preset_floor': 'Boden-Bereich',
    'insp.adv_channels': 'DMX-Kanalbelegung (Live-Werte)',
    'insp.limit_test': 'Limit-Test:',
    'insp.pose_mid': 'Mitte',
    'insp.pose_off': 'Aus',
    'insp.test_flash': 'Test-Flash',
    'insp.name': 'Name',
    'insp.profile': 'DMX-Profil',
    'insp.addr': 'Startadresse',
    'insp.free_btn': 'Nächste freie',
    'insp.color_role': 'Farbrolle',
    'insp.pan_range': 'Pan % (Min – Max)',
    'insp.tilt_range': 'Tilt % (Min – Max)',
    'insp.dim_limit': 'Dimmer-Limit (%)',
    'insp.dmx_active': 'DMX-Ausgabe aktiv',
    'insp.inv_pan': 'Pan invertieren',
    'insp.inv_tilt': 'Tilt invertieren',

    // Fixture Builder Dialog
    'bld.title': 'Fixture-Builder & OFL / QLC+ Importer',
    'bld.close': 'Schließen',
    'bld.tab_custom': 'Eigener Kanal-Editor',
    'bld.tab_import': 'Import: OFL (.json) / QLC+ (.qxf)',
    'bld.load_template': 'Vorlage / Profil laden',
    'bld.manuf_ph': 'Hersteller (z. B. Eurolite, Cameo)',
    'bld.name_ph': 'Modellname (z. B. TMH-X4 15ch)',
    'bld.add_ch': '+ Kanal',
    'bld.clear_ch': 'Leeren',
    'bld.export_json': 'Als JSON exportieren (für GitHub PR)',
    'bld.save_profile': 'Profil speichern',
    'bld.edit_in_builder': 'Im Kanal-Editor anpassen',
    'bld.import_btn': 'Modus direkt importieren',
    'bld.saved_profiles': 'Eigene / importierte Profile',
    'guide.title': 'Setup & Hardware-Guide',
  },

  en: {
    // Topbar & Navigation
    'nav.live': 'LIVE',
    'nav.editor': 'EDITOR',
    'top.show_start': '▶ Start Show',
    'top.show_stop': '■ Stop Show',
    'top.lock': 'Lock',
    'top.backdrop': 'Projector',
    'top.virtual_stage': 'Stage',
    'top.beamer_url': 'URL',
    'top.guide': 'Guide',

    // Stage monitor & Live output
    'stage.edit_hint': 'Drag = Move • Amber Knob = Aim • Del = Delete • Drag from Explorer onto Stage',
    'meter.energy': 'Energy',
    'meter.bass': 'Bass',
    'meter.build': 'Build-Up',
    'live.output_title': 'Live Output & LED Wall',
    'live.master_intensity': 'Master Intensity',
    'live.strobe_amt': 'Strobe Intensity',
    'live.backdrop_label': 'Projector / LED Wall:',
    'live.move_label': 'MH Movement:',
    'live.move_speed': 'MH Speed',
    'live.move_size': 'MH Radius / Size',
    'live.idle_mode_label': 'On Silence / Pause:',
    'live.idle_color_label': 'Pause Colors:',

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
    'setup.open_editor': 'Open in Editor →',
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
    'dmx.live_monitor_title': 'DMX Live Monitor & Rig Patch',
    'dmx.open_editor_btn': 'Rig & DMX in Editor →',
    'dmx.no_active_fixtures': 'No DMX-enabled fixtures patched yet — add them in EDITOR.',

    // Editor Workspace
    'ed.tab_library': 'Library',
    'ed.tab_inspector': 'Inspector',
    'ed.tab_patch': 'DMX Patch',
    'ed.explorer_title': 'Fixture Library',
    'ed.search_ph': 'Search (e.g. Moving Head, PAR, KLS, 8ch)...',
    'ed.cat_all': 'All',
    'ed.cat_head': 'Heads',
    'ed.cat_wash': 'Wash / PAR',
    'ed.cat_bars': 'Bars',
    'ed.cat_strobe': 'Strobe / FX',
    'ed.cat_custom': 'Custom',
    'ed.drag_hint': 'Drag onto stage or click “+ Add”',
    'ed.stage_tip': 'Click any fixture on the stage to move & aim — or add fixtures from the Library on the right.',
    'ed.new_fixture_btn': '+ Custom Fixture',
    'ed.import_ofl_btn': 'OFL / QLC+ Import',
    'ed.empty_rig': 'Empty Rig',
    'ed.snap_grid': 'Grid',
    'ed.symmetry': 'Center',
    'ed.setup_light': 'Calm',
    'ed.duplicate': 'Duplicate',
    'ed.mirror_lr': 'Mirror L↔R',
    'ed.align_y': 'Row',
    'ed.distribute_x': 'Distribute',
    'ed.undo': 'Undo',
    'ed.delete_fx': 'Remove',
    'ed.dmx_map_title': 'DMX Universe Map (1–512)',
    'ed.dmx_patch_title': 'Rig & DMX Patch',
    'ed.view_map': 'Address Map',
    'ed.view_list': 'Patch List',
    'ed.auto_patch': 'Auto-Patch',
    'ed.insp_empty_title': 'No Fixture Selected',
    'ed.insp_empty_desc': 'Click a fixture on the stage to configure DMX address, profile, aim, and pan/tilt limits.',
    'ed.go_library': '+ Add from Library',
    'ed.back_to_live': 'Back to LIVE',
    'ed.explorer_empty': 'No matching profiles found — create a custom fixture below.',
    'ed.add_to_stage': '+ Add',
    'ed.edit_clone_profile': 'Edit / clone profile',
    'ed.stat_fixtures': 'Stage Fixtures',
    'ed.stat_dmx_on': 'DMX Active',
    'ed.stat_channels': 'Used Channels',
    'ed.stat_collisions': 'Collisions',
    'ed.toast_undone': 'Undid last rig change',
    'ed.toast_empty': 'Rig cleared — add fixtures from the Library on the right',
    'ed.test_scenes_label': 'Test Scene:',
    'ed.ts_off': 'Off',
    'ed.ts_center': 'Center',
    'ed.ts_fan': 'Fan Out',
    'ed.ts_cross': 'Cross',
    'ed.ts_high': 'High',
    'ed.ts_crowd': 'Crowd',
    'ed.ts_colors': 'Color ID',
    'toast.show_started': 'Show started — live DMX output active',
    'toast.show_stopped': 'Show stopped — Standby (no show signal)',
    'toast.test_scene_off': 'Test scene turned off',

    // Inspector
    'insp.sec_identity': 'Fixture & Stage Visual',
    'insp.edit_profile_btn': 'Edit',
    'insp.visual_type': 'Stage Visual',
    'insp.group': 'Group',
    'insp.sec_dmx': 'DMX Mapping',
    'insp.universe': 'DMX Universe (0–15)',
    'insp.sec_stage': 'Position & Aim',
    'insp.pos_x': 'Position X (%)',
    'insp.pos_y': 'Position Y (%)',
    'insp.angle': 'Stage Orientation (°)',
    'insp.sec_limits': 'Color, Dimmer & Pan/Tilt Limits',
    'insp.adv_limits': 'Pan/Tilt Alignment & Symmetry (Home / Limits)',
    'insp.mount_mode': 'Mounting / Orientation (540° Pan / 270° Tilt)',
    'insp.pan_home': 'Pan Center (Straight / Home)',
    'insp.pan_span': 'Pan Sweep Range (±%)',
    'insp.apply_all_heads': 'Apply to All Heads',
    'insp.preset_floor': 'Floor Range',
    'insp.adv_channels': 'DMX Channel Map (Live Values)',
    'insp.limit_test': 'Limit Test:',
    'insp.pose_mid': 'Mid',
    'insp.pose_off': 'Off',
    'insp.test_flash': 'Test Flash',
    'insp.name': 'Name',
    'insp.profile': 'DMX Profile',
    'insp.addr': 'Start Address',
    'insp.free_btn': 'Next Free',
    'insp.color_role': 'Color Role',
    'insp.pan_range': 'Pan % (Min – Max)',
    'insp.tilt_range': 'Tilt % (Min – Max)',
    'insp.dim_limit': 'Dimmer Limit (%)',
    'insp.dmx_active': 'DMX Output Active',
    'insp.inv_pan': 'Invert Pan',
    'insp.inv_tilt': 'Invert Tilt',

    // Fixture Builder Dialog
    'bld.title': 'Fixture Builder & OFL / QLC+ Importer',
    'bld.close': 'Close',
    'bld.tab_custom': 'Custom Channel Editor',
    'bld.tab_import': 'Import: OFL (.json) / QLC+ (.qxf)',
    'bld.load_template': 'Load Template / Profile',
    'bld.manuf_ph': 'Manufacturer (e.g. Eurolite, Cameo)',
    'bld.name_ph': 'Model Name (e.g. TMH-X4 15ch)',
    'bld.add_ch': '+ Channel',
    'bld.clear_ch': 'Clear',
    'bld.export_json': 'Export JSON (for GitHub PR)',
    'bld.save_profile': 'Save Profile',
    'bld.edit_in_builder': 'Customize in Editor',
    'bld.import_btn': 'Import Directly',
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
