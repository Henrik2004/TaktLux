/**
 * TAKTLUX — Hardware Bridges UI (Wolfmix MIDI Learn, OS2L, Art-Net, sACN & USB-DMX)
 */

import { t } from '../i18n.js';
import { escHtml } from './ui-helpers.js';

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

export function initHardwareUI({
  getAppConfig,
  getMidiCtrl,
  getLatestHwStatus,
  wsSend,
  persistMidiConfig,
  showToast,
}) {
  function updateMidiStatusUI() {
    const midiCtrl = getMidiCtrl();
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

  function renderMidiPorts(ports) {
    const appConfig = getAppConfig();
    const sel = document.getElementById('midiPortSelect');
    if (!ports.length) {
      sel.innerHTML = '<option value="">Kein USB-MIDI-Interface erkannt</option>';
    } else {
      sel.innerHTML = ports.map(p => `<option value="${escHtml(p.name)}">${escHtml(p.name)}</option>`).join('');
      if (appConfig?.midi?.portName && ports.some(p => p.name === appConfig.midi.portName)) {
        sel.value = appConfig.midi.portName;
      }
    }
    updateMidiStatusUI();
  }

  function renderMidiTables() {
    const appConfig = getAppConfig();
    const nBox = document.getElementById('midiNotesTable');
    nBox.innerHTML = '';
    for (const [key, label] of MIDI_NOTE_SLOTS) {
      const row = document.createElement('div');
      row.className = 'midi-row';
      row.innerHTML = `<span>${escHtml(label)}</span>`;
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
        const midiCtrl = getMidiCtrl();
        if (midiCtrl?.learnNote(key)) showToast(`MIDI Note ${inp.value} gesendet (${label})`);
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
      row.innerHTML = `<span>${escHtml(label)}</span>`;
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
        const midiCtrl = getMidiCtrl();
        if (midiCtrl?.learnCC(key)) showToast(`MIDI CC ${inp.value} Sweep gesendet (${label})`);
        else showToast('Bitte zuerst ein USB-MIDI-Interface wählen!');
      });
      row.append(inp, btn);
      cBox.appendChild(row);
    }
  }

  function updateHwStatusUI(st) {
    if (!st) return;
    const appConfig = getAppConfig();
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
        ? ports.map(p => `<option value="${escHtml(p)}">${escHtml(p)}</option>`).join('')
        : '<option value="">Kein COM</option>';
      if (prevVal && ports.includes(prevVal)) comSel.value = prevVal;
    }
  }

  document.getElementById('midiPortSelect')?.addEventListener('change', (e) => {
    getMidiCtrl()?.updateConfig({ portName: e.target.value });
    persistMidiConfig();
    updateMidiStatusUI();
  });
  document.getElementById('midiChannel')?.addEventListener('change', (e) => {
    getMidiCtrl()?.updateConfig({ channel: Number(e.target.value) || 1 });
    persistMidiConfig();
    updateMidiStatusUI();
  });
  document.getElementById('midiEnableBtn')?.addEventListener('click', () => {
    const midiCtrl = getMidiCtrl();
    if (!midiCtrl) return;
    midiCtrl.updateConfig({ enabled: !midiCtrl.config.enabled });
    persistMidiConfig();
    updateMidiStatusUI();
  });
  document.getElementById('chkMidiClock')?.addEventListener('change', (e) => {
    getMidiCtrl()?.updateConfig({ sendClock: e.target.checked });
    persistMidiConfig();
  });
  document.getElementById('chkMidiPresets')?.addEventListener('change', (e) => {
    getMidiCtrl()?.updateConfig({ sendPresets: e.target.checked });
    persistMidiConfig();
  });
  document.getElementById('chkMidiDimmers')?.addEventListener('change', (e) => {
    getMidiCtrl()?.updateConfig({ sendDimmers: e.target.checked });
    persistMidiConfig();
  });

  document.getElementById('os2lToggleBtn')?.addEventListener('click', () => {
    const appConfig = getAppConfig();
    appConfig.os2l = {
      enabled: !appConfig.os2l.enabled,
      host: document.getElementById('os2lHost').value.trim() || '127.0.0.1',
      port: Number(document.getElementById('os2lPort').value) || 5000,
    };
    wsSend({ type: 'hw_config', os2l: appConfig.os2l });
  });

  document.getElementById('scanComBtn')?.addEventListener('click', () => {
    wsSend({ type: 'scan_ports' });
    showToast('Suche nach COM-Ports...');
  });

  document.getElementById('usbDmxToggleBtn')?.addEventListener('click', () => {
    const appConfig = getAppConfig();
    const isConn = getLatestHwStatus()?.usbdmx?.connected;
    const port = document.getElementById('comPortSelect').value;
    const protocol = document.getElementById('dmxProtoSelect').value;
    if (!isConn && !port) {
      showToast('Kein COM-Port ausgewählt. USB-DMX-Kabel anstecken & COM suchen.');
      return;
    }
    appConfig.usbdmx = { enabled: !isConn, port, protocol };
    wsSend({ type: 'hw_config', usbdmx: appConfig.usbdmx });
  });

  document.getElementById('artnetToggleBtn')?.addEventListener('click', () => {
    const appConfig = getAppConfig();
    appConfig.artnet = {
      enabled: !appConfig.artnet.enabled,
      host: document.getElementById('artnetHost').value.trim() || '255.255.255.255',
      port: 6454,
      universe: Number(document.getElementById('artnetUniv').value) || 0,
    };
    wsSend({ type: 'hw_config', artnet: appConfig.artnet });
  });

  document.getElementById('sacnToggleBtn')?.addEventListener('click', () => {
    const appConfig = getAppConfig();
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

  return {
    renderMidiPorts,
    updateMidiStatusUI,
    renderMidiTables,
    updateHwStatusUI,
  };
}
