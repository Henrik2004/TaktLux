/**
 * TAKTLUX — Live Cues (6 Favorite Slots) & Live 1-3 Color Mixer / Quick Palettes UI
 */

import { PALETTES } from '../show-engine.js';
import { t } from '../i18n.js';
import { rgb01ToHex } from './ui-helpers.js';

export const DEFAULT_LIVE_CUES = [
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
    colorFx: 5,
    colorFxSpeed: 0.55,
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
    colorFx: -1,
    colorFxSpeed: 1.25,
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
    colorFx: 0,
    colorFxSpeed: 1.35,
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
    colorFx: 1,
    colorFxSpeed: 0.90,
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
    colorFx: 5,
    colorFxSpeed: 0.45,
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
    colorFx: -1,
    colorFxSpeed: 1.0,
    backdropPattern: -1,
  },
];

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

export function initLiveCuesAndColorsUI({
  engine,
  getAppConfig,
  wsSend,
  showToast,
  syncShowControlsFromEngine,
  persistShowConfig,
}) {
  let activeCueIdx = -1;
  let cueSaveMode = false;
  const cueSaveModeBtn = document.getElementById('cueSaveModeBtn');
  const cueResetBtn = document.getElementById('cueResetBtn');

  function getLiveCues() {
    const appConfig = getAppConfig();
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
      colorFx: cue.colorFx ?? -1,
      colorFxSpeed: cue.colorFxSpeed ?? 1.0,
      ...(cue.colorFxMix ? { colorFxMix: cue.colorFxMix } : {}),
      ...(Number.isFinite(cue.colorFxMaxColors) ? { colorFxMaxColors: cue.colorFxMaxColors } : {}),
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
      colorFx: engine.settings.colorFx ?? -1,
      colorFxSpeed: engine.settings.colorFxSpeed ?? 1.0,
      colorFxMix: engine.settings.colorFxMix || 'mixed',
      colorFxMaxColors: engine.settings.colorFxMaxColors ?? 3,
      backdropPattern: engine.settings.backdropPattern ?? -1,
    };
    const appConfig = getAppConfig();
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

  cueSaveModeBtn?.addEventListener('click', () => setCueSaveMode(!cueSaveMode));
  cueResetBtn?.addEventListener('click', () => {
    const fresh = DEFAULT_LIVE_CUES.map(c => ({ ...c, customColors: [...c.customColors] }));
    const appConfig = getAppConfig();
    if (appConfig) appConfig.liveCues = fresh;
    activeCueIdx = -1;
    setCueSaveMode(false);
    wsSend({ type: 'save_config', liveCues: fresh });
    renderLiveCues();
    showToast(t('live.cue_reset_done'));
  });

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

  document.getElementById('btnColorAuto')?.addEventListener('click', () => {
    engine.settings.palette = -1;
    renderColorMixer();
    renderPalettes();
    persistShowConfig();
  });
  [1, 2, 3].forEach((n) => {
    document.getElementById(`btnColor${n}`)?.addEventListener('click', () => {
      engine.settings.palette = -2;
      engine.settings.customColorCount = n;
      renderColorMixer();
      renderPalettes();
      persistShowConfig();
    });
  });

  function renderPalettes() {
    const grid = document.getElementById('paletteGrid');
    if (!grid) return;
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
          dot.style.background = `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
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

  return {
    renderLiveCues,
    recallLiveCue,
    renderColorMixer,
    renderPalettes,
  };
}
