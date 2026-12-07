/**
 * TAKTLUX — Live DJ Dashboard Controller
 * Unified Stage=DMX Rig, Custom Fixture Builder, OFL/QXF Importer,
 * 1-3 Live Color Mixer, Web-Worker Background Ticker, Wolfmix MIDI/OS2L & USB-DMX/Art-Net.
 */

'use strict';

import { ShowEngine, FX_TYPES, PALETTES, MOVE_PATTERNS, IDLE_MODES, IDLE_COLORS, buildPresetRig } from './show-engine.js';
import {
  ShowDesk,
  DESK_COLOR_SWATCHES,
  DESK_POSITION_PRESETS,
  DESK_MOVE_FX,
  getFixtureDeskGroup,
  hexToRgb01,
} from './show-desk.js';
import { StageRenderer, BACKDROP_PATTERNS } from './visual-renderer.js';
import { WolfmixMidiController, DmxUniverseEngine } from './hardware-bridges.js';
import { getLang, setLang, t, applyI18n } from './i18n.js';
import { renderQrSvg } from './qrcode.js';
import {
  CHANNEL_ROLES,
  BUILDER_TEMPLATES,
  profileChannelCount,
  slugifyId,
  normalizeFixtureInstance,
  detectDmxCollisions,
  findNextFreeAddress,
  parseOflFixture,
  parseQxfFixture,
  migrateLegacyConfig,
  snapStageCoords,
  mirrorFixtureLR,
  autoPatchRig,
  alignFixturesY,
  distributeFixturesX,
} from './fixture-library.js';

const engine = new ShowEngine();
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
// Toast Helper
// ---------------------------------------------------------------------------
const toastEl = document.getElementById('toast');
let toastTimer;
let toastRemainingMs = 2800;
function showToast(msg, durationMs = null) {
  const text = String(msg ?? '');
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  const autoMs = Math.max(2800, Math.min(9000, 1600 + text.length * 48));
  toastRemainingMs = Number.isFinite(durationMs) ? durationMs : autoMs;
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), toastRemainingMs);
}
toastEl.addEventListener('pointerenter', () => clearTimeout(toastTimer));
toastEl.addEventListener('pointerleave', () => {
  if (toastEl.classList.contains('show')) {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), Math.min(toastRemainingMs, 2500));
  }
});
toastEl.addEventListener('click', () => {
  clearTimeout(toastTimer);
  toastEl.classList.remove('show');
});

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
const authPinDialog = document.getElementById('authPinDialog');
const authPinForm = document.getElementById('authPinForm');
const authPinInput = document.getElementById('authPinInput');
const authPinError = document.getElementById('authPinError');
let authUnlocked = true;
let authWaitPromise = null;

// Keep PIN lock active on Esc even in browsers without `closedby="none"` support (e.g. Safari)
authPinDialog.addEventListener('cancel', (e) => {
  if (!authUnlocked) e.preventDefault();
});

async function fetchAuthStatus() {
  const res = await fetch('/api/auth/status', { cache: 'no-store' });
  if (!res.ok) return { authenticated: true, authRequired: false };
  return res.json();
}

function promptForAuthPin() {
  if (authWaitPromise) return authWaitPromise;
  authUnlocked = false;
  authPinError.textContent = '';
  authPinInput.value = '';
  if (!authPinDialog.open) authPinDialog.showModal();
  requestAnimationFrame(() => authPinInput.focus());

  authWaitPromise = new Promise((resolve) => {
    const onSubmit = async (e) => {
      e.preventDefault();
      const raw = String(authPinInput.value || '').trim();
      if (!raw) return;
      const digitsOnly = raw.replace(/\s+/g, '');
      const body = /^\d{6}$/.test(digitsOnly) ? { pin: digitsOnly } : { token: raw };
      authPinError.textContent = '';
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.ok) {
          authUnlocked = true;
          authPinForm.removeEventListener('submit', onSubmit);
          authWaitPromise = null;
          authPinInput.value = '';
          if (authPinDialog.open) authPinDialog.close();
          resolve(true);
          return;
        }
        if (res.status === 429) {
          authPinError.textContent = t('auth.rate_limited');
        } else {
          authPinError.textContent = t('auth.invalid');
        }
        authPinInput.select();
      } catch (_) {
        authPinError.textContent = t('auth.invalid');
      }
    };
    authPinForm.addEventListener('submit', onSubmit);
  });
  return authWaitPromise;
}

async function ensureAuthenticated() {
  try {
    const st = await fetchAuthStatus();
    if (st.authRequired && !st.authenticated) {
      await promptForAuthPin();
    } else {
      authUnlocked = true;
    }
  } catch (_) {}
}

async function copyTextReliable(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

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

function setBuilderTab(tab = 'custom') {
  const mode = tab === 'ofl' ? 'ofl' : tab === 'import' ? 'import' : 'custom';
  bldTabCustom.classList.toggle('btn-active', mode === 'custom');
  bldTabOflOnline.classList.toggle('btn-active', mode === 'ofl');
  bldTabImport.classList.toggle('btn-active', mode === 'import');
  bldPaneCustom.hidden = mode !== 'custom';
  bldPaneOflOnline.hidden = mode !== 'ofl';
  bldPaneImport.hidden = mode !== 'import';
  const parsedBox = document.getElementById('oflParsedBox');
  if (parsedBox) {
    parsedBox.hidden = mode === 'custom' || !parsedImportData;
  }
  if (mode === 'ofl') {
    ensureOflOnlineLoaded();
    requestAnimationFrame(() => document.getElementById('oflOnlineSearch')?.focus());
  }
}

function openFixtureBuilder(tab = 'custom', preloadProfile = null, initialOflQuery = null) {
  populateBuilderSources();
  if (preloadProfile) {
    loadProfileIntoBuilder(preloadProfile);
  }
  if (typeof initialOflQuery === 'string') {
    const inp = document.getElementById('oflOnlineSearch');
    if (inp) inp.value = initialOflQuery;
    oflOnlineLoaded = false;
  }
  setBuilderTab(tab);
  renderBuilderChannels();
  renderCustomProfilesList();
  builderDialog.showModal();
}

document.getElementById('openLanBtn').addEventListener('click', openLanAccessDialog);
document.getElementById('openGuideBtn').addEventListener('click', () => guideDialog.showModal());
document.getElementById('openBuilderBtn').addEventListener('click', () => openFixtureBuilder('custom'));
document.getElementById('openImportBtn').addEventListener('click', () => openFixtureBuilder('ofl'));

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

// ---------------------------------------------------------------------------
// Screen Wake Lock (keeps screen awake during live gigs when supported)
// ---------------------------------------------------------------------------
let wakeLockSentinel = null;
let wakeLockWanted = false;
const wakeLockBtn = document.getElementById('wakeLockBtn');

function updateWakeLockUI() {
  if (!wakeLockBtn) return;
  const active = Boolean(wakeLockSentinel && !wakeLockSentinel.released);
  wakeLockBtn.setAttribute('aria-pressed', String(active));
  wakeLockBtn.classList.toggle('btn-active', active);
}

async function acquireWakeLock(silent = false) {
  if (!('wakeLock' in navigator) || !navigator.wakeLock?.request) {
    wakeLockWanted = false;
    updateWakeLockUI();
    if (!silent) showToast(t('wake.unsupported'));
    return false;
  }
  try {
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
      updateWakeLockUI();
    });
    updateWakeLockUI();
    if (!silent) showToast(t('wake.on'));
    return true;
  } catch (_) {
    wakeLockSentinel = null;
    wakeLockWanted = false;
    updateWakeLockUI();
    if (!silent) showToast(t('wake.unsupported'));
    return false;
  }
}

wakeLockBtn.addEventListener('click', async () => {
  if (wakeLockWanted || (wakeLockSentinel && !wakeLockSentinel.released)) {
    wakeLockWanted = false;
    try { await wakeLockSentinel?.release(); } catch (_) {}
    wakeLockSentinel = null;
    updateWakeLockUI();
    showToast(t('wake.off'));
  } else {
    wakeLockWanted = true;
    await acquireWakeLock(false);
  }
});

document.addEventListener('visibilitychange', () => {
  if (wakeLockWanted && document.visibilityState === 'visible' && (!wakeLockSentinel || wakeLockSentinel.released)) {
    acquireWakeLock(true);
  }
});

for (const dlg of [guideDialog, builderDialog, lanDialog]) {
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
// Live Cues / Favorite Looks (6 One-Tap Slots, Synced across PC & Phone)
// ---------------------------------------------------------------------------
const DEFAULT_LIVE_CUES = [
  {
    name: 'Warm Intro',
    palette: -2,
    customColors: ['#ffaa00', '#ff5500', '#ffffff'],
    customColorCount: 2,
    intensity: 0.75,
    strobeAmt: 0.15,
    movePattern: 5,
    moveSpeed: 0.35,
    moveSize: 0.40,
    backdropPattern: -1,
  },
  {
    name: 'Festival Drop',
    palette: -2,
    customColors: ['#ff0099', '#00c8ff', '#ffaa00'],
    customColorCount: 3,
    intensity: 1.15,
    strobeAmt: 0.70,
    movePattern: 0,
    moveSpeed: 0.85,
    moveSize: 0.75,
    backdropPattern: -1,
  },
  {
    name: 'Techno Red/W',
    palette: -2,
    customColors: ['#ff0000', '#ffffff', '#ff0000'],
    customColorCount: 2,
    intensity: 1.0,
    strobeAmt: 0.85,
    movePattern: 3,
    moveSpeed: 0.95,
    moveSize: 0.70,
    backdropPattern: -1,
  },
  {
    name: 'Club Blue/UV',
    palette: -2,
    customColors: ['#0000ff', '#8800ff', '#00c8ff'],
    customColorCount: 2,
    intensity: 0.90,
    strobeAmt: 0.40,
    movePattern: 1,
    moveSpeed: 0.55,
    moveSize: 0.60,
    backdropPattern: -1,
  },
  {
    name: 'Chill Sunset',
    palette: -2,
    customColors: ['#ff5500', '#ff0099', '#ffe600'],
    customColorCount: 2,
    intensity: 0.70,
    strobeAmt: 0.0,
    movePattern: 2,
    moveSpeed: 0.30,
    moveSize: 0.45,
    backdropPattern: -1,
  },
  {
    name: 'Auto Show',
    palette: -1,
    customColors: ['#ff0066', '#00c8ff', '#ffaa00'],
    customColorCount: 2,
    intensity: 1.0,
    strobeAmt: 0.55,
    movePattern: -1,
    moveSpeed: 0.60,
    moveSize: 0.60,
    backdropPattern: -1,
  },
];

let activeCueIdx = -1;
let cueSaveMode = false;
const cueSaveModeBtn = document.getElementById('cueSaveModeBtn');
const cueResetBtn = document.getElementById('cueResetBtn');

function getLiveCues() {
  if (Array.isArray(appConfig?.liveCues) && appConfig.liveCues.length === 6) {
    return appConfig.liveCues;
  }
  return DEFAULT_LIVE_CUES.map(c => ({ ...c, customColors: [...c.customColors] }));
}

function setCueSaveMode(on) {
  cueSaveMode = Boolean(on);
  if (cueSaveModeBtn) {
    cueSaveModeBtn.setAttribute('aria-pressed', String(cueSaveMode));
    cueSaveModeBtn.classList.toggle('btn-active', cueSaveMode);
    cueSaveModeBtn.textContent = cueSaveMode ? t('live.cues_save_active') : t('live.cues_save');
  }
  const grid = document.getElementById('liveCueGrid');
  if (grid) grid.classList.toggle('save-armed', cueSaveMode);
}

function recallLiveCue(idx) {
  const cues = getLiveCues();
  const cue = cues[idx];
  if (!cue) return;
  activeCueIdx = idx;
  const patch = {
    palette: cue.palette ?? -1,
    customColors: Array.isArray(cue.customColors) ? [...cue.customColors] : [...engine.settings.customColors],
    customColorCount: cue.customColorCount ?? 2,
    intensity: cue.intensity ?? 1.0,
    strobeAmt: cue.strobeAmt ?? 0.55,
    movePattern: cue.movePattern ?? -1,
    moveSpeed: cue.moveSpeed ?? 0.6,
    moveSize: cue.moveSize ?? 0.6,
    backdropPattern: cue.backdropPattern ?? -1,
  };
  Object.assign(engine.settings, patch);
  syncShowControlsFromEngine();
  persistShowConfig();
  renderLiveCues();
  showToast(t('live.cue_recalled', { name: cue.name }));
}

function saveCurrentLookToCue(idx) {
  const cues = getLiveCues();
  const cur = cues[idx] || DEFAULT_LIVE_CUES[idx];
  const entered = window.prompt('Name für Live-Cue:', cur.name || `Cue ${idx + 1}`);
  if (entered === null) {
    setCueSaveMode(false);
    return;
  }
  const cleanName = entered.trim() || cur.name || `Cue ${idx + 1}`;
  cues[idx] = {
    name: cleanName.slice(0, 24),
    palette: engine.settings.palette ?? -1,
    customColors: Array.isArray(engine.settings.customColors) ? [...engine.settings.customColors] : ['#ff0066', '#00c8ff', '#ffaa00'],
    customColorCount: engine.settings.customColorCount ?? 2,
    intensity: engine.settings.intensity ?? 1.0,
    strobeAmt: engine.settings.strobeAmt ?? 0.55,
    movePattern: engine.settings.movePattern ?? -1,
    moveSpeed: engine.settings.moveSpeed ?? 0.6,
    moveSize: engine.settings.moveSize ?? 0.6,
    backdropPattern: engine.settings.backdropPattern ?? -1,
  };
  if (appConfig) appConfig.liveCues = cues;
  activeCueIdx = idx;
  setCueSaveMode(false);
  wsSend({ type: 'save_config', liveCues: cues });
  renderLiveCues();
  showToast(t('live.cue_saved', { name: cues[idx].name }));
}

function renderLiveCues() {
  const grid = document.getElementById('liveCueGrid');
  if (!grid) return;
  const cues = getLiveCues();
  if (cueSaveModeBtn) {
    cueSaveModeBtn.textContent = cueSaveMode ? t('live.cues_save_active') : t('live.cues_save');
  }
  grid.innerHTML = '';
  cues.forEach((cue, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cue-btn' + (activeCueIdx === idx ? ' active' : '');

    const bar = document.createElement('span');
    bar.className = 'cue-swatch-bar';
    if (cue.palette === -1) {
      bar.style.background = 'linear-gradient(90deg, #ff0066, #ffaa00, #00c8ff, #8800ff)';
    } else {
      const cols = Array.isArray(cue.customColors) ? cue.customColors : ['#ff0066', '#00c8ff'];
      const n = Math.max(1, Math.min(3, Number(cue.customColorCount) || 2));
      const used = cols.slice(0, n);
      bar.style.background = used.length === 1 ? used[0] : `linear-gradient(90deg, ${used.join(', ')})`;
    }

    const row = document.createElement('span');
    row.className = 'cue-btn-row';
    const lbl = document.createElement('span');
    lbl.className = 'cue-btn-name';
    lbl.textContent = cue.name || `Cue ${idx + 1}`;
    const kbd = document.createElement('kbd');
    kbd.textContent = String(idx + 1);
    row.append(lbl, kbd);

    btn.append(bar, row);
    btn.addEventListener('click', () => {
      if (cueSaveMode) saveCurrentLookToCue(idx);
      else recallLiveCue(idx);
    });
    grid.appendChild(btn);
  });
}

cueSaveModeBtn.addEventListener('click', () => setCueSaveMode(!cueSaveMode));
cueResetBtn.addEventListener('click', () => {
  const fresh = DEFAULT_LIVE_CUES.map(c => ({ ...c, customColors: [...c.customColors] }));
  if (appConfig) appConfig.liveCues = fresh;
  activeCueIdx = -1;
  setCueSaveMode(false);
  wsSend({ type: 'save_config', liveCues: fresh });
  renderLiveCues();
  showToast(t('live.cue_reset_done'));
});

// ---------------------------------------------------------------------------
// Live 1-3 Color Mixer & Quick Palettes
// ---------------------------------------------------------------------------
const QUICK_COLORS = [
  { name: 'Rot',     hex: '#ff0000' },
  { name: 'Orange',  hex: '#ff5500' },
  { name: 'Gold',    hex: '#ffaa00' },
  { name: 'Gelb',    hex: '#ffe600' },
  { name: 'Lime',    hex: '#7bff00' },
  { name: 'Grün',    hex: '#00ff00' },
  { name: 'Mint',    hex: '#00ffd0' },
  { name: 'Cyan',    hex: '#00c8ff' },
  { name: 'Blau',    hex: '#0000ff' },
  { name: 'Violett', hex: '#8800ff' },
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
  idleModeSelect.value = engine.settings.idleMode || 'chill';
  idleColorSelect.value = engine.settings.idleColor || 'auto';
  syncIdleColorRow();
  syncSlider('slIntensity', 'outIntensity', Math.round((engine.settings.intensity ?? 1) * 100));
  syncSlider('slHaze', 'outHaze', Math.round((engine.settings.haze ?? 0.65) * 100));
  syncSlider('slStrobeAmt', 'outStrobeAmt', Math.round((engine.settings.strobeAmt ?? 0.55) * 100));
  syncSlider('slMoveSpeed', 'outMoveSpeed', Math.round((engine.settings.moveSpeed ?? 0.6) * 100));
  syncSlider('slMoveSize', 'outMoveSize', Math.round((engine.settings.moveSize ?? 0.6) * 100));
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
      ? ports.map(p => `<option value="${escHtml(p)}">${escHtml(p)}</option>`).join('')
      : '<option value="">Kein COM</option>';
    if (prevVal && ports.includes(prevVal)) comSel.value = prevVal;
  }
}

// ---------------------------------------------------------------------------
// Unified Rig Persistence & Presets
// ---------------------------------------------------------------------------
const BUILTIN_PRESETS = [
  ['festival',    'Festival-Mainstage (Voll-Rig)'],
  ['mobile_dj',   'Mobile DJ-Rig (4× Wash MH + KLS + Blinder)'],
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

  syncRigPresetValue(presetVal);
  backdropPatternSelect.value = String(engine.settings.backdropPattern ?? -1);
  movePatternSelect.value = String(engine.settings.movePattern ?? -1);
  idleModeSelect.value = engine.settings.idleMode || 'chill';
  idleColorSelect.value = engine.settings.idleColor || 'auto';
  syncIdleColorRow();
  syncSlider('slIntensity', 'outIntensity', Math.round((engine.settings.intensity ?? 1) * 100));
  syncSlider('slHaze', 'outHaze', Math.round((engine.settings.haze ?? 0.65) * 100));
  syncSlider('slStrobeAmt', 'outStrobeAmt', Math.round((engine.settings.strobeAmt ?? 0.55) * 100));
  syncSlider('slMoveSpeed', 'outMoveSpeed', Math.round((engine.settings.moveSpeed ?? 0.6) * 100));
  syncSlider('slMoveSize', 'outMoveSize', Math.round((engine.settings.moveSize ?? 0.6) * 100));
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
const bldTabOflOnline = document.getElementById('bldTabOflOnline');
const bldTabImport = document.getElementById('bldTabImport');
const bldPaneCustom = document.getElementById('bldPaneCustom');
const bldPaneOflOnline = document.getElementById('bldPaneOflOnline');
const bldPaneImport = document.getElementById('bldPaneImport');

bldTabCustom.addEventListener('click', () => setBuilderTab('custom'));
bldTabOflOnline.addEventListener('click', () => setBuilderTab('ofl'));
bldTabImport.addEventListener('click', () => setBuilderTab('import'));

function populateBuilderSources() {
  const sel = document.getElementById('bldLoadSource');
  if (!sel) return;
  sel.innerHTML = '';

  const tplGrp = document.createElement('optgroup');
  tplGrp.label = 'Schnell-Vorlagen';
  for (const tpl of BUILDER_TEMPLATES) {
    const opt = document.createElement('option');
    opt.value = `tpl:${tpl.id}`;
    opt.textContent = `${tpl.name}`;
    tplGrp.appendChild(opt);
  }
  sel.appendChild(tplGrp);

  const profs = Object.values(profileMap).sort((a, b) => {
    if (Boolean(a.builtin) !== Boolean(b.builtin)) return a.builtin ? 1 : -1;
    return `${a.manufacturer || ''} ${a.name || ''}`.localeCompare(`${b.manufacturer || ''} ${b.name || ''}`);
  });
  const profGrp = document.createElement('optgroup');
  profGrp.label = 'Bestehendes Profil klonen / bearbeiten';
  for (const p of profs) {
    const opt = document.createElement('option');
    opt.value = `prof:${p.id}`;
    opt.textContent = `${p.manufacturer ? p.manufacturer + ' — ' : ''}${p.name} (${profileChannelCount(p)}ch)`;
    profGrp.appendChild(opt);
  }
  sel.appendChild(profGrp);
}

function loadProfileIntoBuilder(prof) {
  if (!prof) return;
  document.getElementById('bldManuf').value = prof.manufacturer && prof.manufacturer !== 'Template' ? prof.manufacturer : 'Custom';
  const cleanName = String(prof.name || '').replace(/\s*\(\d+ch\)\s*$/i, '').trim();
  document.getElementById('bldName').value = prof.builtin ? `${cleanName} Custom` : cleanName;
  document.getElementById('bldCategory').value = prof.category || 'wash';
  document.getElementById('bldVisualType').value = String(Number.isFinite(prof.visualType) ? prof.visualType : 1);
  builderChannels = (Array.isArray(prof.channels) && prof.channels.length)
    ? prof.channels.map(c => ({ ...c }))
    : [{ role: 'dimmer' }];
  renderBuilderChannels();
}

document.getElementById('bldLoadBtn').addEventListener('click', () => {
  const val = document.getElementById('bldLoadSource').value;
  if (val.startsWith('tpl:')) {
    const tpl = BUILDER_TEMPLATES.find(t => t.id === val.slice(4));
    if (tpl) {
      loadProfileIntoBuilder(tpl);
      showToast(`Vorlage geladen: ${tpl.name}`);
    }
  } else if (val.startsWith('prof:')) {
    const prof = profileMap[val.slice(5)];
    if (prof) {
      loadProfileIntoBuilder(prof);
      showToast(`Profil in Editor geladen: ${prof.name}`);
    }
  }
});

function renderBuilderChannels() {
  const list = document.getElementById('bldChannelsList');
  const countBadge = document.getElementById('bldChCountBadge');
  if (countBadge) countBadge.textContent = `${builderChannels.length} ch`;
  list.innerHTML = '';
  builderChannels.forEach((ch, idx) => {
    const row = document.createElement('div');
    row.className = 'builder-ch-row';

    const num = document.createElement('span');
    num.className = 'builder-ch-num';
    num.textContent = `Ch ${String(idx + 1).padStart(2, '0')}`;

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

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'btn-sm';
    upBtn.textContent = '↑';
    upBtn.title = 'Kanal nach oben';
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => {
      if (idx <= 0) return;
      [builderChannels[idx - 1], builderChannels[idx]] = [builderChannels[idx], builderChannels[idx - 1]];
      renderBuilderChannels();
    });

    const dnBtn = document.createElement('button');
    dnBtn.type = 'button';
    dnBtn.className = 'btn-sm';
    dnBtn.textContent = '↓';
    dnBtn.title = 'Kanal nach unten';
    dnBtn.disabled = idx === builderChannels.length - 1;
    dnBtn.addEventListener('click', () => {
      if (idx >= builderChannels.length - 1) return;
      [builderChannels[idx + 1], builderChannels[idx]] = [builderChannels[idx], builderChannels[idx + 1]];
      renderBuilderChannels();
    });

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'btn-sm';
    dupBtn.textContent = '+';
    dupBtn.title = 'Kanal duplizieren';
    dupBtn.addEventListener('click', () => {
      if (builderChannels.length >= 64) return;
      builderChannels.splice(idx + 1, 0, { ...ch });
      renderBuilderChannels();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-sm';
    delBtn.textContent = '×';
    delBtn.title = 'Kanal entfernen';
    delBtn.addEventListener('click', () => {
      if (builderChannels.length <= 1) return;
      builderChannels.splice(idx, 1);
      renderBuilderChannels();
    });

    row.append(num, roleSel, extraInp, upBtn, dnBtn, dupBtn, delBtn);
    list.appendChild(row);
  });
}

document.getElementById('bldAddChBtn').addEventListener('click', () => {
  if (builderChannels.length >= 64) return;
  builderChannels.push({ role: 'dimmer' });
  renderBuilderChannels();
});
document.getElementById('bldBlockPt16Btn').addEventListener('click', () => {
  if (builderChannels.length + 4 > 64) return;
  builderChannels.push({ role: 'pan' }, { role: 'pan_fine' }, { role: 'tilt' }, { role: 'tilt_fine' });
  renderBuilderChannels();
});
document.getElementById('bldBlockRgbwBtn').addEventListener('click', () => {
  if (builderChannels.length + 4 > 64) return;
  builderChannels.push({ role: 'r' }, { role: 'g' }, { role: 'b' }, { role: 'w' });
  renderBuilderChannels();
});
document.getElementById('bldBlockSeg4Btn').addEventListener('click', () => {
  if (builderChannels.length + 12 > 64) return;
  for (let s = 0; s < 4; s++) {
    builderChannels.push({ role: 'seg_r', segment: s }, { role: 'seg_g', segment: s }, { role: 'seg_b', segment: s });
  }
  renderBuilderChannels();
});
document.getElementById('bldClearChBtn').addEventListener('click', () => {
  builderChannels = [{ role: 'dimmer' }];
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

// ---------------------------------------------------------------------------
// Open Fixture Library Online Search & Local File Importer (.json / .qxf)
// ---------------------------------------------------------------------------
let oflOnlineLoaded = false;
let oflOnlineSearchTimer = null;
let oflOnlineAbort = null;
let oflSelectedKey = null;

function showParsedImport(parsed) {
  parsedImportData = parsed;
  document.getElementById('oflFixtureTitle').textContent = `${parsed.manufacturer} — ${parsed.name}`;
  const modeSel = document.getElementById('oflModeSelect');
  modeSel.innerHTML = '';
  parsed.modes.forEach((m, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = `${m.name} (${m.channelCount}ch)`;
    modeSel.appendChild(opt);
  });
  renderOflModePreview(0);
  document.getElementById('oflParsedBox').hidden = false;
}

function populateOflManufacturers(list = []) {
  const sel = document.getElementById('oflOnlineMfr');
  if (!sel || sel.options.length > 1) return;
  const current = sel.value;
  for (const m of list) {
    const opt = document.createElement('option');
    opt.value = m.key;
    opt.textContent = `${m.name} (${m.count})`;
    sel.appendChild(opt);
  }
  sel.value = current;
}

async function runOflOnlineSearch(forceRefresh = false) {
  const q = (document.getElementById('oflOnlineSearch')?.value || '').trim();
  const mfr = document.getElementById('oflOnlineMfr')?.value || '';
  const statusEl = document.getElementById('oflOnlineStatus');
  const listEl = document.getElementById('oflOnlineResults');
  if (!statusEl || !listEl) return;

  if (oflOnlineAbort) oflOnlineAbort.abort();
  oflOnlineAbort = new AbortController();
  statusEl.textContent = forceRefresh
    ? 'Aktualisiere Katalog von Open Fixture Library (GitHub)...'
    : 'Suche in Open Fixture Library...';

  try {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (mfr) params.set('mfr', mfr);
    if (forceRefresh) params.set('refresh', '1');
    const res = await fetch(`/api/ofl/search?${params.toString()}`, { signal: oflOnlineAbort.signal });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    oflOnlineLoaded = true;
    populateOflManufacturers(data.manufacturers || []);

    const staleNote = data.stale ? ' (Offline-Cache)' : '';
    statusEl.textContent = q || mfr
      ? `${data.totalMatches} Treffer von ${data.totalFixtures} OFL-Geräten${staleNote}${data.totalMatches > data.results.length ? ` (erste ${data.results.length} angezeigt)` : ''}`
      : `${data.totalFixtures} Geräte in Open Fixture Library bereit${staleNote} — tippe zum Filtern`;

    listEl.innerHTML = '';
    if (!data.results.length) {
      const empty = document.createElement('div');
      empty.className = 'muted-copy';
      empty.style.padding = '8px';
      empty.textContent = 'Keine passenden OFL-Geräte gefunden.';
      listEl.appendChild(empty);
      return;
    }

    for (const item of data.results) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ofl-result-btn' + (item.key === oflSelectedKey ? ' active' : '');
      btn.setAttribute('role', 'listitem');
      const nameSpan = document.createElement('span');
      nameSpan.textContent = item.name;
      const mfrSpan = document.createElement('span');
      mfrSpan.className = 'ofl-result-mfr';
      mfrSpan.textContent = item.manufacturerName;
      btn.append(nameSpan, mfrSpan);
      btn.addEventListener('click', () => loadOflOnlineFixture(item.key, btn));
      listEl.appendChild(btn);
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
    statusEl.textContent = `Fehler: ${err.message}`;
  }
}

function ensureOflOnlineLoaded() {
  if (!oflOnlineLoaded) {
    runOflOnlineSearch(false);
  }
}

async function loadOflOnlineFixture(key, btnEl = null) {
  const statusEl = document.getElementById('oflOnlineStatus');
  oflSelectedKey = key;
  document.querySelectorAll('#oflOnlineResults .ofl-result-btn').forEach(b => b.classList.toggle('active', b === btnEl));
  if (statusEl) statusEl.textContent = `Lade DMX-Modi für ${key}...`;
  try {
    const res = await fetch(`/api/ofl/fixture?key=${encodeURIComponent(key)}`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    const parsed = parseOflFixture(data.ofl);
    showParsedImport(parsed);
    if (statusEl) statusEl.textContent = `Geladen: ${parsed.manufacturer} — ${parsed.name} (${parsed.modes.length} Modus/Modi)`;
  } catch (err) {
    if (statusEl) statusEl.textContent = `Fehler beim Laden: ${err.message}`;
    showToast(`OFL-Ladefehler: ${err.message}`);
  }
}

document.getElementById('oflOnlineSearch').addEventListener('input', () => {
  clearTimeout(oflOnlineSearchTimer);
  oflOnlineSearchTimer = setTimeout(() => runOflOnlineSearch(false), 180);
});

document.getElementById('oflOnlineMfr').addEventListener('change', () => {
  runOflOnlineSearch(false);
});

document.getElementById('oflOnlineRefreshBtn').addEventListener('click', () => {
  runOflOnlineSearch(true);
});

// OFL (.json) & QLC+ (.qxf) Local File Importer
document.getElementById('oflFileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = (file.name.toLowerCase().endsWith('.qxf') || text.trim().startsWith('<'))
      ? parseQxfFixture(text)
      : parseOflFixture(JSON.parse(text));
    showParsedImport(parsed);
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

document.getElementById('oflEditInBuilderBtn').addEventListener('click', () => {
  const idx = Number(document.getElementById('oflModeSelect').value) || 0;
  const mode = parsedImportData?.modes?.[idx];
  if (!mode) return;
  loadProfileIntoBuilder(mode.profile);
  setBuilderTab('custom');
  showToast(`Importierten Modus im Kanal-Editor geöffnet: ${mode.name}`);
});

document.getElementById('oflConfirmImportBtn').addEventListener('click', async () => {
  const idx = Number(document.getElementById('oflModeSelect').value) || 0;
  const mode = parsedImportData?.modes?.[idx];
  if (!mode) return;
  try {
    const prof = await saveProfileToServer(mode.profile);
    showToast(`Profil gespeichert: ${prof.name}`);
  } catch (err) {
    showToast(`Fehler: ${err.message}`);
  }
});

document.getElementById('oflImportAndAddBtn').addEventListener('click', async () => {
  const idx = Number(document.getElementById('oflModeSelect').value) || 0;
  const mode = parsedImportData?.modes?.[idx];
  if (!mode) return;
  try {
    const prof = await saveProfileToServer(mode.profile);
    addFixtureFromProfile(prof.id);
    builderDialog.close();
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
    sel.innerHTML = ports.map(p => `<option value="${escHtml(p.name)}">${escHtml(p.name)}</option>`).join('');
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
// SHOW Mode — Live Lighting Desk (Lichtpult) UI Controller
// ---------------------------------------------------------------------------
let deskProgTab = 'color';

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function persistDeskScenes(broadcast = true) {
  if (isRemoteSyncMode()) {
    if (broadcast) sendRemoteCmd('desk_set_scenes', { scenes: showDesk.scenes });
    return;
  }
  if (appConfig) appConfig.deskScenes = showDesk.scenes;
  fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deskScenes: showDesk.scenes }),
  }).catch(() => {});
  if (broadcast) pushSyncState(true);
}

function triggerDeskReleaseScene() {
  deskLastLocalEditMs = performance.now();
  showDesk.releaseScene(engine.fixtures, showDesk.fadeTime);
  renderShowDeskAll();
  if (isRemoteSyncMode()) {
    sendRemoteCmd('desk_release_scene', { fadeTime: showDesk.fadeTime });
  } else {
    pushSyncState(true);
  }
  showToast(`Szene abgewählt (${showDesk.fadeTime}s Fade)`);
}

function triggerDeskRecallScene(sc) {
  if (!sc) return;
  // Clicking the already active scene toggles it OFF cleanly!
  if (showDesk.activeSceneId === sc.id) {
    triggerDeskReleaseScene();
    return;
  }
  deskLastLocalEditMs = performance.now();
  showDesk.recallScene(sc.id, engine.fixtures, showDesk.fadeTime);
  renderShowDeskAll();
  if (isRemoteSyncMode()) {
    sendRemoteCmd('desk_recall_scene', { sceneId: sc.id, fadeTime: showDesk.fadeTime });
  } else {
    pushSyncState(true);
  }
  showToast(`Szene: ${sc.name} (${showDesk.fadeTime}s Fade)`);
}

function isSingleChannelDimmer(fx) {
  const prof = profileMap[fx?.profileId];
  if (!prof || !Array.isArray(prof.channels) || prof.channels.length !== 1) return false;
  const r = prof.channels[0]?.role;
  return r === 'dimmer' || r === 'halogen_dim';
}

function summarizeDeskGroupLabel(fixturesInGroup) {
  if (!fixturesInGroup.length) return 'Leer (0)';
  const firstProf = profileMap[fixturesInGroup[0].profileId];
  const rawName = String(firstProf?.name || fixturesInGroup[0].name || 'Lampen').split('(')[0].trim();
  const short = rawName.length > 12 ? rawName.slice(0, 12).trim() + '…' : rawName;
  const uniqueProfs = new Set(fixturesInGroup.map(f => f.profileId));
  return uniqueProfs.size === 1 ? `${short} (${fixturesInGroup.length})` : `Mix (${fixturesInGroup.length})`;
}

function syncDeskActionButtons() {
  const liveBtn = document.getElementById('deskDmxLiveBtn');
  const blkBtn = document.getElementById('deskBlackoutBtn');
  const bldBtn = document.getElementById('deskBlinderBtn');
  const stbBtn = document.getElementById('deskStrobeBtn');
  const frzBtn = document.getElementById('deskFreezeBtn');
  const badge = document.getElementById('deskStatusBadge');
  if (liveBtn) {
    liveBtn.setAttribute('aria-pressed', showDesk.dmxLive ? 'true' : 'false');
    liveBtn.classList.toggle('running', showDesk.dmxLive);
    liveBtn.textContent = showDesk.dmxLive ? t('show.dmx_stop') : t('show.dmx_live');
  }
  if (blkBtn) {
    blkBtn.setAttribute('aria-pressed', showDesk.blackout ? 'true' : 'false');
    blkBtn.classList.toggle('btn-active', showDesk.blackout);
  }
  if (bldBtn) bldBtn.classList.toggle('btn-active', showDesk.holdBlinder);
  if (stbBtn) stbBtn.classList.toggle('btn-active', showDesk.holdStrobe);
  if (frzBtn) {
    frzBtn.setAttribute('aria-pressed', showDesk.freeze ? 'true' : 'false');
    frzBtn.classList.toggle('btn-active', showDesk.freeze);
  }
  if (badge) {
    badge.textContent = !showDesk.dmxLive ? 'STANDBY'
      : showDesk.blackout ? 'BLACKOUT'
      : showDesk.holdStrobe ? 'STROBE'
      : showDesk.holdBlinder ? 'BLINDER'
      : showDesk.freeze ? 'FREEZE'
      : 'DMX LIVE';
  }
}

function renderDeskGroupFaders() {
  const box = document.getElementById('deskGroupFaders');
  const dimSec = document.getElementById('deskDimmerSection');
  const dimBank = document.getElementById('deskDimmerBank');
  const rigLbl = document.getElementById('deskActiveRigLabel');
  if (!box) return;

  if (rigLbl) {
    const presetName = String(engine.settings.preset || '').replace(/^saved:/, '');
    rigLbl.textContent = `${presetName || 'Rig'} · ${engine.fixtures.length} Lampen`;
  }

  const grpBuckets = { A: [], B: [], C: [], D: [] };
  for (const fx of engine.fixtures) {
    const g = getFixtureDeskGroup(fx);
    if (grpBuckets[g]) grpBuckets[g].push(fx);
  }

  box.innerHTML = '';

  // Grand Master Strip
  const mStrip = document.createElement('div');
  mStrip.className = 'desk-fader-strip master';
  const mPct = Math.round(showDesk.grandMaster * 100);
  mStrip.innerHTML = `
    <div class="desk-fader-title">MASTER</div>
    <div class="desk-fader-sub">Alle (${engine.fixtures.length})</div>
    <input type="range" class="desk-fader-range" min="0" max="100" value="${mPct}" aria-label="Grand Master">
    <div class="desk-fader-val">${mPct}%</div>
  `;
  const mRange = mStrip.querySelector('input');
  const mVal = mStrip.querySelector('.desk-fader-val');
  mRange.addEventListener('input', () => {
    showDesk.grandMaster = Number(mRange.value) / 100;
    mVal.textContent = `${mRange.value}%`;
    notifyDeskChanged(false);
  });
  box.appendChild(mStrip);

  // Groups A, B, C, D Strips (dynamic labels derived from active rig!)
  for (const g of ['A', 'B', 'C', 'D']) {
    const strip = document.createElement('div');
    strip.className = 'desk-fader-strip' + (showDesk.groupMutes[g] ? ' muted' : '');
    const pct = Math.round((showDesk.groupMasters[g] ?? 1) * 100);
    const subLabel = summarizeDeskGroupLabel(grpBuckets[g]);
    strip.innerHTML = `
      <div class="desk-fader-title">Gruppe ${g}</div>
      <div class="desk-fader-sub" title="${escHtml(subLabel)}">${escHtml(subLabel)}</div>
      <input type="range" class="desk-fader-range" min="0" max="100" value="${pct}" aria-label="Gruppe ${g} Master">
      <div class="desk-fader-val">${pct}%</div>
      <div class="desk-fader-btns">
        <button type="button" class="btn-sm ${showDesk.groupMutes[g] ? 'btn-danger-subtle' : ''}" data-act="mute" title="Gruppe stummschalten">M</button>
        <button type="button" class="btn-sm" data-act="flash" title="Gedrückt halten = 100% Flash">F</button>
        <button type="button" class="btn-sm" data-act="sel" title="Gruppe auswählen">Sel</button>
      </div>
    `;
    const rng = strip.querySelector('input');
    const valEl = strip.querySelector('.desk-fader-val');
    rng.addEventListener('input', () => {
      showDesk.groupMasters[g] = Number(rng.value) / 100;
      valEl.textContent = `${rng.value}%`;
      notifyDeskChanged(false);
    });
    strip.querySelector('[data-act="mute"]').addEventListener('click', () => {
      showDesk.groupMutes[g] = !showDesk.groupMutes[g];
      renderDeskGroupFaders();
      notifyDeskChanged(true);
    });
    const flashBtn = strip.querySelector('[data-act="flash"]');
    const setFlash = (on) => {
      if (showDesk.groupFlash[g] === on) return;
      showDesk.groupFlash[g] = on;
      flashBtn.classList.toggle('btn-active', on);
      notifyDeskChanged(true);
    };
    flashBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); setFlash(true); });
    flashBtn.addEventListener('pointerup', () => setFlash(false));
    flashBtn.addEventListener('pointerleave', () => setFlash(false));
    flashBtn.addEventListener('pointercancel', () => setFlash(false));
    strip.querySelector('[data-act="sel"]').addEventListener('click', () => {
      showDesk.selectGroup(engine.fixtures, g);
      renderDeskSelection();
      syncDeskProgrammerFromSelection();
    });
    box.appendChild(strip);
  }

  // Dynamic 1-Channel Dimmer Bank (auto-detects ANY 1-channel dimmer/halogen fixture in ANY rig!)
  const dimmers = engine.fixtures.filter(isSingleChannelDimmer);
  if (dimSec && dimBank) {
    dimSec.hidden = dimmers.length === 0;
    dimBank.innerHTML = '';
    dimmers.forEach((fx, idx) => {
      const st = showDesk.getFixtureState(fx);
      const pct = Math.round((st.dimmer ?? 0) * 100);
      const shortTitle = String(fx.name || `Ch ${idx + 1}`).split('(')[0].trim().slice(0, 12);
      const cell = document.createElement('div');
      cell.className = 'desk-fader-strip';
      cell.innerHTML = `
        <div class="desk-fader-title" title="${escHtml(fx.name)}">${escHtml(shortTitle)}</div>
        <div class="desk-fader-sub">DMX ${Number(fx.addr) || 1}</div>
        <input type="range" class="desk-fader-range" min="0" max="100" value="${pct}" aria-label="${escHtml(fx.name)}">
        <div class="desk-fader-val">${pct}%</div>
      `;
      const rng = cell.querySelector('input');
      const vEl = cell.querySelector('.desk-fader-val');
      rng.addEventListener('input', () => {
        st.dimmer = Number(rng.value) / 100;
        vEl.textContent = `${rng.value}%`;
        updateDeskFixtureTileVisuals();
        notifyDeskChanged(false);
      });
      dimBank.appendChild(cell);
    });
  }
}

function renderDeskSelection() {
  const countEl = document.getElementById('deskSelCount');
  const typeRow = document.getElementById('deskTypeChips');
  const tilesEl = document.getElementById('deskFixtureTiles');
  if (!tilesEl) return;

  if (countEl) countEl.textContent = `${showDesk.selectedIds.size} / ${engine.fixtures.length} gewählt`;

  // Group by fixture profile / model
  if (typeRow) {
    const byProf = new Map();
    for (const fx of engine.fixtures) {
      const pid = fx.profileId || 'unknown';
      if (!byProf.has(pid)) {
        const prof = profileMap[pid];
        const shortName = String(prof?.name || fx.name || pid).split('(')[0].trim();
        byProf.set(pid, { id: pid, label: shortName, count: 0 });
      }
      byProf.get(pid).count++;
    }
    typeRow.innerHTML = '';
    for (const entry of byProf.values()) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'cat-chip';
      const allOfTypeSelected = engine.fixtures
        .filter(f => f.profileId === entry.id)
        .every(f => showDesk.selectedIds.has(f.id));
      chip.classList.toggle('active', allOfTypeSelected && entry.count > 0);
      chip.textContent = `${entry.label} (${entry.count})`;
      chip.addEventListener('click', () => {
        showDesk.selectByProfile(engine.fixtures, entry.id);
        renderDeskSelection();
        syncDeskProgrammerFromSelection();
      });
      typeRow.appendChild(chip);
    }
  }

  // Individual fixture tiles
  tilesEl.innerHTML = '';
  for (const fx of engine.fixtures) {
    const st = showDesk.getFixtureState(fx);
    const grp = getFixtureDeskGroup(fx);
    const selected = showDesk.selectedIds.has(fx.id);
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'desk-fx-tile' + (selected ? ' selected' : '');
    tile.dataset.fxId = fx.id;
    const hex = rgb01ToHex(st.col);
    const pct = Math.round((st.dimmer ?? 0) * 100);
    tile.innerHTML = `
      <div class="desk-fx-tile-head">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(fx.name)}</span>
        <span class="desk-fx-dot" style="background:${escHtml(hex)}"></span>
      </div>
      <div class="desk-fx-meta">
        <span>Grp ${escHtml(grp)} · DMX ${Number(fx.addr) || 1}</span>
        <span class="desk-fx-pct">${pct}%</span>
      </div>
      <div class="desk-fx-bar"><div class="desk-fx-bar-fill" style="width:${pct}%"></div></div>
    `;
    tile.addEventListener('click', (e) => {
      if (e.shiftKey) showDesk.selectSingle(fx.id);
      else showDesk.toggleFixture(fx.id);
      renderDeskSelection();
      syncDeskProgrammerFromSelection();
    });
    tile.addEventListener('dblclick', () => {
      showDesk.selectSingle(fx.id);
      renderDeskSelection();
      syncDeskProgrammerFromSelection();
    });
    tilesEl.appendChild(tile);
  }
}

function updateDeskFixtureTileVisuals() {
  const tilesEl = document.getElementById('deskFixtureTiles');
  if (!tilesEl) return;
  tilesEl.querySelectorAll('.desk-fx-tile').forEach((tile) => {
    const st = showDesk.getFixtureState(tile.dataset.fxId);
    const pct = Math.round((st.dimmer ?? 0) * 100);
    const dot = tile.querySelector('.desk-fx-dot');
    const pctEl = tile.querySelector('.desk-fx-pct');
    const fill = tile.querySelector('.desk-fx-bar-fill');
    if (dot) dot.style.background = rgb01ToHex(st.col);
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (fill) fill.style.width = `${pct}%`;
  });
}

function syncDeskProgrammerFromSelection() {
  const primary = showDesk.getPrimarySelected(engine.fixtures);
  if (!primary) return;
  const st = showDesk.getFixtureState(primary);

  const setVal = (id, outId, val, fmt = (v) => String(v)) => {
    const el = document.getElementById(id);
    const out = document.getElementById(outId);
    if (el) el.value = String(val);
    if (out) out.textContent = fmt(val);
  };

  setVal('deskDimSlider', 'deskDimOut', Math.round((st.dimmer ?? 0) * 100), v => `${v}%`);
  setVal('deskStrobeSlider', 'deskStrobeOut', Math.round((st.strobe ?? 0) * 100), v => Number(v) === 0 ? 'Aus' : `${v}%`);
  const shutBtn = document.getElementById('deskShutterToggleBtn');
  if (shutBtn) {
    shutBtn.textContent = st.shutterClosed ? 'Shutter: Zu' : 'Shutter: Offen';
    shutBtn.classList.toggle('btn-danger-subtle', Boolean(st.shutterClosed));
  }
  const cp = document.getElementById('deskColorPicker');
  if (cp) cp.value = rgb01ToHex(st.col);

  setVal('deskWhiteSlider', 'deskWhiteOut', st.white === null ? 0 : Math.round(st.white * 100), v => st.white === null ? 'Auto' : `${v}%`);
  setVal('deskCtoSlider', 'deskCtoOut', Math.round(st.cto ?? 0));
  setVal('deskColorWheelSlider', 'deskColorWheelOut', st.colorWheel === null ? 0 : Math.round(st.colorWheel), v => st.colorWheel === null ? 'Auto' : String(v));
  const cwAutoBtn = document.getElementById('deskColorWheelAutoBtn');
  if (cwAutoBtn) {
    cwAutoBtn.textContent = st.colorWheel === null ? 'Farbrad: Auto' : `Farbrad: ${st.colorWheel}`;
    cwAutoBtn.classList.toggle('btn-active', st.colorWheel === null);
  }

  const panPct = Math.round((st.pan ?? 0.5) * 100);
  const tiltPct = Math.round((st.tilt ?? 0.45) * 100);
  setVal('deskPanSlider', 'deskPanOut', panPct, v => `${v}%`);
  setVal('deskTiltSlider', 'deskTiltOut', tiltPct, v => `${v}%`);
  const dot = document.getElementById('deskXyDot');
  if (dot) {
    dot.style.left = `${panPct}%`;
    dot.style.top = `${tiltPct}%`;
  }

  const fxSel = document.getElementById('deskMoveFxSelect');
  if (fxSel) fxSel.value = st.moveFx || 'static';
  setVal('deskFxSpeedSlider', 'deskFxSpeedOut', Math.round((st.fxSpeed ?? 0.45) * 100), v => `${v}%`);
  setVal('deskFxSizeSlider', 'deskFxSizeOut', Math.round((st.fxSize ?? 0.3) * 100), v => `${v}%`);
  setVal('deskFxSpreadSlider', 'deskFxSpreadOut', Math.round((st.fxSpread ?? 0.25) * 100), v => `${v}%`);
  const bsChk = document.getElementById('deskBeatSyncChk');
  if (bsChk) bsChk.checked = showDesk.beatSync;

  setVal('deskZoomSlider', 'deskZoomOut', Math.round(st.zoom ?? 128));
  setVal('deskFocusSlider', 'deskFocusOut', Math.round(st.focus ?? 128));
  setVal('deskFrostSlider', 'deskFrostOut', Math.round(st.frost ?? 0));
  setVal('deskIrisSlider', 'deskIrisOut', Math.round(st.iris ?? 255));
  setVal('deskGoboSlider', 'deskGoboOut', Math.round(st.gobo ?? 0));
  setVal('deskGoboRotSlider', 'deskGoboRotOut', Math.round(st.goboRot ?? 0));
  setVal('deskPrismSlider', 'deskPrismOut', Math.round(st.prism ?? 0));
  setVal('deskPrismRotSlider', 'deskPrismRotOut', Math.round(st.prismRot ?? 0));
  setVal('deskPtSpeedSlider', 'deskPtSpeedOut', Math.round(st.speed ?? 0));
  setVal('deskControlSlider', 'deskControlOut', Math.round(st.control ?? 0));

  renderDeskRawChannels();
}

function renderDeskRawChannels() {
  const titleEl = document.getElementById('deskRawFixtureTitle');
  const listEl = document.getElementById('deskRawChannelList');
  if (!listEl) return;
  const primary = showDesk.getPrimarySelected(engine.fixtures);
  if (!primary) {
    if (titleEl) titleEl.textContent = 'Keine Lampe gewählt';
    listEl.innerHTML = '';
    return;
  }
  const prof = profileMap[primary.profileId];
  const st = showDesk.getFixtureState(primary);
  if (titleEl) titleEl.textContent = `${primary.name} (DMX ${primary.addr})`;
  listEl.innerHTML = '';
  const chs = Array.isArray(prof?.channels) ? prof.channels : [];
  chs.forEach((ch, idx) => {
    const dmxAddr = primary.addr + idx;
    const dmxIdx = dmxAddr - 1;
    const hasOv = st.rawOverrides && Number.isFinite(st.rawOverrides[idx]);
    const liveVal = hasOv ? st.rawOverrides[idx] : (dmxIdx >= 0 && dmxIdx < 512 ? dmxEngine.universe[dmxIdx] : 0);
    const roleLabel = CHANNEL_ROLES.find(r => r.id === ch.role)?.label || ch.role;

    const row = document.createElement('div');
    row.className = 'desk-raw-row' + (hasOv ? ' overridden' : '');
    row.innerHTML = `
      <span class="badge-mono">Ch ${idx + 1} (${dmxAddr})</span>
      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(roleLabel)}">${escHtml(roleLabel)}</span>
      <input type="range" min="0" max="255" value="${liveVal}" aria-label="DMX Kanal ${dmxAddr} ${escHtml(roleLabel)}">
      <span class="badge-mono" data-desk-raw-idx="${dmxIdx}">${liveVal}</span>
    `;
    const rng = row.querySelector('input');
    const out = row.querySelector('[data-desk-raw-idx]');
    rng.addEventListener('input', () => {
      const v = Number(rng.value);
      // Apply raw override to ALL selected fixtures that share the same profile!
      const targets = engine.fixtures.filter(f => showDesk.selectedIds.has(f.id) && f.profileId === primary.profileId);
      const list = targets.length ? targets : [primary];
      for (const fx of list) showDesk.setRawOverride(fx.id, idx, v);
      row.classList.add('overridden');
      out.textContent = String(v);
      notifyDeskChanged(false);
    });
    listEl.appendChild(row);
  });
}

function renderDeskScenes() {
  const grid = document.getElementById('deskSceneGrid');
  if (!grid) return;
  grid.innerHTML = '';
  showDesk.scenes.forEach((sc, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'desk-scene-btn' + (showDesk.activeSceneId === sc.id ? ' active' : '');
    const keyHint = idx < 9 ? `Taste ${idx + 1}` : (idx === 9 ? 'Taste 0' : `#${idx + 1}`);
    btn.innerHTML = `
      <span class="desk-scene-num">${escHtml(keyHint)}</span>
      <span>${escHtml(sc.name)}</span>
    `;
    btn.addEventListener('click', () => triggerDeskRecallScene(sc));
    grid.appendChild(btn);
  });
}

function renderShowDeskAll() {
  syncDeskActionButtons();
  renderDeskGroupFaders();
  renderDeskSelection();
  syncDeskProgrammerFromSelection();
  renderDeskScenes();
}

// Populate static Show Desk controls (Color Swatches, Position Presets, Movement FX)
(function initShowDeskStaticUI() {
  // Swatches
  const swBox = document.getElementById('deskColorSwatches');
  if (swBox) {
    DESK_COLOR_SWATCHES.forEach((sw) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'desk-swatch-btn';
      btn.style.background = sw.hex;
      btn.title = sw.name;
      btn.setAttribute('aria-label', sw.name);
      btn.addEventListener('click', () => {
        showDesk.applyToSelected(engine.fixtures, {
          col: [...sw.rgb],
          white: sw.white,
          cto: sw.cto,
          colorWheel: null,
        });
        updateDeskFixtureTileVisuals();
        syncDeskProgrammerFromSelection();
        notifyDeskChanged(true);
      });
      swBox.appendChild(btn);
    });
  }

  // Position Presets
  const posBox = document.getElementById('deskPosPresets');
  if (posBox) {
    DESK_POSITION_PRESETS.forEach((pr) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-sm';
      btn.textContent = pr.label;
      btn.addEventListener('click', () => {
        showDesk.applyPositionPreset(engine.fixtures, pr.id);
        syncDeskProgrammerFromSelection();
        notifyDeskChanged(true);
      });
      posBox.appendChild(btn);
    });
  }

  // Movement FX Dropdown
  const fxSel = document.getElementById('deskMoveFxSelect');
  if (fxSel) {
    DESK_MOVE_FX.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label;
      fxSel.appendChild(opt);
    });
    fxSel.addEventListener('change', () => {
      showDesk.applyToSelected(engine.fixtures, { moveFx: fxSel.value });
      notifyDeskChanged(true);
    });
  }

  // Programmer Sub-Tabs
  document.querySelectorAll('.desk-prog-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      deskProgTab = tabBtn.dataset.desktab || 'color';
      document.querySelectorAll('.desk-prog-tab').forEach(b => b.setAttribute('aria-selected', b === tabBtn ? 'true' : 'false'));
      document.querySelectorAll('.desk-prog-pane').forEach(p => p.classList.toggle('active', p.id === `desktab-${deskProgTab}`));
      if (deskProgTab === 'raw') renderDeskRawChannels();
    });
  });

  // Top Action Buttons
  document.getElementById('deskDmxLiveBtn')?.addEventListener('click', () => {
    showDesk.dmxLive = !showDesk.dmxLive;
    syncDeskActionButtons();
    notifyDeskChanged(true);
    showToast(showDesk.dmxLive ? 'SHOW Lichtpult: DMX-Ausgabe AKTIV' : 'SHOW Lichtpult: Standby (DMX 0)');
  });
  document.getElementById('deskBlackoutBtn')?.addEventListener('click', () => {
    showDesk.blackout = !showDesk.blackout;
    syncDeskActionButtons();
    notifyDeskChanged(true);
  });
  document.getElementById('deskFreezeBtn')?.addEventListener('click', () => {
    showDesk.freeze = !showDesk.freeze;
    syncDeskActionButtons();
    notifyDeskChanged(true);
  });
  const bindHold = (id, prop) => {
    const el = document.getElementById(id);
    if (!el) return;
    const set = (on) => {
      if (showDesk[prop] === on) return;
      showDesk[prop] = on;
      syncDeskActionButtons();
      notifyDeskChanged(true);
    };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); set(true); });
    el.addEventListener('pointerup', () => set(false));
    el.addEventListener('pointerleave', () => set(false));
    el.addEventListener('pointercancel', () => set(false));
  };
  bindHold('deskBlinderBtn', 'holdBlinder');
  bindHold('deskStrobeBtn', 'holdStrobe');

  // Dimmer Bank quick buttons (works for any 1-channel dimmers in active rig)
  const setAllDimmers = (val) => {
    engine.fixtures
      .filter(isSingleChannelDimmer)
      .forEach((f) => { showDesk.getFixtureState(f).dimmer = val; });
    renderDeskGroupFaders();
    updateDeskFixtureTileVisuals();
    notifyDeskChanged(true);
  };
  document.getElementById('deskDimmersAll0Btn')?.addEventListener('click', () => setAllDimmers(0));
  document.getElementById('deskDimmersAll70Btn')?.addEventListener('click', () => setAllDimmers(0.7));
  document.getElementById('deskDimmersAll100Btn')?.addEventListener('click', () => setAllDimmers(1));

  // Quick Selection Chips
  document.getElementById('deskQuickSelectRow')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-desksel]');
    if (!btn) return;
    const cmd = btn.dataset.desksel;
    if (cmd === 'all') showDesk.selectAll(engine.fixtures);
    else if (cmd === 'none') showDesk.selectNone();
    else if (cmd === 'odd') showDesk.selectOddEven(engine.fixtures, true);
    else if (cmd === 'even') showDesk.selectOddEven(engine.fixtures, false);
    else if (cmd.startsWith('grp:')) showDesk.selectGroup(engine.fixtures, cmd.slice(4));
    renderDeskSelection();
    syncDeskProgrammerFromSelection();
  });

  // Locate & Home buttons
  document.getElementById('deskLocateSelBtn')?.addEventListener('click', () => {
    const primary = showDesk.getPrimarySelected(engine.fixtures);
    if (primary) {
      triggerLocateFixture(primary, 2000);
      showToast(`Test-Flash: ${primary.name} (DMX ${primary.addr})`);
    }
  });
  document.getElementById('deskHomeSelBtn')?.addEventListener('click', () => {
    showDesk.homeSelected(engine.fixtures);
    renderShowDeskAll();
    notifyDeskChanged(true);
  });

  // Dimmer, Strobe, Shutter & Color sliders
  const bindNumSlider = (id, outId, applyFn, fmt = (v) => String(v)) => {
    const el = document.getElementById(id);
    const out = document.getElementById(outId);
    if (!el) return;
    el.addEventListener('input', () => {
      const v = Number(el.value);
      if (out) out.textContent = fmt(v);
      applyFn(v);
      notifyDeskChanged(false);
    });
  };

  bindNumSlider('deskDimSlider', 'deskDimOut', (v) => {
    showDesk.applyToSelected(engine.fixtures, { dimmer: v / 100 });
    renderDeskGroupFaders();
    updateDeskFixtureTileVisuals();
  }, v => `${v}%`);

  document.querySelectorAll('.desk-dim-preset').forEach((b) => {
    b.addEventListener('click', () => {
      const pct = Number(b.dataset.dim) || 0;
      showDesk.applyToSelected(engine.fixtures, { dimmer: pct / 100 });
      renderDeskGroupFaders();
      updateDeskFixtureTileVisuals();
      syncDeskProgrammerFromSelection();
      notifyDeskChanged(true);
    });
  });

  document.getElementById('deskShutterToggleBtn')?.addEventListener('click', () => {
    const primary = showDesk.getPrimarySelected(engine.fixtures);
    const nextClosed = !(primary ? showDesk.getFixtureState(primary).shutterClosed : false);
    showDesk.applyToSelected(engine.fixtures, { shutterClosed: nextClosed });
    syncDeskProgrammerFromSelection();
    notifyDeskChanged(true);
  });

  bindNumSlider('deskStrobeSlider', 'deskStrobeOut', (v) => {
    showDesk.applyToSelected(engine.fixtures, { strobe: v / 100 });
  }, v => v === 0 ? 'Aus' : `${v}%`);

  document.getElementById('deskColorPicker')?.addEventListener('input', (e) => {
    const rgb = hexToRgb01(e.target.value);
    showDesk.applyToSelected(engine.fixtures, { col: rgb, white: null, colorWheel: null });
    updateDeskFixtureTileVisuals();
    const cwBtn = document.getElementById('deskColorWheelAutoBtn');
    if (cwBtn) { cwBtn.textContent = 'Farbrad: Auto'; cwBtn.classList.add('btn-active'); }
    notifyDeskChanged(false);
  });

  bindNumSlider('deskWhiteSlider', 'deskWhiteOut', (v) => {
    showDesk.applyToSelected(engine.fixtures, { white: v / 100 });
  }, v => `${v}%`);

  bindNumSlider('deskCtoSlider', 'deskCtoOut', (v) => {
    showDesk.applyToSelected(engine.fixtures, { cto: v });
  });

  bindNumSlider('deskColorWheelSlider', 'deskColorWheelOut', (v) => {
    showDesk.applyToSelected(engine.fixtures, { colorWheel: v });
    const cwBtn = document.getElementById('deskColorWheelAutoBtn');
    if (cwBtn) { cwBtn.textContent = `Farbrad: ${v}`; cwBtn.classList.remove('btn-active'); }
  });

  document.getElementById('deskColorWheelAutoBtn')?.addEventListener('click', () => {
    showDesk.applyToSelected(engine.fixtures, { colorWheel: null });
    syncDeskProgrammerFromSelection();
    notifyDeskChanged(true);
  });

  // Pan/Tilt XY Pad + Sliders
  const xyPad = document.getElementById('deskXyPad');
  const xyDot = document.getElementById('deskXyDot');
  let xyDragging = false;
  const applyXy = (clientX, clientY) => {
    if (!xyPad) return;
    const rect = xyPad.getBoundingClientRect();
    const pan = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const tilt = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    showDesk.applyToSelected(engine.fixtures, { pan, tilt });
    const pPct = Math.round(pan * 100);
    const tPct = Math.round(tilt * 100);
    if (xyDot) { xyDot.style.left = `${pPct}%`; xyDot.style.top = `${tPct}%`; }
    const ps = document.getElementById('deskPanSlider'); if (ps) ps.value = String(pPct);
    const po = document.getElementById('deskPanOut'); if (po) po.textContent = `${pPct}%`;
    const ts = document.getElementById('deskTiltSlider'); if (ts) ts.value = String(tPct);
    const to = document.getElementById('deskTiltOut'); if (to) to.textContent = `${tPct}%`;
    notifyDeskChanged(false);
  };
  if (xyPad) {
    xyPad.addEventListener('pointerdown', (e) => {
      xyDragging = true;
      xyPad.setPointerCapture(e.pointerId);
      applyXy(e.clientX, e.clientY);
    });
    xyPad.addEventListener('pointermove', (e) => { if (xyDragging) applyXy(e.clientX, e.clientY); });
    xyPad.addEventListener('pointerup', () => { xyDragging = false; notifyDeskChanged(true); });
    xyPad.addEventListener('pointercancel', () => { xyDragging = false; });
  }

  bindNumSlider('deskPanSlider', 'deskPanOut', (v) => {
    showDesk.applyToSelected(engine.fixtures, { pan: v / 100 });
    if (xyDot) xyDot.style.left = `${v}%`;
  }, v => `${v}%`);
  bindNumSlider('deskTiltSlider', 'deskTiltOut', (v) => {
    showDesk.applyToSelected(engine.fixtures, { tilt: v / 100 });
    if (xyDot) xyDot.style.top = `${v}%`;
  }, v => `${v}%`);

  bindNumSlider('deskFxSpeedSlider', 'deskFxSpeedOut', (v) => showDesk.applyToSelected(engine.fixtures, { fxSpeed: v / 100 }), v => `${v}%`);
  bindNumSlider('deskFxSizeSlider', 'deskFxSizeOut', (v) => showDesk.applyToSelected(engine.fixtures, { fxSize: v / 100 }), v => `${v}%`);
  bindNumSlider('deskFxSpreadSlider', 'deskFxSpreadOut', (v) => showDesk.applyToSelected(engine.fixtures, { fxSpread: v / 100 }), v => `${v}%`);
  document.getElementById('deskBeatSyncChk')?.addEventListener('change', (e) => {
    showDesk.beatSync = e.target.checked;
    notifyDeskChanged(true);
  });

  // Beam & Optics Sliders
  bindNumSlider('deskZoomSlider', 'deskZoomOut', (v) => showDesk.applyToSelected(engine.fixtures, { zoom: v }));
  bindNumSlider('deskFocusSlider', 'deskFocusOut', (v) => showDesk.applyToSelected(engine.fixtures, { focus: v }));
  bindNumSlider('deskFrostSlider', 'deskFrostOut', (v) => showDesk.applyToSelected(engine.fixtures, { frost: v }));
  bindNumSlider('deskIrisSlider', 'deskIrisOut', (v) => showDesk.applyToSelected(engine.fixtures, { iris: v }));
  bindNumSlider('deskGoboSlider', 'deskGoboOut', (v) => showDesk.applyToSelected(engine.fixtures, { gobo: v }));
  bindNumSlider('deskGoboRotSlider', 'deskGoboRotOut', (v) => showDesk.applyToSelected(engine.fixtures, { goboRot: v }));
  bindNumSlider('deskPrismSlider', 'deskPrismOut', (v) => showDesk.applyToSelected(engine.fixtures, { prism: v }));
  bindNumSlider('deskPrismRotSlider', 'deskPrismRotOut', (v) => showDesk.applyToSelected(engine.fixtures, { prismRot: v }));
  bindNumSlider('deskPtSpeedSlider', 'deskPtSpeedOut', (v) => showDesk.applyToSelected(engine.fixtures, { speed: v }));
  bindNumSlider('deskControlSlider', 'deskControlOut', (v) => showDesk.applyToSelected(engine.fixtures, { control: v }));

  // Clear Raw Overrides
  document.getElementById('deskClearRawBtn')?.addEventListener('click', () => {
    showDesk.clearRawOverrides(engine.fixtures);
    renderDeskRawChannels();
    notifyDeskChanged(true);
    showToast('Manuelle DMX-Kanal-Overrides zurückgesetzt');
  });

  // Fade Time Selector & Release Scene
  document.querySelectorAll('.desk-fade-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      showDesk.fadeTime = Number(btn.dataset.fade) || 0;
      document.querySelectorAll('.desk-fade-btn').forEach(b => b.classList.toggle('btn-active', b === btn));
      notifyDeskChanged(true);
    });
  });

  document.getElementById('deskReleaseSceneBtn')?.addEventListener('click', () => {
    triggerDeskReleaseScene();
  });

  // Scene Management (Save, Reorder, Rename, Overwrite, Delete, Reset)
  document.getElementById('deskSaveSceneBtn')?.addEventListener('click', () => {
    const inp = document.getElementById('deskSceneNameInput');
    const name = (inp?.value || '').trim() || `Szene ${showDesk.scenes.length + 1}`;
    const sc = showDesk.saveNewScene(name, engine.fixtures);
    if (inp) inp.value = '';
    persistDeskScenes();
    renderDeskScenes();
    showToast(`Szene „${sc.name}“ gespeichert`);
  });

  document.getElementById('deskMoveSceneLeftBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) { showToast('Bitte zuerst eine Szene auswählen'); return; }
    if (showDesk.moveScene(showDesk.activeSceneId, -1)) {
      persistDeskScenes();
      renderDeskScenes();
    }
  });

  document.getElementById('deskMoveSceneRightBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) { showToast('Bitte zuerst eine Szene auswählen'); return; }
    if (showDesk.moveScene(showDesk.activeSceneId, 1)) {
      persistDeskScenes();
      renderDeskScenes();
    }
  });

  document.getElementById('deskRenameSceneBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) { showToast('Bitte zuerst eine Szene auswählen'); return; }
    const cur = showDesk.scenes.find(s => s.id === showDesk.activeSceneId);
    const nextName = window.prompt('Neuer Szenen-Name:', cur?.name || '');
    if (!nextName || !nextName.trim()) return;
    const sc = showDesk.renameScene(showDesk.activeSceneId, nextName);
    if (sc) {
      persistDeskScenes();
      renderDeskScenes();
      showToast(`Szene umbenannt in „${sc.name}“`);
    }
  });

  document.getElementById('deskOverwriteSceneBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) {
      showToast('Bitte zuerst eine Szene auswählen');
      return;
    }
    const sc = showDesk.overwriteScene(showDesk.activeSceneId, engine.fixtures);
    if (sc) {
      persistDeskScenes();
      renderDeskScenes();
      showToast(`Szene „${sc.name}“ aktualisiert`);
    }
  });

  document.getElementById('deskDeleteSceneBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) {
      showToast('Bitte zuerst eine Szene auswählen');
      return;
    }
    const sc = showDesk.scenes.find(s => s.id === showDesk.activeSceneId);
    showDesk.deleteScene(showDesk.activeSceneId);
    persistDeskScenes();
    renderDeskScenes();
    showToast(`Szene „${sc?.name || ''}“ gelöscht`);
  });

  document.getElementById('deskResetScenesBtn')?.addEventListener('click', () => {
    if (!window.confirm('Alle Szenen auf die 8 Standard-Vorlagen zurücksetzen?')) return;
    showDesk.resetDefaultScenes();
    persistDeskScenes();
    renderDeskScenes();
    showToast('Standard-Szenen wiederhergestellt');
  });
})();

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

  // 2. Unified Channel-Driven 512-ch DMX Compilation & Transmission (~35 Hz)
  //    When stopped (STANDBY) with no Test Scene / Locate / Limit-Test: send ONE clean
  //    all-zeros frame to shut lights off cleanly, then stop sending show signals!
  if (appConfig) {
    dmxEngine.compute(frame, engine.fixtures, profileMap);
    const hwReady = Boolean(appConfig.artnet?.enabled || appConfig.sacn?.enabled || latestHwStatus?.usbdmx?.connected);
    if (hwReady) {
      if (outputActive) {
        sentStandbyZero = false;
        if (now - lastDmxSent >= 26) {
          lastDmxSent = now;
          wsSend({ type: 'dmx_frame', dmx: dmxEngine.toBase64() });
        }
      } else if (!sentStandbyZero) {
        sentStandbyZero = true;
        lastDmxSent = now;
        wsSend({ type: 'dmx_frame', dmx: dmxEngine.toBase64() });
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
      dmxEngine.compute(frame, engine.fixtures, profileMap);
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
    } else if (appMode === 'show' && deskProgTab === 'raw') {
      const rawList = document.getElementById('deskRawChannelList');
      if (rawList) {
        rawList.querySelectorAll('[data-desk-raw-idx]').forEach((sp) => {
          const idx = Number(sp.dataset.deskRawIdx);
          if (idx >= 0 && idx < 512) sp.textContent = String(dmxEngine.universe[idx]);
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
      const prefix = isMasterClient ? '' : `${t('remote.pill')} • `;
      const remCount = latestHwStatus?.remoteClients || 0;
      const remStr = isMasterClient && remCount > 0 ? ` • Remote: ${remCount}` : '';
      previewStatus.textContent = `${prefix}${modeStr}${moveStr} • Visuals: ${visCount}${remStr}`;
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
