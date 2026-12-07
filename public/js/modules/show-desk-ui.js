/**
 * TAKTLUX — SHOW Mode Live Lighting Desk (Lichtpult) UI Controller
 */

import {
  DESK_COLOR_SWATCHES,
  DESK_POSITION_PRESETS,
  DESK_MOVE_FX,
  getFixtureDeskGroup,
  hexToRgb01,
} from '../show-desk.js';
import { CHANNEL_ROLES } from '../fixture-library.js';
import { t } from '../i18n.js';
import { escHtml, rgb01ToHex } from './ui-helpers.js';

export function initShowDeskUI({
  engine,
  showDesk,
  dmxEngine,
  getAppConfig,
  getProfileMap,
  isRemoteSyncMode,
  sendRemoteCmd,
  pushSyncState,
  notifyDeskChanged,
  setDeskLastLocalEditMs,
  triggerLocateFixture,
  showToast,
}) {
  let deskProgTab = 'color';

  function persistDeskScenes(broadcast = true) {
    if (isRemoteSyncMode()) {
      if (broadcast) sendRemoteCmd('desk_set_scenes', { scenes: showDesk.scenes });
      return;
    }
    const appConfig = getAppConfig();
    if (appConfig) appConfig.deskScenes = showDesk.scenes;
    fetch('/api/scenes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenes: showDesk.scenes }),
    }).catch(() => {});
    if (broadcast) pushSyncState(true);
  }

  function triggerDeskReleaseScene() {
    setDeskLastLocalEditMs(performance.now());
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
    if (showDesk.activeSceneId === sc.id) {
      triggerDeskReleaseScene();
      return;
    }
    setDeskLastLocalEditMs(performance.now());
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
    const prof = getProfileMap()[fx?.profileId];
    if (!prof || !Array.isArray(prof.channels) || prof.channels.length !== 1) return false;
    const r = prof.channels[0]?.role;
    return r === 'dimmer' || r === 'halogen_dim';
  }

  function summarizeDeskGroupLabel(fixturesInGroup) {
    if (!fixturesInGroup.length) return 'Leer (0)';
    const firstProf = getProfileMap()[fixturesInGroup[0].profileId];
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

    if (typeRow) {
      const byProf = new Map();
      const profileMap = getProfileMap();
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
    const prof = getProfileMap()[primary.profileId];
    const st = showDesk.getFixtureState(primary);
    const uNum = Math.max(0, Math.min(15, Number(primary.universe) || 0));
    const uBuf = dmxEngine.getUniverseBuffer(uNum);
    if (titleEl) titleEl.textContent = `${primary.name} (U${uNum} · DMX ${primary.addr})`;
    listEl.innerHTML = '';
    const chs = Array.isArray(prof?.channels) ? prof.channels : [];
    chs.forEach((ch, idx) => {
      const dmxAddr = primary.addr + idx;
      const dmxIdx = dmxAddr - 1;
      const hasOv = st.rawOverrides && Number.isFinite(st.rawOverrides[idx]);
      const liveVal = hasOv ? st.rawOverrides[idx] : (dmxIdx >= 0 && dmxIdx < 512 ? uBuf[dmxIdx] : 0);
      const roleLabel = CHANNEL_ROLES.find(r => r.id === ch.role)?.label || ch.role;

      const row = document.createElement('div');
      row.className = 'desk-raw-row' + (hasOv ? ' overridden' : '');
      row.innerHTML = `
        <span class="badge-mono">Ch ${idx + 1} (${dmxAddr})</span>
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(roleLabel)}">${escHtml(roleLabel)}</span>
        <input type="range" min="0" max="255" value="${liveVal}" aria-label="DMX Kanal ${dmxAddr} ${escHtml(roleLabel)}">
        <span class="badge-mono" data-desk-raw-idx="${dmxIdx}" data-desk-raw-univ="${uNum}">${liveVal}</span>
      `;
      const rng = row.querySelector('input');
      const out = row.querySelector('[data-desk-raw-idx]');
      rng.addEventListener('input', () => {
        const v = Number(rng.value);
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
    if (dot) { dot.style.left = `${panPct}%`; dot.style.top = `${tiltPct}%`; }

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

  // Static Show Desk controls & listeners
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
        showDesk.applyToSelected(engine.fixtures, { col: [...sw.rgb], white: sw.white, cto: sw.cto, colorWheel: null });
        updateDeskFixtureTileVisuals();
        syncDeskProgrammerFromSelection();
        notifyDeskChanged(true);
      });
      swBox.appendChild(btn);
    });
  }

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

  document.querySelectorAll('.desk-prog-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      deskProgTab = tabBtn.dataset.desktab || 'color';
      document.querySelectorAll('.desk-prog-tab').forEach(b => b.setAttribute('aria-selected', b === tabBtn ? 'true' : 'false'));
      document.querySelectorAll('.desk-prog-pane').forEach(p => p.classList.toggle('active', p.id === `desktab-${deskProgTab}`));
      if (deskProgTab === 'raw') renderDeskRawChannels();
    });
  });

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

  const setAllDimmers = (val) => {
    engine.fixtures.filter(isSingleChannelDimmer).forEach((f) => { showDesk.getFixtureState(f).dimmer = val; });
    renderDeskGroupFaders();
    updateDeskFixtureTileVisuals();
    notifyDeskChanged(true);
  };
  document.getElementById('deskDimmersAll0Btn')?.addEventListener('click', () => setAllDimmers(0));
  document.getElementById('deskDimmersAll70Btn')?.addEventListener('click', () => setAllDimmers(0.7));
  document.getElementById('deskDimmersAll100Btn')?.addEventListener('click', () => setAllDimmers(1));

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

  bindNumSlider('deskWhiteSlider', 'deskWhiteOut', (v) => showDesk.applyToSelected(engine.fixtures, { white: v / 100 }), v => `${v}%`);
  bindNumSlider('deskCtoSlider', 'deskCtoOut', (v) => showDesk.applyToSelected(engine.fixtures, { cto: v }));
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

  document.getElementById('deskClearRawBtn')?.addEventListener('click', () => {
    showDesk.clearRawOverrides(engine.fixtures);
    renderDeskRawChannels();
    notifyDeskChanged(true);
    showToast('Manuelle DMX-Kanal-Overrides zurückgesetzt');
  });

  document.querySelectorAll('.desk-fade-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      showDesk.fadeTime = Number(btn.dataset.fade) || 0;
      document.querySelectorAll('.desk-fade-btn').forEach(b => b.classList.toggle('btn-active', b === btn));
      notifyDeskChanged(true);
    });
  });

  document.getElementById('deskReleaseSceneBtn')?.addEventListener('click', () => triggerDeskReleaseScene());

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
    if (showDesk.moveScene(showDesk.activeSceneId, -1)) { persistDeskScenes(); renderDeskScenes(); }
  });
  document.getElementById('deskMoveSceneRightBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) { showToast('Bitte zuerst eine Szene auswählen'); return; }
    if (showDesk.moveScene(showDesk.activeSceneId, 1)) { persistDeskScenes(); renderDeskScenes(); }
  });
  document.getElementById('deskRenameSceneBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) { showToast('Bitte zuerst eine Szene auswählen'); return; }
    const cur = showDesk.scenes.find(s => s.id === showDesk.activeSceneId);
    const nextName = window.prompt('Neuer Szenen-Name:', cur?.name || '');
    if (!nextName || !nextName.trim()) return;
    const sc = showDesk.renameScene(showDesk.activeSceneId, nextName);
    if (sc) { persistDeskScenes(); renderDeskScenes(); showToast(`Szene umbenannt in „${sc.name}“`); }
  });
  document.getElementById('deskOverwriteSceneBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) { showToast('Bitte zuerst eine Szene auswählen'); return; }
    const sc = showDesk.overwriteScene(showDesk.activeSceneId, engine.fixtures);
    if (sc) { persistDeskScenes(); renderDeskScenes(); showToast(`Szene „${sc.name}“ aktualisiert`); }
  });
  document.getElementById('deskDeleteSceneBtn')?.addEventListener('click', () => {
    if (!showDesk.activeSceneId) { showToast('Bitte zuerst eine Szene auswählen'); return; }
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

  return {
    getDeskProgTab: () => deskProgTab,
    persistDeskScenes,
    triggerDeskRecallScene,
    triggerDeskReleaseScene,
    syncDeskActionButtons,
    renderDeskGroupFaders,
    renderDeskSelection,
    updateDeskFixtureTileVisuals,
    syncDeskProgrammerFromSelection,
    renderDeskRawChannels,
    renderDeskScenes,
    renderShowDeskAll,
  };
}
