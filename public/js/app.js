/**
 * TAKTLUX — Live DJ Dashboard Controller
 * Connects ShowEngine + StageRenderer + WolfmixMidiController + DmxUniverseEngine + Server WebSocket
 */

'use strict';

import { ShowEngine, FX_TYPES, PALETTES, MOVE_PATTERNS } from './show-engine.js';
import { StageRenderer, BACKDROP_PATTERNS } from './visual-renderer.js';
import { WolfmixMidiController, DmxUniverseEngine, DMX_PROFILES } from './hardware-bridges.js';

const engine = new ShowEngine();
const canvas = document.getElementById('previewCanvas');
const renderer = new StageRenderer(canvas);
const dmxEngine = new DmxUniverseEngine();
let midiCtrl = null;
let appConfig = null;
let ws = null;
let lastWsFrameSent = 0;
let lastDmxSent = 0;
let visualWindow = null;

// ---------------------------------------------------------------------------
// Toast Helper
// ---------------------------------------------------------------------------
const toastEl = document.getElementById('toast');
let toastTimer;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

// ---------------------------------------------------------------------------
// Dialog Light-Dismiss Fallback (modern-web-guidance: dialog)
// ---------------------------------------------------------------------------
const guideDialog = document.getElementById('setupGuideDialog');
document.getElementById('openGuideBtn').addEventListener('click', () => guideDialog.showModal());
guideDialog.addEventListener('close', () => { guideDialog.returnValue = ''; });

if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, d) => {
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  guideDialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, guideDialog); });
  guideDialog.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e, guideDialog)) guideDialog.close(); });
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
// Build Spectrum & DMX Mini Bars & Palette Grid & Fixture Types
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
FX_TYPES.forEach(ft => {
  const opt = document.createElement('option');
  opt.value = ft.code;
  opt.textContent = `Neu: ${ft.label}`;
  addFxTypeSelect.appendChild(opt);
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

const newFxTypeSelect = document.getElementById('newFxType');
Object.entries(DMX_PROFILES).forEach(([key, prof]) => {
  const opt = document.createElement('option');
  opt.value = key;
  opt.textContent = prof.label;
  newFxTypeSelect.appendChild(opt);
});

const QUICK_COLORS = [
  { name: 'Rot',       hex: '#ff1212' },
  { name: 'Orange',    hex: '#ff5e00' },
  { name: 'Gold',      hex: '#ffaa00' },
  { name: 'Gelb',      hex: '#ffe600' },
  { name: 'Lime',      hex: '#7bff00' },
  { name: 'Grün',      hex: '#00e655' },
  { name: 'Mint',      hex: '#00ffd0' },
  { name: 'Cyan',      hex: '#00b8ff' },
  { name: 'Blau',      hex: '#1c45ff' },
  { name: 'Violett',   hex: '#8400ff' },
  { name: 'Magenta',   hex: '#ff0099' },
  { name: 'Weiß',      hex: '#ffffff' },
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
  if (isAuto) modeLbl.textContent = 'Auto (pro Song)';
  else if (isCustom) modeLbl.textContent = cnt === 1 ? 'Live: 1 Farbe' : `Live: ${cnt} Farben`;
  else modeLbl.textContent = `Preset: ${PALETTES[engine.settings.palette]?.name || ''}`;

  const container = document.getElementById('colorSlots');
  container.innerHTML = '';
  const slotLabels = ['Farbe 1 (Primär)', 'Farbe 2 (Sekundär)', 'Farbe 3 (Akzent)'];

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
  // OS2L
  const os2lDot = document.getElementById('os2lDot');
  const os2lTxt = document.getElementById('os2lStatus');
  const os2lBtn = document.getElementById('os2lToggleBtn');
  os2lDot.className = 'status-dot' + (st.os2l.connected ? ' ok' : st.os2l.enabled ? ' warn' : '');
  os2lTxt.textContent = `${st.os2l.statusText}${st.os2l.beatsSent ? ` • Beats TX: ${st.os2l.beatsSent}` : ''}`;
  os2lBtn.textContent = st.os2l.enabled ? 'OS2L trennen' : 'OS2L verbinden';
  os2lBtn.classList.toggle('btn-active', st.os2l.enabled);

  // Art-Net
  document.getElementById('artnetCount').textContent = `Frames: ${st.artnet.framesSent}`;
  const artBtn = document.getElementById('artnetToggleBtn');
  artBtn.textContent = st.artnet.enabled ? 'Art-Net aus' : 'Art-Net an';
  artBtn.classList.toggle('btn-active', st.artnet.enabled);

  // USB-DMX
  const uDot = document.getElementById('usbDmxDot');
  const uTxt = document.getElementById('usbDmxStatus');
  const uBtn = document.getElementById('usbDmxToggleBtn');
  uDot.className = 'status-dot' + (st.usbdmx.connected ? ' ok' : st.usbdmx.enabled ? ' warn' : '');
  uTxt.textContent = st.usbdmx.message || 'Bereit';
  uBtn.textContent = st.usbdmx.connected ? 'Trennen' : 'Verbinden';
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
// Load Config & Initialize MIDI / DMX UI
// ---------------------------------------------------------------------------
async function loadConfig() {
  const res = await fetch('/api/config');
  appConfig = await res.json();

  // Apply show settings & custom/saved rig
  Object.assign(engine.settings, appConfig.show || {});
  if (!appConfig.savedRigs || typeof appConfig.savedRigs !== 'object') appConfig.savedRigs = {};
  const presetVal = engine.settings.preset === 'mein_rig' ? 'mobile_dj' : (engine.settings.preset || 'festival');
  engine.settings.preset = presetVal;
  rebuildRigPresetOptions();

  if (Array.isArray(appConfig.customFixtures) && appConfig.customFixtures.length > 0) {
    engine.fixtures = appConfig.customFixtures.map(f => ({ ...f }));
    engine.act.fill(1);
  } else if (presetVal.startsWith('saved:') && appConfig.savedRigs[presetVal.slice(6)]) {
    engine.fixtures = appConfig.savedRigs[presetVal.slice(6)].map(f => ({ ...f }));
    engine.act.fill(1);
  } else {
    engine.loadRigPreset(presetVal);
  }
  if (appConfig.logoUrl) renderer.setLogo(appConfig.logoUrl);

  // Sync UI controls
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

  // OS2L / Art-Net / USB-DMX inputs
  document.getElementById('os2lHost').value = appConfig.os2l.host || '127.0.0.1';
  document.getElementById('os2lPort').value = appConfig.os2l.port || 5000;
  document.getElementById('artnetHost').value = appConfig.artnet.host || '255.255.255.255';
  document.getElementById('artnetUniv').value = appConfig.artnet.universe ?? 0;
  document.getElementById('dmxProtoSelect').value = appConfig.usbdmx.protocol || 'open_dmx';

  // Init MIDI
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
  renderDmxPatchList();
  connectWs();
}

function persistShowConfig() {
  wsSend({ type: 'save_config', show: engine.settings });
}

function persistMidiConfig() {
  wsSend({ type: 'save_config', midi: appConfig.midi });
}

function persistDmxPatch() {
  wsSend({ type: 'save_config', dmxPatch: appConfig.dmxPatch });
}

function syncSlider(id, outId, val) {
  document.getElementById(id).value = val;
  document.getElementById(outId).textContent = `${val}%`;
}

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
  btn.textContent = midiCtrl.config.enabled ? 'MIDI aus' : 'MIDI an';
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
    inp.type = 'number';
    inp.min = 0;
    inp.max = 127;
    inp.value = appConfig.midi.notes[key] ?? 36;
    inp.addEventListener('change', () => {
      appConfig.midi.notes[key] = Number(inp.value);
      persistMidiConfig();
    });
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-sm';
    btn.textContent = 'Learn';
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
    inp.type = 'number';
    inp.min = 0;
    inp.max = 127;
    inp.value = appConfig.midi.cc[key] ?? 1;
    inp.addEventListener('change', () => {
      appConfig.midi.cc[key] = Number(inp.value);
      persistMidiConfig();
    });
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-sm';
    btn.textContent = 'Learn';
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
  const nextEn = !appConfig.os2l.enabled;
  appConfig.os2l = {
    enabled: nextEn,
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

// ---------------------------------------------------------------------------
// DMX Fixture Patcher UI
// ---------------------------------------------------------------------------
function renderDmxPatchList() {
  const box = document.getElementById('dmxPatchList');
  box.innerHTML = '';
  const list = appConfig.dmxPatch || [];
  list.forEach((fx, idx) => {
    const prof = DMX_PROFILES[fx.type] || { label: fx.type, channels: 4 };
    const endAddr = Math.min(512, fx.addr + prof.channels - 1);
    const el = document.createElement('div');
    el.className = 'dmx-item';
    el.innerHTML = `
      <div>
        <strong>${fx.name}</strong>
        <div class="dmx-meta">DMX ${fx.addr}–${endAddr} • ${prof.label} • Rolle ${fx.role}</div>
      </div>
    `;
    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'btn-sm';
    testBtn.textContent = 'Test';
    testBtn.addEventListener('click', () => {
      dmxEngine.locateFixture(fx.id, 2000);
      showToast(`Test-Flash 2s auf ${fx.name} (DMX ${fx.addr})`);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-sm';
    delBtn.textContent = '×';
    delBtn.title = 'Entfernen';
    delBtn.addEventListener('click', () => {
      appConfig.dmxPatch.splice(idx, 1);
      persistDmxPatch();
      renderDmxPatchList();
    });

    el.append(testBtn, delBtn);
    box.appendChild(el);
  });
}

const DMX_TEMPLATES = {
  mobile_dj: {
    label: 'Mobile DJ (KLS + 4× MH + Blinder)',
    preset: 'mobile_dj',
    haze: 0.25,
    patch: [
      { id: 'kls1', name: 'KLS 4er-LED-Bar (hinten)',       type: 'kls_bar_15ch_a',    addr: 1,  channels: 15, group: 'wash',   role: 'A' },
      { id: 'mh1',  name: 'Wash MH 1 (Links Außen)',        type: 'moving_head',       addr: 17, channels: 8,  group: 'head',   role: 'A' },
      { id: 'mh2',  name: 'Wash MH 2 (Links Innen)',        type: 'moving_head',       addr: 25, channels: 8,  group: 'head',   role: 'B' },
      { id: 'mh3',  name: 'Wash MH 3 (Rechts Innen)',       type: 'moving_head',       addr: 33, channels: 8,  group: 'head',   role: 'B' },
      { id: 'mh4',  name: 'Wash MH 4 (Rechts Außen)',       type: 'moving_head',       addr: 41, channels: 8,  group: 'head',   role: 'A' },
      { id: 'flw1', name: 'Center Effekt / Flower',         type: 'rgb_par',           addr: 49, channels: 4,  group: 'bars',   role: 'Acc' },
      { id: 'bld1', name: 'Halogen-Blinder (Pre-Heat)',     type: 'halogen_blinder_2', addr: 53, channels: 2,  group: 'strobe', role: 'W' },
    ],
  },
  club: {
    label: 'Club-Rig (4× MH + 4× PAR + Strobe + Bars)',
    preset: 'club',
    haze: 0.65,
    patch: [
      { id: 'par1', name: 'LED PAR 1 (Links)',     type: 'rgb_par',     addr: 1,  channels: 4, group: 'wash',   role: 'A' },
      { id: 'par2', name: 'LED PAR 2 (Mitte L)',   type: 'rgb_par',     addr: 5,  channels: 4, group: 'wash',   role: 'B' },
      { id: 'par3', name: 'LED PAR 3 (Mitte R)',   type: 'rgb_par',     addr: 9,  channels: 4, group: 'wash',   role: 'B' },
      { id: 'par4', name: 'LED PAR 4 (Rechts)',    type: 'rgb_par',     addr: 13, channels: 4, group: 'wash',   role: 'A' },
      { id: 'mh1',  name: 'Moving Head 1',         type: 'moving_head', addr: 17, channels: 8, group: 'head',   role: 'A' },
      { id: 'mh2',  name: 'Moving Head 2',         type: 'moving_head', addr: 25, channels: 8, group: 'head',   role: 'B' },
      { id: 'mh3',  name: 'Moving Head 3',         type: 'moving_head', addr: 33, channels: 8, group: 'head',   role: 'B' },
      { id: 'mh4',  name: 'Moving Head 4',         type: 'moving_head', addr: 41, channels: 8, group: 'head',   role: 'A' },
      { id: 'str1', name: 'Strobe Center',         type: 'strobe',      addr: 49, channels: 3, group: 'strobe', role: 'W' },
      { id: 'bar1', name: 'LED-Bar Links',         type: 'led_bar',     addr: 53, channels: 6, group: 'bars',   role: 'A' },
      { id: 'bar2', name: 'LED-Bar Rechts',        type: 'led_bar',     addr: 59, channels: 6, group: 'bars',   role: 'B' },
    ],
  },
  minimal: {
    label: 'Kompakt (2× MH + 2× PAR)',
    preset: 'minimal',
    haze: 0.45,
    patch: [
      { id: 'par1', name: 'Wash / PAR Links',  type: 'rgb_par',     addr: 1,  channels: 4, group: 'wash', role: 'A' },
      { id: 'par2', name: 'Wash / PAR Rechts', type: 'rgb_par',     addr: 5,  channels: 4, group: 'wash', role: 'B' },
      { id: 'mh1',  name: 'Moving Head Links', type: 'moving_head', addr: 17, channels: 8, group: 'head', role: 'A' },
      { id: 'mh2',  name: 'Moving Head Rechts',type: 'moving_head', addr: 25, channels: 8, group: 'head', role: 'B' },
    ],
  },
};

document.getElementById('loadDmxTemplateBtn').addEventListener('click', () => {
  const key = document.getElementById('dmxTemplateSelect').value;
  const tpl = DMX_TEMPLATES[key] || DMX_TEMPLATES.mobile_dj;
  appConfig.dmxPatch = tpl.patch.map(fx => ({ ...fx }));
  appConfig.customFixtures = null;
  engine.loadRigPreset(tpl.preset);
  engine.settings.haze = tpl.haze;
  syncSlider('slHaze', 'outHaze', Math.round(tpl.haze * 100));
  document.getElementById('rigPresetSelect').value = tpl.preset;
  updateDeleteRigBtn();
  wsSend({ type: 'save_config', dmxPatch: appConfig.dmxPatch, show: engine.settings, customFixtures: null });
  sendRigUpdate();
  renderDmxPatchList();
  showToast(`Vorlage geladen: ${tpl.label}`);
});

document.getElementById('addDmxFxBtn').addEventListener('click', () => {
  const type = document.getElementById('newFxType').value;
  const prof = DMX_PROFILES[type] || { channels: 4 };
  const addr = Math.max(1, Math.min(512, Number(document.getElementById('newFxAddr').value) || 1));
  const name = document.getElementById('newFxName').value.trim() || `Fixture ${appConfig.dmxPatch.length + 1}`;
  const group = document.getElementById('newFxGroup').value;
  const role = document.getElementById('newFxRole').value;
  appConfig.dmxPatch.push({
    id: 'fx_' + Date.now(),
    name,
    type,
    addr,
    channels: prof.channels,
    group,
    role,
  });
  document.getElementById('newFxName').value = '';
  document.getElementById('newFxAddr').value = Math.min(512, addr + prof.channels);
  persistDmxPatch();
  renderDmxPatchList();
});

// ---------------------------------------------------------------------------
// Audio Input Controls (System / DJ Loopback, Line-In / Mixer, Demo)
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
// Show Sliders, Toggles, Presets, Logo, Webcam, Fullscreen & OBS URL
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

const toggleMap = [
  ['chkLedwall', 'ledwall'],
  ['chkTruss', 'truss'],
  ['chkBooth', 'booth'],
  ['chkCrowd', 'crowd'],
  ['chkStrobe', 'strobeEn'],
];
toggleMap.forEach(([id, prop]) => {
  document.getElementById(id).addEventListener('change', (e) => {
    engine.settings[prop] = e.target.checked;
    persistShowConfig();
  });
});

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

let rigSaveTimer;
function persistCustomFixtures(immediate = false) {
  const doSave = () => {
    const clean = engine.fixtures.map(f => ({
      t: f.t,
      x: Number(f.x.toFixed(4)),
      y: Number(f.y.toFixed(4)),
      a: Math.round(f.a),
    }));
    appConfig.customFixtures = clean;
    const curVal = document.getElementById('rigPresetSelect').value;
    if (curVal.startsWith('saved:')) {
      const name = curVal.slice(6);
      appConfig.savedRigs[name] = clean;
      wsSend({ type: 'save_config', customFixtures: clean, savedRigs: appConfig.savedRigs });
    } else {
      wsSend({ type: 'save_config', customFixtures: clean });
    }
  };
  clearTimeout(rigSaveTimer);
  if (immediate) doSave();
  else rigSaveTimer = setTimeout(doSave, 250);
}

document.getElementById('rigPresetSelect').addEventListener('change', (e) => {
  const val = e.target.value;
  engine.settings.preset = val;
  if (val.startsWith('saved:') && appConfig.savedRigs?.[val.slice(6)]) {
    engine.fixtures = appConfig.savedRigs[val.slice(6)].map(f => ({ ...f }));
    engine.act.fill(1);
    appConfig.customFixtures = engine.fixtures.map(f => ({ ...f }));
  } else {
    engine.loadRigPreset(val);
    appConfig.customFixtures = null;
  }
  updateDeleteRigBtn();
  wsSend({ type: 'save_config', show: engine.settings, customFixtures: appConfig.customFixtures });
  sendRigUpdate();
});

document.getElementById('saveRigBtn').addEventListener('click', () => {
  const curVal = document.getElementById('rigPresetSelect').value;
  const defaultName = curVal.startsWith('saved:') ? curVal.slice(6) : 'Eigenes Rig';
  const name = window.prompt('Name für dieses Rig:', defaultName);
  if (!name || !name.trim()) return;
  const cleanName = name.trim();
  const clean = engine.fixtures.map(f => ({
    t: f.t,
    x: Number(f.x.toFixed(4)),
    y: Number(f.y.toFixed(4)),
    a: Math.round(f.a),
  }));
  if (!appConfig.savedRigs) appConfig.savedRigs = {};
  appConfig.savedRigs[cleanName] = clean;
  appConfig.customFixtures = clean;
  engine.settings.preset = `saved:${cleanName}`;
  rebuildRigPresetOptions();
  document.getElementById('rigPresetSelect').value = engine.settings.preset;
  updateDeleteRigBtn();
  wsSend({
    type: 'save_config',
    show: engine.settings,
    customFixtures: clean,
    savedRigs: appConfig.savedRigs,
  });
  sendRigUpdate();
  showToast(`Rig „${cleanName}“ dauerhaft gespeichert!`);
});

document.getElementById('deleteRigBtn').addEventListener('click', () => {
  const val = document.getElementById('rigPresetSelect').value;
  if (!val.startsWith('saved:')) return;
  const name = val.slice(6);
  delete appConfig.savedRigs[name];
  appConfig.customFixtures = null;
  engine.settings.preset = 'mobile_dj';
  engine.loadRigPreset('mobile_dj');
  rebuildRigPresetOptions();
  document.getElementById('rigPresetSelect').value = 'mobile_dj';
  updateDeleteRigBtn();
  wsSend({
    type: 'save_config',
    show: engine.settings,
    customFixtures: null,
    savedRigs: appConfig.savedRigs,
  });
  sendRigUpdate();
  showToast(`Rig „${name}“ gelöscht`);
});

document.getElementById('chkCam').addEventListener('change', async (e) => {
  try {
    await renderer.toggleWebcam(e.target.checked, false);
  } catch (err) {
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
  visualWindow = window.open('/visual', 'taktlux_visual', 'width=1280,height=720,menubar=no,toolbar=no,location=no');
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
// Interactive Rig Editor on Preview Canvas
// ---------------------------------------------------------------------------
let dragIdx = -1;
const editBtn = document.getElementById('toggleEditBtn');
const editChip = document.getElementById('editHintChip');

editBtn.addEventListener('click', () => {
  renderer.editMode = !renderer.editMode;
  editBtn.classList.toggle('btn-active', renderer.editMode);
  editBtn.textContent = renderer.editMode ? 'Edit beenden' : 'Rig bearbeiten';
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
  renderer.selectedIdx = idx;
  dragIdx = idx;
  if (idx >= 0) canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!renderer.editMode || dragIdx < 0) return;
  const { x, y } = canvasNormCoords(e);
  engine.fixtures[dragIdx].x = Math.max(0.02, Math.min(0.98, x));
  engine.fixtures[dragIdx].y = Math.max(0.03, Math.min(0.92, y));
  sendRigUpdate();
});

canvas.addEventListener('pointerup', () => {
  if (dragIdx >= 0) persistCustomFixtures(true);
  dragIdx = -1;
});

canvas.addEventListener('contextmenu', (e) => {
  if (!renderer.editMode) return;
  e.preventDefault();
  const { x, y } = canvasNormCoords(e);
  const idx = findFixtureNear(x, y);
  if (idx >= 0) {
    engine.fixtures.splice(idx, 1);
    renderer.selectedIdx = -1;
  } else {
    const t = Number(addFxTypeSelect.value) || 0;
    engine.fixtures.push({ t, x, y, a: y > 0.55 ? 270 : 90 });
    renderer.selectedIdx = engine.fixtures.length - 1;
  }
  sendRigUpdate();
  persistCustomFixtures(true);
});

canvas.addEventListener('wheel', (e) => {
  if (!renderer.editMode || renderer.selectedIdx < 0) return;
  e.preventDefault();
  const f = engine.fixtures[renderer.selectedIdx];
  f.a = (f.a + (e.deltaY > 0 ? 15 : -15) + 360) % 360;
  sendRigUpdate();
  persistCustomFixtures(false);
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
function triggerNewSong() {
  if (engine.settings.palette !== -1) {
    engine.settings.palette = -1;
    persistShowConfig();
  }
  engine.newSong('manual');
  renderColorMixer();
  renderPalettes();
}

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
// Engine Event Hooks -> OS2L Beat Sync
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
// Main 60 FPS Render & Hardware Dispatch Loop
// ---------------------------------------------------------------------------
const beatLed = document.getElementById('beatLed');
const bpmVal = document.getElementById('bpmVal');
const phaseBadge = document.getElementById('phaseBadge');
const meterEnergy = document.getElementById('meterEnergy');
const meterBass = document.getElementById('meterBass');
const meterBuild = document.getElementById('meterBuild');
const previewStatus = document.getElementById('previewStatus');
const midiTxCount = document.getElementById('midiTxCount');

let lastTime = performance.now();
function tick(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  const frame = engine.step(dt);

  // 1. Render preview canvas
  renderer.render(frame, engine.fixtures);

  // 2. Update HUD telemetry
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

  const visCount = latestHwStatus?.visualClients || 0;
  const modeStr = engine.audioMode === 'system' ? 'System-Audio'
    : engine.audioMode === 'mic' ? 'Line-In'
    : `Demo ${engine.demoBpm} BPM`;
  const moveStr = frame.movePatternName ? ` • ${frame.movePatternName}` : '';
  previewStatus.textContent = `${modeStr}${moveStr} • Visual-Clients: ${visCount}`;

  // 3. Drive Wolfmix MK2 MIDI Controller
  if (midiCtrl) {
    midiCtrl.onShowFrame(frame);
    midiTxCount.textContent = `Notes: ${midiCtrl.notesSent} • Clock: ${midiCtrl.clockPulses}`;
  }

  // 4. Compute 512-ch DMX Universe & update mini monitor + transmit (~35 Hz)
  if (appConfig) {
    const univ = dmxEngine.compute(frame, appConfig.dmxPatch);
    for (let i = 0; i < 32; i++) {
      dmxMiniBars[i].style.height = `${Math.max(4, Math.round((univ[i] / 255) * 100))}%`;
    }
    if (now - lastDmxSent >= 28 && (appConfig.artnet?.enabled || latestHwStatus?.usbdmx?.connected)) {
      lastDmxSent = now;
      wsSend({ type: 'dmx_frame', dmx: dmxEngine.toBase64() });
    }
  }

  // 5. Relay frame to Fullscreen Visual / OBS Browser Source (~45-60 Hz)
  if (visCount > 0 && now - lastWsFrameSent >= 18) {
    lastWsFrameSent = now;
    wsSend({ type: 'frame', frame });
  }

  requestAnimationFrame(tick);
}

loadConfig().then(() => requestAnimationFrame(tick));
