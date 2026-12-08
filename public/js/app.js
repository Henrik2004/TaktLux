/**
 * TAKTLUX — Live DJ Dashboard Controller
 * Unified Stage=DMX Rig, Custom Fixture Builder, OFL/QXF Importer,
 * 1-3 Live Color Mixer, Web-Worker Background Ticker, Wolfmix MIDI/OS2L & USB-DMX/Art-Net.
 */

'use strict';

import { ShowEngine, FX_TYPES, MOVE_PATTERNS, COLOR_FX_PATTERNS, COLOR_FX_MIX_MODES, COLOR_FX_MAX_COLORS, IDLE_MODES, IDLE_COLORS, buildPresetRig } from './show-engine.js';
import { ShowDesk } from './show-desk.js';
import { StageRenderer, BACKDROP_PATTERNS } from './visual-renderer.js';
import { WolfmixMidiController, DmxUniverseEngine } from './hardware-bridges.js';
import { getLang, setLang, t, applyI18n } from './i18n.js';
import { renderQrSvg } from './qrcode.js';
import {
  CHANNEL_ROLES,
  profileChannelCount,
  normalizeFixtureInstance,
  detectDmxCollisions,
  findNextFreeAddress,
  migrateLegacyConfig,
  snapStageCoords,
  mirrorFixtureLR,
  autoPatchRig,
  alignFixturesY,
  distributeFixturesX,
} from './fixture-library.js';
import { BrowserAudioCapture } from './modules/audio-capture.js';
import {
  escHtml,
  createToastController,
  copyTextReliable,
  initDialogLightDismiss,
  initWakeLock,
  createAuthController,
} from './modules/ui-helpers.js';
import { initLiveCuesAndColorsUI } from './modules/live-cues-colors-ui.js';
import { initHardwareUI } from './modules/hardware-ui.js';
import { initFixtureBuilderUI } from './modules/fixture-builder-ui.js';
import { initShowDeskUI } from './modules/show-desk-ui.js';

const engine = new ShowEngine();
const audioCapture = new BrowserAudioCapture();
engine.attachAudioCapture(audioCapture);
const showDesk = new ShowDesk();
const canvas = document.getElementById('previewCanvas');
const renderer = new StageRenderer(canvas);
const dmxEngine = new DmxUniverseEngine();
let midiCtrl = null;
let appConfig = null;
let profileMap = {};
let customProfiles = {};
let ws = null;
let isMasterClient = true;
let remoteClientsCount = 0;
let latestNetworkInfo = null;
let selectedLanUrl = '';
const preferRemoteMode = new URLSearchParams(location.search).get('remote') === '1';
let lastWsFrameSent = 0;
let lastDmxSent = 0;
let latestFrame = null;
let selectedFixtureId = null;
let appMode = 'live'; // 'live' | 'editor'
let editorTab = 'library'; // 'library' | 'inspector' | 'patch'
let explorerCategory = 'all';
let explorerQuery = '';
let draggingProfileId = null;
const rigUndoStack = [];
const MAX_UNDO = 30;

// ---------------------------------------------------------------------------
// Toast Helper (delegated to modules/ui-helpers.js)
// ---------------------------------------------------------------------------
const showToast = createToastController(document.getElementById('toast'));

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
    renderFixtureExplorer();
    renderUnifiedDmxList();
    renderFixtureInspector();
    if (latestHwStatus) updateHwStatusUI(latestHwStatus);
    if (latestNetworkInfo) renderLanDialog(latestNetworkInfo);
    updateLanButtonBadge();
    renderLiveCues();
    syncShowRunUI();
  }
}
langToggleBtn.addEventListener('click', () => {
  setLang(getLang() === 'de' ? 'en' : 'de');
  syncLanguageUI();
  showToast(getLang() === 'en' ? 'Language switched to English' : 'Sprache auf Deutsch umgestellt');
});
syncLanguageUI();

// ---------------------------------------------------------------------------
// Primary Top-Level Navigation (LIVE | SHOW | EDITOR) & Editor Tabs
// ---------------------------------------------------------------------------
const workspaceEl = document.getElementById('workspace');
const stageCardEl = document.getElementById('stageCard');
const stageCollapseBtn = document.getElementById('stageCollapseBtn');
const modeNavBtns = document.querySelectorAll('.mode-nav-btn');

const stageCollapsedByMode = {
  live: localStorage.getItem('taktlux_stage_collapsed_live') === '1',
  show: localStorage.getItem('taktlux_stage_collapsed_show') !== '0', // default collapsed in SHOW for max console space
};

function syncStageCollapseUI() {
  if (!stageCardEl || !stageCollapseBtn) return;
  const collapsed = appMode !== 'editor' && Boolean(stageCollapsedByMode[appMode]);
  stageCardEl.classList.toggle('collapsed', collapsed);
  stageCollapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  stageCollapseBtn.textContent = collapsed ? t('stage.expand') : t('stage.collapse');
}

stageCollapseBtn?.addEventListener('click', () => {
  if (appMode === 'editor') return;
  stageCollapsedByMode[appMode] = !stageCollapsedByMode[appMode];
  try {
    localStorage.setItem(`taktlux_stage_collapsed_${appMode}`, stageCollapsedByMode[appMode] ? '1' : '0');
  } catch (_) {}
  syncStageCollapseUI();
});
syncStageCollapseUI();
const edTabBtns = document.querySelectorAll('.ed-tab-btn');
const edTabPanes = document.querySelectorAll('.ed-tab-pane');
const setupTabBtns = document.querySelectorAll('.setup-tab-btn');
const setupTabPanes = document.querySelectorAll('.setup-tab-pane');

function setSetupTab(tab) {
  const valid = (tab === 'audio' || tab === 'stage' || tab === 'wolfmix') ? tab : 'dmx';
  setupTabBtns.forEach(b => b.setAttribute('aria-selected', b.dataset.setuptab === valid ? 'true' : 'false'));
  setupTabPanes.forEach(p => p.classList.toggle('active', p.id === `setuptab-${valid}`));
}

setupTabBtns.forEach(btn => {
  btn.addEventListener('click', () => setSetupTab(btn.dataset.setuptab));
});

function setEditorTab(tab) {
  editorTab = (tab === 'inspector' || tab === 'patch') ? tab : 'library';
  edTabBtns.forEach(b => b.setAttribute('aria-selected', b.dataset.edtab === editorTab ? 'true' : 'false'));
  edTabPanes.forEach(p => p.classList.toggle('active', p.id === `edtab-${editorTab}`));
}

edTabBtns.forEach(btn => {
  btn.addEventListener('click', () => setEditorTab(btn.dataset.edtab));
});

let lastControlMode = 'live';

function setAppMode(nextMode, fromRemoteSync = false) {
  appMode = (nextMode === 'editor' || nextMode === 'show' || nextMode === 'setup') ? nextMode : 'live';
  if (appMode === 'live' || appMode === 'show') {
    lastControlMode = appMode;
    if (!fromRemoteSync) {
      if (isRemoteSyncMode()) sendRemoteCmd('set_control_mode', { mode: appMode });
      else pushSyncState(true);
    }
  }
  workspaceEl.dataset.mode = appMode;
  document.body.dataset.mode = appMode;
  modeNavBtns.forEach(btn => {
    const active = btn.dataset.mode === appMode;
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  renderer.editMode = appMode === 'editor';
  if (appMode !== 'editor') {
    dmxEngine.clearTestPose();
    renderer.dropPreview = null;
  }
  if (appMode === 'editor') {
    renderFixtureExplorer();
    renderUnifiedDmxList();
    renderFixtureInspector();
    updateEditorToolbarState();
  } else if (appMode === 'show') {
    showDesk.syncFixtures(engine.fixtures);
    renderShowDeskAll();
  } else if (appMode === 'setup') {
    renderUnifiedDmxList();
  }
  syncStageCollapseUI();
}

modeNavBtns.forEach(btn => {
  btn.addEventListener('click', () => setAppMode(btn.dataset.mode));
});

document.getElementById('openEditorFromSetupBtn').addEventListener('click', () => setAppMode('editor'));
document.getElementById('openEditorFromDmxBtn').addEventListener('click', () => { setAppMode('editor'); setEditorTab('patch'); });
document.getElementById('inspEmptyGoLibraryBtn').addEventListener('click', () => setEditorTab('library'));

// ---------------------------------------------------------------------------
// Native Dialog Setup & Light-Dismiss Fallback (modern-web-guidance: dialog)
// ---------------------------------------------------------------------------
const guideDialog = document.getElementById('setupGuideDialog');
const builderDialog = document.getElementById('fixtureBuilderDialog');
const lanDialog = document.getElementById('lanAccessDialog');
const { fetchAuthStatus, promptForAuthPin, ensureAuthenticated } = createAuthController({
  dialog: document.getElementById('authPinDialog'),
  form: document.getElementById('authPinForm'),
  input: document.getElementById('authPinInput'),
  errorEl: document.getElementById('authPinError'),
  t,
});

function updateLanButtonBadge() {
  const btn = document.getElementById('openLanBtn');
  if (!btn) return;
  const baseLabel = t('top.lan');
  btn.textContent = remoteClientsCount > 0 ? `${baseLabel} (${remoteClientsCount})` : baseLabel;
  btn.classList.toggle('btn-active', remoteClientsCount > 0 || !isMasterClient);
}

function renderLanDialog(info) {
  if (!info) return;
  latestNetworkInfo = info;
  const dot = document.getElementById('lanStatusDot');
  const txt = document.getElementById('lanStatusText');
  const qrBox = document.getElementById('lanQrBox');
  const primaryEl = document.getElementById('lanPrimaryUrl');
  const altBlock = document.getElementById('lanAltBlock');
  const altList = document.getElementById('lanAltList');

  if (dot) dot.className = 'status-dot ' + (info.lanEnabled ? 'ok' : 'warn');
  if (txt) {
    txt.textContent = info.lanEnabled
      ? t('lan.status_ready', { n: remoteClientsCount })
      : t('lan.status_local_only');
  }

  const urls = Array.isArray(info.urls) ? info.urls : [];
  if (!selectedLanUrl || !urls.some(u => u.url === selectedLanUrl)) {
    selectedLanUrl = info.primaryUrl || location.origin;
  }
  const authEnabled = Boolean(info.authEnabled);
  const authToken = authEnabled && info.token ? String(info.token) : '';
  const qrTargetUrl = authToken ? `${selectedLanUrl}/?token=${encodeURIComponent(authToken)}` : selectedLanUrl;

  if (primaryEl) primaryEl.textContent = selectedLanUrl;

  const authToggle = document.getElementById('lanAuthToggle');
  const pinRow = document.getElementById('lanPinRow');
  const pinCode = document.getElementById('lanPinCode');
  if (authToggle) authToggle.checked = authEnabled;
  if (pinRow) pinRow.hidden = !authEnabled;
  if (pinCode) {
    const rawPin = String(info.pin || '');
    pinCode.textContent = rawPin.length === 6 ? `${rawPin.slice(0, 3)} ${rawPin.slice(3)}` : (rawPin || '------');
  }

  if (qrBox) {
    try {
      qrBox.innerHTML = renderQrSvg(qrTargetUrl);
    } catch (_) {
      qrBox.textContent = qrTargetUrl;
    }
  }

  if (altBlock && altList) {
    const visibleUrls = urls.filter(u => !u.isVirtual);
    const listToShow = visibleUrls.length > 1 ? visibleUrls : (urls.length > 1 ? urls : []);
    if (listToShow.length > 1) {
      altBlock.hidden = false;
      altList.innerHTML = '';
      for (const item of listToShow) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn-sm' + (item.url === selectedLanUrl ? ' btn-active' : '');
        b.textContent = `${item.name}: ${item.ip}`;
        b.addEventListener('click', () => {
          selectedLanUrl = item.url;
          renderLanDialog(latestNetworkInfo);
        });
        altList.appendChild(b);
      }
    } else {
      altBlock.hidden = true;
    }
  }
}

async function openLanAccessDialog() {
  try {
    const res = await fetch('/api/network');
    if (res.ok) {
      const info = await res.json();
      renderLanDialog(info);
    }
  } catch (_) {
    if (latestNetworkInfo) renderLanDialog(latestNetworkInfo);
  }
  lanDialog.showModal();
}

document.getElementById('openLanBtn').addEventListener('click', openLanAccessDialog);
document.getElementById('openGuideBtn').addEventListener('click', () => guideDialog.showModal());
document.getElementById('openBuilderBtn').addEventListener('click', () => fixtureBuilderUI.openFixtureBuilder('custom'));
document.getElementById('openImportBtn').addEventListener('click', () => fixtureBuilderUI.openFixtureBuilder('ofl'));

document.getElementById('lanCopyPrimaryBtn').addEventListener('click', async () => {
  const base = selectedLanUrl || latestNetworkInfo?.primaryUrl || location.origin;
  const tok = latestNetworkInfo?.authEnabled && latestNetworkInfo?.token ? `?token=${encodeURIComponent(latestNetworkInfo.token)}` : '';
  const url = `${base}${tok ? '/' + tok : ''}`;
  await copyTextReliable(url);
  showToast(t('lan.copied', { url: base }));
});
document.getElementById('lanCopyBackdropBtn').addEventListener('click', async () => {
  const base = selectedLanUrl || latestNetworkInfo?.primaryUrl || location.origin;
  const tok = latestNetworkInfo?.authEnabled && latestNetworkInfo?.token ? `?token=${encodeURIComponent(latestNetworkInfo.token)}` : '';
  const url = `${base}/backdrop${tok}`;
  await copyTextReliable(url);
  showToast(t('lan.copied', { url: `${base}/backdrop` }));
});
document.getElementById('lanCopyVisualBtn').addEventListener('click', async () => {
  const base = selectedLanUrl || latestNetworkInfo?.primaryUrl || location.origin;
  const tok = latestNetworkInfo?.authEnabled && latestNetworkInfo?.token ? `?token=${encodeURIComponent(latestNetworkInfo.token)}` : '';
  const url = `${base}/visual${tok}`;
  await copyTextReliable(url);
  showToast(t('lan.copied', { url: `${base}/visual` }));
});
document.getElementById('lanCopyPinBtn').addEventListener('click', async () => {
  const pin = String(latestNetworkInfo?.pin || '');
  if (!pin) return;
  await copyTextReliable(pin);
  showToast(t('lan.pin_copied', { pin }));
});
document.getElementById('lanRotatePinBtn').addEventListener('click', async () => {
  try {
    const res = await fetch('/api/auth/rotate', { method: 'POST' });
    if (res.ok) {
      const netRes = await fetch('/api/network');
      if (netRes.ok) renderLanDialog(await netRes.json());
      showToast(t('lan.pin_rotated'));
    }
  } catch (_) {}
});
document.getElementById('lanAuthToggle').addEventListener('change', async (e) => {
  const enabled = Boolean(e.target.checked);
  try {
    const res = await fetch('/api/auth/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) {
      const netRes = await fetch('/api/network');
      if (netRes.ok) renderLanDialog(await netRes.json());
      showToast(enabled ? t('lan.auth_enabled') : t('lan.auth_disabled'));
    }
  } catch (_) {}
});
document.getElementById('lanCopyFirewallBtn').addEventListener('click', async () => {
  const port = latestNetworkInfo?.port || location.port || 8765;
  const cmd = `New-NetFirewallRule -DisplayName "TaktLux WLAN (Port ${port})" -Direction Inbound -Protocol TCP -LocalPort ${port} -Profile Private -Action Allow`;
  await copyTextReliable(cmd);
  showToast(t('lan.firewall_copied'));
});

initWakeLock(document.getElementById('wakeLockBtn'), t, showToast);
initDialogLightDismiss([guideDialog, builderDialog, lanDialog]);

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
const tabBtns = document.querySelectorAll('.tab-btn[data-tab]');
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

const inspVisualType = document.getElementById('inspVisualType');
const bldVisualType = document.getElementById('bldVisualType');
FX_TYPES.forEach(ft => {
  const o1 = document.createElement('option');
  o1.value = ft.code;
  o1.textContent = ft.label;
  inspVisualType.appendChild(o1);

  const o2 = document.createElement('option');
  o2.value = ft.code;
  o2.textContent = `Visual: ${ft.label}`;
  bldVisualType.appendChild(o2);
});

const backdropPatternSelect = document.getElementById('backdropPatternSelect');
backdropPatternSelect.innerHTML = '<option value="-1">Automatisch (wechselt mit Look)</option>' +
  BACKDROP_PATTERNS.map((name, i) => `<option value="${i}">${i + 1}. ${escHtml(name)}</option>`).join('');
backdropPatternSelect.addEventListener('change', () => {
  engine.settings.backdropPattern = Number(backdropPatternSelect.value);
  persistShowConfig();
});

const movePatternSelect = document.getElementById('movePatternSelect');
movePatternSelect.innerHTML = '<option value="-1">Automatisch (wechselt mit Look)</option>' +
  MOVE_PATTERNS.map((name, i) => `<option value="${i}">${i + 1}. ${escHtml(name)}</option>`).join('');
movePatternSelect.addEventListener('change', () => {
  engine.settings.movePattern = Number(movePatternSelect.value);
  persistShowConfig();
});

const colorFxSelect = document.getElementById('colorFxSelect');
colorFxSelect.innerHTML = '<option value="-1">Automatisch (wechselt mit Look)</option>' +
  COLOR_FX_PATTERNS.map((name, i) => `<option value="${i}">${i + 1}. ${escHtml(name)}</option>`).join('');
colorFxSelect.addEventListener('change', () => {
  engine.settings.colorFx = Number(colorFxSelect.value);
  persistShowConfig();
});

const colorFxMixSelect = document.getElementById('colorFxMixSelect');
colorFxMixSelect.innerHTML = COLOR_FX_MIX_MODES.map(m => `<option value="${escHtml(m.id)}">${escHtml(m.label)}</option>`).join('');
colorFxMixSelect.addEventListener('change', () => {
  engine.settings.colorFxMix = colorFxMixSelect.value;
  persistShowConfig();
});

const colorFxMaxColorsSelect = document.getElementById('colorFxMaxColorsSelect');
colorFxMaxColorsSelect.innerHTML = COLOR_FX_MAX_COLORS.map(m => `<option value="${m.id}">${escHtml(m.label)}</option>`).join('');
colorFxMaxColorsSelect.addEventListener('change', () => {
  engine.settings.colorFxMaxColors = Number(colorFxMaxColorsSelect.value);
  persistShowConfig();
});

const idleModeSelect = document.getElementById('idleModeSelect');
const idleColorSelect = document.getElementById('idleColorSelect');
const idleColorRow = document.getElementById('idleColorRow');
idleModeSelect.innerHTML = IDLE_MODES.map(m => `<option value="${escHtml(m.id)}">${escHtml(m.label)}</option>`).join('');
idleColorSelect.innerHTML = IDLE_COLORS.map(c => `<option value="${escHtml(c.id)}">${escHtml(c.label)}</option>`).join('');
function syncIdleColorRow() {
  idleColorRow.style.display = (engine.settings.idleMode === 'static') ? 'flex' : 'none';
}
idleModeSelect.addEventListener('change', () => {
  engine.settings.idleMode = idleModeSelect.value;
  syncIdleColorRow();
  persistShowConfig();
});
idleColorSelect.addEventListener('change', () => {
  engine.settings.idleColor = idleColorSelect.value;
  persistShowConfig();
});

function populateProfileSelects() {
  const sel = document.getElementById('inspProfile');
  const entries = Object.values(profileMap).sort((a, b) => {
    if (Boolean(a.builtin) !== Boolean(b.builtin)) return a.builtin ? 1 : -1;
    return `${a.manufacturer} ${a.name}`.localeCompare(`${b.manufacturer} ${b.name}`);
  });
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
  renderFixtureExplorer();
}

// ---------------------------------------------------------------------------
// Live Cues & 1-3 Color Mixer (delegated to modules/live-cues-colors-ui.js)
// ---------------------------------------------------------------------------
const { renderLiveCues, recallLiveCue, renderColorMixer, renderPalettes } = initLiveCuesAndColorsUI({
  engine,
  getAppConfig: () => appConfig,
  wsSend,
  showToast,
  syncShowControlsFromEngine,
  persistShowConfig,
});

// ---------------------------------------------------------------------------
// WebSocket Connection & Master / Wi-Fi Remote Synchronization
// ---------------------------------------------------------------------------
let latestHwStatus = null;
let syncPushTimer = null;
let deskRemoteTimer = null;
let deskLastLocalEditMs = 0;

function notifyDeskChanged(immediate = false) {
  deskLastLocalEditMs = performance.now();
  if (isRemoteSyncMode()) {
    const sendNow = () => {
      sendRemoteCmd('desk_sync', { state: showDesk.exportState(), activeMode: 'show' });
    };
    clearTimeout(deskRemoteTimer);
    if (immediate) sendNow();
    else deskRemoteTimer = setTimeout(sendNow, 30);
  } else {
    pushSyncState(immediate);
  }
}

function wsSend(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function isRemoteSyncMode() {
  return Boolean(ws && ws.readyState === WebSocket.OPEN && !isMasterClient);
}

function sendRemoteCmd(cmd, payload = {}) {
  wsSend({ type: 'remote_cmd', cmd, ...payload });
}

function sendRigUpdate() {
  wsSend({
    type: 'rig',
    fixtures: engine.fixtures,
    logoUrl: appConfig?.logoUrl || '',
  });
}

function updateRoleUI() {
  const pill = document.getElementById('remoteModePill');
  if (pill) pill.hidden = isMasterClient;
  document.body.dataset.remote = isMasterClient ? 'false' : 'true';
  updateLanButtonBadge();
}

function syncShowControlsFromEngine() {
  backdropPatternSelect.value = String(engine.settings.backdropPattern ?? -1);
  movePatternSelect.value = String(engine.settings.movePattern ?? -1);
  colorFxSelect.value = String(engine.settings.colorFx ?? -1);
  colorFxMixSelect.value = engine.settings.colorFxMix || 'mixed';
  colorFxMaxColorsSelect.value = String(engine.settings.colorFxMaxColors ?? 3);
  idleModeSelect.value = engine.settings.idleMode || 'chill';
  idleColorSelect.value = engine.settings.idleColor || 'auto';
  syncIdleColorRow();
  syncSlider('slIntensity', 'outIntensity', Math.round((engine.settings.intensity ?? 1) * 100));
  syncSlider('slHaze', 'outHaze', Math.round((engine.settings.haze ?? 0.65) * 100));
  syncSlider('slStrobeAmt', 'outStrobeAmt', Math.round((engine.settings.strobeAmt ?? 0.55) * 100));
  syncSlider('slMoveSpeed', 'outMoveSpeed', Math.round((engine.settings.moveSpeed ?? 0.6) * 100));
  syncSlider('slMoveSize', 'outMoveSize', Math.round((engine.settings.moveSize ?? 0.6) * 100));
  syncSlider('slColorFxSpeed', 'outColorFxSpeed', Math.round((engine.settings.colorFxSpeed ?? 1.0) * 100));
  syncSlider('slSens', 'outSens', Math.round((engine.settings.sensitivity ?? 0.55) * 100));
  syncSlider('slReflect', 'outReflect', Math.round((engine.settings.reflect ?? 0.6) * 100));

  document.getElementById('chkLedwall').checked = engine.settings.ledwall !== false;
  document.getElementById('chkTruss').checked = engine.settings.truss !== false;
  document.getElementById('chkBooth').checked = engine.settings.booth !== false;
  document.getElementById('chkCrowd').checked = engine.settings.crowd !== false;
  document.getElementById('chkStrobe').checked = engine.settings.strobeEn !== false;
  document.getElementById('lockBpmBtn').classList.toggle('btn-active', Boolean(engine.settings.bpmLock));

  renderColorMixer();
  renderPalettes();
}

function pushSyncState(immediate = false) {
  if (!isMasterClient || !ws || ws.readyState !== WebSocket.OPEN) return;
  const sendNow = () => {
    wsSend({
      type: 'sync_state',
      controlMode: lastControlMode,
      running: Boolean(engine.running),
      audioMode: engine.audioMode || 'demo',
      demoBpm: engine.demoBpm || 128,
      bpm: engine.bpm,
      bpmLock: Boolean(engine.settings.bpmLock),
      blackout: Boolean(engine.blackout),
      freeze: Boolean(engine.freeze),
      holdStrobe: Boolean(engine.holdStrobe),
      holdBlinder: Boolean(engine.holdBlinder),
      testScene: engine.testScene || 'off',
      settings: { ...engine.settings },
      desk: showDesk.exportState(),
      deskScenes: showDesk.scenes,
    });
  };
  clearTimeout(syncPushTimer);
  if (immediate) sendNow();
  else syncPushTimer = setTimeout(sendNow, 35);
}

function applySyncState(st) {
  if (!st || isMasterClient) return;
  if (st.controlMode === 'show' || st.controlMode === 'live') {
    lastControlMode = st.controlMode;
  }
  engine.running = Boolean(st.running);
  engine.audioMode = st.audioMode || 'demo';
  engine.demoBpm = Number(st.demoBpm) || 128;
  if (Number.isFinite(st.bpm)) {
    engine.bpm = st.bpm;
    engine.period = 60 / Math.max(40, st.bpm);
  }
  engine.blackout = Boolean(st.blackout);
  engine.freeze = Boolean(st.freeze);
  engine.holdStrobe = Boolean(st.holdStrobe);
  engine.holdBlinder = Boolean(st.holdBlinder);
  engine.testScene = st.testScene || 'off';
  if (st.settings && typeof st.settings === 'object') {
    Object.assign(engine.settings, st.settings);
  }
  if (typeof st.bpmLock === 'boolean') {
    engine.settings.bpmLock = st.bpmLock;
  }

  padBlackout.classList.toggle('active', engine.blackout);
  padFreeze.classList.toggle('active', engine.freeze);
  padStrobe.classList.toggle('active', engine.holdStrobe);
  padBlinder.classList.toggle('active', engine.holdBlinder);
  syncShowRunUI();
  setAudioButtons(engine.audioMode);
  syncShowControlsFromEngine();

  const syncedScenes = Array.isArray(st.deskScenes) ? st.deskScenes : st.concertScenes;
  if (Array.isArray(syncedScenes) && syncedScenes.length) {
    showDesk.loadScenes(syncedScenes);
    if (appMode === 'show') renderDeskScenes();
  }
  if (st.desk && typeof st.desk === 'object' && (performance.now() - deskLastLocalEditMs > 280)) {
    showDesk.importState(st.desk);
    if (appMode === 'show') {
      syncDeskActionButtons();
      renderDeskScenes();
      updateDeskFixtureTileVisuals();
      const draggingRange = document.activeElement?.tagName === 'INPUT' && document.activeElement?.type === 'range';
      if (!draggingRange) {
        renderDeskGroupFaders();
        syncDeskProgrammerFromSelection();
      }
    }
  }
}

function handleRemoteCmd(msg) {
  if (!isMasterClient || !msg || !msg.cmd) return;
  switch (msg.cmd) {
    case 'set_running':
      setShowRunning(Boolean(msg.running));
      break;
    case 'drop':
      engine.triggerDrop();
      wsSend({ type: 'os2l_btn', name: 'DROP', state: 'on' });
      break;
    case 'hold_strobe':
      setHoldStrobe(Boolean(msg.on));
      break;
    case 'hold_blinder':
      setHoldBlinder(Boolean(msg.on));
      break;
    case 'toggle_blackout':
      toggleBlackout();
      break;
    case 'toggle_freeze':
      toggleFreeze();
      break;
    case 'next_look':
      engine.nextLook();
      pushSyncState(true);
      break;
    case 'new_song':
      triggerNewSong();
      break;
    case 'tap_bpm':
      engine.tapBpm();
      pushSyncState(true);
      break;
    case 'half_bpm':
      engine.bpm = Math.max(60, engine.bpm * 0.5);
      engine.period = 60 / engine.bpm;
      pushSyncState(true);
      break;
    case 'dbl_bpm':
      engine.bpm = Math.min(200, engine.bpm * 2);
      engine.period = 60 / engine.bpm;
      pushSyncState(true);
      break;
    case 'toggle_bpm_lock':
      engine.settings.bpmLock = !engine.settings.bpmLock;
      document.getElementById('lockBpmBtn').classList.toggle('btn-active', engine.settings.bpmLock);
      pushSyncState(true);
      break;
    case 'set_test_scene': {
      const next = String(msg.scene || 'off');
      if (next !== 'off') dmxEngine.clearTestPose();
      engine.setTestScene(next);
      syncShowRunUI();
      pushSyncState(true);
      break;
    }
    case 'set_demo_audio': {
      const bpm = Number(msg.bpm) === 142 ? 142 : 128;
      engine.useDemoMode(bpm);
      setAudioButtons('demo');
      setShowRunning(true);
      pushSyncState(true);
      break;
    }
    case 'locate_fixture':
      if (msg.id) dmxEngine.locateFixture(String(msg.id), Number(msg.ms) || 2000);
      break;
    case 'patch_show_settings':
      if (msg.settings && typeof msg.settings === 'object') {
        Object.assign(engine.settings, msg.settings);
        syncShowControlsFromEngine();
        wsSend({ type: 'save_config', show: engine.settings });
        pushSyncState(false);
      }
      break;
    case 'set_control_mode': {
      const targetMode = msg.mode === 'show' ? 'show' : 'live';
      lastControlMode = targetMode;
      if (appMode === 'live' || appMode === 'show') {
        setAppMode(targetMode, true);
      }
      pushSyncState(true);
      break;
    }
    case 'desk_sync': {
      lastControlMode = 'show';
      if (appMode === 'live') setAppMode('show', true);
      if (msg.state && typeof msg.state === 'object') {
        showDesk.importState(msg.state);
      }
      if (appMode === 'show') {
        syncDeskActionButtons();
        updateDeskFixtureTileVisuals();
        renderDeskGroupFaders();
        syncDeskProgrammerFromSelection();
        renderDeskScenes();
      }
      pushSyncState(false);
      break;
    }
    case 'desk_recall_scene': {
      lastControlMode = 'show';
      if (appMode === 'live') setAppMode('show', true);
      if (msg.sceneId) {
        const fade = Number.isFinite(msg.fadeTime) ? msg.fadeTime : showDesk.fadeTime;
        showDesk.fadeTime = fade;
        showDesk.recallScene(String(msg.sceneId), engine.fixtures, fade);
        if (appMode === 'show') renderShowDeskAll();
        pushSyncState(true);
      }
      break;
    }
    case 'desk_release_scene': {
      lastControlMode = 'show';
      if (appMode === 'live') setAppMode('show', true);
      const fade = Number.isFinite(msg.fadeTime) ? msg.fadeTime : showDesk.fadeTime;
      showDesk.fadeTime = fade;
      showDesk.releaseScene(engine.fixtures, fade);
      if (appMode === 'show') renderShowDeskAll();
      pushSyncState(true);
      break;
    }
    case 'desk_set_scenes': {
      if (Array.isArray(msg.scenes)) {
        showDesk.loadScenes(msg.scenes);
        persistDeskScenes(false);
        if (appMode === 'show') renderDeskScenes();
        pushSyncState(true);
      }
      break;
    }
    case 'desk_select_rig': {
      if (typeof msg.preset === 'string' && msg.preset) {
        applyRigPresetSelection(msg.preset);
      }
      break;
    }
    default:
      break;
  }
}

function triggerLocateFixture(fx, ms = 2000) {
  if (!fx) return;
  if (isRemoteSyncMode()) {
    sendRemoteCmd('locate_fixture', { id: fx.id, ms });
  } else {
    dmxEngine.locateFixture(fx.id, ms);
  }
}

function connectWs() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);
  ws.addEventListener('open', () => {
    wsSend({ type: 'hello', role: 'dashboard', preferRemote: preferRemoteMode });
  });
  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'hw_status') {
        latestHwStatus = msg.status;
        if (typeof msg.status?.remoteClients === 'number') {
          remoteClientsCount = msg.status.remoteClients;
        }
        if (msg.status?.network) {
          latestNetworkInfo = msg.status.network;
          if (lanDialog?.open) renderLanDialog(latestNetworkInfo);
        }
        updateLanButtonBadge();
        updateHwStatusUI(msg.status);
      } else if (msg.type === 'role_state') {
        const wasMaster = isMasterClient;
        isMasterClient = Boolean(msg.isMaster);
        remoteClientsCount = Number(msg.remoteClients) || 0;
        updateRoleUI();
        if (isMasterClient) {
          sendRigUpdate();
          pushSyncState(true);
        } else if (wasMaster) {
          // Switched cleanly to Remote Control mode following PC Master
          dmxEngine.clearTestPose();
        }
      } else if (msg.type === 'request_sync') {
        if (isMasterClient) {
          sendRigUpdate();
          pushSyncState(true);
        }
      } else if (msg.type === 'sync_state') {
        applySyncState(msg);
      } else if (msg.type === 'remote_cmd') {
        handleRemoteCmd(msg);
      } else if (msg.type === 'frame') {
        if (!isMasterClient && msg.frame) {
          latestFrame = msg.frame;
        }
      } else if (msg.type === 'rig') {
        if (Array.isArray(msg.fixtures)) {
          engine.fixtures = msg.fixtures.map((f, i) => normalizeFixtureInstance(f, i, profileMap));
          engine.act.fill(1);
          if (appConfig) appConfig.rigFixtures = engine.fixtures;
          if (selectedFixtureId && !engine.fixtures.some(f => f.id === selectedFixtureId)) {
            selectedFixtureId = null;
            renderer.selectedIdx = -1;
          } else if (selectedFixtureId) {
            renderer.selectedIdx = engine.fixtures.findIndex(f => f.id === selectedFixtureId);
          }
          renderFixtureInspector();
          renderUnifiedDmxList();
          updateEditorToolbarState();
          showDesk.syncFixtures(engine.fixtures);
          if (appMode === 'show') renderShowDeskAll();
        }
        if (typeof msg.logoUrl === 'string') {
          if (appConfig) appConfig.logoUrl = msg.logoUrl;
          renderer.setLogo(msg.logoUrl);
        }
      } else if (msg.type === 'config_sync' && msg.config) {
        appConfig = msg.config;
        if (msg.config.customProfiles) {
          customProfiles = msg.config.customProfiles;
          fetchProfiles();
        }
        rebuildRigPresetOptions();
        if (msg.config.show) {
          Object.assign(engine.settings, msg.config.show);
          syncRigPresetValue(engine.settings.preset || 'mobile_dj');
          syncShowControlsFromEngine();
        }
        renderLiveCues();
        const cfgScenes = Array.isArray(msg.config.deskScenes) ? msg.config.deskScenes : msg.config.concertScenes;
        if (Array.isArray(cfgScenes)) {
          showDesk.loadScenes(cfgScenes);
          if (appMode === 'show') renderDeskScenes();
        }
        if (Array.isArray(msg.config.rigFixtures)) {
          engine.fixtures = msg.config.rigFixtures.map((f, i) => normalizeFixtureInstance(f, i, profileMap));
          engine.act.fill(1);
          showDesk.syncFixtures(engine.fixtures);
          if (appMode === 'show') renderShowDeskAll();
          renderFixtureInspector();
          renderUnifiedDmxList();
          updateEditorToolbarState();
        }
      }
    } catch (_) {}
  });
  ws.addEventListener('close', async () => {
    try {
      const st = await fetchAuthStatus();
      if (st.authRequired && !st.authenticated) {
        await promptForAuthPin();
        connectWs();
        return;
      }
    } catch (_) {}
    setTimeout(connectWs, 1500);
  });
}

// Hardware Status & Controls (delegated to modules/hardware-ui.js)
const { renderMidiPorts, updateMidiStatusUI, renderMidiTables, updateHwStatusUI } = initHardwareUI({
  getAppConfig: () => appConfig,
  getMidiCtrl: () => midiCtrl,
  getLatestHwStatus: () => latestHwStatus,
  wsSend,
  persistMidiConfig: () => persistMidiConfig(),
  showToast,
});

// ---------------------------------------------------------------------------
// Unified Rig Persistence & Presets
// ---------------------------------------------------------------------------
const BUILTIN_PRESETS = [
  ['festival',    'Festival-Mainstage (Voll-Rig)'],
  ['mobile_dj',   'Mobile DJ-Rig (4× Wash MH + 4er-Bar + Blinder)'],
  ['live_stage',  'Live-Bühne / Show-Rig (4× Beam, 2× Spot, 2× Wash, 4× Dimmer)'],
  ['club',        'Club-Setup'],
  ['warehouse',   'Warehouse Techno (LED-Bars & Strobos)'],
  ['laser',       'Beam & Lasershow'],
  ['underground', 'Underground (Sunstrips & Spiegelkugel)'],
  ['minimal',     'Kompakt-Setup (Minimal)'],
];

function rebuildRigPresetOptions() {
  const selects = [
    document.getElementById('rigPresetSelect'),
    document.getElementById('edRigPresetSelect'),
    document.getElementById('deskRigSelect'),
  ];
  const savedNames = Object.keys(appConfig?.savedRigs || {});
  for (const sel of selects) {
    if (!sel) continue;
    sel.innerHTML = '';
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
}

function syncRigPresetValue(val) {
  const s1 = document.getElementById('rigPresetSelect');
  const s2 = document.getElementById('edRigPresetSelect');
  const s3 = document.getElementById('deskRigSelect');
  if (s1) s1.value = val;
  if (s2) s2.value = val;
  if (s3) s3.value = val;
  updateDeleteRigBtn();
}

function updateDeleteRigBtn() {
  const val = document.getElementById('rigPresetSelect').value;
  const isSaved = val.startsWith('saved:');
  document.getElementById('deleteRigBtn').hidden = !isSaved;
  const edDel = document.getElementById('edDeleteRigBtn');
  if (edDel) edDel.hidden = !isSaved;
}

function pushRigUndo() {
  rigUndoStack.push(JSON.stringify(cleanRigSnapshot()));
  if (rigUndoStack.length > MAX_UNDO) rigUndoStack.shift();
  updateEditorToolbarState();
}

function undoRigChange() {
  if (!rigUndoStack.length) return;
  const prev = JSON.parse(rigUndoStack.pop());
  engine.fixtures = prev.map((f, i) => normalizeFixtureInstance(f, i, profileMap));
  engine.act.fill(1);
  if (selectedFixtureId && !engine.fixtures.some(f => f.id === selectedFixtureId)) {
    selectedFixtureId = null;
    renderer.selectedIdx = -1;
  } else {
    renderer.selectedIdx = engine.fixtures.findIndex(f => f.id === selectedFixtureId);
  }
  persistRig(true);
  sendRigUpdate();
  renderFixtureInspector();
  renderUnifiedDmxList();
  updateEditorToolbarState();
  showToast(t('ed.toast_undone'));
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
  if (isRemoteSyncMode()) {
    sendRemoteCmd('patch_show_settings', { settings: { ...engine.settings } });
    return;
  }
  wsSend({ type: 'save_config', show: engine.settings });
  pushSyncState(false);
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
  const rawPreset = engine.settings.preset || 'festival';
  const presetVal = rawPreset === 'mein_rig'
    ? 'mobile_dj'
    : rawPreset === 'concert_wolfmix'
      ? 'live_stage'
      : rawPreset;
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
  else renderer.setLogo('');

  syncRigPresetValue(presetVal);
  backdropPatternSelect.value = String(engine.settings.backdropPattern ?? -1);
  movePatternSelect.value = String(engine.settings.movePattern ?? -1);
  colorFxSelect.value = String(engine.settings.colorFx ?? -1);
  colorFxMixSelect.value = engine.settings.colorFxMix || 'mixed';
  colorFxMaxColorsSelect.value = String(engine.settings.colorFxMaxColors ?? 3);
  idleModeSelect.value = engine.settings.idleMode || 'chill';
  idleColorSelect.value = engine.settings.idleColor || 'auto';
  syncIdleColorRow();
  syncSlider('slIntensity', 'outIntensity', Math.round((engine.settings.intensity ?? 1) * 100));
  syncSlider('slHaze', 'outHaze', Math.round((engine.settings.haze ?? 0.65) * 100));
  syncSlider('slStrobeAmt', 'outStrobeAmt', Math.round((engine.settings.strobeAmt ?? 0.55) * 100));
  syncSlider('slMoveSpeed', 'outMoveSpeed', Math.round((engine.settings.moveSpeed ?? 0.6) * 100));
  syncSlider('slMoveSize', 'outMoveSize', Math.round((engine.settings.moveSize ?? 0.6) * 100));
  syncSlider('slColorFxSpeed', 'outColorFxSpeed', Math.round((engine.settings.colorFxSpeed ?? 1.0) * 100));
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

  renderLiveCues();
  showDesk.loadScenes(appConfig.deskScenes || appConfig.concertScenes);
  showDesk.syncFixtures(engine.fixtures);
  renderShowDeskAll();
  renderColorMixer();
  renderPalettes();
  renderUnifiedDmxList();
  connectWs();
}

// ---------------------------------------------------------------------------
// Fixture Explorer (Search, Filter, Drag-to-Stage, Add & Edit/Clone)
// ---------------------------------------------------------------------------
function formatChannelSummary(profile) {
  const chs = Array.isArray(profile?.channels) ? profile.channels : [];
  const short = {
    dimmer: 'Dim', dimmer_fine: 'DimF', r: 'R', g: 'G', b: 'B', w: 'W',
    amber: 'Amb', uv: 'UV', cyan: 'C', magenta: 'M', yellow: 'Y', cto: 'CTO',
    pan: 'Pan', pan_fine: 'PanF', tilt: 'Tilt', tilt_fine: 'TiltF',
    speed: 'Spd', zoom: 'Zoom', focus: 'Foc', frost: 'Frst', iris: 'Iris',
    strobe: 'Strb', shutter: 'Shut', color_wheel: 'ColW', gobo: 'Gobo', gobo_rot: 'GobR',
    prism: 'Prsm', prism_rot: 'PrsR', control: 'Ctrl',
    halogen_dim: 'Hal1', halogen_dim_2: 'Hal2', seg_r: 'SegR', seg_g: 'SegG', seg_b: 'SegB', seg_w: 'SegW',
    laser_mode: 'LasM', laser_pattern: 'LasP', fx_speed: 'FxSpd', fx_rotation: 'FxRot', fx_program: 'FxPrg',
    fog: 'Fog', fixed: 'Fix',
  };
  return chs.slice(0, 8).map(c => short[c.role] || c.role).join(' · ') + (chs.length > 8 ? ` (+${chs.length - 8})` : '');
}

function addFixtureFromProfile(profileId, dropX = null, dropY = null) {
  const prof = profileMap[profileId];
  if (!prof) return null;
  pushRigUndo();
  const vt = Number.isFinite(prof.visualType) ? prof.visualType : 1;
  const chCount = profileChannelCount(prof);
  const nextAddr = findNextFreeAddress(engine.fixtures, profileMap, chCount, 0);
  const baseName = String(prof.name || 'Fixture').split('(')[0].trim();
  const countSame = engine.fixtures.filter(f => f.profileId === profileId).length;
  const defaultX = 0.20 + ((engine.fixtures.length * 0.12) % 0.62);
  const defaultY = (vt === 0 || vt === 9) ? 0.66 : 0.14;
  const pos = (dropX !== null && dropY !== null)
    ? snapStageCoords(dropX, dropY, renderer.showGrid)
    : snapStageCoords(defaultX, defaultY, renderer.showGrid);

  const newFx = normalizeFixtureInstance({
    id: `fx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: `${baseName} ${countSame + 1}`,
    t: vt,
    x: pos.x,
    y: pos.y,
    a: pos.y > 0.55 ? 270 : 90,
    profileId: prof.id,
    dmxEnabled: true,
    universe: 0,
    addr: nextAddr,
    group: prof.category || 'wash',
    colorRole: 'auto',
  }, engine.fixtures.length, profileMap);

  engine.fixtures.push(newFx);
  engine.act.fill(1);
  persistRig(true);
  sendRigUpdate();
  selectFixtureById(newFx.id);
  showToast(`${newFx.name} → DMX ${nextAddr}–${Math.min(512, nextAddr + chCount - 1)}`);
  return newFx;
}

function renderFixtureExplorer() {
  const listEl = document.getElementById('explorerList');
  const countEl = document.getElementById('explorerCount');
  if (!listEl) return;

  const q = explorerQuery.trim().toLowerCase();
  const all = Object.values(profileMap).sort((a, b) => {
    if (Boolean(a.builtin) !== Boolean(b.builtin)) return a.builtin ? 1 : -1;
    return `${a.manufacturer || ''} ${a.name || ''}`.localeCompare(`${b.manufacturer || ''} ${b.name || ''}`);
  });

  const filtered = all.filter(p => {
    if (explorerCategory === 'custom' && p.builtin) return false;
    if (explorerCategory !== 'all' && explorerCategory !== 'custom' && (p.category || 'wash') !== explorerCategory) {
      return false;
    }
    if (!q) return true;
    const chCount = profileChannelCount(p);
    const hay = `${p.manufacturer || ''} ${p.name || ''} ${p.category || ''} ${chCount}ch ${formatChannelSummary(p)}`.toLowerCase();
    return hay.includes(q);
  });

  if (countEl) countEl.textContent = `${filtered.length} / ${all.length}`;
  listEl.innerHTML = '';

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'muted-copy';
    empty.style.padding = '10px 4px';
    empty.textContent = t('ed.explorer_empty');
    listEl.appendChild(empty);
    if (q) {
      const onlineBtn = document.createElement('button');
      onlineBtn.type = 'button';
      onlineBtn.className = 'btn-sm btn-primary';
      onlineBtn.style.margin = '4px';
      onlineBtn.textContent = t('bld.ofl_search_online_btn');
      onlineBtn.addEventListener('click', () => openFixtureBuilder('ofl', null, explorerQuery.trim()));
      listEl.appendChild(onlineBtn);
    }
    return;
  }

  for (const prof of filtered) {
    const chN = profileChannelCount(prof);
    const card = document.createElement('div');
    card.className = 'explorer-item';
    card.draggable = true;
    card.title = formatChannelSummary(prof);

    card.addEventListener('dragstart', (e) => {
      draggingProfileId = prof.id;
      e.dataTransfer.setData('text/plain', prof.id);
      e.dataTransfer.effectAllowed = 'copy';
    });
    card.addEventListener('dragend', () => {
      draggingProfileId = null;
      renderer.dropPreview = null;
      document.getElementById('stageDropZone').classList.remove('drop-active');
    });

    const info = document.createElement('div');
    info.className = 'explorer-item-info';
    const name = document.createElement('div');
    name.className = 'explorer-item-name';
    name.textContent = String(prof.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || prof.name;
    const meta = document.createElement('div');
    meta.className = 'explorer-item-meta';
    meta.textContent = `${prof.manufacturer || 'Generic'} · ${chN} ch${prof.builtin ? '' : ' · Custom'}`;
    info.append(name, meta);

    const acts = document.createElement('div');
    acts.className = 'explorer-item-actions';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn-sm';
    addBtn.textContent = t('ed.add_to_stage');
    addBtn.addEventListener('click', () => addFixtureFromProfile(prof.id));

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn-sm';
    editBtn.textContent = '✎';
    editBtn.title = t('ed.edit_clone_profile');
    editBtn.setAttribute('aria-label', `${prof.name} ${t('ed.edit_clone_profile')}`);
    editBtn.addEventListener('click', () => openFixtureBuilder('custom', prof));

    acts.append(addBtn, editBtn);
    card.append(info, acts);
    listEl.appendChild(card);
  }
}

document.getElementById('explorerSearch').addEventListener('input', (e) => {
  explorerQuery = e.target.value || '';
  renderFixtureExplorer();
});

document.getElementById('explorerCats').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-cat]');
  if (!btn) return;
  explorerCategory = btn.dataset.cat;
  document.querySelectorAll('#explorerCats .cat-chip').forEach(c => {
    c.classList.toggle('active', c === btn);
  });
  renderFixtureExplorer();
});

// ---------------------------------------------------------------------------
// Unified Rig & DMX Universe Map + Complete Fixture Inspector
// ---------------------------------------------------------------------------
function getSelectedFixture() {
  if (!selectedFixtureId) return null;
  return engine.fixtures.find(f => f.id === selectedFixtureId) || null;
}

function selectFixtureById(id, focusInspector = true) {
  selectedFixtureId = id;
  const idx = engine.fixtures.findIndex(f => f.id === id);
  renderer.selectedIdx = idx;
  if (!id) dmxEngine.clearTestPose();
  else if (focusInspector && appMode === 'editor') setEditorTab('inspector');
  renderFixtureInspector();
  renderUnifiedDmxList();
  updateEditorToolbarState();
}

function renderRigStatsBox() {
  const box = document.getElementById('rigStatsBox');
  if (!box) return;
  const total = engine.fixtures.length;
  const dmxOn = engine.fixtures.filter(f => f.dmxEnabled).length;
  let usedCh = 0;
  for (const fx of engine.fixtures) {
    if (fx.dmxEnabled) usedCh += profileChannelCount(profileMap[fx.profileId]);
  }
  const cols = detectDmxCollisions(engine.fixtures, profileMap).length;
  box.innerHTML = `
    <div class="rig-stat-tile"><span class="rig-stat-val">${total}</span><span class="rig-stat-lbl">${escHtml(t('ed.stat_fixtures'))}</span></div>
    <div class="rig-stat-tile"><span class="rig-stat-val">${dmxOn}</span><span class="rig-stat-lbl">${escHtml(t('ed.stat_dmx_on'))}</span></div>
    <div class="rig-stat-tile"><span class="rig-stat-val">${usedCh} / 512</span><span class="rig-stat-lbl">${escHtml(t('ed.stat_channels'))}</span></div>
    <div class="rig-stat-tile"><span class="rig-stat-val" style="color:${cols ? 'var(--danger)' : 'var(--ok)'}">${cols}</span><span class="rig-stat-lbl">${escHtml(t('ed.stat_collisions'))}</span></div>
  `;
}

function renderInspectorChannelChips(fx) {
  const box = document.getElementById('inspChannelMap');
  const badge = document.getElementById('inspAddrRangeBadge');
  if (!box || !fx) return;
  const prof = profileMap[fx.profileId];
  const chs = Array.isArray(prof?.channels) ? prof.channels : [];
  const start = Math.max(1, Math.min(512, Number(fx.addr) || 1));
  const end = Math.min(512, start + Math.max(1, chs.length) - 1);
  badge.textContent = fx.dmxEnabled ? `Ch ${start}–${end} (${chs.length}ch)` : t('dmx.visual_only');

  box.innerHTML = '';
  chs.forEach((ch, idx) => {
    const absCh = start + idx;
    if (absCh > 512) return;
    const row = document.createElement('div');
    row.className = 'insp-ch-row';
    const roleLabel = CHANNEL_ROLES.find(r => r.id === ch.role)?.label || ch.role;
    const extra = ch.segment !== undefined ? ` #${ch.segment + 1}` : (ch.role === 'fixed' ? ` = ${ch.value ?? 0}` : '');
    row.innerHTML = `<strong>Ch ${absCh}</strong><span>${escHtml(roleLabel)}${escHtml(extra)}</span><span class="insp-ch-val" data-dmx-idx="${absCh - 1}">0</span>`;
    box.appendChild(row);
  });
}

function renderFixtureInspector() {
  const box = document.getElementById('fixtureInspector');
  const empty = document.getElementById('fixtureInspectorEmpty');
  const fx = getSelectedFixture();
  renderRigStatsBox();
  if (!fx) {
    box.hidden = true;
    if (empty) empty.hidden = false;
    return;
  }
  box.hidden = false;
  if (empty) empty.hidden = true;

  document.getElementById('inspHeaderTitle').textContent = fx.name;
  document.getElementById('inspName').value = fx.name;
  document.getElementById('inspProfile').value = profileMap[fx.profileId] ? fx.profileId : Object.keys(profileMap)[0];
  document.getElementById('inspVisualType').value = String(fx.t ?? 0);
  document.getElementById('inspGroup').value = fx.group || 'wash';
  document.getElementById('inspDeskGroup').value = fx.deskGroup || '';
  document.getElementById('inspDmxEn').checked = Boolean(fx.dmxEnabled);
  document.getElementById('inspUniverse').value = fx.universe || 0;
  document.getElementById('inspAddr').value = fx.addr || 1;
  document.getElementById('inspPosX').value = (fx.x * 100).toFixed(1);
  document.getElementById('inspPosY').value = (fx.y * 100).toFixed(1);
  const ang = Math.round(((fx.a ?? 90) % 360 + 360) % 360);
  document.getElementById('inspAngleRange').value = ang;
  document.getElementById('inspAngleNum').value = ang;
  document.getElementById('inspColorRole').value = fx.colorRole || 'auto';
  const pMin = fx.panRange?.[0] ?? 0;
  const pMax = fx.panRange?.[1] ?? 100;
  const pHome = Math.round((pMin + pMax) * 0.5);
  const pSpan = Math.max(5, Math.round((pMax - pMin) * 0.5));
  document.getElementById('inspPanHome').value = pHome;
  document.getElementById('outPanHome').textContent = `${pHome}%`;
  document.getElementById('inspPanSpan').value = pSpan;
  document.getElementById('outPanSpan').textContent = `±${pSpan}%`;
  document.getElementById('inspPanMin').value = pMin;
  document.getElementById('inspPanMax').value = pMax;
  document.getElementById('inspTiltMin').value = fx.tiltRange?.[0] ?? 0;
  document.getElementById('inspTiltMax').value = fx.tiltRange?.[1] ?? 100;
  document.getElementById('inspDimLimit').value = fx.dimLimit ?? 100;
  document.getElementById('inspInvPan').checked = Boolean(fx.invertPan);
  document.getElementById('inspInvTilt').checked = Boolean(fx.invertTilt);
  renderInspectorChannelChips(fx);
}

function updateSelectedFromInspector(sourceEl = null) {
  const fx = getSelectedFixture();
  if (!fx) return;
  fx.name = document.getElementById('inspName').value.trim() || fx.name;
  const prevProfId = fx.profileId;
  fx.profileId = document.getElementById('inspProfile').value;
  if (sourceEl && sourceEl.id === 'inspProfile' && fx.profileId !== prevProfId) {
    const newProf = profileMap[fx.profileId];
    if (newProf) {
      if (Number.isFinite(newProf.visualType)) {
        fx.t = newProf.visualType;
        document.getElementById('inspVisualType').value = String(fx.t);
      }
      if (newProf.category) {
        fx.group = newProf.category;
        document.getElementById('inspGroup').value = fx.group;
      }
      const normalized = normalizeFixtureInstance(fx, 0, profileMap);
      fx.segmentCount = normalized.segmentCount || 1;
    }
  } else {
    fx.t = Number(document.getElementById('inspVisualType').value) || 0;
    fx.group = document.getElementById('inspGroup').value;
    fx.deskGroup = document.getElementById('inspDeskGroup').value || '';
  }
  fx.dmxEnabled = document.getElementById('inspDmxEn').checked;
  fx.universe = Math.max(0, Math.min(15, Number(document.getElementById('inspUniverse').value) || 0));
  fx.addr = Math.max(1, Math.min(512, Number(document.getElementById('inspAddr').value) || 1));

  const px = Math.max(2, Math.min(98, Number(document.getElementById('inspPosX').value) || (fx.x * 100)));
  const py = Math.max(3, Math.min(92, Number(document.getElementById('inspPosY').value) || (fx.y * 100)));
  fx.x = Number((px / 100).toFixed(4));
  fx.y = Number((py / 100).toFixed(4));

  const angSrc = sourceEl && sourceEl.id === 'inspAngleNum'
    ? Number(document.getElementById('inspAngleNum').value)
    : Number(document.getElementById('inspAngleRange').value);
  const cleanAng = ((Math.round(angSrc) || 0) % 360 + 360) % 360;
  fx.a = cleanAng;
  document.getElementById('inspAngleRange').value = cleanAng;
  document.getElementById('inspAngleNum').value = cleanAng;

  fx.colorRole = document.getElementById('inspColorRole').value;

  let pMin, pMax;
  if (sourceEl && (sourceEl.id === 'inspPanHome' || sourceEl.id === 'inspPanSpan')) {
    const home = Math.max(5, Math.min(95, Number(document.getElementById('inspPanHome').value) || 50));
    const span = Math.max(5, Math.min(50, Number(document.getElementById('inspPanSpan').value) || 20));
    pMin = Math.max(0, Math.round(home - span));
    pMax = Math.min(100, Math.round(home + span));
    document.getElementById('inspPanMin').value = pMin;
    document.getElementById('inspPanMax').value = pMax;
    document.getElementById('outPanHome').textContent = `${home}%`;
    document.getElementById('outPanSpan').textContent = `±${span}%`;
  } else {
    pMin = Math.max(0, Math.min(100, Number(document.getElementById('inspPanMin').value) || 0));
    pMax = Math.max(pMin, Math.min(100, Number(document.getElementById('inspPanMax').value) ?? 100));
    const home = Math.round((pMin + pMax) * 0.5);
    const span = Math.max(5, Math.round((pMax - pMin) * 0.5));
    document.getElementById('inspPanHome').value = home;
    document.getElementById('outPanHome').textContent = `${home}%`;
    document.getElementById('inspPanSpan').value = span;
    document.getElementById('outPanSpan').textContent = `±${span}%`;
  }

  const tMin = Math.max(0, Math.min(100, Number(document.getElementById('inspTiltMin').value) || 0));
  const tMax = Math.max(tMin, Math.min(100, Number(document.getElementById('inspTiltMax').value) ?? 100));
  fx.panRange = [pMin, pMax];
  fx.tiltRange = [tMin, tMax];
  fx.dimLimit = Math.max(10, Math.min(100, Number(document.getElementById('inspDimLimit').value) || 100));
  fx.invertPan = document.getElementById('inspInvPan').checked;
  fx.invertTilt = document.getElementById('inspInvTilt').checked;

  document.getElementById('inspHeaderTitle').textContent = fx.name;
  renderInspectorChannelChips(fx);
  persistRig(false);
  sendRigUpdate();
  renderUnifiedDmxList();
}

for (const id of [
  'inspName', 'inspProfile', 'inspVisualType', 'inspGroup', 'inspDeskGroup', 'inspDmxEn', 'inspUniverse',
  'inspAddr', 'inspPosX', 'inspPosY', 'inspAngleRange', 'inspAngleNum',
  'inspColorRole', 'inspPanHome', 'inspPanSpan', 'inspPanMin', 'inspPanMax', 'inspTiltMin', 'inspTiltMax',
  'inspDimLimit', 'inspInvPan', 'inspInvTilt',
]) {
  const el = document.getElementById(id);
  const evt = (el.type === 'text' || el.type === 'number' || el.type === 'range') ? 'input' : 'change';
  el.addEventListener(evt, () => updateSelectedFromInspector(el));
}

document.querySelectorAll('[data-pan-home]').forEach(btn => {
  btn.addEventListener('click', () => {
    const fx = getSelectedFixture();
    if (!fx) return;
    pushRigUndo();
    const home = Number(btn.dataset.panHome) || 50;
    const span = Math.max(5, Math.min(35, Math.round(((fx.panRange?.[1] ?? 100) - (fx.panRange?.[0] ?? 0)) * 0.5) || 18));
    document.getElementById('inspPanHome').value = home;
    document.getElementById('inspPanSpan').value = span;
    updateSelectedFromInspector(document.getElementById('inspPanHome'));
    showToast(`Pan-Mitte auf ${home}% (±${span}%) gesetzt`);
  });
});

const MOUNT_PRESETS = {
  floor_front: { label: 'Stehend (Display vorn)',  panRange: [55, 79], tiltRange: [15, 50], invertPan: false, invertTilt: true,  a: 270 },
  floor_back:  { label: 'Stehend (Display hinten)', panRange: [21, 45], tiltRange: [50, 85], invertPan: false, invertTilt: false, a: 270 },
  hang_front:  { label: 'Hängend (Display vorn)',  panRange: [55, 79], tiltRange: [50, 85], invertPan: false, invertTilt: false, a: 90  },
  hang_back:   { label: 'Hängend (Display hinten)', panRange: [21, 45], tiltRange: [15, 50], invertPan: false, invertTilt: true,  a: 90  },
  full:        { label: 'Voller Bereich (0–100%)', panRange: [0, 100], tiltRange: [0, 100], invertPan: false, invertTilt: false },
};

document.getElementById('inspMountPreset').addEventListener('change', (e) => {
  const key = e.target.value;
  const fx = getSelectedFixture();
  const preset = MOUNT_PRESETS[key];
  if (!fx || !preset) return;
  pushRigUndo();
  fx.panRange = [...preset.panRange];
  fx.tiltRange = [...preset.tiltRange];
  fx.invertPan = preset.invertPan;
  fx.invertTilt = preset.invertTilt;
  if (preset.a !== undefined) fx.a = preset.a;
  renderFixtureInspector();
  persistRig(true);
  sendRigUpdate();
  e.target.value = '';
  showToast(`Aufstellung gesetzt: ${preset.label} — klicke „Auf alle Heads anwenden“ für alle 4!`);
});

document.getElementById('inspApplyAllHeadsBtn').addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  pushRigUndo();
  let count = 0;
  for (const other of engine.fixtures) {
    if (other.t === 0 || other.t === 9 || other.group === 'head') {
      other.panRange = [...(fx.panRange || [0, 100])];
      other.tiltRange = [...(fx.tiltRange || [0, 100])];
      other.invertPan = Boolean(fx.invertPan);
      other.invertTilt = Boolean(fx.invertTilt);
      count++;
    }
  }
  persistRig(true);
  sendRigUpdate();
  renderUnifiedDmxList();
  showToast(`Pan/Tilt-Ausrichtung auf alle ${count} Moving Heads übernommen!`);
});

document.querySelectorAll('[data-quick-angle]').forEach(btn => {
  btn.addEventListener('click', () => {
    const fx = getSelectedFixture();
    if (!fx) return;
    pushRigUndo();
    const ang = Number(btn.dataset.quickAngle) || 0;
    fx.a = ang;
    document.getElementById('inspAngleRange').value = ang;
    document.getElementById('inspAngleNum').value = ang;
    persistRig(true);
    sendRigUpdate();
  });
});

document.getElementById('inspEditProfileBtn').addEventListener('click', () => {
  const fx = getSelectedFixture();
  const prof = fx ? profileMap[fx.profileId] : null;
  openFixtureBuilder('custom', prof || null);
});

document.getElementById('inspAutoAddrBtn').addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  pushRigUndo();
  const chCount = profileChannelCount(profileMap[fx.profileId]);
  const others = engine.fixtures.filter(o => o.id !== fx.id);
  const next = findNextFreeAddress(others, profileMap, chCount, fx.universe || 0);
  fx.addr = next;
  fx.dmxEnabled = true;
  document.getElementById('inspAddr').value = next;
  document.getElementById('inspDmxEn').checked = true;
  renderInspectorChannelChips(fx);
  persistRig(true);
  renderUnifiedDmxList();
  showToast(`Freie Adresse gefunden: DMX ${next}`);
});

document.getElementById('inspLocateBtn').addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  triggerLocateFixture(fx, 2000);
  showToast(`Test-Flash 2s auf ${fx.name} (DMX ${fx.addr})`);
});

// Live Pan/Tilt Limit Pose Tester
document.getElementById('inspPoseMin').addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  dmxEngine.setTestPose(fx.id, 0, 0, 8000);
  showToast(`Limit-Test MIN (Pan ${fx.panRange[0]}%, Tilt ${fx.tiltRange[0]}%)`);
});
document.getElementById('inspPoseMid').addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  dmxEngine.setTestPose(fx.id, 0.5, 0.5, 8000);
  showToast(`Limit-Test MITTE auf ${fx.name}`);
});
document.getElementById('inspPoseMax').addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  dmxEngine.setTestPose(fx.id, 1, 1, 8000);
  showToast(`Limit-Test MAX (Pan ${fx.panRange[1]}%, Tilt ${fx.tiltRange[1]}%)`);
});
document.getElementById('inspPoseOff').addEventListener('click', () => {
  dmxEngine.clearTestPose();
  showToast('Limit-Test beendet');
});

// Shared Rig Action Helpers (used by Toolbar & Inspector & Keyboard Shortcuts)
function duplicateSelectedFixture() {
  const fx = getSelectedFixture();
  if (!fx) return;
  pushRigUndo();
  const chCount = profileChannelCount(profileMap[fx.profileId]);
  const nextAddr = findNextFreeAddress(engine.fixtures, profileMap, chCount, fx.universe || 0);
  const copy = normalizeFixtureInstance({
    ...fx,
    id: `fx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: `${fx.name} (Kopie)`,
    x: Math.min(0.95, fx.x + 0.06),
    addr: fx.dmxEnabled ? nextAddr : fx.addr,
    panRange: [...(fx.panRange || [0, 100])],
    tiltRange: [...(fx.tiltRange || [0, 100])],
  }, engine.fixtures.length, profileMap);
  engine.fixtures.push(copy);
  engine.act.fill(1);
  persistRig(true);
  sendRigUpdate();
  selectFixtureById(copy.id);
  showToast(`Dupliziert: ${copy.name} (DMX ${copy.addr})`);
}

function mirrorSelectedFixture() {
  const fx = getSelectedFixture();
  if (!fx) return;
  pushRigUndo();
  const mirrored = mirrorFixtureLR(fx, engine.fixtures, profileMap);
  engine.fixtures.push(mirrored);
  engine.act.fill(1);
  persistRig(true);
  sendRigUpdate();
  selectFixtureById(mirrored.id);
  showToast(`Gespiegelt L↔R: ${mirrored.name} (DMX ${mirrored.addr})`);
}

function deleteSelectedFixture() {
  const idx = engine.fixtures.findIndex(f => f.id === selectedFixtureId);
  if (idx < 0) return;
  pushRigUndo();
  const removed = engine.fixtures.splice(idx, 1)[0];
  selectedFixtureId = null;
  renderer.selectedIdx = -1;
  dmxEngine.clearTestPose();
  persistRig(true);
  sendRigUpdate();
  renderFixtureInspector();
  renderUnifiedDmxList();
  updateEditorToolbarState();
  showToast(`Entfernt: ${removed.name}`);
}

function renderUnifiedDmxList() {
  const collisions = detectDmxCollisions(engine.fixtures, profileMap);
  const collisionIds = new Set();
  for (const c of collisions) {
    collisionIds.add(c.a.id);
    collisionIds.add(c.b.id);
  }

  // Sync metadata into StageRenderer overlay
  renderer.collisionIds = collisionIds;
  renderer.channelCounts = new Map();
  let usedCh = 0;
  let dmxOnCount = 0;
  for (const fx of engine.fixtures) {
    const cnt = profileChannelCount(profileMap[fx.profileId]);
    renderer.channelCounts.set(fx.id, cnt);
    if (fx.dmxEnabled) {
      usedCh += cnt;
      dmxOnCount++;
    }
  }

  const statsEl = document.getElementById('dmxMapStats');
  if (statsEl) statsEl.textContent = `${usedCh} / 512 ch`;
  const tabPatchBtn = document.getElementById('edTabPatchBtn');
  if (tabPatchBtn) {
    tabPatchBtn.textContent = `${t('ed.tab_patch')} (${dmxOnCount})${collisions.length ? ' !' : ''}`;
  }

  const colMsg = collisions.length
    ? `DMX-Adresskollision: ` + collisions
      .slice(0, 3)
      .map(c => `${c.a.name} & ${c.b.name} (Ch ${c.from}–${c.to})`)
      .join(' • ')
    : '';

  for (const bannerId of ['dmxCollisionBanner', 'dmxCollisionBannerLive']) {
    const b = document.getElementById(bannerId);
    if (!b) continue;
    b.hidden = !collisions.length;
    b.textContent = colMsg;
  }

  renderRigStatsBox();
  updateEditorToolbarState();

  // Editor Patch List (with inline DMX address input)
  const box = document.getElementById('dmxPatchList');
  if (box) {
    box.innerHTML = '';
    engine.fixtures.forEach((fx, idx) => {
      const prof = profileMap[fx.profileId] || { name: fx.profileId || 'Unbekannt', channels: [{}] };
      const chCount = profileChannelCount(prof);
      const endAddr = Math.min(512, (fx.addr || 1) + chCount - 1);

      const el = document.createElement('div');
      el.className = 'dmx-item editor-row'
        + (fx.id === selectedFixtureId ? ' selected' : '')
        + (!fx.dmxEnabled ? ' visual-only' : '');

      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = Boolean(fx.dmxEnabled);
      chk.title = 'DMX-Ausgabe aktivieren/deaktivieren';
      chk.addEventListener('click', (e) => e.stopPropagation());
      chk.addEventListener('change', () => {
        pushRigUndo();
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
        fx.dmxEnabled ? `Ch ${fx.addr}–${endAddr} (${chCount}ch)` : t('dmx.visual_only'),
        prof.name,
        fx.invertPan ? 'InvP' : '',
        fx.invertTilt ? 'InvT' : '',
      ].filter(Boolean).join(' • ');
      meta.textContent = flags;
      info.append(title, meta);

      const addrInp = document.createElement('input');
      addrInp.type = 'number';
      addrInp.min = 1;
      addrInp.max = 512;
      addrInp.value = fx.addr || 1;
      addrInp.className = 'dmx-item-addr-inp';
      addrInp.title = 'DMX Startadresse (1–512)';
      addrInp.addEventListener('click', (e) => e.stopPropagation());
      addrInp.addEventListener('change', () => {
        pushRigUndo();
        fx.addr = Math.max(1, Math.min(512, Number(addrInp.value) || 1));
        fx.dmxEnabled = true;
        persistRig(true);
        renderFixtureInspector();
        renderUnifiedDmxList();
      });

      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'btn-sm';
      testBtn.textContent = 'Test';
      testBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerLocateFixture(fx, 2000);
        showToast(`Test-Flash 2s auf ${fx.name} (DMX ${fx.addr})`);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-sm';
      delBtn.textContent = '×';
      delBtn.title = 'Fixture von Bühne & DMX entfernen';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        pushRigUndo();
        engine.fixtures.splice(idx, 1);
        if (selectedFixtureId === fx.id) {
          selectedFixtureId = null;
          renderer.selectedIdx = -1;
        }
        persistRig(true);
        sendRigUpdate();
        renderFixtureInspector();
        renderUnifiedDmxList();
        updateEditorToolbarState();
      });

      el.addEventListener('click', () => selectFixtureById(fx.id, false));
      el.addEventListener('dblclick', () => selectFixtureById(fx.id, true));
      el.append(chk, info, addrInp, testBtn, delBtn);
      box.appendChild(el);
    });
  }

  // Compact Live DMX Tab Summary (read-only + quick Test & Jump to Editor)
  const liveSum = document.getElementById('dmxLiveSummary');
  if (liveSum) {
    liveSum.innerHTML = '';
    const activeDmx = engine.fixtures.filter(f => f.dmxEnabled);
    if (!activeDmx.length) {
      liveSum.innerHTML = `<span class="muted-copy">${escHtml(t('dmx.no_active_fixtures'))}</span>`;
    } else {
      for (const fx of activeDmx) {
        const chCount = profileChannelCount(profileMap[fx.profileId]);
        const startAddr = Number(fx.addr) || 1;
        const endAddr = Math.min(512, startAddr + chCount - 1);
        const row = document.createElement('div');
        row.className = 'dmx-summary-row';
        const left = document.createElement('span');
        left.innerHTML = `<strong>${escHtml(fx.name)}</strong> <span class="dmx-meta">DMX ${startAddr}–${endAddr}</span>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-sm';
        btn.textContent = 'Test';
        btn.addEventListener('click', () => {
          triggerLocateFixture(fx, 2000);
          showToast(`Test-Flash 2s auf ${fx.name} (DMX ${fx.addr})`);
        });
        row.append(left, btn);
        liveSum.appendChild(row);
      }
    }
  }
}

document.getElementById('autoPatchBtn').addEventListener('click', () => {
  pushRigUndo();
  const count = autoPatchRig(engine.fixtures, profileMap, 1);
  persistRig(true);
  sendRigUpdate();
  renderFixtureInspector();
  renderUnifiedDmxList();
  showToast(`Auto-Patch abgeschlossen (${count} DMX-Fixtures lückenlos ab Kanal 1)`);
});

// ---------------------------------------------------------------------------
// Custom Fixture Builder & OFL / QLC+ Importer (delegated to modules/fixture-builder-ui.js)
// ---------------------------------------------------------------------------
const fixtureBuilderUI = initFixtureBuilderUI({
  builderDialog,
  getProfileMap: () => profileMap,
  getCustomProfiles: () => customProfiles,
  fetchProfiles,
  renderUnifiedDmxList,
  renderFixtureInspector,
  addFixtureFromProfile,
  showToast,
});
const { openFixtureBuilder, renderCustomProfilesList } = fixtureBuilderUI;

// ---------------------------------------------------------------------------
// Project Show Export & Import (.taktlux.json)
// ---------------------------------------------------------------------------
document.getElementById('exportProjectBtn').addEventListener('click', () => {
  persistRig(true);
  persistShowConfig();
  setTimeout(() => {
    window.location.href = '/api/project/export';
  }, 80);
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

// MIDI, OS2L, Art-Net, sACN & USB-DMX controls are wired in modules/hardware-ui.js above.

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
      ins.map(d => `<option value="${escHtml(d.deviceId)}">${escHtml(d.label || 'Audio-Eingang ' + String(d.deviceId || '').slice(0, 6))}</option>`).join('');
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
engine.onAudioModeChanged = (mode) => setAudioButtons(mode);

// ---------------------------------------------------------------------------
// Show Start / Stop (Standby by default) & Fixed Test Stage Scenes
// ---------------------------------------------------------------------------
const showRunBtn = document.getElementById('showRunBtn');
const testSceneBtns = document.querySelectorAll('[data-test-scene]');

function syncShowRunUI() {
  const btn = document.getElementById('showRunBtn');
  if (!btn) return;
  const running = engine.running;
  btn.setAttribute('aria-pressed', String(running));
  btn.textContent = running ? t('top.show_stop') : t('top.show_start');
  document.querySelectorAll('[data-test-scene]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.testScene === engine.testScene));
  });
}

function setShowRunning(on) {
  if (isRemoteSyncMode()) {
    sendRemoteCmd('set_running', { running: Boolean(on) });
    return;
  }
  engine.setRunning(on);
  if (!on) dmxEngine.clearTestPose();
  syncShowRunUI();
  pushSyncState(true);
  showToast(on ? t('toast.show_started') : t('toast.show_stopped'));
}

showRunBtn.addEventListener('click', () => setShowRunning(!engine.running));

testSceneBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const next = btn.dataset.testScene || 'off';
    if (isRemoteSyncMode()) {
      sendRemoteCmd('set_test_scene', { scene: next });
      return;
    }
    if (next !== 'off') dmxEngine.clearTestPose();
    engine.setTestScene(next);
    syncShowRunUI();
    pushSyncState(true);
    showToast(next === 'off' ? t('toast.test_scene_off') : `${t('ed.test_scenes_label')} ${btn.textContent}`);
  });
});

syncShowRunUI();

const audioHintBox = document.getElementById('audioHintBox');
function setAudioHint(msg = '') {
  if (!audioHintBox) return;
  audioHintBox.textContent = msg;
  audioHintBox.hidden = !msg;
}

document.getElementById('btnSystemAudio').addEventListener('click', async () => {
  if (isRemoteSyncMode() || !navigator.mediaDevices?.getDisplayMedia) {
    showToast(t('remote.audio_on_pc'));
    return;
  }
  try {
    await engine.startSystemAudio();
    setAudioHint('');
    setAudioButtons('system');
    setShowRunning(true);
    pushSyncState(true);
    showToast('System- / DJ-Audio verbunden!');
  } catch (err) {
    const msg = err.message || 'System-Audio abgebrochen';
    setAudioHint(msg);
    showToast(msg, 9000);
  }
});

document.getElementById('btnMicAudio').addEventListener('click', async () => {
  if (isRemoteSyncMode() || !navigator.mediaDevices?.getUserMedia) {
    showToast(t('remote.audio_on_pc'));
    return;
  }
  try {
    const devId = document.getElementById('audioDeviceSelect').value;
    await engine.startMicAudio(devId);
    setAudioHint('');
    await populateAudioDevices();
    setAudioButtons('mic');
    setShowRunning(true);
    pushSyncState(true);
    showToast('Audio-Eingang / Line-In aktiv!');
  } catch (err) {
    const msg = 'Audio-Eingang Fehler: ' + (err.message || err);
    setAudioHint(msg);
    showToast(msg, 7000);
  }
});

document.getElementById('btnDemoAudio').addEventListener('click', () => {
  setAudioHint('');
  if (isRemoteSyncMode()) {
    sendRemoteCmd('set_demo_audio', { bpm: 128 });
    return;
  }
  engine.useDemoMode(128);
  setAudioButtons('demo');
  setShowRunning(true);
  pushSyncState(true);
});
document.getElementById('btnDemoFast').addEventListener('click', () => {
  if (isRemoteSyncMode()) {
    sendRemoteCmd('set_demo_audio', { bpm: 142 });
    return;
  }
  engine.useDemoMode(142);
  setAudioButtons('demo');
  setShowRunning(true);
  pushSyncState(true);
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
bindSlider('slMoveSpeed', 'outMoveSpeed', 'moveSpeed');
bindSlider('slMoveSize', 'outMoveSize', 'moveSize');
bindSlider('slColorFxSpeed', 'outColorFxSpeed', 'colorFxSpeed');
bindSlider('slSens', 'outSens', 'sensitivity');
bindSlider('slReflect', 'outReflect', 'reflect');

[['chkLedwall', 'ledwall'], ['chkTruss', 'truss'], ['chkBooth', 'booth'], ['chkCrowd', 'crowd'], ['chkStrobe', 'strobeEn']]
  .forEach(([id, prop]) => {
    document.getElementById(id).addEventListener('change', (e) => {
      engine.settings[prop] = e.target.checked;
      persistShowConfig();
    });
  });

function applyRigPresetSelection(val) {
  pushRigUndo();
  engine.settings.preset = val;
  if (val.startsWith('saved:') && appConfig.savedRigs?.[val.slice(6)]) {
    engine.fixtures = appConfig.savedRigs[val.slice(6)].map((f, i) => normalizeFixtureInstance(f, i, profileMap));
    engine.act.fill(1);
  } else {
    engine.loadRigPreset(val);
  }
  selectedFixtureId = null;
  renderer.selectedIdx = -1;
  syncRigPresetValue(val);
  renderFixtureInspector();
  renderUnifiedDmxList();
  updateEditorToolbarState();
  showDesk.syncFixtures(engine.fixtures);
  if (appMode === 'show') renderShowDeskAll();
  persistRig(true);
  persistShowConfig();
  sendRigUpdate();
  pushSyncState(true);
}

function saveCurrentRigPrompt() {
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
  syncRigPresetValue(engine.settings.preset);
  wsSend({ type: 'save_config', show: engine.settings, rigFixtures: clean, savedRigs: appConfig.savedRigs });
  sendRigUpdate();
  showToast(`Rig „${cleanName}“ dauerhaft gespeichert!`);
}

function deleteSavedRig() {
  const val = document.getElementById('rigPresetSelect').value;
  if (!val.startsWith('saved:')) return;
  const name = val.slice(6);
  pushRigUndo();
  delete appConfig.savedRigs[name];
  engine.settings.preset = 'mobile_dj';
  engine.loadRigPreset('mobile_dj');
  selectedFixtureId = null;
  renderer.selectedIdx = -1;
  rebuildRigPresetOptions();
  syncRigPresetValue('mobile_dj');
  renderFixtureInspector();
  renderUnifiedDmxList();
  updateEditorToolbarState();
  const clean = cleanRigSnapshot();
  appConfig.rigFixtures = clean;
  wsSend({ type: 'save_config', show: engine.settings, rigFixtures: clean, savedRigs: appConfig.savedRigs });
  sendRigUpdate();
  showToast(`Rig „${name}“ gelöscht`);
}

document.getElementById('rigPresetSelect').addEventListener('change', (e) => applyRigPresetSelection(e.target.value));
document.getElementById('edRigPresetSelect').addEventListener('change', (e) => applyRigPresetSelection(e.target.value));
document.getElementById('deskRigSelect').addEventListener('change', (e) => {
  const val = e.target.value;
  if (isRemoteSyncMode()) {
    sendRemoteCmd('desk_select_rig', { preset: val });
  } else {
    applyRigPresetSelection(val);
  }
});
document.getElementById('saveRigBtn').addEventListener('click', saveCurrentRigPrompt);
document.getElementById('edSaveRigBtn').addEventListener('click', saveCurrentRigPrompt);
document.getElementById('deleteRigBtn').addEventListener('click', deleteSavedRig);
document.getElementById('edDeleteRigBtn').addEventListener('click', deleteSavedRig);

document.getElementById('edEmptyRigBtn').addEventListener('click', () => {
  if (!engine.fixtures.length) return;
  pushRigUndo();
  engine.fixtures = [];
  selectedFixtureId = null;
  renderer.selectedIdx = -1;
  dmxEngine.clearTestPose();
  persistRig(true);
  sendRigUpdate();
  renderFixtureInspector();
  renderUnifiedDmxList();
  updateEditorToolbarState();
  showToast(t('ed.toast_empty'));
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
  const ok = await copyTextReliable(url);
  showToast(ok ? `Beamer-Visual URL kopiert: ${url}` : `Beamer-Visual URL: ${url}`);
});

// ---------------------------------------------------------------------------
// Editor Toolbar (accessible role="toolbar") & Selected-Fixture Action Strip
// ---------------------------------------------------------------------------
const edToggleGrid = document.getElementById('edToggleGrid');
const edToggleSym = document.getElementById('edToggleSym');
const edToggleSetupLight = document.getElementById('edToggleSetupLight');
const edUndoBtn = document.getElementById('edUndoBtn');
const edSelIdle = document.getElementById('edSelIdle');
const edSelActive = document.getElementById('edSelActive');
const edSelName = document.getElementById('edSelName');
const edSelAddr = document.getElementById('edSelAddr');
const edLocateBtn = document.getElementById('edLocateBtn');
const edDupBtn = document.getElementById('edDupBtn');
const edMirrorBtn = document.getElementById('edMirrorBtn');
const edAlignYBtn = document.getElementById('edAlignYBtn');
const edDistributeBtn = document.getElementById('edDistributeBtn');
const edDeleteFxBtn = document.getElementById('edDeleteFxBtn');

function updateEditorToolbarState() {
  const fx = getSelectedFixture();
  if (edUndoBtn) edUndoBtn.setAttribute('aria-disabled', rigUndoStack.length === 0 ? 'true' : 'false');
  if (edSelIdle && edSelActive) {
    edSelIdle.hidden = Boolean(fx);
    edSelActive.hidden = !fx;
    if (fx) {
      const chCount = profileChannelCount(profileMap[fx.profileId]);
      const endAddr = Math.min(512, (fx.addr || 1) + chCount - 1);
      edSelName.textContent = fx.name;
      edSelAddr.textContent = fx.dmxEnabled ? `DMX ${fx.addr}–${endAddr}` : t('dmx.visual_only');
    }
  }
}

edToggleGrid.addEventListener('click', () => {
  renderer.showGrid = !renderer.showGrid;
  edToggleGrid.setAttribute('aria-pressed', String(renderer.showGrid));
});
edToggleSym.addEventListener('click', () => {
  renderer.showSymmetry = !renderer.showSymmetry;
  edToggleSym.setAttribute('aria-pressed', String(renderer.showSymmetry));
});
edToggleSetupLight.addEventListener('click', () => {
  renderer.setupLight = !renderer.setupLight;
  edToggleSetupLight.setAttribute('aria-pressed', String(renderer.setupLight));
});
edUndoBtn.addEventListener('click', () => {
  if (edUndoBtn.getAttribute('aria-disabled') === 'true') return;
  undoRigChange();
});

edLocateBtn.addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  triggerLocateFixture(fx, 2000);
  showToast(`Test-Flash 2s auf ${fx.name} (DMX ${fx.addr})`);
});
edDupBtn.addEventListener('click', duplicateSelectedFixture);
edMirrorBtn.addEventListener('click', mirrorSelectedFixture);
edAlignYBtn.addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  pushRigUndo();
  const n = alignFixturesY(engine.fixtures, fx);
  persistRig(true);
  sendRigUpdate();
  renderFixtureInspector();
  showToast(`${n} Lampen auf Höhe Y=${(fx.y * 100).toFixed(0)}% ausgerichtet`);
});
edDistributeBtn.addEventListener('click', () => {
  const fx = getSelectedFixture();
  if (!fx) return;
  pushRigUndo();
  const n = distributeFixturesX(engine.fixtures, fx);
  if (n >= 2) {
    persistRig(true);
    sendRigUpdate();
    renderFixtureInspector();
    showToast(`${n} Lampen symmetrisch verteilt`);
  }
});
edDeleteFxBtn.addEventListener('click', deleteSelectedFixture);

// Roving-tabindex fallback for role="toolbar" when native focusgroup is unsupported
const editorToolbarEl = document.getElementById('editorToolbar');
if (editorToolbarEl && !('focusGroup' in HTMLElement.prototype)) {
  const items = Array.from(editorToolbarEl.querySelectorAll('button'));
  items.forEach((b, i) => { b.tabIndex = i === 0 ? 0 : -1; });
  editorToolbarEl.addEventListener('focusin', ({ target }) => {
    if (items.includes(target)) items.forEach((b) => { b.tabIndex = b === target ? 0 : -1; });
  });
  editorToolbarEl.addEventListener('keydown', (e) => {
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    const rtl = getComputedStyle(editorToolbarEl).direction === 'rtl';
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + items.length) % items.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + items.length) % items.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = items.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      items[nextIdx].focus();
    }
  });
}

let dragIdx = -1;
let dragMode = 'none'; // 'none' | 'move' | 'aim'

function canvasNormCoords(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) / Math.max(1, r.width),
    y: (e.clientY - r.top) / Math.max(1, r.height),
  };
}

function findFixtureNear(nx, ny) {
  let best = -1, bestD = 0.038;
  for (let i = 0; i < engine.fixtures.length; i++) {
    const f = engine.fixtures[i];
    const d = Math.hypot((f.x - nx) * 1.4, f.y - ny);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function isNearSelectedAimHandle(nx, ny) {
  const fx = getSelectedFixture();
  if (!fx) return false;
  const h = renderer.getAimHandleNorm(fx);
  return Math.hypot((h.x - nx) * 1.4, h.y - ny) < 0.032;
}

canvas.addEventListener('pointerdown', (e) => {
  if (!renderer.editMode || e.button !== 0) return;
  const { x, y } = canvasNormCoords(e);

  // 1. Check draggable Aim-Handle on currently selected fixture first
  if (renderer.selectedIdx >= 0 && isNearSelectedAimHandle(x, y)) {
    pushRigUndo();
    dragIdx = renderer.selectedIdx;
    dragMode = 'aim';
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'crosshair';
    return;
  }

  // 2. Check fixture body hit
  const idx = findFixtureNear(x, y);
  dragIdx = idx;
  if (idx >= 0) {
    pushRigUndo();
    dragMode = 'move';
    selectFixtureById(engine.fixtures[idx].id);
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  } else {
    dragMode = 'none';
    selectFixtureById(null);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!renderer.editMode) return;
  const { x, y } = canvasNormCoords(e);

  if (dragMode === 'aim' && dragIdx >= 0 && engine.fixtures[dragIdx]) {
    const f = engine.fixtures[dragIdx];
    const r = canvas.getBoundingClientRect();
    const dx = (x - f.x) * Math.max(1, r.width);
    const dy = (y - f.y) * Math.max(1, r.height);
    let deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
    if (renderer.showGrid && !e.altKey) deg = Math.round(deg / 5) * 5 % 360;
    else deg = Math.round(deg) % 360;
    f.a = deg;
    document.getElementById('inspAngleRange').value = deg;
    document.getElementById('inspAngleNum').value = deg;
    sendRigUpdate();
    return;
  }

  if (dragMode === 'move' && dragIdx >= 0 && engine.fixtures[dragIdx]) {
    const snapped = snapStageCoords(x, y, renderer.showGrid && !e.altKey);
    engine.fixtures[dragIdx].x = snapped.x;
    engine.fixtures[dragIdx].y = snapped.y;
    document.getElementById('inspPosX').value = (snapped.x * 100).toFixed(1);
    document.getElementById('inspPosY').value = (snapped.y * 100).toFixed(1);
    sendRigUpdate();
    return;
  }

  // Hover affordance
  if (renderer.selectedIdx >= 0 && isNearSelectedAimHandle(x, y)) {
    renderer.hoverIdx = -1;
    canvas.style.cursor = 'crosshair';
  } else {
    const hov = findFixtureNear(x, y);
    renderer.hoverIdx = hov;
    canvas.style.cursor = hov >= 0 ? 'grab' : 'default';
  }
});

canvas.addEventListener('pointerup', () => {
  if (dragIdx >= 0) {
    persistRig(true);
    renderFixtureInspector();
  }
  dragIdx = -1;
  dragMode = 'none';
  canvas.style.cursor = 'default';
});

canvas.addEventListener('pointerleave', () => {
  renderer.hoverIdx = -1;
  if (dragMode === 'none') canvas.style.cursor = 'default';
});

// Non-destructive right-click in editor (selects fixture instead of deleting it!)
canvas.addEventListener('contextmenu', (e) => {
  if (!renderer.editMode) return;
  e.preventDefault();
  const { x, y } = canvasNormCoords(e);
  const idx = findFixtureNear(x, y);
  if (idx >= 0) selectFixtureById(engine.fixtures[idx].id);
});

canvas.addEventListener('wheel', (e) => {
  if (!renderer.editMode || renderer.selectedIdx < 0) return;
  e.preventDefault();
  const f = engine.fixtures[renderer.selectedIdx];
  f.a = (f.a + (e.deltaY > 0 ? 15 : -15) + 360) % 360;
  document.getElementById('inspAngleRange').value = Math.round(f.a);
  document.getElementById('inspAngleNum').value = Math.round(f.a);
  sendRigUpdate();
  persistRig(false);
}, { passive: false });

// Drag & Drop from Fixture Explorer directly onto Stage Canvas
const stageDropZone = document.getElementById('stageDropZone');
stageDropZone.addEventListener('dragover', (e) => {
  if (appMode !== 'editor') return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  stageDropZone.classList.add('drop-active');
  const { x, y } = canvasNormCoords(e);
  const snapped = snapStageCoords(x, y, renderer.showGrid);
  const prof = draggingProfileId ? profileMap[draggingProfileId] : null;
  renderer.dropPreview = {
    x: snapped.x,
    y: snapped.y,
    label: prof ? prof.name.split('(')[0].trim() : 'Fixture',
  };
});
stageDropZone.addEventListener('dragleave', () => {
  stageDropZone.classList.remove('drop-active');
  renderer.dropPreview = null;
});
stageDropZone.addEventListener('drop', (e) => {
  if (appMode !== 'editor') return;
  e.preventDefault();
  stageDropZone.classList.remove('drop-active');
  renderer.dropPreview = null;
  const profileId = e.dataTransfer.getData('text/plain') || draggingProfileId;
  if (!profileId || !profileMap[profileId]) return;
  const { x, y } = canvasNormCoords(e);
  addFixtureFromProfile(profileId, x, y);
  draggingProfileId = null;
});

// ---------------------------------------------------------------------------
// Live Performance Pads & Keyboard Shortcuts & Tempo Buttons
// ---------------------------------------------------------------------------
const padStrobe = document.getElementById('padStrobe');
const padBlinder = document.getElementById('padBlinder');
const padBlackout = document.getElementById('padBlackout');
const padFreeze = document.getElementById('padFreeze');

function setHoldStrobe(on) {
  if (isRemoteSyncMode()) {
    padStrobe.classList.toggle('active', on);
    sendRemoteCmd('hold_strobe', { on });
    return;
  }
  engine.holdStrobe = on;
  padStrobe.classList.toggle('active', on);
  wsSend({ type: 'os2l_btn', name: 'STROBE', state: on ? 'on' : 'off' });
  pushSyncState(true);
}
function setHoldBlinder(on) {
  if (isRemoteSyncMode()) {
    padBlinder.classList.toggle('active', on);
    sendRemoteCmd('hold_blinder', { on });
    return;
  }
  engine.holdBlinder = on;
  padBlinder.classList.toggle('active', on);
  wsSend({ type: 'os2l_btn', name: 'BLINDER', state: on ? 'on' : 'off' });
  pushSyncState(true);
}
function toggleBlackout() {
  if (isRemoteSyncMode()) {
    sendRemoteCmd('toggle_blackout');
    return;
  }
  engine.blackout = !engine.blackout;
  padBlackout.classList.toggle('active', engine.blackout);
  wsSend({ type: 'os2l_btn', name: 'BLACKOUT', state: engine.blackout ? 'on' : 'off' });
  pushSyncState(true);
}
function toggleFreeze() {
  if (isRemoteSyncMode()) {
    sendRemoteCmd('toggle_freeze');
    return;
  }
  engine.freeze = !engine.freeze;
  padFreeze.classList.toggle('active', engine.freeze);
  pushSyncState(true);
}
function triggerNewSong() {
  if (isRemoteSyncMode()) {
    sendRemoteCmd('new_song');
    return;
  }
  if (engine.settings.palette !== -1) {
    engine.settings.palette = -1;
    persistShowConfig();
  }
  engine.newSong('manual');
  renderColorMixer();
  renderPalettes();
  pushSyncState(true);
}

function bindHoldPad(el, onChange) {
  let held = false;
  const release = () => {
    if (!held) return;
    held = false;
    onChange(false);
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    held = true;
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    onChange(true);
  });
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

document.getElementById('padDrop').addEventListener('click', () => {
  if (isRemoteSyncMode()) {
    sendRemoteCmd('drop');
    return;
  }
  engine.triggerDrop();
  wsSend({ type: 'os2l_btn', name: 'DROP', state: 'on' });
});
bindHoldPad(padStrobe, setHoldStrobe);
bindHoldPad(padBlinder, setHoldBlinder);
document.getElementById('padNextLook').addEventListener('click', () => {
  if (isRemoteSyncMode()) {
    sendRemoteCmd('next_look');
    return;
  }
  engine.nextLook();
  pushSyncState(true);
});
document.getElementById('padNewSong').addEventListener('click', triggerNewSong);
padBlackout.addEventListener('click', toggleBlackout);
padFreeze.addEventListener('click', toggleFreeze);

document.getElementById('tapBtn').addEventListener('click', () => {
  if (isRemoteSyncMode()) { sendRemoteCmd('tap_bpm'); return; }
  engine.tapBpm();
  pushSyncState(true);
});
document.getElementById('halfBpmBtn').addEventListener('click', () => {
  if (isRemoteSyncMode()) { sendRemoteCmd('half_bpm'); return; }
  engine.bpm = Math.max(60, engine.bpm * 0.5);
  engine.period = 60 / engine.bpm;
  pushSyncState(true);
});
document.getElementById('dblBpmBtn').addEventListener('click', () => {
  if (isRemoteSyncMode()) { sendRemoteCmd('dbl_bpm'); return; }
  engine.bpm = Math.min(200, engine.bpm * 2);
  engine.period = 60 / engine.bpm;
  pushSyncState(true);
});
document.getElementById('lockBpmBtn').addEventListener('click', (e) => {
  if (isRemoteSyncMode()) { sendRemoteCmd('toggle_bpm_lock'); return; }
  engine.settings.bpmLock = !engine.settings.bpmLock;
  e.target.classList.toggle('btn-active', engine.settings.bpmLock);
  pushSyncState(true);
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
  if (builderDialog.open || guideDialog.open || lanDialog.open) return;

  // Dedicated EDITOR keyboard shortcuts
  if (appMode === 'editor') {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      undoRigChange();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      duplicateSelectedFixture();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selectedFixtureId) {
        e.preventDefault();
        deleteSelectedFixture();
      }
      return;
    }
    if (e.key === 'Escape' && selectedFixtureId) {
      selectFixtureById(null);
      return;
    }
    if (e.key === 'b' || e.key === 'B') toggleBlackout();
    return;
  }

  if (appMode === 'setup') {
    return;
  }

  // Dedicated SHOW (Live Lichtpult) keyboard shortcuts
  if (appMode === 'show') {
    if (e.repeat) return;
    if (e.code === 'Space' || e.key === 'b' || e.key === 'B') {
      e.preventDefault();
      showDesk.blackout = !showDesk.blackout;
      syncDeskActionButtons();
      notifyDeskChanged(true);
      return;
    }
    if (e.key === 'f' || e.key === 'F') {
      showDesk.holdBlinder = true;
      syncDeskActionButtons();
      notifyDeskChanged(true);
      return;
    }
    if (e.key === 's' || e.key === 'S') {
      showDesk.holdStrobe = true;
      syncDeskActionButtons();
      notifyDeskChanged(true);
      return;
    }
    if (e.key === 'p' || e.key === 'P') {
      showDesk.freeze = !showDesk.freeze;
      syncDeskActionButtons();
      notifyDeskChanged(true);
      return;
    }
    if (e.key === 't' || e.key === 'T') {
      if (isRemoteSyncMode()) sendRemoteCmd('tap_bpm');
      else { engine.tapBpm(); pushSyncState(true); }
      return;
    }
    if ((e.key >= '1' && e.key <= '9') || e.key === '0') {
      const idx = e.key === '0' ? 9 : Number(e.key) - 1;
      const sc = showDesk.scenes[idx];
      if (sc) triggerDeskRecallScene(sc);
    }
    return;
  }

  if (e.repeat) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (isRemoteSyncMode()) sendRemoteCmd('drop');
    else { engine.triggerDrop(); wsSend({ type: 'os2l_btn', name: 'DROP', state: 'on' }); }
  }
  else if (e.key === 's' || e.key === 'S') setHoldStrobe(true);
  else if (e.key === 'f' || e.key === 'F') setHoldBlinder(true);
  else if (e.key === 'b' || e.key === 'B') toggleBlackout();
  else if (e.key === 'p' || e.key === 'P') toggleFreeze();
  else if (e.key === 'n' || e.key === 'N') {
    if (isRemoteSyncMode()) sendRemoteCmd('next_look');
    else { engine.nextLook(); pushSyncState(true); }
  }
  else if (e.key === 'g' || e.key === 'G') triggerNewSong();
  else if (e.key === 't' || e.key === 'T') {
    if (isRemoteSyncMode()) sendRemoteCmd('tap_bpm');
    else { engine.tapBpm(); pushSyncState(true); }
  }
  else if (e.key >= '1' && e.key <= '6') {
    recallLiveCue(Number(e.key) - 1);
  }
});

window.addEventListener('keyup', (e) => {
  if (appMode === 'show') {
    if (e.key === 's' || e.key === 'S') { showDesk.holdStrobe = false; syncDeskActionButtons(); notifyDeskChanged(true); }
    else if (e.key === 'f' || e.key === 'F') { showDesk.holdBlinder = false; syncDeskActionButtons(); notifyDeskChanged(true); }
    return;
  }
  if (e.key === 's' || e.key === 'S') setHoldStrobe(false);
  else if (e.key === 'f' || e.key === 'F') setHoldBlinder(false);
});

// ---------------------------------------------------------------------------
// SHOW Mode — Live Lighting Desk (delegated to modules/show-desk-ui.js)
// ---------------------------------------------------------------------------
const {
  getDeskProgTab,
  persistDeskScenes,
  triggerDeskRecallScene,
  renderDeskGroupFaders,
  renderDeskSelection,
  syncDeskProgrammerFromSelection,
  renderDeskScenes,
  renderShowDeskAll,
} = initShowDeskUI({
  engine,
  showDesk,
  dmxEngine,
  getAppConfig: () => appConfig,
  getProfileMap: () => profileMap,
  isRemoteSyncMode,
  sendRemoteCmd,
  pushSyncState,
  notifyDeskChanged,
  setDeskLastLocalEditMs: (ms) => { deskLastLocalEditMs = ms; },
  triggerLocateFixture,
  showToast,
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
let sentStandbyZero = false;

function stepAndDispatch() {
  const now = performance.now();
  const dt = (now - lastEngineMs) / 1000;
  lastEngineMs = now;

  // In Wi-Fi Remote mode, PC Master drives ShowEngine, DMX, MIDI & Visual frames!
  if (!isMasterClient) return;

  // Keep running SHOW desk smoothly even while visiting global SETUP!
  const useShowDesk = appMode === 'show' || (appMode === 'setup' && lastControlMode === 'show');
  const frame = useShowDesk
    ? showDesk.step(dt, engine.fixtures, profileMap, engine)
    : engine.step(dt);
  latestFrame = frame;

  const outputActive = useShowDesk
    ? (showDesk.dmxLive || dmxEngine.hasActiveOverride())
    : (engine.running || engine.testScene !== 'off' || dmxEngine.hasActiveOverride());

  // 1. Wolfmix MK2 MIDI (only when show is running)
  if (midiCtrl && engine.running) midiCtrl.onShowFrame(frame);

  // 2. Unified Channel-Driven Multi-Universe DMX512 Compilation & Transmission (~35 Hz)
  //    When stopped (STANDBY) with no Test Scene / Locate / Limit-Test: send ONE clean
  //    all-zeros frame across all active universes to shut lights off cleanly!
  if (appConfig) {
    dmxEngine.computeUniverses(frame, engine.fixtures, profileMap);
    const hwReady = Boolean(appConfig.artnet?.enabled || appConfig.sacn?.enabled || latestHwStatus?.usbdmx?.connected);
    if (hwReady) {
      if (outputActive) {
        sentStandbyZero = false;
        if (now - lastDmxSent >= 26) {
          lastDmxSent = now;
          wsSend({ type: 'dmx_frame', dmx: dmxEngine.toBase64(0), universes: dmxEngine.toMultiUniverseBase64() });
        }
      } else if (!sentStandbyZero) {
        sentStandbyZero = true;
        lastDmxSent = now;
        wsSend({ type: 'dmx_frame', dmx: dmxEngine.toBase64(0), universes: dmxEngine.toMultiUniverseBase64() });
      }
    }
  }

  // 3. Relay live frame to /backdrop, /visual & connected Wi-Fi remotes (~40 Hz)
  const visCount = latestHwStatus?.visualClients || 0;
  const remCount = latestHwStatus?.remoteClients || 0;
  if ((visCount > 0 || remCount > 0) && now - lastWsFrameSent >= 20) {
    lastWsFrameSent = now;
    wsSend({ type: 'frame', frame });
  }
}

function paintUI() {
  const frame = latestFrame;
  if (frame) {
    if (!isMasterClient && appConfig) {
      dmxEngine.computeUniverses(frame, engine.fixtures, profileMap);
    }
    const stageHidden = appMode === 'setup' || (appMode !== 'editor' && Boolean(stageCollapsedByMode[appMode]));
    if (!stageHidden) {
      renderer.render(frame, engine.fixtures);
    }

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

    // Live DMX channel values in Editor Inspector & SHOW Raw tab
    if (appMode === 'editor' && selectedFixtureId) {
      const chMap = document.getElementById('inspChannelMap');
      if (chMap) {
        chMap.querySelectorAll('[data-dmx-idx]').forEach((sp) => {
          const idx = Number(sp.dataset.dmxIdx);
          if (idx >= 0 && idx < 512) sp.textContent = String(dmxEngine.universe[idx]);
        });
      }
    } else if (appMode === 'show' && getDeskProgTab() === 'raw') {
      const rawList = document.getElementById('deskRawChannelList');
      if (rawList) {
        rawList.querySelectorAll('[data-desk-raw-idx]').forEach((sp) => {
          const idx = Number(sp.dataset.deskRawIdx);
          const uNum = Number(sp.dataset.deskRawUniv) || 0;
          const uBuf = dmxEngine.getUniverseBuffer(uNum);
          if (idx >= 0 && idx < 512) sp.textContent = String(uBuf[idx]);
        });
      }
    }

    if (appMode === 'editor') {
      let usedCh = 0;
      for (const fx of engine.fixtures) {
        if (fx.dmxEnabled) usedCh += profileChannelCount(profileMap[fx.profileId]);
      }
      const stateTag = engine.testScene !== 'off'
        ? frame.movePatternName
        : engine.running ? 'LIVE' : 'STANDBY';
      previewStatus.textContent = `${stateTag} • ${engine.fixtures.length} Lampen • ${usedCh} / 512 DMX`;
    } else {
      const visCount = latestHwStatus?.visualClients || 0;
      const modeStr = !engine.running && engine.testScene === 'off'
        ? 'STANDBY (Gestoppt)'
        : engine.testScene !== 'off'
          ? frame.movePatternName
          : engine.audioMode === 'system' ? 'System-Audio'
            : engine.audioMode === 'mic' ? 'Line-In'
              : `Demo ${engine.demoBpm} BPM`;
      const moveStr = engine.running && frame.movePatternName ? ` • ${frame.movePatternName}` : '';
      const fxStr = engine.running && frame.colorFxName ? ` • FX: ${frame.colorFxName}` : '';
      const prefix = isMasterClient ? '' : `${t('remote.pill')} • `;
      const remCount = latestHwStatus?.remoteClients || 0;
      const remStr = isMasterClient && remCount > 0 ? ` • Remote: ${remCount}` : '';
      previewStatus.textContent = `${prefix}${modeStr}${moveStr}${fxStr} • Visuals: ${visCount}${remStr}`;
    }

    if (midiCtrl) {
      midiTxCount.textContent = `Notes: ${midiCtrl.notesSent} • Clock: ${midiCtrl.clockPulses}`;
    }
  }
  requestAnimationFrame(paintUI);
}

ensureAuthenticated().then(() => loadConfig()).then(() => {
  try {
    const worker = new Worker('/js/ticker-worker.js');
    worker.onmessage = () => stepAndDispatch();
    worker.postMessage({ cmd: 'start', intervalMs: 25 }); // 40 Hz background-safe!
  } catch (_) {
    setInterval(stepAndDispatch, 25);
  }
  requestAnimationFrame(paintUI);
});
