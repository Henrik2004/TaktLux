/**
 * TAKTLUX — Live DJ Dashboard Controller
 * Unified Stage=DMX Rig, Custom Fixture Builder, OFL/QXF Importer,
 * 1-3 Live Color Mixer, Web-Worker Background Ticker, Wolfmix MIDI/OS2L & USB-DMX/Art-Net.
 */

'use strict';

import { ShowEngine, FX_TYPES, PALETTES, MOVE_PATTERNS, buildPresetRig } from './show-engine.js';
import { StageRenderer, BACKDROP_PATTERNS } from './visual-renderer.js';
import { WolfmixMidiController, DmxUniverseEngine } from './hardware-bridges.js';
import { getLang, setLang, t, applyI18n } from './i18n.js';
import {
  CHANNEL_ROLES,
  profileChannelCount,
  slugifyId,
  normalizeFixtureInstance,
  detectDmxCollisions,
  findNextFreeAddress,
  parseOflFixture,
  parseQxfFixture,
  migrateLegacyConfig,
} from './fixture-library.js';

const engine = new ShowEngine();
const canvas = document.getElementById('previewCanvas');
const renderer = new StageRenderer(canvas);
const dmxEngine = new DmxUniverseEngine();
let midiCtrl = null;
let appConfig = null;
let profileMap = {};
let customProfiles = {};
let ws = null;
let lastWsFrameSent = 0;
let lastDmxSent = 0;
let latestFrame = null;
let selectedFixtureId = null;

// ---------------------------------------------------------------------------
// Toast Helper
// ---------------------------------------------------------------------------
const toastEl = document.getElementById('toast');
let toastTimer;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
}

// ---------------------------------------------------------------------------
// DE / EN Language Switcher
// ---------------------------------------------------------------------------
const langToggleBtn = document.getElementById('langToggleBtn');
function syncLanguageUI() {
  const lang = getLang();
  document.documentElement.lang = lang;
  langToggleBtn.textContent = lang === 'de' ? 'DE | EN' : 'EN | DE';
  applyI18n();
  if (appConfig) {
    renderColorMixer();
    renderUnifiedDmxList();
    if (latestHwStatus) updateHwStatusUI(latestHwStatus);
  }
}
langToggleBtn.addEventListener('click', () => {
  setLang(getLang() === 'de' ? 'en' : 'de');
  syncLanguageUI();
  showToast(getLang() === 'en' ? 'Language switched to English' : 'Sprache auf Deutsch umgestellt');
});
syncLanguageUI();

// ---------------------------------------------------------------------------
// Native Dialog Setup & Light-Dismiss Fallback (modern-web-guidance: dialog)
// ---------------------------------------------------------------------------
const guideDialog = document.getElementById('setupGuideDialog');
const builderDialog = document.getElementById('fixtureBuilderDialog');

document.getElementById('openGuideBtn').addEventListener('click', () => guideDialog.showModal());
document.getElementById('openBuilderBtn').addEventListener('click', () => {
  renderBuilderChannels();
  renderCustomProfilesList();
  builderDialog.showModal();
});

for (const dlg of [guideDialog, builderDialog]) {
  dlg.addEventListener('close', () => { dlg.returnValue = ''; });
}

if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, d) => {
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dlg of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dlg.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dlg); });
    dlg.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e, dlg)) dlg.close(); });
  }
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
const tabBtns = document.querySelectorAll('.tab-btn');
const tabPanes = document.querySelectorAll('.tab-pane');
tabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    tabBtns.forEach(b => b.setAttribute('aria-selected', b === btn ? 'true' : 'false'));
    tabPanes.forEach(p => p.classList.toggle('active', p.id === `tab-${target}`));
  });
});

// ---------------------------------------------------------------------------
// Static UI Element Population (Spectrum, DMX Mini Bars, Dropdowns)
// ---------------------------------------------------------------------------
const spectrumContainer = document.getElementById('spectrumBars');
const specBars = [];
for (let i = 0; i < 16; i++) {
  const d = document.createElement('div');
  d.className = 'spec-bar';
  spectrumContainer.appendChild(d);
  specBars.push(d);
}

const dmxMiniContainer = document.getElementById('dmxMiniBars');
const dmxMiniBars = [];
for (let i = 0; i < 32; i++) {
  const d = document.createElement('div');
  d.className = 'dmx-ch-bar';
  dmxMiniContainer.appendChild(d);
  dmxMiniBars.push(d);
}

const addFxTypeSelect = document.getElementById('addFxTypeSelect');
const bldVisualType = document.getElementById('bldVisualType');
FX_TYPES.forEach(ft => {
  const o1 = document.createElement('option');
  o1.value = ft.code;
  o1.textContent = `Neu: ${ft.label}`;
  addFxTypeSelect.appendChild(o1);

  const o2 = document.createElement('option');
  o2.value = ft.code;
  o2.textContent = `Visual: ${ft.label}`;
  bldVisualType.appendChild(o2);
});

const backdropPatternSelect = document.getElementById('backdropPatternSelect');
backdropPatternSelect.innerHTML = '<option value="-1">Automatisch (wechselt mit Look)</option>' +
  BACKDROP_PATTERNS.map((name, i) => `<option value="${i}">${i + 1}. ${name}</option>`).join('');
backdropPatternSelect.addEventListener('change', () => {
  engine.settings.backdropPattern = Number(backdropPatternSelect.value);
  persistShowConfig();
});

const movePatternSelect = document.getElementById('movePatternSelect');
movePatternSelect.innerHTML = '<option value="-1">Automatisch (wechselt mit Look)</option>' +
  MOVE_PATTERNS.map((name, i) => `<option value="${i}">${i + 1}. ${name}</option>`).join('');
movePatternSelect.addEventListener('change', () => {
  engine.settings.movePattern = Number(movePatternSelect.value);
  persistShowConfig();
});

function populateProfileSelects() {
  const selects = [document.getElementById('newFxType'), document.getElementById('inspProfile')];
  const entries = Object.values(profileMap).sort((a, b) => {
    if (Boolean(a.builtin) !== Boolean(b.builtin)) return a.builtin ? 1 : -1; // custom/imported first
    return `${a.manufacturer} ${a.name}`.localeCompare(`${b.manufacturer} ${b.name}`);
  });
  for (const sel of selects) {
    const prev = sel.value;
    sel.innerHTML = '';
    const customGrp = document.createElement('optgroup');
    customGrp.label = 'Eigene / Importierte Profile';
    const stdGrp = document.createElement('optgroup');
    stdGrp.label = 'Standard-Bibliothek';
    for (const p of entries) {
      const opt = document.createElement('option');
      opt.value = p.id;
      const chN = profileChannelCount(p);
      opt.textContent = `${p.manufacturer ? p.manufacturer + ' — ' : ''}${p.name} (${chN}ch)`;
      if (p.builtin) stdGrp.appendChild(opt);
      else customGrp.appendChild(opt);
    }
    if (customGrp.children.length) sel.appendChild(customGrp);
    if (stdGrp.children.length) sel.appendChild(stdGrp);
    if (prev && profileMap[prev]) sel.value = prev;
  }
}

// ---------------------------------------------------------------------------
// Live 1-3 Color Mixer & Quick Palettes
// ---------------------------------------------------------------------------
const QUICK_COLORS = [
  { name: 'Rot',     hex: '#ff1212' },
  { name: 'Orange',  hex: '#ff5e00' },
  { name: 'Gold',    hex: '#ffaa00' },
  { name: 'Gelb',    hex: '#ffe600' },
  { name: 'Lime',    hex: '#7bff00' },
  { name: 'Grün',    hex: '#00e655' },
  { name: 'Mint',    hex: '#00ffd0' },
  { name: 'Cyan',    hex: '#00b8ff' },
  { name: 'Blau',    hex: '#1c45ff' },
  { name: 'Violett', hex: '#8400ff' },
  { name: 'Magenta', hex: '#ff0099' },
  { name: 'Weiß',    hex: '#ffffff' },
];

function rgb01ToHex(c) {
  const h = (v) => Math.max(0, Math.min(255, Math.round((v || 0) * 255))).toString(16).padStart(2, '0');
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

function renderColorMixer() {
  if (!Array.isArray(engine.settings.customColors) || engine.settings.customColors.length < 3) {
    engine.settings.customColors = ['#ff0066', '#00c8ff', '#ffaa00'];
  }
  const cnt = Math.max(1, Math.min(3, Number(engine.settings.customColorCount) || 2));
  const isCustom = engine.settings.palette === -2;
  const isAuto = engine.settings.palette === -1;

  document.getElementById('btnColorAuto').classList.toggle('btn-active', isAuto);
  document.getElementById('btnColor1').classList.toggle('btn-active', isCustom && cnt === 1);
  document.getElementById('btnColor2').classList.toggle('btn-active', isCustom && cnt === 2);
  document.getElementById('btnColor3').classList.toggle('btn-active', isCustom && cnt === 3);

  const modeLbl = document.getElementById('colorModeLabel');
  if (isAuto) modeLbl.textContent = t('live.mode_auto');
  else if (isCustom) modeLbl.textContent = cnt === 1 ? t('live.mode_1') : t('live.mode_n', { n: cnt });
  else modeLbl.textContent = `Preset: ${PALETTES[engine.settings.palette]?.name || ''}`;

  const container = document.getElementById('colorSlots');
  container.innerHTML = '';
  const slotLabels = [t('live.slot_1'), t('live.slot_2'), t('live.slot_3')];

  for (let s = 0; s < 3; s++) {
    const active = !isAuto && (!isCustom || s < cnt);
    const slot = document.createElement('div');
    slot.className = 'color-slot' + (isCustom && s >= cnt ? ' disabled' : '');

    const head = document.createElement('div');
    head.className = 'color-slot-head';
    const lbl = document.createElement('span');
    lbl.textContent = slotLabels[s];
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.value = engine.settings.customColors[s];
    picker.setAttribute('aria-label', slotLabels[s]);
    picker.addEventListener('input', () => {
      engine.settings.customColors[s] = picker.value;
      engine.settings.palette = -2;
      if ((engine.settings.customColorCount || 1) < s + 1) engine.settings.customColorCount = s + 1;
      renderColorMixer();
      renderPalettes();
      persistShowConfig();
    });
    head.append(lbl, picker);

    const chips = document.createElement('div');
    chips.className = 'color-chips';
    const curHex = engine.settings.customColors[s].toLowerCase();
    for (const qc of QUICK_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-chip' + (active && curHex === qc.hex ? ' selected' : '');
      btn.style.background = qc.hex;
      btn.title = `${slotLabels[s]}: ${qc.name}`;
      btn.setAttribute('aria-label', `${slotLabels[s]} ${qc.name}`);
      btn.addEventListener('click', () => {
        engine.settings.customColors[s] = qc.hex;
        engine.settings.palette = -2;
        if ((engine.settings.customColorCount || 1) < s + 1) engine.settings.customColorCount = s + 1;
        renderColorMixer();
        renderPalettes();
        persistShowConfig();
      });
      chips.appendChild(btn);
    }

    slot.append(head, chips);
    container.appendChild(slot);
  }
}

document.getElementById('btnColorAuto').addEventListener('click', () => {
  engine.settings.palette = -1;
  renderColorMixer();
  renderPalettes();
  persistShowConfig();
});
[1, 2, 3].forEach((n) => {
  document.getElementById(`btnColor${n}`).addEventListener('click', () => {
    engine.settings.palette = -2;
    engine.settings.customColorCount = n;
    renderColorMixer();
    renderPalettes();
    persistShowConfig();
  });
});

function renderPalettes() {
  const grid = document.getElementById('paletteGrid');
  grid.innerHTML = '';
  const makeBtn = (idx, name, cols) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pal-btn' + (engine.settings.palette === idx ? ' btn-active' : '');
    const label = document.createElement('span');
    label.textContent = name;
    btn.appendChild(label);
    if (cols) {
      const sw = document.createElement('span');
      sw.className = 'swatches';
      cols.slice(0, 3).forEach(c => {
        const dot = document.createElement('span');
        dot.className = 'swatch';
        dot.style.background = `rgb(${Math.round(c[0]*255)},${Math.round(c[1]*255)},${Math.round(c[2]*255)})`;
        sw.appendChild(dot);
      });
      btn.appendChild(sw);
    }
    btn.addEventListener('click', () => {
      engine.settings.palette = idx;
      if (idx >= 0 && PALETTES[idx]) {
        engine.settings.customColors = PALETTES[idx].cols.slice(0, 3).map(rgb01ToHex);
      }
      renderColorMixer();
      renderPalettes();
      persistShowConfig();
    });
    grid.appendChild(btn);
  };
  makeBtn(-1, 'Auto (pro Song)', engine.getPalette());
  PALETTES.forEach((p, idx) => makeBtn(idx, p.name, p.cols));
}

// ---------------------------------------------------------------------------
// WebSocket Connection to Backend Server
// ---------------------------------------------------------------------------
let latestHwStatus = null;

function wsSend(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function sendRigUpdate() {
  wsSend({
    type: 'rig',
    fixtures: engine.fixtures,
    logoUrl: appConfig?.logoUrl || '',
  });
}

function connectWs() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);
  ws.addEventListener('open', () => {
    wsSend({ type: 'hello', role: 'dashboard' });
    sendRigUpdate();
  });
  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'hw_status') {
        latestHwStatus = msg.status;
        updateHwStatusUI(msg.status);
      }
    } catch (_) {}
  });
  ws.addEventListener('close', () => setTimeout(connectWs, 1500));
}

function updateHwStatusUI(st) {
  if (!st) return;
  const os2lDot = document.getElementById('os2lDot');
  const os2lTxt = document.getElementById('os2lStatus');
  const os2lBtn = document.getElementById('os2lToggleBtn');
  os2lDot.className = 'status-dot' + (st.os2l.connected ? ' ok' : st.os2l.enabled ? ' warn' : '');
  os2lTxt.textContent = `${st.os2l.statusText}${st.os2l.beatsSent ? ` • Beats TX: ${st.os2l.beatsSent}` : ''}`;
  os2lBtn.textContent = st.os2l.enabled ? t('wolfmix.os2l_disconnect') : t('wolfmix.os2l_connect');
  os2lBtn.classList.toggle('btn-active', st.os2l.enabled);

  document.getElementById('artnetCount').textContent = `Frames: ${st.artnet.framesSent}`;
  const artBtn = document.getElementById('artnetToggleBtn');
  artBtn.textContent = st.artnet.enabled ? t('dmx.artnet_off') : t('dmx.artnet_on');
  artBtn.classList.toggle('btn-active', st.artnet.enabled);

  if (st.sacn) {
    document.getElementById('sacnCount').textContent = `Frames: ${st.sacn.framesSent}`;
    const sacnBtn = document.getElementById('sacnToggleBtn');
    sacnBtn.textContent = st.sacn.enabled ? t('dmx.sacn_off') : t('dmx.sacn_on');
    sacnBtn.classList.toggle('btn-active', st.sacn.enabled);
  }

  const uDot = document.getElementById('usbDmxDot');
  const uTxt = document.getElementById('usbDmxStatus');
  const uBtn = document.getElementById('usbDmxToggleBtn');
  uDot.className = 'status-dot' + (st.usbdmx.connected ? ' ok' : st.usbdmx.enabled ? ' warn' : '');
  uTxt.textContent = st.usbdmx.message || 'Bereit';
  uBtn.textContent = st.usbdmx.connected ? t('dmx.disconnect') : t('dmx.connect');
  uBtn.classList.toggle('btn-active', st.usbdmx.connected);

  const comSel = document.getElementById('comPortSelect');
  const prevVal = comSel.value || appConfig?.usbdmx?.port || '';
  const ports = st.usbdmx.ports || [];
  if (comSel.dataset.sig !== ports.join(',')) {
    comSel.dataset.sig = ports.join(',');
    comSel.innerHTML = ports.length
      ? ports.map(p => `<option value="${p}">${p}</option>`).join('')
      : '<option value="">Kein COM</option>';
    if (prevVal && ports.includes(prevVal)) comSel.value = prevVal;
  }
}

// ---------------------------------------------------------------------------
// Unified Rig Persistence & Presets
// ---------------------------------------------------------------------------
const BUILTIN_PRESETS = [
  ['mobile_dj',   'Mobile DJ-Rig (4× Wash MH + KLS + Blinder)'],
  ['festival',    'Festival-Mainstage (Voll-Rig)'],
  ['club',        'Club-Setup'],
  ['warehouse',   'Warehouse Techno (LED-Bars & Strobos)'],
  ['laser',       'Beam & Lasershow'],
  ['underground', 'Underground (Sunstrips & Spiegelkugel)'],
  ['minimal',     'Kompakt-Setup (Minimal)'],
];

function rebuildRigPresetOptions() {
  const sel = document.getElementById('rigPresetSelect');
  sel.innerHTML = '';
  const savedNames = Object.keys(appConfig?.savedRigs || {});
  if (savedNames.length) {
    const grp = document.createElement('optgroup');
    grp.label = 'Gespeicherte Rigs';
    savedNames.forEach(n => {
      const opt = document.createElement('option');
      opt.value = `saved:${n}`;
      opt.textContent = n;
      grp.appendChild(opt);
    });
    sel.appendChild(grp);
  }
  const stdGrp = document.createElement('optgroup');
  stdGrp.label = 'Standard-Presets';
  BUILTIN_PRESETS.forEach(([val, label]) => {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    stdGrp.appendChild(opt);
  });
  sel.appendChild(stdGrp);
}

function updateDeleteRigBtn() {
  const val = document.getElementById('rigPresetSelect').value;
  document.getElementById('deleteRigBtn').hidden = !val.startsWith('saved:');
}

function cleanRigSnapshot() {
  return engine.fixtures.map((f, idx) => {
    const n = normalizeFixtureInstance(f, idx, profileMap);
    n.x = Number(n.x.toFixed(4));
    n.y = Number(n.y.toFixed(4));
    n.a = Math.round(n.a);
    return n;
  });
}

let rigSaveTimer;
function persistRig(immediate = false) {
  const doSave = () => {
    const clean = cleanRigSnapshot();
    appConfig.rigFixtures = clean;
    const curVal = document.getElementById('rigPresetSelect').value;
    if (curVal.startsWith('saved:')) {
      const name = curVal.slice(6);
      appConfig.savedRigs[name] = clean;
      wsSend({ type: 'save_config', rigFixtures: clean, savedRigs: appConfig.savedRigs });
    } else {
      wsSend({ type: 'save_config', rigFixtures: clean });
    }
  };
  clearTimeout(rigSaveTimer);
  if (immediate) doSave();
  else rigSaveTimer = setTimeout(doSave, 250);
}

function persistShowConfig() {
  wsSend({ type: 'save_config', show: engine.settings });
}

function persistMidiConfig() {
  wsSend({ type: 'save_config', midi: appConfig.midi });
}

function syncSlider(id, outId, val) {
  document.getElementById(id).value = val;
  document.getElementById(outId).textContent = `${val}%`;
}

// ---------------------------------------------------------------------------
// Load Config & Fixture Profiles
// ---------------------------------------------------------------------------
async function fetchProfiles() {
  const res = await fetch('/api/fixtures');
  const data = await res.json();
  profileMap = data.all || {};
  customProfiles = data.custom || {};
  populateProfileSelects();
}

async function loadConfig() {
  await fetchProfiles();
  const res = await fetch('/api/config');
  appConfig = await res.json();
  if (!appConfig.savedRigs || typeof appConfig.savedRigs !== 'object') appConfig.savedRigs = {};

  Object.assign(engine.settings, appConfig.show || {});
  const presetVal = engine.settings.preset === 'mein_rig' ? 'mobile_dj' : (engine.settings.preset || 'mobile_dj');
  engine.settings.preset = presetVal;
  rebuildRigPresetOptions();

  // Lossless migration from legacy customFixtures + dmxPatch -> unified rigFixtures[]
  const migrated = migrateLegacyConfig(appConfig, profileMap);
  if (migrated.length > 0) {
    engine.fixtures = migrated;
    engine.act.fill(1);
    appConfig.rigFixtures = migrated;
  } else if (presetVal.startsWith('saved:') && appConfig.savedRigs[presetVal.slice(6)]) {
    engine.fixtures = appConfig.savedRigs[presetVal.slice(6)].map((f, i) => normalizeFixtureInstance(f, i, profileMap));
    engine.act.fill(1);
  } else {
    engine.loadRigPreset(presetVal);
  }
  if (appConfig.logoUrl) renderer.setLogo(appConfig.logoUrl);

  document.getElementById('rigPresetSelect').value = presetVal;
  updateDeleteRigBtn();
  backdropPatternSelect.value = String(engine.settings.backdropPattern ?? -1);
  movePatternSelect.value = String(engine.settings.movePattern ?? -1);
  syncSlider('slIntensity', 'outIntensity', Math.round((engine.settings.intensity ?? 1) * 100));
  syncSlider('slHaze', 'outHaze', Math.round((engine.settings.haze ?? 0.65) * 100));
  syncSlider('slStrobeAmt', 'outStrobeAmt', Math.round((engine.settings.strobeAmt ?? 0.55) * 100));
  syncSlider('slSens', 'outSens', Math.round((engine.settings.sensitivity ?? 0.55) * 100));
  syncSlider('slReflect', 'outReflect', Math.round((engine.settings.reflect ?? 0.6) * 100));

  document.getElementById('chkLedwall').checked = engine.settings.ledwall !== false;
  document.getElementById('chkTruss').checked = engine.settings.truss !== false;
  document.getElementById('chkBooth').checked = engine.settings.booth !== false;
  document.getElementById('chkCrowd').checked = engine.settings.crowd !== false;
  document.getElementById('chkStrobe').checked = engine.settings.strobeEn !== false;

  document.getElementById('os2lHost').value = appConfig.os2l.host || '127.0.0.1';
  document.getElementById('os2lPort').value = appConfig.os2l.port || 5000;
  document.getElementById('artnetHost').value = appConfig.artnet.host || '255.255.255.255';
  document.getElementById('artnetUniv').value = appConfig.artnet.universe ?? 0;
  if (!appConfig.sacn) appConfig.sacn = { enabled: false, host: '', port: 5568, universe: 1, priority: 100 };
  document.getElementById('sacnHost').value = appConfig.sacn.host || '';
  document.getElementById('sacnUniv').value = appConfig.sacn.universe ?? 1;
  document.getElementById('dmxProtoSelect').value = appConfig.usbdmx.protocol || 'open_dmx';

  midiCtrl = new WolfmixMidiController(appConfig.midi);
  midiCtrl.onPortsChanged = renderMidiPorts;
  const midiOk = await midiCtrl.init();
  if (!midiOk) {
    document.getElementById('midiStatus').textContent = 'Web MIDI nicht verfügbar (Chrome/Edge nutzen)';
  }
  document.getElementById('midiChannel').value = appConfig.midi.channel || 1;
  document.getElementById('chkMidiClock').checked = appConfig.midi.sendClock !== false;
  document.getElementById('chkMidiPresets').checked = appConfig.midi.sendPresets !== false;
  document.getElementById('chkMidiDimmers').checked = appConfig.midi.sendDimmers !== false;
  updateMidiStatusUI();
  renderMidiTables();

  renderColorMixer();
  renderPalettes();
  renderUnifiedDmxList();
  connectWs();
}

// ---------------------------------------------------------------------------
// Unified Rig & DMX Patch List + Fixture Inspector + Collision Banner
// ---------------------------------------------------------------------------
function getSelectedFixture() {
  if (!selectedFixtureId) return null;
  return engine.fixtures.find(f => f.id === selectedFixtureId) || null;
}

function selectFixtureById(id) {
  selectedFixtureId = id;
  const idx = engine.fixtures.findIndex(f => f.id === id);
  renderer.selectedIdx = idx;
  renderFixtureInspector();
  renderUnifiedDmxList();
}

function renderFixtureInspector() {
  const box = document.getElementById('fixtureInspector');
  const fx = getSelectedFixture();
  if (!fx) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  document.getElementById('inspHeaderTitle').textContent = `Inspector: ${fx.name}`;
  document.getElementById('inspName').value = fx.name;
  document.getElementById('inspProfile').value = profileMap[fx.profileId] ? fx.profileId : Object.keys(profileMap)[0];
  document.getElementById('inspAddr').value = fx.addr || 1;
  document.getElementById('inspColorRole').value = fx.colorRole || 'auto';
  document.getElementById('inspPanMin').value = fx.panRange?.[0] ?? 0;
  document.getElementById('inspPanMax').value = fx.panRange?.[1] ?? 100;
  document.getElementById('inspTiltMin').value = fx.tiltRange?.[0] ?? 0;
  document.getElementById('inspTiltMax').value = fx.tiltRange?.[1] ?? 100;
  document.getElementById('inspDimLimit').value = fx.dimLimit ?? 100;
  document.getElementById('inspDmxEn').checked = Boolean(fx.dmxEnabled);
  document.getElementById('inspInvPan').checked = Boolean(fx.invertPan);
  document.getElementById('inspInvTilt').checked = Boolean(fx.invertTilt);
}

function updateSelectedFromInspector() {
  const fx = getSelectedFixture();
  if (!fx) return;
  fx.name = document.getElementById('inspName').value.trim() || fx.name;
  fx.profileId = document.getElementById('inspProfile').value;
  fx.addr = Math.max(1, Math.min(512, Number(document.getElementById('inspAddr').value) || 1));
  fx.colorRole = document.getElementById('inspColorRole').value;
  const pMin = Math.max(0, Math.min(100, Number(document.getElementById('inspPanMin').value) || 0));
  const pMax = Math.max(pMin, Math.min(100, Number(document.getElementById('inspPanMax').value) ?? 100));
  const tMin = Math.max(0, Math.min(100, Number(document.getElementById('inspTiltMin').value) || 0));
  const tMax = Math.max(tMin, Math.min(100, Number(document.getElementById('inspTiltMax').value) ?? 100));
  fx.panRange = [pMin, pMax];
  fx.tiltRange = [tMin, tMax];
  fx.dimLimit = Math.max(10, Math.min(100, Number(document.getElementById('inspDimLimit').value) || 100));
  fx.dmxEnabled = document.getElementById('inspDmxEn').checked;
  fx.invertPan = document.getElementById('inspInvPan').checked;
  fx.invertTilt = document.getElementById('inspInvTilt').checked;
  document.getElementById('inspHeaderTitle').textContent = `Inspector: ${fx.name}`;
  persistRig(false);
  sendRigUpdate();
  renderUnifiedDmxList();
}

for (const id of ['inspName', 'inspProfile', 'inspAddr', 'inspColorRole', 'inspPanMin', 'inspPanMax', 'inspTiltMin', 'inspTiltMax', 'inspDimLimit', 'inspDmxEn', 'inspInvPan', 'inspInvTilt']) {
  const el = document.getElementById(id);
  el.addEventListener(el.type === 'text' || el.type === 'number' ? 'input' : 'change', updateSelectedFromInspector);
}

document.getElementById('inspAutoAddrBtn').addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  const chCount = profileChannelCount(profileMap[fx.profileId]);
  const others = engine.fixtures.filter(o => o.id !== fx.id);
  const next = findNextFreeAddress(others, profileMap, chCount, fx.universe || 0);
  fx.addr = next;
  fx.dmxEnabled = true;
  document.getElementById('inspAddr').value = next;
  document.getElementById('inspDmxEn').checked = true;
  persistRig(true);
  renderUnifiedDmxList();
  showToast(`Freie Adresse gefunden: DMX ${next}`);
});

document.getElementById('inspLocateBtn').addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  dmxEngine.locateFixture(fx.id, 2000);
  showToast(`Test-Flash 2s auf ${fx.name} (DMX ${fx.addr})`);
});

document.getElementById('inspCloseBtn').addEventListener('click', () => selectFixtureById(null));

function renderUnifiedDmxList() {
  const banner = document.getElementById('dmxCollisionBanner');
  const collisions = detectDmxCollisions(engine.fixtures, profileMap);
  if (collisions.length) {
    banner.hidden = false;
    banner.textContent = `DMX-Adresskollision: ` + collisions
      .slice(0, 3)
      .map(c => `${c.a.name} & ${c.b.name} (Ch ${c.from}–${c.to})`)
      .join(' • ');
  } else {
    banner.hidden = true;
  }

  const box = document.getElementById('dmxPatchList');
  box.innerHTML = '';

  engine.fixtures.forEach((fx, idx) => {
    const prof = profileMap[fx.profileId] || { name: fx.profileId || 'Unbekannt', channels: [{}] };
    const chCount = profileChannelCount(prof);
    const endAddr = Math.min(512, (fx.addr || 1) + chCount - 1);

    const el = document.createElement('div');
    el.className = 'dmx-item'
      + (fx.id === selectedFixtureId ? ' selected' : '')
      + (!fx.dmxEnabled ? ' visual-only' : '');

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = Boolean(fx.dmxEnabled);
    chk.title = 'DMX-Ausgabe aktivieren/deaktivieren';
    chk.addEventListener('click', (e) => e.stopPropagation());
    chk.addEventListener('change', () => {
      fx.dmxEnabled = chk.checked;
      persistRig(true);
      renderFixtureInspector();
      renderUnifiedDmxList();
    });

    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = fx.name;
    const meta = document.createElement('div');
    meta.className = 'dmx-meta';
    const flags = [
      fx.dmxEnabled ? `DMX ${fx.addr}–${endAddr}` : t('dmx.visual_only'),
      prof.name,
      fx.invertPan ? 'InvP' : '',
      fx.invertTilt ? 'InvT' : '',
      fx.colorRole && fx.colorRole !== 'auto' ? `Farbe ${fx.colorRole}` : '',
    ].filter(Boolean).join(' • ');
    meta.textContent = flags;
    info.append(title, meta);

    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'btn-sm';
    testBtn.textContent = 'Test';
    testBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dmxEngine.locateFixture(fx.id, 2000);
      showToast(`Test-Flash 2s auf ${fx.name} (DMX ${fx.addr})`);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-sm';
    delBtn.textContent = '×';
    delBtn.title = 'Fixture von Bühne & DMX entfernen';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      engine.fixtures.splice(idx, 1);
      if (selectedFixtureId === fx.id) selectedFixtureId = null;
      persistRig(true);
      sendRigUpdate();
      renderFixtureInspector();
      renderUnifiedDmxList();
    });

    el.addEventListener('click', () => selectFixtureById(fx.id));
    el.append(chk, info, testBtn, delBtn);
    box.appendChild(el);
  });

  // Update suggested next free address for "+ Fixture"
  const selProf = profileMap[document.getElementById('newFxType').value];
  const nextFree = findNextFreeAddress(engine.fixtures, profileMap, profileChannelCount(selProf), 0);
  document.getElementById('newFxAddr').value = nextFree;
}

document.getElementById('addDmxFxBtn').addEventListener('click', () => {
  const profileId = document.getElementById('newFxType').value;
  const prof = profileMap[profileId] || { visualType: 1, category: 'wash', channels: [{}] };
  const addr = Math.max(1, Math.min(512, Number(document.getElementById('newFxAddr').value) || 1));
  const name = document.getElementById('newFxName').value.trim() || `${prof.name?.split('(')[0]?.trim() || 'Fixture'} ${engine.fixtures.length + 1}`;
  const group = document.getElementById('newFxGroup').value;
  const colorRole = document.getElementById('newFxRole').value;
  const vt = Number.isFinite(prof.visualType) ? prof.visualType : 1;

  const newFx = normalizeFixtureInstance({
    id: 'fx_' + Date.now(),
    name,
    t: vt,
    x: 0.2 + ((engine.fixtures.length * 0.13) % 0.6),
    y: vt === 0 ? 0.68 : 0.14,
    a: vt === 0 ? 270 : 90,
    profileId,
    dmxEnabled: true,
    addr,
    group,
    colorRole,
  }, engine.fixtures.length, profileMap);

  engine.fixtures.push(newFx);
  engine.act.fill(1);
  document.getElementById('newFxName').value = '';
  persistRig(true);
  sendRigUpdate();
  selectFixtureById(newFx.id);
  showToast(`${name} auf Bühne & DMX ${addr} hinzugefügt`);
});

// Templates loader (loads unified preset rig)
document.getElementById('loadDmxTemplateBtn').addEventListener('click', () => {
  const key = document.getElementById('dmxTemplateSelect').value;
  engine.loadRigPreset(key);
  engine.settings.preset = key;
  document.getElementById('rigPresetSelect').value = key;
  updateDeleteRigBtn();
  selectedFixtureId = null;
  renderFixtureInspector();
  persistRig(true);
  persistShowConfig();
  sendRigUpdate();
  renderUnifiedDmxList();
  showToast(`Vorlage „${key}“ geladen (Bühne & DMX synchron)`);
});

// ---------------------------------------------------------------------------
// Custom Fixture Builder & OFL / QLC+ Importer Dialog
// ---------------------------------------------------------------------------
let builderChannels = [
  { role: 'pan' },
  { role: 'tilt' },
  { role: 'dimmer' },
  { role: 'strobe' },
  { role: 'r' },
  { role: 'g' },
  { role: 'b' },
  { role: 'w' },
];
let parsedImportData = null;

const bldTabCustom = document.getElementById('bldTabCustom');
const bldTabImport = document.getElementById('bldTabImport');
const bldPaneCustom = document.getElementById('bldPaneCustom');
const bldPaneImport = document.getElementById('bldPaneImport');

bldTabCustom.addEventListener('click', () => {
  bldTabCustom.classList.add('btn-active');
  bldTabImport.classList.remove('btn-active');
  bldPaneCustom.hidden = false;
  bldPaneImport.hidden = true;
});

bldTabImport.addEventListener('click', () => {
  bldTabImport.classList.add('btn-active');
  bldTabCustom.classList.remove('btn-active');
  bldPaneImport.hidden = false;
  bldPaneCustom.hidden = true;
});

function renderBuilderChannels() {
  const list = document.getElementById('bldChannelsList');
  list.innerHTML = '';
  builderChannels.forEach((ch, idx) => {
    const row = document.createElement('div');
    row.className = 'builder-ch-row';

    const num = document.createElement('span');
    num.className = 'builder-ch-num';
    num.textContent = `Ch ${idx + 1}`;

    const roleSel = document.createElement('select');
    CHANNEL_ROLES.forEach(r => {
      const opt = document.createElement('option');
      opt.value = r.id;
      opt.textContent = r.label;
      roleSel.appendChild(opt);
    });
    roleSel.value = ch.role;
    roleSel.addEventListener('change', () => {
      ch.role = roleSel.value;
      renderBuilderChannels();
    });

    const extraInp = document.createElement('input');
    extraInp.type = 'number';
    if (ch.role === 'fixed') {
      extraInp.min = 0; extraInp.max = 255;
      extraInp.value = ch.value ?? 0;
      extraInp.title = 'Fixer DMX-Wert (0–255)';
      extraInp.addEventListener('input', () => { ch.value = Number(extraInp.value) || 0; });
    } else if (ch.role.startsWith('seg_')) {
      extraInp.min = 1; extraInp.max = 8;
      extraInp.value = (ch.segment ?? 0) + 1;
      extraInp.title = 'Segment 1–8';
      extraInp.addEventListener('input', () => { ch.segment = Math.max(0, Math.min(7, (Number(extraInp.value) || 1) - 1)); });
    } else {
      extraInp.disabled = true;
      extraInp.placeholder = '—';
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-sm';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', () => {
      if (builderChannels.length <= 1) return;
      builderChannels.splice(idx, 1);
      renderBuilderChannels();
    });

    row.append(num, roleSel, extraInp, delBtn);
    list.appendChild(row);
  });
}

document.getElementById('bldAddChBtn').addEventListener('click', () => {
  builderChannels.push({ role: 'dimmer' });
  renderBuilderChannels();
});

function buildCustomProfileObj() {
  const manufacturer = document.getElementById('bldManuf').value.trim() || 'Custom';
  const name = document.getElementById('bldName').value.trim() || `Custom ${builderChannels.length}ch`;
  const category = document.getElementById('bldCategory').value;
  const visualType = Number(document.getElementById('bldVisualType').value) || 0;
  return {
    id: `custom-${slugifyId(manufacturer)}-${slugifyId(name)}-${builderChannels.length}ch`,
    manufacturer,
    name: `${name} (${builderChannels.length}ch)`,
    category,
    visualType,
    source: 'custom',
    channels: builderChannels.map(c => ({
      role: c.role,
      ...(c.role === 'fixed' ? { value: Number(c.value) || 0 } : {}),
      ...(c.role.startsWith('seg_') ? { segment: Number(c.segment) || 0 } : {}),
    })),
  };
}

async function saveProfileToServer(profile) {
  const res = await fetch('/api/fixtures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile }),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'Speichern fehlgeschlagen');
  await fetchProfiles();
  renderCustomProfilesList();
  renderUnifiedDmxList();
  renderFixtureInspector();
  return json.profile;
}

document.getElementById('bldSaveBtn').addEventListener('click', async () => {
  try {
    const prof = await saveProfileToServer(buildCustomProfileObj());
    showToast(`Profil gespeichert: ${prof.name}`);
  } catch (err) {
    showToast(`Fehler: ${err.message}`);
  }
});

document.getElementById('bldExportJsonBtn').addEventListener('click', () => {
  const prof = buildCustomProfileObj();
  const blob = new Blob([JSON.stringify(prof, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${prof.id}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`${prof.id}.json heruntergeladen (bereit für fixtures/ PR)`);
});

// OFL (.json) & QLC+ (.qxf) File Importer
document.getElementById('oflFileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    if (file.name.toLowerCase().endsWith('.qxf') || text.trim().startsWith('<')) {
      parsedImportData = parseQxfFixture(text);
    } else {
      parsedImportData = parseOflFixture(JSON.parse(text));
    }
    document.getElementById('oflFixtureTitle').textContent = `${parsedImportData.manufacturer} — ${parsedImportData.name}`;
    const modeSel = document.getElementById('oflModeSelect');
    modeSel.innerHTML = parsedImportData.modes
      .map((m, i) => `<option value="${i}">${m.name} (${m.channelCount}ch)</option>`)
      .join('');
    renderOflModePreview(0);
    document.getElementById('oflParsedBox').hidden = false;
  } catch (err) {
    showToast(`Import-Fehler: ${err.message}`);
    document.getElementById('oflParsedBox').hidden = true;
  }
});

function renderOflModePreview(modeIdx) {
  const prev = document.getElementById('oflChannelPreview');
  prev.innerHTML = '';
  const mode = parsedImportData?.modes?.[modeIdx];
  if (!mode) return;
  mode.profile.channels.forEach((ch, idx) => {
    const row = document.createElement('div');
    const roleInfo = CHANNEL_ROLES.find(r => r.id === ch.role);
    const extra = ch.role === 'fixed' ? ` = ${ch.value ?? 0}` : ch.segment !== undefined ? ` #${ch.segment + 1}` : '';
    row.textContent = `Ch ${String(idx + 1).padStart(2, '0')}: ${roleInfo ? roleInfo.label : ch.role}${extra}`;
    prev.appendChild(row);
  });
}

document.getElementById('oflModeSelect').addEventListener('change', (e) => {
  renderOflModePreview(Number(e.target.value) || 0);
});

document.getElementById('oflConfirmImportBtn').addEventListener('click', async () => {
  const idx = Number(document.getElementById('oflModeSelect').value) || 0;
  const mode = parsedImportData?.modes?.[idx];
  if (!mode) return;
  try {
    const prof = await saveProfileToServer(mode.profile);
    showToast(`Importiert: ${prof.name}`);
  } catch (err) {
    showToast(`Fehler: ${err.message}`);
  }
});

function renderCustomProfilesList() {
  const box = document.getElementById('customProfilesList');
  box.innerHTML = '';
  const list = Object.values(customProfiles);
  if (!list.length) {
    box.innerHTML = '<span style="font-size:12px;color:var(--text-muted)">Noch keine eigenen/importierten Profile gespeichert.</span>';
    return;
  }
  for (const p of list) {
    const chip = document.createElement('span');
    chip.className = 'row-inline';
    chip.style.cssText = 'background:var(--bg-0);border:1px solid var(--border);border-radius:6px;padding:3px 8px;font-size:12px';
    const lbl = document.createElement('span');
    lbl.textContent = `${p.name} (${profileChannelCount(p)}ch)`;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn-sm';
    del.textContent = '×';
    del.addEventListener('click', async () => {
      await fetch(`/api/fixtures/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
      await fetchProfiles();
      renderCustomProfilesList();
      renderUnifiedDmxList();
      showToast(`Profil „${p.name}“ gelöscht`);
    });
    chip.append(lbl, del);
    box.appendChild(chip);
  }
}

// ---------------------------------------------------------------------------
// Project Show Export & Import (.taktlux.json)
// ---------------------------------------------------------------------------
document.getElementById('exportProjectBtn').addEventListener('click', () => {
  persistRig(true);
  window.location.href = '/api/project/export';
  showToast('Show-Projekt (.taktlux.json) wird heruntergeladen');
});

document.getElementById('importProjectInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const res = await fetch('/api/project/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: text,
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Import fehlgeschlagen');
    await loadConfig();
    sendRigUpdate();
    showToast('Show-Projekt erfolgreich importiert!');
  } catch (err) {
    showToast(`Import-Fehler: ${err.message}`);
  }
  e.target.value = '';
});

// ---------------------------------------------------------------------------
// MIDI UI & Wolfmix MIDI Learn
// ---------------------------------------------------------------------------
function renderMidiPorts(ports) {
  const sel = document.getElementById('midiPortSelect');
  if (!ports.length) {
    sel.innerHTML = '<option value="">Kein USB-MIDI-Interface erkannt</option>';
  } else {
    sel.innerHTML = ports.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
    if (appConfig.midi.portName && ports.some(p => p.name === appConfig.midi.portName)) {
      sel.value = appConfig.midi.portName;
    }
  }
  updateMidiStatusUI();
}

function updateMidiStatusUI() {
  if (!midiCtrl) return;
  const dot = document.getElementById('midiDot');
  const txt = document.getElementById('midiStatus');
  const btn = document.getElementById('midiEnableBtn');
  const connected = Boolean(midiCtrl.config.enabled && midiCtrl.output);
  dot.className = 'status-dot' + (connected ? ' ok' : midiCtrl.ports.length ? ' warn' : '');
  txt.textContent = connected
    ? `Aktiv → ${midiCtrl.output.name} (Ch ${midiCtrl.config.channel})`
    : midiCtrl.ports.length
      ? `${midiCtrl.ports.length} MIDI-Port(s) bereit (noch deaktiviert)`
      : 'Kein USB-MIDI-Interface angeschlossen';
  btn.textContent = midiCtrl.config.enabled ? t('wolfmix.midi_off') : t('wolfmix.midi_on');
  btn.classList.toggle('btn-active', midiCtrl.config.enabled);
}

const MIDI_NOTE_SLOTS = [
  ['chill', 'Preset: Chill / Breakdown'],
  ['groove', 'Preset: Groove / Verse'],
  ['energy', 'Preset: High Energy'],
  ['buildup', 'Preset: Build-Up / Tension'],
  ['drop', 'Preset: DROP Impact'],
  ['strobe', 'Flash: Strobe'],
  ['blinder', 'Flash: Blinder'],
  ['blackout', 'Flash: Blackout'],
];

const MIDI_CC_SLOTS = [
  ['master', 'Master Dimmer'],
  ['heads', 'Gruppe Moving Heads'],
  ['wash', 'Gruppe Wash / PAR'],
  ['bars', 'Gruppe LED-Bars'],
  ['strobe', 'Gruppe Strobe'],
];

function renderMidiTables() {
  const nBox = document.getElementById('midiNotesTable');
  nBox.innerHTML = '';
  for (const [key, label] of MIDI_NOTE_SLOTS) {
    const row = document.createElement('div');
    row.className = 'midi-row';
    row.innerHTML = `<span>${label}</span>`;
    const inp = document.createElement('input');
    inp.type = 'number'; inp.min = 0; inp.max = 127;
    inp.value = appConfig.midi.notes[key] ?? 36;
    inp.addEventListener('change', () => {
      appConfig.midi.notes[key] = Number(inp.value);
      persistMidiConfig();
    });
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn-sm'; btn.textContent = 'Learn';
    btn.addEventListener('click', () => {
      if (midiCtrl.learnNote(key)) showToast(`MIDI Note ${inp.value} gesendet (${label})`);
      else showToast('Bitte zuerst ein USB-MIDI-Interface wählen!');
    });
    row.append(inp, btn);
    nBox.appendChild(row);
  }

  const cBox = document.getElementById('midiCcTable');
  cBox.innerHTML = '';
  for (const [key, label] of MIDI_CC_SLOTS) {
    const row = document.createElement('div');
    row.className = 'midi-row';
    row.innerHTML = `<span>${label}</span>`;
    const inp = document.createElement('input');
    inp.type = 'number'; inp.min = 0; inp.max = 127;
    inp.value = appConfig.midi.cc[key] ?? 1;
    inp.addEventListener('change', () => {
      appConfig.midi.cc[key] = Number(inp.value);
      persistMidiConfig();
    });
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn-sm'; btn.textContent = 'Learn';
    btn.addEventListener('click', () => {
      if (midiCtrl.learnCC(key)) showToast(`MIDI CC ${inp.value} Sweep gesendet (${label})`);
      else showToast('Bitte zuerst ein USB-MIDI-Interface wählen!');
    });
    row.append(inp, btn);
    cBox.appendChild(row);
  }
}

document.getElementById('midiPortSelect').addEventListener('change', (e) => {
  midiCtrl.updateConfig({ portName: e.target.value });
  persistMidiConfig();
  updateMidiStatusUI();
});
document.getElementById('midiChannel').addEventListener('change', (e) => {
  midiCtrl.updateConfig({ channel: Number(e.target.value) || 1 });
  persistMidiConfig();
  updateMidiStatusUI();
});
document.getElementById('midiEnableBtn').addEventListener('click', () => {
  midiCtrl.updateConfig({ enabled: !midiCtrl.config.enabled });
  persistMidiConfig();
  updateMidiStatusUI();
});
document.getElementById('chkMidiClock').addEventListener('change', (e) => {
  midiCtrl.updateConfig({ sendClock: e.target.checked });
  persistMidiConfig();
});
document.getElementById('chkMidiPresets').addEventListener('change', (e) => {
  midiCtrl.updateConfig({ sendPresets: e.target.checked });
  persistMidiConfig();
});
document.getElementById('chkMidiDimmers').addEventListener('change', (e) => {
  midiCtrl.updateConfig({ sendDimmers: e.target.checked });
  persistMidiConfig();
});

// ---------------------------------------------------------------------------
// OS2L, USB-DMX & Art-Net Controls
// ---------------------------------------------------------------------------
document.getElementById('os2lToggleBtn').addEventListener('click', () => {
  appConfig.os2l = {
    enabled: !appConfig.os2l.enabled,
    host: document.getElementById('os2lHost').value.trim() || '127.0.0.1',
    port: Number(document.getElementById('os2lPort').value) || 5000,
  };
  wsSend({ type: 'hw_config', os2l: appConfig.os2l });
});

document.getElementById('scanComBtn').addEventListener('click', () => {
  wsSend({ type: 'scan_ports' });
  showToast('Suche nach COM-Ports...');
});

document.getElementById('usbDmxToggleBtn').addEventListener('click', () => {
  const isConn = latestHwStatus?.usbdmx?.connected;
  const port = document.getElementById('comPortSelect').value;
  const protocol = document.getElementById('dmxProtoSelect').value;
  if (!isConn && !port) {
    showToast('Kein COM-Port ausgewählt. USB-DMX-Kabel anstecken & COM suchen.');
    return;
  }
  appConfig.usbdmx = { enabled: !isConn, port, protocol };
  wsSend({ type: 'hw_config', usbdmx: appConfig.usbdmx });
});

document.getElementById('artnetToggleBtn').addEventListener('click', () => {
  appConfig.artnet = {
    enabled: !appConfig.artnet.enabled,
    host: document.getElementById('artnetHost').value.trim() || '255.255.255.255',
    port: 6454,
    universe: Number(document.getElementById('artnetUniv').value) || 0,
  };
  wsSend({ type: 'hw_config', artnet: appConfig.artnet });
});

document.getElementById('sacnToggleBtn').addEventListener('click', () => {
  if (!appConfig.sacn) appConfig.sacn = { enabled: false, host: '', port: 5568, universe: 1, priority: 100 };
  appConfig.sacn = {
    enabled: !appConfig.sacn.enabled,
    host: document.getElementById('sacnHost').value.trim(),
    port: 5568,
    universe: Math.max(1, Math.min(63999, Number(document.getElementById('sacnUniv').value) || 1)),
    priority: appConfig.sacn.priority ?? 100,
  };
  wsSend({ type: 'hw_config', sacn: appConfig.sacn });
});

// ---------------------------------------------------------------------------
// Audio Input Controls
// ---------------------------------------------------------------------------
async function populateAudioDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    const sel = document.getElementById('audioDeviceSelect');
    const ins = devs.filter(d => d.kind === 'audioinput');
    sel.innerHTML = '<option value="">Standard Audio-Eingang / Line-In</option>' +
      ins.map(d => `<option value="${d.deviceId}">${d.label || 'Audio-Eingang ' + d.deviceId.slice(0, 6)}</option>`).join('');
  } catch (_) {}
}
populateAudioDevices();

function setAudioButtons(mode) {
  document.getElementById('btnSystemAudio').classList.toggle('btn-active', mode === 'system');
  document.getElementById('btnMicAudio').classList.toggle('btn-active', mode === 'mic');
  document.getElementById('btnDemoAudio').classList.toggle('btn-active', mode === 'demo' && engine.demoBpm === 128);
  document.getElementById('btnDemoFast').classList.toggle('btn-active', mode === 'demo' && engine.demoBpm === 142);
  document.getElementById('audioModeLabel').textContent =
    mode === 'system' ? 'Aktiv: System- / DJ-Audio'
    : mode === 'mic' ? 'Aktiv: Audio-Eingang / Line-In'
    : `Modus: Demo-Show (${engine.demoBpm} BPM)`;
}

document.getElementById('btnSystemAudio').addEventListener('click', async () => {
  try {
    await engine.startSystemAudio();
    setAudioButtons('system');
    showToast('System- / DJ-Audio verbunden!');
  } catch (err) {
    showToast(err.message || 'System-Audio abgebrochen');
  }
});

document.getElementById('btnMicAudio').addEventListener('click', async () => {
  try {
    const devId = document.getElementById('audioDeviceSelect').value;
    await engine.startMicAudio(devId);
    await populateAudioDevices();
    setAudioButtons('mic');
    showToast('Audio-Eingang / Line-In aktiv!');
  } catch (err) {
    showToast('Audio-Eingang Fehler: ' + (err.message || err));
  }
});

document.getElementById('btnDemoAudio').addEventListener('click', () => {
  engine.useDemoMode(128);
  setAudioButtons('demo');
});
document.getElementById('btnDemoFast').addEventListener('click', () => {
  engine.useDemoMode(142);
  setAudioButtons('demo');
});

// ---------------------------------------------------------------------------
// Show Sliders, Toggles, Rig Presets, Logo, Webcam & Output Windows
// ---------------------------------------------------------------------------
function bindSlider(id, outId, prop, scale = 0.01) {
  const sl = document.getElementById(id);
  const out = document.getElementById(outId);
  sl.addEventListener('input', () => {
    out.textContent = `${sl.value}%`;
    engine.settings[prop] = Number(sl.value) * scale;
    persistShowConfig();
  });
}
bindSlider('slIntensity', 'outIntensity', 'intensity');
bindSlider('slHaze', 'outHaze', 'haze');
bindSlider('slStrobeAmt', 'outStrobeAmt', 'strobeAmt');
bindSlider('slSens', 'outSens', 'sensitivity');
bindSlider('slReflect', 'outReflect', 'reflect');

[['chkLedwall', 'ledwall'], ['chkTruss', 'truss'], ['chkBooth', 'booth'], ['chkCrowd', 'crowd'], ['chkStrobe', 'strobeEn']]
  .forEach(([id, prop]) => {
    document.getElementById(id).addEventListener('change', (e) => {
      engine.settings[prop] = e.target.checked;
      persistShowConfig();
    });
  });

document.getElementById('rigPresetSelect').addEventListener('change', (e) => {
  const val = e.target.value;
  engine.settings.preset = val;
  if (val.startsWith('saved:') && appConfig.savedRigs?.[val.slice(6)]) {
    engine.fixtures = appConfig.savedRigs[val.slice(6)].map((f, i) => normalizeFixtureInstance(f, i, profileMap));
    engine.act.fill(1);
  } else {
    engine.loadRigPreset(val);
  }
  selectedFixtureId = null;
  updateDeleteRigBtn();
  renderFixtureInspector();
  renderUnifiedDmxList();
  persistRig(true);
  persistShowConfig();
  sendRigUpdate();
});

document.getElementById('saveRigBtn').addEventListener('click', () => {
  const curVal = document.getElementById('rigPresetSelect').value;
  const defaultName = curVal.startsWith('saved:') ? curVal.slice(6) : 'Eigenes Rig';
  const name = window.prompt('Name für dieses Rig:', defaultName);
  if (!name || !name.trim()) return;
  const cleanName = name.trim();
  const clean = cleanRigSnapshot();
  if (!appConfig.savedRigs) appConfig.savedRigs = {};
  appConfig.savedRigs[cleanName] = clean;
  appConfig.rigFixtures = clean;
  engine.settings.preset = `saved:${cleanName}`;
  rebuildRigPresetOptions();
  document.getElementById('rigPresetSelect').value = engine.settings.preset;
  updateDeleteRigBtn();
  wsSend({ type: 'save_config', show: engine.settings, rigFixtures: clean, savedRigs: appConfig.savedRigs });
  sendRigUpdate();
  showToast(`Rig „${cleanName}“ dauerhaft gespeichert!`);
});

document.getElementById('deleteRigBtn').addEventListener('click', () => {
  const val = document.getElementById('rigPresetSelect').value;
  if (!val.startsWith('saved:')) return;
  const name = val.slice(6);
  delete appConfig.savedRigs[name];
  engine.settings.preset = 'mobile_dj';
  engine.loadRigPreset('mobile_dj');
  selectedFixtureId = null;
  rebuildRigPresetOptions();
  document.getElementById('rigPresetSelect').value = 'mobile_dj';
  updateDeleteRigBtn();
  renderFixtureInspector();
  renderUnifiedDmxList();
  const clean = cleanRigSnapshot();
  appConfig.rigFixtures = clean;
  wsSend({ type: 'save_config', show: engine.settings, rigFixtures: clean, savedRigs: appConfig.savedRigs });
  sendRigUpdate();
  showToast(`Rig „${name}“ gelöscht`);
});

document.getElementById('chkCam').addEventListener('change', async (e) => {
  try {
    await renderer.toggleWebcam(e.target.checked, false);
  } catch (_) {
    e.target.checked = false;
    showToast('Webcam konnte nicht geöffnet werden');
  }
});

document.getElementById('logoInput').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    const res = await fetch('/api/logo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: reader.result }),
    });
    const json = await res.json();
    if (json.ok) {
      appConfig.logoUrl = json.logoUrl;
      renderer.setLogo(json.logoUrl);
      sendRigUpdate();
      showToast('DJ-Logo auf LED-Wand geladen!');
    }
  };
  reader.readAsDataURL(file);
});

document.getElementById('clearLogoBtn').addEventListener('click', async () => {
  await fetch('/api/logo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataUrl: '' }),
  });
  appConfig.logoUrl = '';
  renderer.setLogo('');
  sendRigUpdate();
  showToast('Logo entfernt');
});

document.getElementById('openBackdropBtn').addEventListener('click', () => {
  window.open('/backdrop', 'taktlux_backdrop', 'width=1280,height=720,menubar=no,toolbar=no,location=no');
  showToast('Bühnen-Visual (LED-Wand) geöffnet — auf den Beamer ziehen & Doppelklick = Vollbild!');
});

document.getElementById('openVisualBtn').addEventListener('click', () => {
  window.open('/visual', 'taktlux_visual', 'width=1280,height=720,menubar=no,toolbar=no,location=no');
  showToast('Virtuelle Bühne geöffnet — Doppelklick oder F = Vollbild!');
});

document.getElementById('copyObsBtn').addEventListener('click', async () => {
  const url = `${location.origin}/backdrop`;
  try {
    await navigator.clipboard.writeText(url);
    showToast(`Beamer-Visual URL kopiert: ${url}`);
  } catch (_) {
    showToast(`Beamer-Visual URL: ${url}`);
  }
});

// ---------------------------------------------------------------------------
// Interactive Stage Rig Editor (1:1 synced with DMX Inspector!)
// ---------------------------------------------------------------------------
let dragIdx = -1;
const editBtn = document.getElementById('toggleEditBtn');
const editChip = document.getElementById('editHintChip');

editBtn.addEventListener('click', () => {
  renderer.editMode = !renderer.editMode;
  editBtn.classList.toggle('btn-active', renderer.editMode);
  editBtn.textContent = renderer.editMode ? t('setup.edit_done') : t('setup.edit_rig');
  editChip.hidden = !renderer.editMode;
  addFxTypeSelect.hidden = !renderer.editMode;
});

function canvasNormCoords(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) / Math.max(1, r.width),
    y: (e.clientY - r.top) / Math.max(1, r.height),
  };
}

function findFixtureNear(nx, ny) {
  let best = -1, bestD = 0.032;
  for (let i = 0; i < engine.fixtures.length; i++) {
    const f = engine.fixtures[i];
    const d = Math.hypot(f.x - nx, f.y - ny);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

canvas.addEventListener('pointerdown', (e) => {
  if (!renderer.editMode || e.button !== 0) return;
  const { x, y } = canvasNormCoords(e);
  const idx = findFixtureNear(x, y);
  dragIdx = idx;
  if (idx >= 0) {
    selectFixtureById(engine.fixtures[idx].id);
    canvas.setPointerCapture(e.pointerId);
  } else {
    selectFixtureById(null);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!renderer.editMode || dragIdx < 0) return;
  const { x, y } = canvasNormCoords(e);
  engine.fixtures[dragIdx].x = Math.max(0.02, Math.min(0.98, x));
  engine.fixtures[dragIdx].y = Math.max(0.03, Math.min(0.92, y));
  sendRigUpdate();
});

canvas.addEventListener('pointerup', () => {
  if (dragIdx >= 0) persistRig(true);
  dragIdx = -1;
});

canvas.addEventListener('contextmenu', (e) => {
  if (!renderer.editMode) return;
  e.preventDefault();
  const { x, y } = canvasNormCoords(e);
  const idx = findFixtureNear(x, y);
  if (idx >= 0) {
    const removed = engine.fixtures.splice(idx, 1)[0];
    if (removed && selectedFixtureId === removed.id) selectedFixtureId = null;
    renderer.selectedIdx = -1;
  } else {
    const t = Number(addFxTypeSelect.value) || 0;
    const ft = FX_TYPES.find(ft => ft.code === t);
    const created = normalizeFixtureInstance({
      id: 'fx_' + Date.now(),
      name: `${ft ? ft.label : 'Fixture'} ${engine.fixtures.length + 1}`,
      t,
      x,
      y,
      a: y > 0.55 ? 270 : 90,
      dmxEnabled: false,
    }, engine.fixtures.length, profileMap);
    created.addr = findNextFreeAddress(engine.fixtures, profileMap, profileChannelCount(profileMap[created.profileId]), 0);
    engine.fixtures.push(created);
    selectFixtureById(created.id);
  }
  sendRigUpdate();
  persistRig(true);
  renderFixtureInspector();
  renderUnifiedDmxList();
});

canvas.addEventListener('wheel', (e) => {
  if (!renderer.editMode || renderer.selectedIdx < 0) return;
  e.preventDefault();
  const f = engine.fixtures[renderer.selectedIdx];
  f.a = (f.a + (e.deltaY > 0 ? 15 : -15) + 360) % 360;
  sendRigUpdate();
  persistRig(false);
}, { passive: false });

// ---------------------------------------------------------------------------
// Live Performance Pads & Keyboard Shortcuts & Tempo Buttons
// ---------------------------------------------------------------------------
const padStrobe = document.getElementById('padStrobe');
const padBlinder = document.getElementById('padBlinder');
const padBlackout = document.getElementById('padBlackout');
const padFreeze = document.getElementById('padFreeze');

function setHoldStrobe(on) {
  engine.holdStrobe = on;
  padStrobe.classList.toggle('active', on);
  wsSend({ type: 'os2l_btn', name: 'STROBE', state: on ? 'on' : 'off' });
}
function setHoldBlinder(on) {
  engine.holdBlinder = on;
  padBlinder.classList.toggle('active', on);
  wsSend({ type: 'os2l_btn', name: 'BLINDER', state: on ? 'on' : 'off' });
}
function toggleBlackout() {
  engine.blackout = !engine.blackout;
  padBlackout.classList.toggle('active', engine.blackout);
  wsSend({ type: 'os2l_btn', name: 'BLACKOUT', state: engine.blackout ? 'on' : 'off' });
}
function toggleFreeze() {
  engine.freeze = !engine.freeze;
  padFreeze.classList.toggle('active', engine.freeze);
}
function triggerNewSong() {
  if (engine.settings.palette !== -1) {
    engine.settings.palette = -1;
    persistShowConfig();
  }
  engine.newSong('manual');
  renderColorMixer();
  renderPalettes();
}

document.getElementById('padDrop').addEventListener('click', () => {
  engine.triggerDrop();
  wsSend({ type: 'os2l_btn', name: 'DROP', state: 'on' });
});
padStrobe.addEventListener('pointerdown', () => setHoldStrobe(true));
padStrobe.addEventListener('pointerup', () => setHoldStrobe(false));
padStrobe.addEventListener('pointerleave', () => { if (engine.holdStrobe) setHoldStrobe(false); });
padBlinder.addEventListener('pointerdown', () => setHoldBlinder(true));
padBlinder.addEventListener('pointerup', () => setHoldBlinder(false));
padBlinder.addEventListener('pointerleave', () => { if (engine.holdBlinder) setHoldBlinder(false); });
document.getElementById('padNextLook').addEventListener('click', () => engine.nextLook());
document.getElementById('padNewSong').addEventListener('click', triggerNewSong);
padBlackout.addEventListener('click', toggleBlackout);
padFreeze.addEventListener('click', toggleFreeze);

document.getElementById('tapBtn').addEventListener('click', () => engine.tapBpm());
document.getElementById('halfBpmBtn').addEventListener('click', () => { engine.bpm = Math.max(60, engine.bpm * 0.5); engine.period = 60 / engine.bpm; });
document.getElementById('dblBpmBtn').addEventListener('click', () => { engine.bpm = Math.min(200, engine.bpm * 2); engine.period = 60 / engine.bpm; });
document.getElementById('lockBpmBtn').addEventListener('click', (e) => {
  engine.settings.bpmLock = !engine.settings.bpmLock;
  e.target.classList.toggle('btn-active', engine.settings.bpmLock);
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  if (e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); engine.triggerDrop(); }
  else if (e.key === 's' || e.key === 'S') setHoldStrobe(true);
  else if (e.key === 'f' || e.key === 'F') setHoldBlinder(true);
  else if (e.key === 'b' || e.key === 'B') toggleBlackout();
  else if (e.key === 'p' || e.key === 'P') toggleFreeze();
  else if (e.key === 'n' || e.key === 'N') engine.nextLook();
  else if (e.key === 'g' || e.key === 'G') triggerNewSong();
  else if (e.key === 't' || e.key === 'T') engine.tapBpm();
});

window.addEventListener('keyup', (e) => {
  if (e.key === 's' || e.key === 'S') setHoldStrobe(false);
  else if (e.key === 'f' || e.key === 'F') setHoldBlinder(false);
});

// ---------------------------------------------------------------------------
// Engine Event Hooks -> OS2L Beat Sync & Auto Song Color Rotation
// ---------------------------------------------------------------------------
engine.onBeat = ({ beatNo, isDownbeat, bpm }) => {
  wsSend({ type: 'os2l_beat', pos: beatNo, change: isDownbeat, bpm: Number(bpm.toFixed(2)) });
};

engine.onNewSong = ({ songCount, reason }) => {
  if (engine.settings.palette === -1) {
    renderColorMixer();
    renderPalettes();
    const label = reason === 'gap' ? 'Pause/Skip'
      : reason === 'bpm' ? 'BPM-Wechsel'
      : reason === 'timbre' ? 'Mix-Übergang'
      : reason === 'demo' ? 'Demo-Zyklus'
      : 'Manuell';
    showToast(`Song #${songCount} (${label}) → neue Farbpalette`);
  }
};

// ---------------------------------------------------------------------------
// Background-Safe Web Worker Engine Loop + Visible Canvas Paint Loop
// ---------------------------------------------------------------------------
const beatLed = document.getElementById('beatLed');
const bpmVal = document.getElementById('bpmVal');
const phaseBadge = document.getElementById('phaseBadge');
const meterEnergy = document.getElementById('meterEnergy');
const meterBass = document.getElementById('meterBass');
const meterBuild = document.getElementById('meterBuild');
const previewStatus = document.getElementById('previewStatus');
const midiTxCount = document.getElementById('midiTxCount');

let lastEngineMs = performance.now();
function stepAndDispatch() {
  const now = performance.now();
  const dt = (now - lastEngineMs) / 1000;
  lastEngineMs = now;

  const frame = engine.step(dt);
  latestFrame = frame;

  // 1. Wolfmix MK2 MIDI
  if (midiCtrl) midiCtrl.onShowFrame(frame);

  // 2. Unified Channel-Driven 512-ch DMX Compilation & Transmission (~35 Hz)
  if (appConfig) {
    dmxEngine.compute(frame, engine.fixtures, profileMap);
    if (now - lastDmxSent >= 26 && (appConfig.artnet?.enabled || appConfig.sacn?.enabled || latestHwStatus?.usbdmx?.connected)) {
      lastDmxSent = now;
      wsSend({ type: 'dmx_frame', dmx: dmxEngine.toBase64() });
    }
  }

  // 3. Relay live frame to /backdrop & /visual WebSocket windows (~40 Hz)
  const visCount = latestHwStatus?.visualClients || 0;
  if (visCount > 0 && now - lastWsFrameSent >= 20) {
    lastWsFrameSent = now;
    wsSend({ type: 'frame', frame });
  }
}

function paintUI() {
  const frame = latestFrame;
  if (frame) {
    renderer.render(frame, engine.fixtures);

    beatLed.classList.toggle('on', frame.beatPulse > 0.45);
    bpmVal.textContent = frame.bpm.toFixed(1);
    if (phaseBadge.dataset.phase !== frame.phaseLabel) {
      phaseBadge.dataset.phase = frame.phaseLabel;
      phaseBadge.textContent = frame.phaseLabel;
    }

    for (let i = 0; i < 16; i++) {
      specBars[i].style.height = `${Math.max(4, Math.round((frame.bands[i] || 0) * 100))}%`;
    }
    meterEnergy.style.width = `${Math.round(frame.L * 100)}%`;
    meterBass.style.width = `${Math.round(frame.bass * 100)}%`;
    meterBuild.style.width = `${Math.round(frame.build * 100)}%`;

    for (let i = 0; i < 32; i++) {
      dmxMiniBars[i].style.height = `${Math.max(4, Math.round((dmxEngine.universe[i] / 255) * 100))}%`;
    }

    const visCount = latestHwStatus?.visualClients || 0;
    const modeStr = engine.audioMode === 'system' ? 'System-Audio'
      : engine.audioMode === 'mic' ? 'Line-In'
      : `Demo ${engine.demoBpm} BPM`;
    const moveStr = frame.movePatternName ? ` • ${frame.movePatternName}` : '';
    previewStatus.textContent = `${modeStr}${moveStr} • Visual-Clients: ${visCount}`;

    if (midiCtrl) {
      midiTxCount.textContent = `Notes: ${midiCtrl.notesSent} • Clock: ${midiCtrl.clockPulses}`;
    }
  }
  requestAnimationFrame(paintUI);
}

loadConfig().then(() => {
  try {
    const worker = new Worker('/js/ticker-worker.js');
    worker.onmessage = () => stepAndDispatch();
    worker.postMessage({ cmd: 'start', intervalMs: 25 }); // 40 Hz background-safe!
  } catch (_) {
    setInterval(stepAndDispatch, 25);
  }
  requestAnimationFrame(paintUI);
});
