/**
 * TAKTLUX — Live Lighting Desk (SHOW Mode) Engine
 * Live manual & hybrid lighting console supporting:
 *  - Selection by All, Desk Group (A/B/C/D), Fixture Model/Type, Odd/Even, or Individual fixtures
 *  - Grand Master + Group A/B/C/D Masters + Individual 1ch Dimmer Faders
 *  - Direct RGB / CMY / White / CTO / Color Wheel, Pan/Tilt XY + Position Presets, Movement FX
 *  - Beam/Optics (Gobo, Prism, Zoom, Focus, Frost, Iris, Shutter/Strobe) & Raw DMX Channel Overrides
 *  - Smooth Crossfade Scenes + Momentary Blinder / Strobe / Freeze / Blackout
 */

'use strict';

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }

export const DESK_COLOR_SWATCHES = [
  { name: 'Warmweiß',  hex: '#ffcf86', rgb: [1.0, 0.81, 0.53], white: 0.75, cto: 150 },
  { name: 'Weiß',      hex: '#ffffff', rgb: [1.0, 1.0, 1.0],   white: 1.0,  cto: 0 },
  { name: 'Kaltweiß',  hex: '#d6ecff', rgb: [0.84, 0.93, 1.0], white: 0.9,  cto: 0 },
  { name: 'Amber',     hex: '#ff8800', rgb: [1.0, 0.53, 0.0],  white: 0,    cto: 200 },
  { name: 'Gold',      hex: '#ffcc00', rgb: [1.0, 0.80, 0.0],  white: 0,    cto: 110 },
  { name: 'Rot',       hex: '#ff0000', rgb: [1.0, 0.0, 0.0],   white: 0,    cto: 0 },
  { name: 'Orange',    hex: '#ff4400', rgb: [1.0, 0.27, 0.0],  white: 0,    cto: 0 },
  { name: 'Gelb',      hex: '#ffee00', rgb: [1.0, 0.93, 0.0],  white: 0,    cto: 0 },
  { name: 'Lime',      hex: '#88ff00', rgb: [0.53, 1.0, 0.0],  white: 0,    cto: 0 },
  { name: 'Grün',      hex: '#00ff33', rgb: [0.0, 1.0, 0.2],   white: 0,    cto: 0 },
  { name: 'Mint',      hex: '#00ffaa', rgb: [0.0, 1.0, 0.67],  white: 0,    cto: 0 },
  { name: 'Cyan',      hex: '#00d8ff', rgb: [0.0, 0.85, 1.0],  white: 0,    cto: 0 },
  { name: 'Eisblau',   hex: '#3399ff', rgb: [0.2, 0.6, 1.0],   white: 0,    cto: 0 },
  { name: 'Royalblau', hex: '#0022ff', rgb: [0.0, 0.13, 1.0],  white: 0,    cto: 0 },
  { name: 'Violett',   hex: '#8800ff', rgb: [0.53, 0.0, 1.0],  white: 0,    cto: 0 },
  { name: 'Magenta',   hex: '#ff00aa', rgb: [1.0, 0.0, 0.67],  white: 0,    cto: 0 },
];

export const DESK_POSITION_PRESETS = [
  { id: 'center', label: 'Mitte' },
  { id: 'fan',    label: 'Fächer' },
  { id: 'cross',  label: 'Kreuz' },
  { id: 'front',  label: 'Bühne vorn' },
  { id: 'back',   label: 'Bühne hinten' },
  { id: 'high',   label: 'Hoch / Decke' },
  { id: 'crowd',  label: 'Publikum' },
  { id: 'floor',  label: 'Boden' },
];

export const DESK_MOVE_FX = [
  { id: 'static',    label: 'Statisch (Aus)' },
  { id: 'circle',    label: 'Kreis' },
  { id: 'fig8',      label: 'Acht (Fig-8)' },
  { id: 'pan_sweep', label: 'Pan-Sweep' },
  { id: 'tilt_wave', label: 'Tilt-Welle' },
  { id: 'sym_wave',  label: 'Symmetrie-Welle' },
  { id: 'ballyhoo',  label: 'Ballyhoo / Sweep' },
];

export function hexToRgb01(hex) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgb01ToHex(rgb) {
  const r = Math.round(clamp(rgb?.[0] ?? 1, 0, 1) * 255);
  const g = Math.round(clamp(rgb?.[1] ?? 1, 0, 1) * 255);
  const b = Math.round(clamp(rgb?.[2] ?? 1, 0, 1) * 255);
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
}

export function getFixtureDeskGroup(fx) {
  if (!fx) return 'A';
  const dg = String(fx.deskGroup || '').toUpperCase();
  if (dg === 'A' || dg === 'B' || dg === 'C' || dg === 'D') return dg;
  if (fx.group === 'head') return 'A';
  if (fx.group === 'bars') return 'B';
  if (fx.group === 'wash') return 'C';
  return 'D';
}

export function defaultFixtureDeskState(fx = null) {
  const isDimmerOnly = fx?.profileId === 'dimmer_1ch' || fx?.deskGroup === 'D';
  return {
    dimmer: isDimmerOnly ? 0.65 : 0.0,
    col: isDimmerOnly ? [1.0, 0.84, 0.58] : [1.0, 1.0, 1.0],
    white: null,
    pan: 0.5,
    tilt: 0.45,
    strobe: 0,
    shutterClosed: false,
    colorWheel: null,
    gobo: 0,
    goboRot: 0,
    prism: 0,
    prismRot: 0,
    zoom: 128,
    focus: 128,
    frost: 0,
    iris: 255,
    cto: 0,
    speed: 0,
    control: 0,
    moveFx: 'static',
    fxSpeed: 0.45,
    fxSize: 0.30,
    fxSpread: 0.25,
    rawOverrides: {},
  };
}

export const DEFAULT_DESK_SCENES = [
  {
    id: 'sc_ambient',
    name: 'Warm / Einlass',
    groupMasters: { A: 1, B: 1, C: 1, D: 1 },
    byGroup: {
      A: { dimmer: 0.25, col: [1.0, 0.45, 0.05], pan: 0.50, tilt: 0.45, moveFx: 'static', prism: 0, frost: 0, gobo: 0, strobe: 0 },
      B: { dimmer: 0.35, col: [1.0, 0.72, 0.35], pan: 0.50, tilt: 0.48, moveFx: 'static', zoom: 210, frost: 160, prism: 0, strobe: 0 },
      C: { dimmer: 0.65, col: [1.0, 0.55, 0.05], white: 0.25, strobe: 0 },
      D: { dimmer: 0.70, col: [1.0, 0.84, 0.58] },
    },
  },
  {
    id: 'sc_speech',
    name: 'Moderation / Front',
    groupMasters: { A: 1, B: 1, C: 1, D: 1 },
    byGroup: {
      A: { dimmer: 0.15, col: [1.0, 0.72, 0.25], posPreset: 'high', moveFx: 'static', prism: 0, frost: 0, strobe: 0 },
      B: { dimmer: 0.85, col: [1.0, 0.90, 0.72], posPreset: 'front', moveFx: 'static', zoom: 140, frost: 90, prism: 0, strobe: 0 },
      C: { dimmer: 0.50, col: [1.0, 0.65, 0.20], white: 0.35, strobe: 0 },
      D: { dimmer: 0.50, col: [1.0, 0.84, 0.58], centerBoost: 1.0 },
    },
  },
  {
    id: 'sc_calm',
    name: 'Ruhig / Tiefblau',
    groupMasters: { A: 1, B: 1, C: 1, D: 1 },
    byGroup: {
      A: { dimmer: 0.45, col: [0.0, 0.25, 1.0], posPreset: 'fan', moveFx: 'pan_sweep', fxSpeed: 0.10, fxSize: 0.16, prism: 0, frost: 0, strobe: 0 },
      B: { dimmer: 0.60, col: [1.0, 0.80, 0.50], pan: 0.50, tilt: 0.48, moveFx: 'static', zoom: 210, frost: 160, prism: 0, strobe: 0 },
      C: { dimmer: 0.80, col: [0.0, 0.13, 1.0], white: 0, strobe: 0 },
      D: { dimmer: 0.65, col: [1.0, 0.84, 0.58] },
    },
  },
  {
    id: 'sc_warm_gold',
    name: 'Rot / Gold',
    groupMasters: { A: 1, B: 1, C: 1, D: 1 },
    byGroup: {
      A: { dimmer: 0.70, col: [1.0, 0.75, 0.0], posPreset: 'fan', moveFx: 'sym_wave', fxSpeed: 0.11, fxSize: 0.18, prism: 0, frost: 0, strobe: 0 },
      B: { dimmer: 0.80, col: [1.0, 0.72, 0.15], posPreset: 'fan', moveFx: 'tilt_wave', fxSpeed: 0.11, fxSize: 0.16, zoom: 160, frost: 80, prism: 0, strobe: 0 },
      C: { dimmer: 0.95, col: [1.0, 0.0, 0.0], white: 0, strobe: 0 },
      D: { dimmer: 0.80, col: [1.0, 0.84, 0.58] },
    },
  },
  {
    id: 'sc_cool_cyan',
    name: 'Eisblau / Cyan',
    groupMasters: { A: 1, B: 1, C: 1, D: 1 },
    byGroup: {
      A: { dimmer: 0.65, col: [0.0, 0.85, 1.0], posPreset: 'fan', moveFx: 'circle', fxSpeed: 0.10, fxSize: 0.24, prism: 200, prismRot: 140, frost: 0, strobe: 0 },
      B: { dimmer: 0.80, col: [0.15, 0.78, 1.0], posPreset: 'cross', moveFx: 'tilt_wave', fxSpeed: 0.11, fxSize: 0.20, zoom: 140, frost: 60, prism: 0, strobe: 0 },
      C: { dimmer: 0.90, col: [0.0, 0.55, 1.0], white: 0.15, strobe: 0 },
      D: { dimmer: 0.75, col: [1.0, 0.84, 0.58] },
    },
  },
  {
    id: 'sc_solo',
    name: 'Solo / Spotlight',
    groupMasters: { A: 1, B: 1, C: 1, D: 1 },
    byGroup: {
      A: { dimmer: 0.18, col: [0.0, 0.13, 1.0], posPreset: 'high', moveFx: 'static', prism: 0, frost: 0, strobe: 0 },
      B: { dimmer: 1.0, col: [1.0, 0.95, 0.88], posPreset: 'front', moveFx: 'static', zoom: 60, frost: 0, prism: 0, strobe: 0 },
      C: { dimmer: 0.45, col: [0.25, 0.0, 0.80], white: 0, strobe: 0 },
      D: { dimmer: 0.25, col: [1.0, 0.84, 0.58], centerBoost: 1.0 },
    },
  },
  {
    id: 'sc_energy',
    name: 'Energie / Show',
    groupMasters: { A: 1, B: 1, C: 1, D: 1 },
    byGroup: {
      A: { dimmer: 0.95, col: [1.0, 0.80, 0.0], posPreset: 'fan', moveFx: 'circle', fxSpeed: 0.11, fxSize: 0.42, prism: 200, prismRot: 140, frost: 0, strobe: 0 },
      B: { dimmer: 0.95, col: [1.0, 0.0, 0.55], posPreset: 'fan', moveFx: 'fig8', fxSpeed: 0.11, fxSize: 0.38, zoom: 90, frost: 0, prism: 0, strobe: 0 },
      C: { dimmer: 1.0, col: [1.0, 0.0, 0.67], white: 0, strobe: 0 },
      D: { dimmer: 0.85, col: [1.0, 0.84, 0.58] },
    },
  },
  {
    id: 'sc_finale',
    name: 'Finale / Full',
    groupMasters: { A: 1, B: 1, C: 1, D: 1 },
    byGroup: {
      A: { dimmer: 1.0, col: [1.0, 0.0, 0.0], posPreset: 'cross', moveFx: 'ballyhoo', fxSpeed: 0.20, fxSize: 0.48, prism: 220, prismRot: 180, frost: 0, strobe: 0 },
      B: { dimmer: 1.0, col: [1.0, 1.0, 1.0], posPreset: 'crowd', moveFx: 'circle', fxSpeed: 0.20, fxSize: 0.42, zoom: 70, frost: 0, prism: 180, strobe: 0 },
      C: { dimmer: 1.0, col: [1.0, 0.0, 0.0], white: 0, strobe: 0 },
      D: { dimmer: 0.95, col: [1.0, 0.84, 0.58] },
    },
  },
];

// Backward-compatible export alias
export const DEFAULT_CONCERT_SCENES = DEFAULT_DESK_SCENES;

function computePresetPanTilt(presetId, idx, count) {
  const n = Math.max(1, count);
  const t = n > 1 ? (idx / (n - 1)) * 2 - 1 : 0; // -1 (left) .. +1 (right)
  switch (presetId) {
    case 'center': return { pan: 0.50, tilt: 0.50 };
    case 'fan':    return { pan: clamp(0.50 + t * 0.28, 0.05, 0.95), tilt: 0.42 };
    case 'cross':  return { pan: clamp(0.50 - t * 0.26, 0.05, 0.95), tilt: 0.46 };
    case 'front':
    case 'singer': return { pan: clamp(0.50 - t * 0.14, 0.1, 0.9),   tilt: 0.62 };
    case 'back':
    case 'drums':  return { pan: clamp(0.50 - t * 0.12, 0.1, 0.9),   tilt: 0.36 };
    case 'high':   return { pan: clamp(0.50 + t * 0.18, 0.1, 0.9),   tilt: 0.16 };
    case 'crowd':  return { pan: clamp(0.50 + t * 0.16, 0.1, 0.9),   tilt: 0.78 };
    case 'floor':  return { pan: 0.50, tilt: 0.88 };
    default:       return { pan: 0.50, tilt: 0.50 };
  }
}

export class ShowDesk {
  constructor() {
    this.dmxLive = false;
    this.grandMaster = 1.0;
    this.blackout = false;
    this.freeze = false;
    this.holdBlinder = false;
    this.holdStrobe = false;
    this.beatSync = false;
    this.fadeTime = 1.5;

    this.groupMasters = { A: 1.0, B: 1.0, C: 1.0, D: 1.0 };
    this.groupMutes = { A: false, B: false, C: false, D: false };
    this.groupFlash = { A: false, B: false, C: false, D: false };

    this.fixtureStates = new Map(); // id -> state
    this.selectedIds = new Set();
    this.activeSceneId = null;
    this.scenes = DEFAULT_CONCERT_SCENES.map(s => JSON.parse(JSON.stringify(s)));

    this.fxTime = 0;
    this.strobeClock = 0;
    this.fade = null; // { elapsed, duration, from: { groupMasters, fixtures }, to: { groupMasters, fixtures } }
  }

  loadScenes(saved) {
    if (Array.isArray(saved) && saved.length > 0) {
      this.scenes = saved.map(s => JSON.parse(JSON.stringify(s)));
    } else {
      this.scenes = DEFAULT_CONCERT_SCENES.map(s => JSON.parse(JSON.stringify(s)));
    }
  }

  exportState() {
    const fixtures = {};
    for (const [id, st] of this.fixtureStates.entries()) {
      fixtures[id] = {
        ...st,
        col: Array.isArray(st.col) ? [...st.col] : [1, 1, 1],
        rawOverrides: { ...(st.rawOverrides || {}) },
      };
    }
    return {
      dmxLive: Boolean(this.dmxLive),
      grandMaster: clamp(Number(this.grandMaster ?? 1), 0, 1),
      blackout: Boolean(this.blackout),
      freeze: Boolean(this.freeze),
      holdBlinder: Boolean(this.holdBlinder),
      holdStrobe: Boolean(this.holdStrobe),
      beatSync: Boolean(this.beatSync),
      fadeTime: Number(this.fadeTime ?? 1.5),
      groupMasters: { ...this.groupMasters },
      groupMutes: { ...this.groupMutes },
      groupFlash: { ...this.groupFlash },
      activeSceneId: this.activeSceneId || null,
      fixtures,
    };
  }

  importState(snap) {
    if (!snap || typeof snap !== 'object') return;
    this.fade = null;
    if (typeof snap.dmxLive === 'boolean') this.dmxLive = snap.dmxLive;
    if (Number.isFinite(snap.grandMaster)) this.grandMaster = clamp(snap.grandMaster, 0, 1);
    if (typeof snap.blackout === 'boolean') this.blackout = snap.blackout;
    if (typeof snap.freeze === 'boolean') this.freeze = snap.freeze;
    if (typeof snap.holdBlinder === 'boolean') this.holdBlinder = snap.holdBlinder;
    if (typeof snap.holdStrobe === 'boolean') this.holdStrobe = snap.holdStrobe;
    if (typeof snap.beatSync === 'boolean') this.beatSync = snap.beatSync;
    if (Number.isFinite(snap.fadeTime)) this.fadeTime = Math.max(0, snap.fadeTime);
    if (snap.groupMasters && typeof snap.groupMasters === 'object') {
      for (const g of ['A', 'B', 'C', 'D']) {
        if (Number.isFinite(snap.groupMasters[g])) this.groupMasters[g] = clamp(snap.groupMasters[g], 0, 1);
      }
    }
    if (snap.groupMutes && typeof snap.groupMutes === 'object') {
      for (const g of ['A', 'B', 'C', 'D']) {
        if (typeof snap.groupMutes[g] === 'boolean') this.groupMutes[g] = snap.groupMutes[g];
      }
    }
    if (snap.groupFlash && typeof snap.groupFlash === 'object') {
      for (const g of ['A', 'B', 'C', 'D']) {
        if (typeof snap.groupFlash[g] === 'boolean') this.groupFlash[g] = snap.groupFlash[g];
      }
    }
    if (snap.activeSceneId !== undefined) this.activeSceneId = snap.activeSceneId || null;
    if (snap.fixtures && typeof snap.fixtures === 'object') {
      for (const [id, sfx] of Object.entries(snap.fixtures)) {
        if (!sfx || typeof sfx !== 'object') continue;
        const base = this.fixtureStates.get(id) || defaultFixtureDeskState();
        const merged = {
          ...base,
          ...sfx,
          col: Array.isArray(sfx.col) ? [...sfx.col] : [...base.col],
          rawOverrides: sfx.rawOverrides && typeof sfx.rawOverrides === 'object' ? { ...sfx.rawOverrides } : {},
        };
        this.fixtureStates.set(id, merged);
      }
    }
  }

  syncFixtures(fixtures = []) {
    const validIds = new Set();
    for (const fx of fixtures) {
      if (!fx || !fx.id) continue;
      validIds.add(fx.id);
      if (!this.fixtureStates.has(fx.id)) {
        this.fixtureStates.set(fx.id, defaultFixtureDeskState(fx));
      }
    }
    for (const id of Array.from(this.selectedIds)) {
      if (!validIds.has(id)) this.selectedIds.delete(id);
    }
    if (this.selectedIds.size === 0 && fixtures.length > 0) {
      // Default to selecting Group A (or all fixtures) so controls act immediately
      const grpA = fixtures.filter(f => getFixtureDeskGroup(f) === 'A');
      (grpA.length ? grpA : fixtures).forEach(f => this.selectedIds.add(f.id));
    }
  }

  getFixtureState(fx) {
    const id = typeof fx === 'string' ? fx : fx?.id;
    if (!id) return defaultFixtureDeskState();
    if (!this.fixtureStates.has(id)) {
      this.fixtureStates.set(id, defaultFixtureDeskState(typeof fx === 'object' ? fx : null));
    }
    return this.fixtureStates.get(id);
  }

  getPrimarySelected(fixtures = []) {
    for (const fx of fixtures) {
      if (this.selectedIds.has(fx.id)) return fx;
    }
    return fixtures[0] || null;
  }

  selectAll(fixtures = []) {
    this.selectedIds = new Set(fixtures.map(f => f.id));
  }

  selectNone() {
    this.selectedIds.clear();
  }

  selectGroup(fixtures = [], grp) {
    this.selectedIds = new Set(fixtures.filter(f => getFixtureDeskGroup(f) === grp).map(f => f.id));
  }

  selectByProfile(fixtures = [], profileId) {
    this.selectedIds = new Set(fixtures.filter(f => f.profileId === profileId).map(f => f.id));
  }

  selectOddEven(fixtures = [], odd = true) {
    const base = this.selectedIds.size > 1
      ? fixtures.filter(f => this.selectedIds.has(f.id))
      : fixtures;
    this.selectedIds = new Set(base.filter((_, i) => (odd ? i % 2 === 0 : i % 2 === 1)).map(f => f.id));
  }

  toggleFixture(id) {
    if (this.selectedIds.has(id)) this.selectedIds.delete(id);
    else this.selectedIds.add(id);
  }

  selectSingle(id) {
    this.selectedIds = new Set([id]);
  }

  applyToSelected(fixtures = [], patch) {
    this.fade = null;
    const targets = fixtures.filter(f => this.selectedIds.has(f.id));
    for (let i = 0; i < targets.length; i++) {
      const st = this.getFixtureState(targets[i]);
      if (typeof patch === 'function') {
        patch(st, targets[i], i, targets.length);
      } else if (patch && typeof patch === 'object') {
        Object.assign(st, patch);
        if (patch.col) st.col = [...patch.col];
      }
    }
  }

  applyPositionPreset(fixtures = [], presetId) {
    this.fade = null;
    const targets = fixtures.filter(f => this.selectedIds.has(f.id));
    targets.forEach((fx, idx) => {
      const st = this.getFixtureState(fx);
      const { pan, tilt } = computePresetPanTilt(presetId, idx, targets.length);
      st.pan = pan;
      st.tilt = tilt;
    });
  }

  setRawOverride(fixtureId, chOffset, val) {
    const st = this.getFixtureState(fixtureId);
    if (!st.rawOverrides || typeof st.rawOverrides !== 'object') st.rawOverrides = {};
    if (val === null || val === undefined) {
      delete st.rawOverrides[chOffset];
    } else {
      st.rawOverrides[chOffset] = Math.round(clamp(Number(val) || 0, 0, 255));
    }
  }

  clearRawOverrides(fixtures = []) {
    const targets = fixtures.filter(f => this.selectedIds.has(f.id));
    for (const fx of targets) {
      const st = this.getFixtureState(fx);
      st.rawOverrides = {};
    }
  }

  homeSelected(fixtures = []) {
    this.applyToSelected(fixtures, (st, fx) => {
      const def = defaultFixtureDeskState(fx);
      Object.assign(st, def, { dimmer: 0.85, col: [1, 1, 1], rawOverrides: {} });
    });
  }

  captureScene(name, fixtures = [], existingId = null) {
    this.syncFixtures(fixtures);
    const snap = {};
    const byGroup = {};
    for (const fx of fixtures) {
      const st = this.getFixtureState(fx);
      const copy = {
        ...st,
        col: [...st.col],
        rawOverrides: { ...(st.rawOverrides || {}) },
      };
      snap[fx.id] = copy;
      const g = getFixtureDeskGroup(fx);
      if (!byGroup[g]) {
        byGroup[g] = {
          dimmer: copy.dimmer,
          col: [...copy.col],
          white: copy.white,
          pan: copy.pan,
          tilt: copy.tilt,
          strobe: copy.strobe,
          moveFx: copy.moveFx,
          fxSpeed: copy.fxSpeed,
          fxSize: copy.fxSize,
          fxSpread: copy.fxSpread,
          zoom: copy.zoom,
          focus: copy.focus,
          frost: copy.frost,
          prism: copy.prism,
          prismRot: copy.prismRot,
          gobo: copy.gobo,
          cto: copy.cto,
        };
      }
    }
    return {
      id: existingId || `sc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: String(name || 'Szene').trim().slice(0, 32) || 'Szene',
      groupMasters: { ...this.groupMasters },
      byGroup,
      fixtures: snap,
    };
  }

  saveNewScene(name, fixtures = []) {
    const sc = this.captureScene(name, fixtures);
    this.scenes.push(sc);
    this.activeSceneId = sc.id;
    return sc;
  }

  overwriteScene(sceneId, fixtures = []) {
    const idx = this.scenes.findIndex(s => s.id === sceneId);
    if (idx < 0) return null;
    const sc = this.captureScene(this.scenes[idx].name, fixtures, sceneId);
    this.scenes[idx] = sc;
    this.activeSceneId = sc.id;
    return sc;
  }

  renameScene(sceneId, newName) {
    const sc = this.scenes.find(s => s.id === sceneId);
    const clean = String(newName || '').trim().slice(0, 32);
    if (!sc || !clean) return null;
    sc.name = clean;
    return sc;
  }

  moveScene(sceneId, delta) {
    const idx = this.scenes.findIndex(s => s.id === sceneId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= this.scenes.length) return false;
    const [item] = this.scenes.splice(idx, 1);
    this.scenes.splice(nextIdx, 0, item);
    return true;
  }

  resetDefaultScenes() {
    this.scenes = DEFAULT_CONCERT_SCENES.map(s => JSON.parse(JSON.stringify(s)));
    this.activeSceneId = null;
  }

  deleteScene(sceneId) {
    this.scenes = this.scenes.filter(s => s.id !== sceneId);
    if (this.activeSceneId === sceneId) this.activeSceneId = null;
  }

  _buildTargetStatesForScene(scene, fixtures = []) {
    const targets = {};
    const byGroup = scene.byGroup || {};
    const groupBuckets = { A: [], B: [], C: [], D: [] };
    for (const fx of fixtures) {
      const g = getFixtureDeskGroup(fx);
      if (groupBuckets[g]) groupBuckets[g].push(fx);
    }

    for (const fx of fixtures) {
      const cur = this.getFixtureState(fx);
      const next = {
        ...cur,
        col: [...cur.col],
        rawOverrides: { ...(cur.rawOverrides || {}) },
      };
      if (scene.fixtures && scene.fixtures[fx.id]) {
        const sfx = scene.fixtures[fx.id];
        Object.assign(next, sfx);
        next.col = Array.isArray(sfx.col) ? [...sfx.col] : [...cur.col];
        next.rawOverrides = { ...(sfx.rawOverrides || {}) };
      } else {
        const g = getFixtureDeskGroup(fx);
        const gp = byGroup[g];
        if (gp) {
          Object.assign(next, gp);
          if (Array.isArray(gp.col)) next.col = [...gp.col];
          next.colorWheel = gp.colorWheel !== undefined ? gp.colorWheel : null;
          if (gp.posPreset) {
            const bucket = groupBuckets[g];
            const bIdx = bucket.indexOf(fx);
            const { pan, tilt } = computePresetPanTilt(gp.posPreset, bIdx, bucket.length);
            next.pan = pan;
            next.tilt = tilt;
          }
          if (gp.centerBoost !== undefined) {
            const bucket = groupBuckets[g];
            const bIdx = bucket.indexOf(fx);
            const mid = (bucket.length - 1) * 0.5;
            if (Math.abs(bIdx - mid) <= 0.6) next.dimmer = gp.centerBoost;
          }
        }
      }
      targets[fx.id] = next;
    }
    return targets;
  }

  recallScene(sceneId, fixtures = [], fadeSec = this.fadeTime) {
    const scene = this.scenes.find(s => s.id === sceneId);
    if (!scene) return false;
    this.syncFixtures(fixtures);
    this.activeSceneId = scene.id;

    const toFixtures = this._buildTargetStatesForScene(scene, fixtures);
    const toMasters = {
      A: scene.groupMasters?.A ?? this.groupMasters.A,
      B: scene.groupMasters?.B ?? this.groupMasters.B,
      C: scene.groupMasters?.C ?? this.groupMasters.C,
      D: scene.groupMasters?.D ?? this.groupMasters.D,
    };

    const dur = Math.max(0, Number(fadeSec) || 0);
    if (dur <= 0.02) {
      this.fade = null;
      this.groupMasters = toMasters;
      for (const [id, st] of Object.entries(toFixtures)) {
        this.fixtureStates.set(id, st);
      }
      return true;
    }

    const fromFixtures = {};
    for (const fx of fixtures) {
      const cur = this.getFixtureState(fx);
      fromFixtures[fx.id] = { ...cur, col: [...cur.col], rawOverrides: { ...(cur.rawOverrides || {}) } };
      // Immediately apply discrete/FX settings while smoothly fading continuous values
      cur.moveFx = toFixtures[fx.id].moveFx;
      cur.fxSpeed = toFixtures[fx.id].fxSpeed;
      cur.fxSize = toFixtures[fx.id].fxSize;
      cur.fxSpread = toFixtures[fx.id].fxSpread;
      cur.strobe = toFixtures[fx.id].strobe;
      cur.shutterClosed = toFixtures[fx.id].shutterClosed;
      cur.colorWheel = toFixtures[fx.id].colorWheel;
      cur.gobo = toFixtures[fx.id].gobo;
      cur.goboRot = toFixtures[fx.id].goboRot;
      cur.prism = toFixtures[fx.id].prism;
      cur.prismRot = toFixtures[fx.id].prismRot;
      cur.rawOverrides = { ...(toFixtures[fx.id].rawOverrides || {}) };
    }

    this.fade = {
      elapsed: 0,
      duration: dur,
      from: { groupMasters: { ...this.groupMasters }, fixtures: fromFixtures },
      to: { groupMasters: toMasters, fixtures: toFixtures },
    };
    return true;
  }

  releaseScene(fixtures = [], fadeSec = this.fadeTime) {
    this.syncFixtures(fixtures);
    this.activeSceneId = null;

    const toFixtures = {};
    const fromFixtures = {};
    for (const fx of fixtures) {
      const cur = this.getFixtureState(fx);
      fromFixtures[fx.id] = { ...cur, col: [...cur.col], rawOverrides: { ...(cur.rawOverrides || {}) } };
      toFixtures[fx.id] = {
        ...cur,
        dimmer: 0,
        strobe: 0,
        moveFx: 'static',
        prism: 0,
        prismRot: 0,
        col: [...cur.col],
        rawOverrides: { ...(cur.rawOverrides || {}) },
      };
    }

    const dur = Math.max(0, Number(fadeSec) || 0);
    if (dur <= 0.02) {
      this.fade = null;
      for (const [id, st] of Object.entries(toFixtures)) {
        this.fixtureStates.set(id, st);
      }
      return true;
    }

    for (const fx of fixtures) {
      const cur = this.getFixtureState(fx);
      cur.strobe = 0;
      cur.moveFx = 'static';
      cur.prism = 0;
      cur.prismRot = 0;
    }

    this.fade = {
      elapsed: 0,
      duration: dur,
      from: { groupMasters: { ...this.groupMasters }, fixtures: fromFixtures },
      to: { groupMasters: { ...this.groupMasters }, fixtures: toFixtures },
    };
    return true;
  }

  _evalMoveFx(st, phaseRad) {
    const size = clamp(st.fxSize ?? 0.3, 0, 1) * 0.45;
    if (size <= 0.001 || st.moveFx === 'static') return { dp: 0, dt: 0 };
    const p = phaseRad;
    switch (st.moveFx) {
      case 'circle':
        return { dp: Math.cos(p) * size, dt: Math.sin(p) * size * 0.8 };
      case 'fig8':
        return { dp: Math.sin(p) * size, dt: Math.sin(p * 2) * size * 0.65 };
      case 'pan_sweep':
        return { dp: Math.sin(p) * size, dt: 0 };
      case 'tilt_wave':
        return { dp: 0, dt: Math.sin(p) * size * 0.85 };
      case 'sym_wave':
        return { dp: Math.sin(p) * size * 0.75, dt: Math.cos(p) * size * 0.45 };
      case 'ballyhoo':
        return {
          dp: (Math.sin(p) * 0.65 + Math.cos(p * 1.7) * 0.35) * size,
          dt: (Math.cos(p * 0.8) * 0.6 + Math.sin(p * 2.1) * 0.4) * size * 0.85,
        };
      default:
        return { dp: 0, dt: 0 };
    }
  }

  step(dt, fixtures = [], profileMap = {}, liveEngine = null) {
    const safeDt = Math.min(0.1, Math.max(0.001, dt || 0.016));
    this.syncFixtures(fixtures);

    if (!this.freeze) {
      const bpmMul = this.beatSync && liveEngine?.bpm ? (liveEngine.bpm / 120) : 1.0;
      this.fxTime += safeDt * bpmMul;
    }
    this.strobeClock += safeDt;

    // Advance crossfade interpolation
    if (this.fade) {
      this.fade.elapsed += safeDt;
      const rawT = clamp(this.fade.elapsed / this.fade.duration, 0, 1);
      // Smoothstep easing for smooth crossfades
      const t = rawT * rawT * (3 - 2 * rawT);
      for (const g of ['A', 'B', 'C', 'D']) {
        this.groupMasters[g] = lerp(this.fade.from.groupMasters[g], this.fade.to.groupMasters[g], t);
      }
      for (const fx of fixtures) {
        const a = this.fade.from.fixtures[fx.id];
        const b = this.fade.to.fixtures[fx.id];
        if (!a || !b) continue;
        const cur = this.getFixtureState(fx);
        cur.dimmer = lerp(a.dimmer, b.dimmer, t);
        cur.col = [lerp(a.col[0], b.col[0], t), lerp(a.col[1], b.col[1], t), lerp(a.col[2], b.col[2], t)];
        cur.pan = lerp(a.pan, b.pan, t);
        cur.tilt = lerp(a.tilt, b.tilt, t);
        cur.zoom = Math.round(lerp(a.zoom, b.zoom, t));
        cur.focus = Math.round(lerp(a.focus, b.focus, t));
        cur.frost = Math.round(lerp(a.frost, b.frost, t));
        cur.iris = Math.round(lerp(a.iris, b.iris, t));
        cur.cto = Math.round(lerp(a.cto, b.cto, t));
        if (a.white !== null || b.white !== null) {
          cur.white = lerp(a.white ?? 0, b.white ?? 0, t);
        } else {
          cur.white = null;
        }
      }
      if (rawT >= 1) {
        for (const [id, st] of Object.entries(this.fade.to.fixtures)) {
          this.fixtureStates.set(id, { ...st, col: [...st.col], rawOverrides: { ...(st.rawOverrides || {}) } });
        }
        this.fade = null;
      }
    }

    const activeOutput = this.dmxLive;
    const blackoutOn = this.blackout;
    const strobeVal = this.holdStrobe ? (Math.sin(this.strobeClock * 42) > 0 ? 1.0 : 0.15) : 0;
    const blinderVal = this.holdBlinder ? 1.0 : 0;

    // Group index counters for smooth phase spread across beams/heads
    const grpIdxCount = { A: 0, B: 0, C: 0, D: 0 };
    const states = [];
    let cA = [1, 0.7, 0.2];
    let cB = [0, 0.8, 1];

    for (let i = 0; i < fixtures.length; i++) {
      const fx = fixtures[i];
      const st = this.getFixtureState(fx);
      const grp = getFixtureDeskGroup(fx);
      const gIdx = grpIdxCount[grp]++;

      const gFlash = Boolean(this.groupFlash[grp]);
      const gMute = Boolean(this.groupMutes[grp]);
      const gMaster = gFlash ? 1.0 : (gMute ? 0 : clamp(this.groupMasters[grp] ?? 1, 0, 1));

      let inten = blackoutOn ? 0 : clamp(st.dimmer * gMaster * this.grandMaster, 0, 1);
      if (gFlash && !blackoutOn) inten = 1.0;
      let col = [...st.col];
      if (this.holdBlinder && !blackoutOn) {
        inten = 1.0;
        col = [1.0, 0.90, 0.72];
      }

      if (grp === 'A' && gIdx === 0) cA = [...col];
      if (grp === 'B' && gIdx === 0) cB = [...col];

      // Compute Pan/Tilt + Movement FX
      const spreadPhase = gIdx * (st.fxSpread ?? 0.25) * Math.PI * 1.2;
      const phaseRad = this.fxTime * (st.fxSpeed ?? 0.45) * Math.PI * 1.4 + spreadPhase;
      const { dp, dt: dtilt } = this._evalMoveFx(st, phaseRad);
      const panSign = (st.moveFx === 'sym_wave' && fx.x > 0.5) ? -1 : 1;
      const pan = clamp((st.pan ?? 0.5) + dp * panSign, 0, 1);
      const tilt = clamp((st.tilt ?? 0.5) + dtilt, 0, 1);

      const D2R = Math.PI / 180;
      const ang = (fx.a ?? 90) * D2R + (pan - 0.5) * 1.45;

      states.push({
        id: fx.id,
        manualDesk: true,
        ang,
        pan,
        tilt,
        inten,
        col,
        white: st.white,
        strobe: st.strobe,
        shutterClosed: st.shutterClosed,
        colorWheel: st.colorWheel,
        gobo: st.gobo,
        goboRot: st.goboRot,
        prism: st.prism,
        prismRot: st.prismRot,
        zoom: st.zoom,
        focus: st.focus,
        frost: st.frost,
        iris: st.iris,
        cto: st.cto,
        speed: st.speed,
        control: st.control,
        rawOverrides: st.rawOverrides,
      });
    }

    const activeScene = this.scenes.find(s => s.id === this.activeSceneId);
    return {
      standby: !activeOutput,
      showDesk: true,
      time: this.fxTime,
      tb: this.fxTime * 2,
      bpm: liveEngine?.bpm || 120,
      beatNo: Math.floor(this.fxTime * 2),
      beatPulse: 0,
      L: blackoutOn ? 0 : this.grandMaster * 0.75,
      bass: 0,
      mid: 0,
      high: 0,
      rms: 0,
      bands: new Array(16).fill(0),
      build: 0,
      dropT: 99,
      inBreak: false,
      blinder: blinderVal,
      strobeVal,
      co2: 0,
      fire: 0,
      spark: 0,
      ball: 0,
      black: blackoutOn ? 1 : 0,
      blackout: blackoutOn,
      look: 0,
      song: 1,
      movePattern: 0,
      movePatternName: activeScene ? `Szene: ${activeScene.name}` : 'Lichtpult (Manuell)',
      phaseLabel: !activeOutput ? 'STANDBY' : blackoutOn ? 'BLACKOUT' : this.holdStrobe ? 'STROBE' : this.holdBlinder ? 'BLINDER' : 'SHOW',
      cA,
      cB,
      cAcc: [1, 1, 1],
      master: blackoutOn ? 0 : this.grandMaster,
      headChannels: [],
      groups: {
        master: blackoutOn ? 0 : this.grandMaster,
        heads: this.groupMasters.A,
        wash: this.groupMasters.C,
        bars: this.groupMasters.B,
        strobe: this.groupMasters.D,
        pan: 0.5,
        tilt: 0.5,
      },
      settings: liveEngine?.settings || { truss: true, ledwall: true, crowd: true, booth: true, haze: 0.6, bloom: 0.9, reflect: 0.2, beamsOver: 0.55 },
      states,
    };
  }
}

// Backward-compatible export alias
export const ConcertShowDesk = ShowDesk;
