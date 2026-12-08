/**
 * TAKTLUX — Audio Analyzer & Generative Lightshow Engine
 * Inspired by the rave-stage show brain:
 *  - 16-band logarithmic FFT (40 Hz .. 16 kHz)
 *  - Adaptive bass-energy beat detector + soft phase-locked beat clock & BPM tracker
 *  - Snare-band spectral flux onset & snare-roll / riser build-up detector
 *  - Break & DROP detector (auto Blinder + Strobe burst + Pyro + Wolfmix Drop cue)
 *  - Song-change spectral fingerprint & harmony-based color palette generator
 *  - 4-layer instrument separation (Kick / Bassline / Mids / Highs)
 *  - Symmetric rig grouping, density gating & smooth motor pan/tilt interpolation
 */

'use strict';

export const FX_TYPES = [
  { id: 'head',    code: 0,  label: 'Moving Head (Beam)' },
  { id: 'wash',    code: 1,  label: 'Wash' },
  { id: 'strobe',  code: 2,  label: 'Strobo' },
  { id: 'laser',   code: 3,  label: 'Laser' },
  { id: 'bar',     code: 4,  label: 'LED-Bar' },
  { id: 'blinder', code: 5,  label: 'Blinder' },
  { id: 'co2',     code: 6,  label: 'CO2-Jet' },
  { id: 'flame',   code: 7,  label: 'Flamme' },
  { id: 'par',     code: 8,  label: 'LED-Par (Front)' },
  { id: 'spot',    code: 9,  label: 'Moving Head (Spot)' },
  { id: 'spark',   code: 10, label: 'Funkenfontäne' },
  { id: 'ball',    code: 11, label: 'Spiegelkugel' },
  { id: 'sun',     code: 12, label: 'Sunstrip (Halogen)' },
  { id: 'matrix',  code: 13, label: 'Pixel-Matrix (5x5)' },
];

export const MOVE_PATTERNS = [
  'Kreis (Circle)',
  'Acht (Figure-8)',
  'Tilt-Welle (Wave)',
  'Kreuz-Fächer (Cross)',
  'Raute (Diamond)',
  'Fächer-Atmen (Fan)',
  'Beat-Positionen (Cues)',
  'Hallen-Sweep (Pan)',
];

export const COLOR_FX_PATTERNS = [
  'Lauflicht (Chase →)',
  'Ping-Pong (Hin & Her)',
  'Mitte ↔ Außen (Symmetrie)',
  'Farb-Lauflicht (2–3 Farben)',
  'Wechsel-Takt (Gerade / Ungerade)',
  'Farbwelle (Smooth Wave)',
  'Regenbogen-Welle (Rainbow)',
  'Zufalls-Funkeln (Color Pop)',
  'Links / Rechts Wechsel',
  'Beat-Farbwechsel (Ripple)',
  'Statisch (Symmetrie)',
];

export const COLOR_FX_MIX_MODES = [
  { id: 'mixed',      label: 'Wash & PAR gemischt (1 Lauflicht)' },
  { id: 'mixed_bars', label: 'Wash, PAR & LED-Bars gemischt' },
  { id: 'all',        label: 'Alle Farblampen (inkl. Moving Heads)' },
  { id: 'separate',   label: 'Getrennt pro Lampengruppe' },
];

export const COLOR_FX_MAX_COLORS = [
  { id: 2, label: 'Max. 2 Farben (Clean / Club)' },
  { id: 3, label: 'Max. 3 Farben (Standard)' },
  { id: 4, label: 'Max. 4 Farben (Festival)' },
  { id: 0, label: 'Unbegrenzt (inkl. Regenbogen)' },
];

export const TEST_SCENES = [
  { id: 'off',    label: 'Aus' },
  { id: 'center', label: 'Mitte' },
  { id: 'fan',    label: 'Fächer' },
  { id: 'cross',  label: 'Kreuz' },
  { id: 'high',   label: 'Hoch' },
  { id: 'crowd',  label: 'Publikum' },
  { id: 'colors', label: 'Farb-ID' },
];

export const IDLE_MODES = [
  { id: 'chill',    label: 'Ruhiges Zufallsprogramm (Slow Demo)' },
  { id: 'continue', label: 'Letztes Programm weiterlaufen' },
  { id: 'static',   label: 'Statisches Ambiente (Farben)' },
  { id: 'blackout', label: 'Ausblenden (Dunkel)' },
];

export const IDLE_COLORS = [
  { id: 'auto',    label: 'Sanfter Farbwechsel' },
  { id: 'palette', label: 'Aktuelle Show-Farben' },
  { id: 'warm',    label: 'Warmweiß / Amber' },
  { id: 'blue',    label: 'Tiefblau / Eisblau' },
  { id: 'red',     label: 'Rot / Warmes Orange' },
  { id: 'purple',  label: 'Violett / Magenta' },
  { id: 'rainbow', label: 'Bunte Farben (gemischt)' },
];

export const PALETTES = [
  { name: 'Neon Cyber',  cols: [[1.0, 0.0, 0.42], [0.0, 0.55, 1.0], [0.0, 0.12, 1.0], [0.68, 0.0, 1.0]] },
  { name: 'Lava Fire',   cols: [[1.0, 0.0, 0.0],  [1.0, 0.28, 0.0], [1.0, 0.55, 0.0], [1.0, 0.0, 0.18]] },
  { name: 'Ice Blue',    cols: [[0.0, 0.25, 1.0], [0.0, 0.62, 1.0], [0.0, 0.0, 1.0],  [0.35, 0.0, 1.0]] },
  { name: 'Acid Rave',   cols: [[0.15, 1.0, 0.0], [0.85, 1.0, 0.0], [0.0, 1.0, 0.35], [0.0, 0.55, 1.0]] },
  { name: 'Ultraviolet', cols: [[0.42, 0.0, 1.0], [1.0, 0.0, 0.55], [0.15, 0.0, 1.0], [0.0, 0.32, 1.0]] },
  { name: 'Sunset Gold', cols: [[1.0, 0.30, 0.0], [1.0, 0.0, 0.35], [1.0, 0.58, 0.0], [0.55, 0.0, 1.0]] },
  { name: 'Techno Red',  cols: [[1.0, 0.0, 0.0],  [0.0, 0.25, 1.0], [1.0, 0.0, 0.22], [1.0, 0.45, 0.0]] },
];

const WHITE = [1.0, 1.0, 1.0];
const WARM  = [1.0, 0.72, 0.38];
const COLD  = [0.85, 0.92, 1.0];
const PI    = Math.PI;
const D2R   = PI / 180;
const NB    = 16;

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function frac(v) { return v - Math.floor(v); }
function hexToRgb01(hex) {
  if (typeof hex !== 'string') return [1, 1, 1];
  const m = hex.replace('#', '');
  if (m.length !== 6) return [1, 1, 1];
  const n = parseInt(m, 16);
  if (Number.isNaN(n)) return [1, 1, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function sstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function lerpCol(a, b, t) {
  const k = clamp(t, 0, 1);
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function getFixtureSegCount(f) {
  if (!f) return 1;
  if (Number.isFinite(f.segmentCount) && f.segmentCount > 1) {
    return Math.max(1, Math.min(8, Math.round(f.segmentCount)));
  }
  const pid = String(f.profileId || '').toLowerCase();
  if (pid.startsWith('kls_bar') || pid.includes('4seg') || pid.includes('4_seg')) return 4;
  return 1;
}

function selectAutoColorFx(look, phase, inBreak, L, build, dropb, ambientIdle, idleMode, seedOffset = 0, allowRainbow = false) {
  if (ambientIdle && idleMode === 'chill') {
    const calm = [5, 2, 9];
    return calm[Math.floor(ih(look, 201 + seedOffset) * calm.length)];
  }
  if (build > 0.22) {
    return ih(look, 202 + seedOffset) > 0.5 ? 0 : 1;
  }
  if (dropb < 12) {
    const punchy = [0, 3, 4, 7, 1, 8];
    return punchy[Math.floor(ih(look, 203 + seedOffset) * punchy.length)];
  }
  if (inBreak || L < 0.36) {
    const smooth = allowRainbow ? [5, 2, 9, 6] : [5, 2, 9];
    return smooth[Math.floor(ih(look, 204 + seedOffset) * smooth.length)];
  }
  // Groove / Energy: cohesive palette-based chases (no multi-hue rainbow unless unlimited)
  const pool = allowRainbow ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [0, 1, 2, 3, 4, 5, 7, 8, 9];
  return pool[Math.floor(ih(look, 205 + seedOffset) * pool.length)];
}

function evalColorFxSlot(fxPat, slotIdx, chainLen, opts) {
  const len = Math.max(1, chainLen);
  const {
    phase,
    beatPulse,
    bass,
    L,
    look,
    colors,
    maxColors,
    isSingleCustomColor,
    isAuto,
  } = opts;
  const cols = colors && colors.length ? colors : [[1, 0, 0.5], [0, 0.8, 1]];
  const nCols = cols.length;
  const c0 = cols[0];
  const normX = len > 1 ? slotIdx / (len - 1) : 0.5;
  const pRank = Math.min(slotIdx, len - 1 - slotIdx);

  let col = (pRank % 2 === 0) ? cols[0] : cols[1 % nCols];
  let intenMul = 0.55 + 0.25 * bass + 0.20 * beatPulse;

  if (fxPat === 0) {
    // 0: Lauflicht (Chase ->) with crisp pure colors (no muddy in-between blends!)
    const dir = (isAuto && ih(look, 211) > 0.55) ? -1 : 1;
    const stepPos = phase * 2.0;
    const lapIdx = Math.floor(Math.max(0, stepPos) / len);
    const headCol = cols[lapIdx % nCols];
    const bgCol = cols[(lapIdx + 1) % nCols];
    const dCont = (((stepPos * dir) - slotIdx) % len + len) % len;
    const tailLen = Math.max(1.6, Math.min(3.4, len * 0.36));
    if (dCont < 1.0) {
      col = isSingleCustomColor ? lerpCol(c0, WHITE, 0.35 * (1 - dCont)) : headCol;
      intenMul = 0.94 + 0.16 * beatPulse;
    } else if (dCont < tailLen) {
      const t = 1 - (dCont - 1.0) / Math.max(0.5, tailLen - 1.0);
      col = isSingleCustomColor ? c0 : (t > 0.45 ? headCol : bgCol);
      intenMul = 0.20 + 0.72 * t * t;
    } else {
      col = isSingleCustomColor ? c0 : bgCol;
      intenMul = 0.16 + 0.16 * bass;
    }
  } else if (fxPat === 1) {
    // 1: Ping-Pong (Knight-Rider bounce L -> R -> L, crisp color per spot, flips every bounce)
    const span = Math.max(1, len - 1);
    const raw = Math.max(0, phase * 2.0);
    const bounceIdx = Math.floor(raw / span);
    const posInCycle = raw % (span * 2);
    const headPos = posInCycle <= span ? posInCycle : (span * 2 - posInCycle);
    const dist = Math.abs(slotIdx - headPos);
    const spread = Math.max(0.75, len * 0.16);
    const glow = Math.exp(-(dist * dist) / (2 * spread * spread));
    const headCol = cols[bounceIdx % nCols];
    const bgCol = cols[(bounceIdx + 1) % nCols];
    col = isSingleCustomColor
      ? lerpCol(c0, WHITE, glow * 0.42)
      : (glow > 0.35 ? headCol : bgCol);
    intenMul = 0.18 + 0.84 * glow + 0.12 * beatPulse;
  } else if (fxPat === 2) {
    // 2: Mitte <-> Aussen (Symmetric expanding / contracting wave, crisp palette colors)
    const centerDist = len > 1 ? Math.abs(normX * 2 - 1) : 0;
    const outward = (Math.floor(Math.max(0, phase) * 0.25) % 2) === 0;
    const wavePos = frac(Math.max(0, phase) * 0.5);
    const target = outward ? wavePos : (1 - wavePos);
    const d = Math.abs(centerDist - target);
    const ring = Math.exp(-(d * d) / 0.065);
    const cyc = Math.floor(Math.max(0, phase) * 0.5);
    const colA = cols[cyc % nCols];
    const colB = cols[(cyc + 1) % nCols];
    col = isSingleCustomColor
      ? lerpCol(c0, WHITE, ring * 0.35)
      : (ring > 0.35 ? colA : colB);
    intenMul = 0.26 + 0.76 * ring + 0.14 * beatPulse;
  } else if (fxPat === 3) {
    // 3: Farb-Lauflicht (Full-brightness multi-color marquee across PAR + KLS)
    const step = Math.floor(phase * 1.5);
    const cIdx = ((slotIdx - step) % nCols + nCols) % nCols;
    col = cols[cIdx];
    const accentMod = Math.min(4, Math.max(2, nCols));
    const isLead = (((slotIdx - step) % accentMod) + accentMod) % accentMod === 0;
    intenMul = isLead
      ? (0.88 + 0.18 * beatPulse)
      : (0.48 + 0.28 * bass + 0.14 * beatPulse);
  } else if (fxPat === 4) {
    // 4: Wechsel-Takt (Odd / Even beat-synced color & brightness flip)
    const tick = Math.floor(phase * 1.0);
    const parity = ((slotIdx + tick) % 2 + 2) % 2;
    const shift = Math.floor(Math.max(0, tick) / 4);
    const c1 = cols[shift % nCols];
    const c2 = cols[(shift + 1) % nCols];
    col = parity === 0 ? c1 : c2;
    intenMul = parity === 0 ? (0.90 + 0.18 * beatPulse) : (0.28 + 0.22 * bass);
  } else if (fxPat === 5) {
    // 5: Farbwelle (Smooth gliding palette wave — tight transition so colors stay clean, not muddy)
    const tPos = frac(phase * 0.16 - normX * 0.45) * nCols;
    const i0 = Math.floor(tPos) % nCols;
    const i1 = (i0 + 1) % nCols;
    const blend = sstep(0.32, 0.68, frac(tPos));
    col = isSingleCustomColor
      ? lerpCol(c0, WARM, 0.28 * (0.5 + 0.5 * Math.sin(phase * 1.2 + normX * PI * 2)))
      : lerpCol(cols[i0], cols[i1], blend);
    const wave = 0.56 + 0.36 * (0.5 + 0.5 * Math.sin(phase * 1.6 - normX * PI * 2));
    intenMul = wave + 0.14 * beatPulse;
  } else if (fxPat === 6) {
    // 6: Regenbogen-Welle (Respects maxColors limit when 2..4, or full continuous rainbow when 0)
    const baseHue = frac(phase * 0.08);
    if (maxColors > 0) {
      const bandCount = clamp(maxColors, 2, 4);
      const bandIdx = Math.floor(frac(phase * 0.22 - normX * 0.65) * bandCount) % bandCount;
      col = stageHueToRgb(baseHue + bandIdx / bandCount);
    } else {
      const hue = frac(phase * 0.12 - normX * 0.85);
      col = stageHueToRgb(hue);
    }
    intenMul = 0.68 + 0.20 * bass + 0.16 * beatPulse;
  } else if (fxPat === 7) {
    // 7: Zufalls-Funkeln (Beat-synced random color pops across spots)
    const step = Math.floor(phase * 2.0);
    const h1 = ih(step * 17 + look, slotIdx + 11);
    const h2 = ih(step * 31 + look, slotIdx + 53);
    const activeProb = clamp(Math.max(1.2, len * 0.36) / len, 0.22, 0.55);
    const forcedIdx = Math.floor(ih(step, 91 + look) * len);
    const pops = h1 < activeProb || slotIdx === forcedIdx;
    if (pops) {
      col = isSingleCustomColor
        ? lerpCol(c0, WHITE, 0.45)
        : cols[Math.floor(h2 * nCols) % nCols];
      intenMul = 0.94 + 0.16 * beatPulse;
    } else {
      col = cols[(Math.floor(Math.max(0, step) / 4) + (slotIdx % 2)) % nCols];
      intenMul = 0.22 + 0.18 * bass;
    }
  } else if (fxPat === 8) {
    // 8: Links / Rechts Wechsel (Clean L/R half-stage swap on beat)
    const side = len > 1 ? (slotIdx >= len / 2 ? 1 : 0) : 0;
    const tick = Math.floor(phase * 1.0);
    const activeSide = ((tick % 2) + 2) % 2;
    const shift = Math.floor(Math.max(0, tick) / 4);
    const c1 = cols[shift % nCols];
    const c2 = cols[(shift + 1) % nCols];
    col = side === activeSide ? c1 : c2;
    intenMul = side === activeSide ? (0.92 + 0.16 * beatPulse) : (0.28 + 0.22 * bass);
  } else if (fxPat === 9) {
    // 9: Beat-Farbwechsel (Cohesive color step every 2 beats with left-to-right ripple)
    const shifted = phase * 0.5 - normX * 0.28;
    const stepIdx = Math.floor(shifted);
    col = cols[((stepIdx % nCols) + nCols) % nCols];
    const edgePop = Math.exp(-frac(Math.max(0, shifted)) * 5.0);
    intenMul = 0.60 + 0.32 * edgePop + 0.14 * bass;
  } else {
    // 10: Statisch (Classic symmetric pair coloring)
    col = (pRank % 2 === 0) ? cols[0] : cols[1 % nCols];
    intenMul = 0.52 + 0.32 * bass + 0.20 * beatPulse;
  }

  return {
    col,
    intenMul: clamp(intenMul * (0.54 + 0.46 * L), 0.08, 1.25),
  };
}

export function ih(a, b) {
  let x = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b + 0x7f4a7c15) | 0, 0x85ebca6b)) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x2c1b3c6d) >>> 0;
  x ^= x >>> 12;
  x = Math.imul(x, 0x297a2d39) >>> 0;
  x ^= x >>> 15;
  return (x & 0xffffff) / 16777216;
}

// Stage-LED calibrated 12-stop hue ring: every stop has min(R,G,B) === 0 (100% pure saturation)
// and green-balanced yellow/cyan so physical RGBW DMX fixtures look vivid and NEVER whitish/pastel.
const STAGE_HUE_RING = [
  [1.00, 0.00, 0.00], // 0: Deep Red
  [1.00, 0.22, 0.00], // 1: Fiery Orange
  [1.00, 0.52, 0.00], // 2: Rich Amber / Gold
  [0.35, 1.00, 0.00], // 3: Vivid Acid Lime
  [0.00, 1.00, 0.00], // 4: Pure Emerald Green
  [0.00, 0.88, 0.42], // 5: Deep Teal / Mint
  [0.00, 0.52, 1.00], // 6: Rich Electric Cyan
  [0.00, 0.16, 1.00], // 7: Deep Ocean Blue
  [0.00, 0.00, 1.00], // 8: Pure Cobalt Blue
  [0.38, 0.00, 1.00], // 9: Deep UV Violet
  [0.82, 0.00, 1.00], // 10: Deep Electric Purple
  [1.00, 0.00, 0.38], // 11: Club Magenta
];

function stageHueToRgb(h) {
  const pos = frac(h) * STAGE_HUE_RING.length;
  const i0 = Math.floor(pos) % STAGE_HUE_RING.length;
  const i1 = (i0 + 1) % STAGE_HUE_RING.length;
  const t = pos - Math.floor(pos);
  const c0 = STAGE_HUE_RING[i0];
  const c1 = STAGE_HUE_RING[i1];
  const r = c0[0] + (c1[0] - c0[0]) * t;
  const g = c0[1] + (c1[1] - c0[1]) * t;
  const b = c0[2] + (c1[2] - c0[2]) * t;
  const peak = Math.max(r, g, b, 0.001);
  return [r / peak, g / peak, b / peak];
}

export function genPalette(seed, hueOverride = null) {
  const h = hueOverride !== null ? frac(hueOverride) : ih(seed, 1);
  const scheme = Math.floor(ih(seed, 2) * 5.99);
  const pal = [
    stageHueToRgb(h),
    stageHueToRgb(h + 0.5),
    stageHueToRgb(h + 0.25),
    stageHueToRgb(h + 0.75),
  ];
  switch (scheme) {
    case 0: // high-contrast complementary
      pal[0] = stageHueToRgb(h);
      pal[1] = stageHueToRgb(h + 0.5);
      pal[2] = stageHueToRgb(h + 0.5 - 1 / 12);
      pal[3] = stageHueToRgb(h + 1 / 12);
      break;
    case 1: // split complementary
      pal[0] = stageHueToRgb(h);
      pal[1] = stageHueToRgb(h + 0.5 - 1 / 12);
      pal[2] = stageHueToRgb(h + 0.5 + 1 / 12);
      pal[3] = stageHueToRgb(h + 0.25);
      break;
    case 2: // vivid triad
      pal[0] = stageHueToRgb(h);
      pal[1] = stageHueToRgb(h + 1 / 3);
      pal[2] = stageHueToRgb(h + 2 / 3);
      pal[3] = stageHueToRgb(h + 0.5);
      break;
    case 3: // analogous + bold complement
      pal[0] = stageHueToRgb(h);
      pal[1] = stageHueToRgb(h + 1 / 6);
      pal[2] = stageHueToRgb(h - 1 / 12);
      pal[3] = stageHueToRgb(h + 0.5);
      break;
    case 4: // festival tetrad
      pal[0] = stageHueToRgb(h);
      pal[1] = stageHueToRgb(h + 0.42);
      pal[2] = stageHueToRgb(h + 0.58);
      pal[3] = stageHueToRgb(h + 0.75);
      break;
    default: // club duotone (deep primary + bold offset)
      pal[0] = stageHueToRgb(h);
      pal[1] = stageHueToRgb(h + 0.35);
      pal[2] = stageHueToRgb(h + 0.65);
      pal[3] = stageHueToRgb(h + 0.5);
      break;
  }
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      pal[i][j] = pal[i][j] < 0.04 ? 0 : clamp(pal[i][j], 0, 1);
    }
  }
  return pal;
}

export function buildPresetRig(name) {
  const fx = [];
  let nextAddr = 1;
  const profMeta = {
    0:  { profileId: 'moving_head',       ch: 8,  group: 'head',   label: 'Moving Head' },
    1:  { profileId: 'rgb_par',           ch: 4,  group: 'wash',   label: 'Wash / PAR' },
    2:  { profileId: 'strobe',            ch: 3,  group: 'strobe', label: 'Strobe' },
    3:  { profileId: 'laser',             ch: 5,  group: 'head',   label: 'Laser' },
    4:  { profileId: 'led_bar',           ch: 6,  group: 'bars',   label: 'LED Bar' },
    5:  { profileId: 'halogen_blinder',   ch: 1,  group: 'strobe', label: 'Blinder' },
    6:  { profileId: 'fog',               ch: 1,  group: 'strobe', label: 'CO2 / Fog' },
    7:  { profileId: 'fog',               ch: 1,  group: 'strobe', label: 'Flame' },
    8:  { profileId: 'rgb_par',           ch: 4,  group: 'wash',   label: 'Front PAR' },
    9:  { profileId: 'moving_head',       ch: 8,  group: 'head',   label: 'Spot MH' },
    10: { profileId: 'fog',               ch: 1,  group: 'strobe', label: 'Spark' },
    11: { profileId: 'rgb_par',           ch: 4,  group: 'bars',   label: 'Center FX' },
    12: { profileId: 'halogen_blinder_2', ch: 2,  group: 'strobe', label: 'Halogen Strip' },
    13: { profileId: 'led_bar',           ch: 6,  group: 'bars',   label: 'Pixel Matrix' },
  };
  const add = (t, x, y, a, extra = {}) => {
    const m = profMeta[t] || profMeta[1];
    const dmxEnabled = extra.dmxEnabled !== undefined ? extra.dmxEnabled : (name === 'mobile_dj' || name === 'live_stage' || name === 'minimal');
    const addr = extra.addr || nextAddr;
    if (dmxEnabled && !extra.addr) nextAddr = Math.min(500, nextAddr + (extra.ch || m.ch));
    fx.push({
      id: extra.id || `fx_${fx.length + 1}`,
      name: extra.name || `${m.label} ${fx.length + 1}`,
      t,
      x,
      y,
      a,
      profileId: extra.profileId || m.profileId,
      dmxEnabled,
      universe: 0,
      addr,
      group: extra.group || m.group,
      deskGroup: extra.deskGroup || '',
      colorRole: extra.colorRole || 'auto',
      invertPan: Boolean(extra.invertPan),
      invertTilt: Boolean(extra.invertTilt),
      panRange: extra.panRange || [0, 100],
      tiltRange: extra.tiltRange || [0, 100],
      dimLimit: extra.dimLimit ?? 100,
    });
  };

  if (name === 'live_stage') {
    // Generic Live Stage / Show Rig: 4x Beam MH (A), 2x Spot MH (B), 2x RGBW Wash (C), 4x Front Dimmer (D)
    add(0, 0.14, 0.14, 90, { id: 'beam_1', name: 'Beam MH 1', profileId: 'moving_head', addr: 1,  dmxEnabled: true, group: 'head', deskGroup: 'A' });
    add(0, 0.40, 0.14, 90, { id: 'beam_2', name: 'Beam MH 2', profileId: 'moving_head', addr: 9,  dmxEnabled: true, group: 'head', deskGroup: 'A' });
    add(0, 0.60, 0.14, 90, { id: 'beam_3', name: 'Beam MH 3', profileId: 'moving_head', addr: 17, dmxEnabled: true, group: 'head', deskGroup: 'A' });
    add(0, 0.86, 0.14, 90, { id: 'beam_4', name: 'Beam MH 4', profileId: 'moving_head', addr: 25, dmxEnabled: true, group: 'head', deskGroup: 'A' });
    add(9, 0.28, 0.16, 90, { id: 'spot_1', name: 'Spot MH 1', profileId: 'moving_head_spot_14', addr: 33, dmxEnabled: true, group: 'head', deskGroup: 'B' });
    add(9, 0.72, 0.16, 90, { id: 'spot_2', name: 'Spot MH 2', profileId: 'moving_head_spot_14', addr: 47, dmxEnabled: true, group: 'head', deskGroup: 'B' });
    add(1, 0.36, 0.12, 90, { id: 'wash_1', name: 'Wash / Flood 1', profileId: 'rgbw_par', addr: 61, dmxEnabled: true, group: 'wash', deskGroup: 'C' });
    add(1, 0.64, 0.12, 90, { id: 'wash_2', name: 'Wash / Flood 2', profileId: 'rgbw_par', addr: 66, dmxEnabled: true, group: 'wash', deskGroup: 'C' });
    add(8, 0.22, 0.08, 90, { id: 'dim_1',  name: 'Front Dimmer 1', profileId: 'dimmer_1ch', addr: 71, dmxEnabled: true, group: 'strobe', deskGroup: 'D' });
    add(8, 0.41, 0.08, 90, { id: 'dim_2',  name: 'Front Dimmer 2', profileId: 'dimmer_1ch', addr: 72, dmxEnabled: true, group: 'strobe', deskGroup: 'D' });
    add(8, 0.59, 0.08, 90, { id: 'dim_3',  name: 'Front Dimmer 3', profileId: 'dimmer_1ch', addr: 73, dmxEnabled: true, group: 'strobe', deskGroup: 'D' });
    add(8, 0.78, 0.08, 90, { id: 'dim_4',  name: 'Front Dimmer 4', profileId: 'dimmer_1ch', addr: 74, dmxEnabled: true, group: 'strobe', deskGroup: 'D' });
  } else if (name === 'mobile_dj') {
    // Mobile DJ Setup: 4x Wash Moving Heads + 4-Spot Bar + Center Effect + Halogen Blinder
    add(0, 0.28, 0.66, 285, { id: 'mh1', name: 'Wash MH 1 (Links Außen)',  addr: 17, dmxEnabled: true });
    add(0, 0.39, 0.66, 275, { id: 'mh2', name: 'Wash MH 2 (Links Innen)',  addr: 25, dmxEnabled: true });
    add(0, 0.61, 0.66, 265, { id: 'mh3', name: 'Wash MH 3 (Rechts Innen)', addr: 33, dmxEnabled: true });
    add(0, 0.72, 0.66, 255, { id: 'mh4', name: 'Wash MH 4 (Rechts Außen)', addr: 41, dmxEnabled: true });
    add(1, 0.38, 0.14, 90,  { id: 'kls1', name: '4er Spot-Bar (DMX 1–15)', profileId: 'kls_bar_15ch_a', addr: 1, dmxEnabled: true });
    add(1, 0.46, 0.14, 90,  { id: 'kls2', name: 'Spot-Bar 2 (Visual)',     dmxEnabled: false });
    add(1, 0.54, 0.14, 90,  { id: 'kls3', name: 'Spot-Bar 3 (Visual)',     dmxEnabled: false });
    add(1, 0.62, 0.14, 90,  { id: 'kls4', name: 'Spot-Bar 4 (Visual)',     dmxEnabled: false });
    add(11, 0.50, 0.08, 90, { id: 'flw1', name: 'Center Effekt / Flower',  profileId: 'rgb_par', addr: 49, dmxEnabled: true });
    add(12, 0.22, 0.66, 270,{ id: 'bld1', name: 'Halogen-Blinder L/R',     profileId: 'halogen_blinder_2', addr: 53, dmxEnabled: true });
    add(12, 0.78, 0.66, 270,{ id: 'bld2', name: 'Halogen-Blinder R (Vis)', dmxEnabled: false });
  } else if (name === 'festival') {
    for (let i = 0; i < 10; i++) add(0, 0.10 + 0.80 * i / 9, 0.135, 90);
    add(3, 0.50, 0.135, 90);
    for (let i = 0; i < 4; i++) add(1, 0.20 + 0.60 * i / 3, 0.065, 90);
    [0.10, 0.30, 0.70, 0.90].forEach(x => add(5, x, 0.062, 90));
    for (let i = 0; i < 6; i++) add(2, 0.15 + 0.70 * i / 5, 0.098, 90);
    add(0, 0.06, 0.30, 30); add(0, 0.06, 0.48, 0);
    add(0, 0.94, 0.30, 150); add(0, 0.94, 0.48, 180);
    add(2, 0.06, 0.39, 0); add(2, 0.06, 0.58, 0);
    add(2, 0.94, 0.39, 180); add(2, 0.94, 0.58, 180);
    add(4, 0.105, 0.36, 0); add(4, 0.105, 0.56, 0);
    add(4, 0.895, 0.36, 180); add(4, 0.895, 0.56, 180);
    add(3, 0.10, 0.66, 315); add(3, 0.90, 0.66, 225);
    add(0, 0.17, 0.715, 285); add(0, 0.28, 0.715, 275);
    add(0, 0.72, 0.715, 265); add(0, 0.83, 0.715, 255);
    add(4, 0.12, 0.745, 270); add(4, 0.225, 0.745, 270);
    add(4, 0.775, 0.745, 270); add(4, 0.88, 0.745, 270);
    [0.14, 0.36, 0.64, 0.86].forEach(x => add(6, x, 0.74, 270));
    [0.20, 0.31, 0.69, 0.80].forEach(x => add(7, x, 0.74, 270));
    for (let i = 0; i < 5; i++) {
      add(8, 0.06 + 0.055 * i, 0.80, 270);
      add(8, 0.94 - 0.055 * i, 0.80, 270);
    }
    [0.25, 0.45, 0.55, 0.75].forEach(x => add(9, x, 0.065, 90));
    [0.22, 0.36, 0.64, 0.78].forEach(x => add(12, x, 0.098, 90));
    add(13, 0.155, 0.26, 90); add(13, 0.155, 0.47, 90);
    add(13, 0.845, 0.26, 90); add(13, 0.845, 0.47, 90);
    [0.08, 0.25, 0.75, 0.92].forEach(x => add(10, x, 0.76, 270));
    add(11, 0.50, 0.20, 90);
  } else if (name === 'club') {
    for (let i = 0; i < 4; i++) add(0, 0.20 + 0.60 * i / 3, 0.135, 90);
    add(1, 0.12, 0.07, 80); add(1, 0.88, 0.07, 100);
    add(3, 0.50, 0.135, 90);
    add(2, 0.50, 0.07, 90);
    add(4, 0.30, 0.745, 270); add(4, 0.70, 0.745, 270);
    add(0, 0.14, 0.715, 290); add(0, 0.86, 0.715, 250);
    add(6, 0.25, 0.74, 270); add(6, 0.75, 0.74, 270);
    for (let i = 0; i < 4; i++) {
      add(8, 0.07 + 0.06 * i, 0.80, 270);
      add(8, 0.93 - 0.06 * i, 0.80, 270);
    }
    add(9, 0.32, 0.07, 90); add(9, 0.68, 0.07, 90);
    add(2, 0.06, 0.42, 0); add(2, 0.94, 0.42, 180);
    add(12, 0.33, 0.098, 90); add(12, 0.67, 0.098, 90);
    add(13, 0.155, 0.36, 90); add(13, 0.845, 0.36, 90);
    add(11, 0.50, 0.20, 90);
  } else if (name === 'warehouse') {
    for (let i = 0; i < 7; i++) add(4, 0.14 + 0.12 * i, 0.065, 90);
    for (let i = 0; i < 6; i++) add(2, 0.15 + 0.14 * i, 0.135, 90);
    [0.22, 0.36, 0.64, 0.78].forEach(x => add(0, x, 0.135, 90));
    add(3, 0.50, 0.135, 90);
    for (let i = 0; i < 3; i++) {
      add(4, 0.06, 0.28 + 0.14 * i, 0);
      add(4, 0.94, 0.28 + 0.14 * i, 180);
    }
    add(0, 0.15, 0.715, 285); add(0, 0.27, 0.715, 275);
    add(0, 0.73, 0.715, 265); add(0, 0.85, 0.715, 255);
    add(2, 0.21, 0.77, 270); add(2, 0.79, 0.77, 270);
    add(6, 0.33, 0.74, 270); add(6, 0.67, 0.74, 270);
  } else if (name === 'laser') {
    for (let i = 0; i < 5; i++) add(3, 0.20 + 0.15 * i, 0.135, 90);
    for (let i = 0; i < 6; i++) add(0, 0.125 + 0.15 * i, 0.135, 90);
    add(3, 0.06, 0.30, 20); add(3, 0.94, 0.30, 160);
    add(3, 0.06, 0.56, 350); add(3, 0.94, 0.56, 190);
    add(0, 0.06, 0.43, 0); add(0, 0.94, 0.43, 180);
    for (let i = 0; i < 5; i++) {
      add(0, 0.10 + 0.055 * i, 0.715, 270);
      add(0, 0.90 - 0.055 * i, 0.715, 270);
    }
    add(2, 0.30, 0.065, 90); add(2, 0.70, 0.065, 90);
    add(1, 0.12, 0.065, 80); add(1, 0.88, 0.065, 100);
    add(6, 0.20, 0.74, 270); add(6, 0.80, 0.74, 270);
  } else if (name === 'underground') {
    [0.30, 0.50, 0.70].forEach(x => add(12, x, 0.135, 90));
    add(11, 0.50, 0.21, 90);
    add(1, 0.15, 0.07, 75); add(1, 0.85, 0.07, 105);
    add(9, 0.38, 0.07, 90); add(9, 0.62, 0.07, 90);
    add(2, 0.06, 0.40, 0); add(2, 0.94, 0.40, 180);
    add(0, 0.16, 0.715, 290); add(0, 0.84, 0.715, 250);
  } else {
    // minimal / small DJ rig (matches typical 4-8 fixture Wolfmix gig!)
    add(0, 0.25, 0.135, 90); add(0, 0.75, 0.135, 90);
    add(1, 0.38, 0.07, 90);  add(1, 0.62, 0.07, 90);
    add(3, 0.50, 0.135, 90);
    add(2, 0.50, 0.095, 90);
    add(4, 0.25, 0.745, 270); add(4, 0.75, 0.745, 270);
    add(9, 0.15, 0.715, 290); add(9, 0.85, 0.715, 250);
  }
  return fx;
}

export class ShowEngine {
  constructor() {
    this.audioCapture = null;
    this.externalAudio = null;
    this.externalAudioAt = 0;
    this.audioCtx = null;
    this.analyser = null;
    this.freqData = null;
    this.timeData = null;
    this.audioMode = 'demo'; // 'demo' | 'mic' | 'system' | 'external'
    this.demoBpm = 128;

    // Analyzer history
    this.bassHist = new Float32Array(86);
    this.bassHistPos = 0;
    this.prevBassE = 0;
    this.lastBeatTime = -1;
    this.period = 60 / 128;
    this.prevSnareMag = new Float32Array(64);
    this.sfHist = new Float32Array(48);
    this.sfPos = 0;
    this.prevSf = 0;
    this.lastOnset = -1;
    this.onsetTimes = new Float64Array(8);

    // Show settings
    this.settings = {
      preset: 'festival',
      palette: -1,
      customColors: ['#ff0066', '#00c8ff', '#ffaa00'],
      customColorCount: 2,
      backdropPattern: -1,
      movePattern: -1,
      moveSpeed: 0.6,
      moveSize: 0.6,
      colorFx: -1,
      colorFxSpeed: 1.0,
      colorFxMix: 'mixed',
      colorFxMaxColors: 3,
      idleMode: 'chill',
      idleColor: 'auto',
      intensity: 1.0,
      haze: 0.65,
      bloom: 0.9,
      reflect: 0.6,
      strobeEn: true,
      strobeAmt: 0.55,
      sensitivity: 0.55,
      truss: true,
      ledwall: true,
      crowd: true,
      booth: true,
      beamsOver: 0.55,
      bpmLock: false,
    };

    // Rig fixtures
    this.fixtures = buildPresetRig('festival');
    this.act = new Float32Array(128).fill(1);
    this.angS = new Float32Array(128);
    this.panS = new Float32Array(128).fill(0.5);
    this.tiltS = new Float32Array(128).fill(0.5);
    this.colS = Array.from({ length: 128 }, () => [1, 1, 1]);
    this.segColS = new Map();
    this.segIntenS = new Map();
    this.cAS = [1, 0, 0.55];
    this.cBS = [0, 0.78, 1];

    // Show state
    this.time = 0;
    this.tb = 0;
    this.tmv = 0;
    this.bpm = 128;
    this.beatPulse = 0;
    this.beatNo = 0;
    this.sinceBeat = 0;
    this.sinceLook = 0;
    this.lookBeats = 0;
    this.L = 0.5;
    this.Lmv = 0.5;
    this.peak = 0.08;
    this.bands = new Float32Array(NB);
    this.bslow = new Float32Array(NB);
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.rms = 0;

    // Section / Drop / Build-Up state
    this.env = 0;
    this.envPeak = 0.05;
    this.lowTime = 0;
    this.silence = 0;
    this.idleBlend = 0;
    this.idleTime = 0;
    this.lastActiveL = 0.58;
    this.idleLookTimer = 0;
    this.idleSongTimer = 0;
    this.inBreak = false;
    this.retHits = 0;
    this.retT = 0;
    this.lastHit = 0;
    this.prevBl = 0;
    this.rollT = 0;
    this.rollRef = 0.25;
    this.cenAcc = 0;
    this.cenHist = new Float32Array(16);
    this.hiHist = new Float32Array(16);
    this.buildConf = 0;
    this.buildRecent = 0;
    this.build = 0;
    this.dropT = 100;
    this.dropLvl = 0.85;
    this.drops = 0;

    // Layers (kick, bassline, mids, highs)
    this.layV = new Float32Array(4);
    this.layPk = new Float32Array(4).fill(0.05);
    this.layLv = new Float32Array(4);
    this.layMask = 0;
    this.lookMask = 0;
    this.layHold = 0;

    // Song & Look identity
    this.song = Math.floor(Math.random() * 80000) + 1;
    this.songCount = 1;
    this.songHue = ih(this.song, 1);
    this.slot = 0;
    this.look = 1;
    this.lookL = 0.5;
    this.songT = 0;
    this.fp = new Float32Array(NB);
    this.fpFast = new Float32Array(NB);
    this.fpRef = new Float32Array(NB);
    this.fpHaveRef = false;
    this.fpHiT = 0;
    this.fpFarT = 0;
    this.bpmRef = 0;
    this.bpmOffT = 0;
    this.hadGap = false;
    this.lastDemoCycle = 0;

    // FX bursts & manual overrides
    this.strobeBurst = 0;
    this.strobeVal = 0;
    this.blinder = 0;
    this.co2 = 0;
    this.fire = 0;
    this.spark = 0;
    this.ball = 0;
    this.hatPulse = 0;
    this.prevH = 0;
    this.blackout = false;
    this.black = 0;
    this.freeze = false;
    this.running = false; // Show starts in STANDBY so patching/configuring stays calm
    this.testScene = 'off'; // 'off' | 'center' | 'fan' | 'cross' | 'high' | 'crowd' | 'colors'
    this.holdStrobe = false;
    this.holdBlinder = false;
    this.tapTimes = [];
    this.phaseLabel = 'STANDBY'; // STANDBY | TEST | CHILL | GROOVE | ENERGY | BUILDUP | DROP | BLACKOUT

    // Event hooks
    this.onBeat = null;
    this.onSectionChange = null;
    this.onDrop = null;
    this.onNewSong = null;

    this._setLook();
  }

  attachAudioCapture(capture) {
    this.audioCapture = capture || null;
    if (this.audioCapture) {
      this.audioCapture.onModeChanged = (mode) => {
        if (mode === 'demo') {
          this.audioMode = 'demo';
          this.audioCtx = null;
          this.analyser = null;
          this.freqData = null;
          this.timeData = null;
        } else {
          this.audioMode = mode;
          this.audioCtx = this.audioCapture.audioCtx;
          this.analyser = this.audioCapture.analyser;
          this.freqData = this.audioCapture.freqData;
          this.timeData = this.audioCapture.timeData;
        }
        if (typeof this.onAudioModeChanged === 'function') this.onAudioModeChanged(this.audioMode);
      };
    }
  }

  feedExternalAudio(metrics) {
    if (!metrics || !Array.isArray(metrics.bands)) return;
    this.externalAudio = metrics;
    this.externalAudioAt = Date.now();
    this.audioMode = 'external';
  }

  async startMicAudio(deviceId = '') {
    if (!this.audioCapture) {
      throw new Error('BrowserAudioCapture nicht initialisiert.');
    }
    this.externalAudio = null;
    await this.audioCapture.startMicAudio(deviceId);
    this.audioCtx = this.audioCapture.audioCtx;
    this.analyser = this.audioCapture.analyser;
    this.freqData = this.audioCapture.freqData;
    this.timeData = this.audioCapture.timeData;
    this.audioMode = 'mic';
  }

  async startSystemAudio() {
    if (!this.audioCapture) {
      throw new Error('BrowserAudioCapture nicht initialisiert.');
    }
    this.externalAudio = null;
    await this.audioCapture.startSystemAudio();
    this.audioCtx = this.audioCapture.audioCtx;
    this.analyser = this.audioCapture.analyser;
    this.freqData = this.audioCapture.freqData;
    this.timeData = this.audioCapture.timeData;
    this.audioMode = 'system';
  }

  stopAudio() {
    if (this.audioCapture) {
      this.audioCapture.stop();
    }
    this.externalAudio = null;
    this.externalAudioAt = 0;
    this.audioCtx = null;
    this.analyser = null;
    this.freqData = null;
    this.timeData = null;
  }

  useDemoMode(bpm = this.demoBpm) {
    this.stopAudio();
    this.demoBpm = bpm;
    this.audioMode = 'demo';
    if (!this.settings.bpmLock) this.bpm = bpm;
    if (typeof this.onAudioModeChanged === 'function') this.onAudioModeChanged('demo');
  }

  setRunning(on) {
    this.running = Boolean(on);
    if (this.running && this.testScene !== 'off') {
      this.testScene = 'off';
    }
    if (!this.running) {
      this.strobeBurst = 0;
      this.strobeVal = 0;
      this.blinder = 0;
      this.co2 = 0;
      this.fire = 0;
      this.spark = 0;
      this.beatPulse = 0;
      this.phaseLabel = this.testScene !== 'off' ? 'TEST' : 'STANDBY';
    }
  }

  setTestScene(sceneId) {
    const valid = TEST_SCENES.some(s => s.id === sceneId) ? sceneId : 'off';
    this.testScene = valid;
    if (valid !== 'off') {
      this.phaseLabel = 'TEST';
    } else if (!this.running) {
      this.phaseLabel = 'STANDBY';
    }
  }

  tapBpm() {
    const now = performance.now() / 1000;
    if (this.tapTimes.length && now - this.tapTimes[this.tapTimes.length - 1] > 2.2) {
      this.tapTimes = [];
    }
    this.tapTimes.push(now);
    if (this.tapTimes.length > 6) this.tapTimes.shift();
    if (this.tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this.tapTimes.length; i++) sum += this.tapTimes[i] - this.tapTimes[i - 1];
      const avg = sum / (this.tapTimes.length - 1);
      const bpm = clamp(60 / avg, 70, 190);
      this.bpm = bpm;
      this.period = 60 / bpm;
      this.demoBpm = Math.round(bpm);
      // Snap phase to downbeat
      this.tb = Math.round(this.tb);
      this.beatPulse = 1.0;
    }
  }

  triggerDrop() {
    this._fireDrop();
    this.strobeBurst = 2.0;
  }

  nextLook() {
    this.slot++;
    this._setLook();
    this.sinceLook = 0;
    this.lookBeats = 0;
  }

  newSong(reason = 'auto') {
    this.song = Math.floor(Math.random() * 89000) + 1;
    this.songCount++;
    // Guarantee a clearly distinct base hue (at least 85..165 deg shift around the color wheel)
    this.songHue = frac(this.songHue + 0.24 + Math.random() * 0.22);
    this.slot = 0;
    this.drops = 0;
    this.fpHaveRef = false;
    this.fpHiT = 0;
    this.fpFarT = 0;
    this.fp.fill(0);
    this.fpFast.fill(0);
    this.bpmRef = 0;
    this.bpmOffT = 0;
    this.hadGap = false;
    this.songT = 0;
    this._setLook();
    if (this.onNewSong) this.onNewSong({ songCount: this.songCount, reason, palette: this.getPalette() });
  }

  loadRigPreset(name) {
    this.settings.preset = name;
    this.fixtures = buildPresetRig(name);
    this.act.fill(1);
  }

  _setLook() {
    const cyc = [0, 1, 0, 2];
    const sec = (this.L > 0.5 || this.dropT < 8.0) ? 1 : 0;
    const arr = (this.layMask >> 1) & 7;
    this.look = this.song * 1000 + sec * 100 + arr * 4 + (sec ? cyc[this.slot & 3] : (this.slot & 1));
    this.lookMask = this.layMask;
    this.layHold = 0;
  }

  _fireDrop() {
    this.drops++;
    this.dropT = 0;
    this.dropLvl = this.drops === 1 ? 0.78 : (this.drops === 2 ? 0.90 : 1.0);
    this.blinder = 1.0;
    this.co2 = 1.0;
    this.fire = 0.85;
    this.spark = 1.0;
    this.strobeBurst = Math.max(this.strobeBurst, 1.4);
    this.slot = 0;
    this.inBreak = false;
    this.buildConf = 0;
    this.build = 0;
    this._setLook();
    if (this.onDrop) this.onDrop();
  }

  _analyzeLive(dt) {
    this.analyser.getFloatFrequencyData(this.freqData);
    this.analyser.getFloatTimeDomainData(this.timeData);

    let sumSq = 0;
    for (let i = 0; i < this.timeData.length; i++) sumSq += this.timeData[i] * this.timeData[i];
    const rms = Math.sqrt(sumSq / this.timeData.length);

    const sr = this.audioCtx.sampleRate || 48000;
    const binHz = sr / this.analyser.fftSize;
    const bands = new Float32Array(NB);

    for (let b = 0; b < NB; b++) {
      const f0 = 40 * Math.pow(400, b / NB);
      const f1 = 40 * Math.pow(400, (b + 1) / NB);
      let i0 = Math.max(1, Math.floor(f0 / binHz));
      let i1 = Math.min(this.freqData.length - 1, Math.max(i0 + 1, Math.floor(f1 / binHz)));
      let linSum = 0;
      for (let i = i0; i < i1; i++) {
        const db = this.freqData[i];
        const mag = Math.pow(10, clamp(db, -110, 0) / 20);
        linSum += mag * mag;
      }
      const mag = Math.sqrt(linSum / (i1 - i0));
      const db = 20 * Math.log10(mag + 1e-7);
      const v = (db + 64 + b * 1.15) / 52;
      bands[b] = clamp(v, 0, 1);
    }

    // Bass energy 40..160 Hz
    const b0 = Math.max(1, Math.floor(40 / binHz));
    const b1 = Math.min(this.freqData.length - 1, Math.floor(160 / binHz) + 1);
    let bassE = 0;
    for (let i = b0; i <= b1; i++) {
      const m = Math.pow(10, clamp(this.freqData[i], -110, 0) / 20);
      bassE += m * m;
    }
    const bassLin = Math.sqrt(bassE);

    let avg = 0;
    for (let i = 0; i < 86; i++) avg += this.bassHist[i];
    avg /= 86;
    this.bassHist[this.bassHistPos] = bassE;
    this.bassHistPos = (this.bassHistPos + 1) % 86;

    // Snare flux 180 Hz .. 2.5 kHz
    const s0 = Math.max(1, Math.floor(180 / binHz));
    const s1 = Math.min(s0 + 63, this.freqData.length - 1);
    let sf = 0;
    for (let i = s0; i <= s1; i++) {
      const m = Math.pow(10, clamp(this.freqData[i], -110, 0) / 20);
      const d = m - this.prevSnareMag[i - s0];
      if (d > 0) sf += d;
      this.prevSnareMag[i - s0] = m;
    }
    let sfa = 0;
    for (let i = 0; i < 48; i++) sfa += this.sfHist[i];
    sfa /= 48;
    this.sfHist[this.sfPos] = sf;
    this.sfPos = (this.sfPos + 1) % 48;

    if (sf > sfa * 1.65 && sf > 0.002 && sf >= this.prevSf && (this.time - this.lastOnset) > 0.04) {
      this.lastOnset = this.time;
      for (let i = 0; i < 7; i++) this.onsetTimes[i] = this.onsetTimes[i + 1];
      this.onsetTimes[7] = this.time;
    }
    this.prevSf = sf;

    let roll = false;
    let rollIoi = 1.0;
    if (this.time - this.onsetTimes[7] < 0.5 && this.onsetTimes[3] > 0) {
      let mn = 10, mx = 0, sum = 0;
      for (let i = 4; i < 8; i++) {
        const d = this.onsetTimes[i] - this.onsetTimes[i - 1];
        if (d < mn) mn = d;
        if (d > mx) mx = d;
        sum += d;
      }
      rollIoi = sum / 4;
      roll = mx < mn * 1.45 && rollIoi < 0.55 * this.period;
    }

    // Spectral centroid
    let cs = 0, cw = 0;
    for (let b = 0; b < NB; b++) {
      cs += b * bands[b] * bands[b];
      cw += bands[b] * bands[b];
    }
    const centroid = cw > 1e-4 ? cs / cw : 0;

    // Beat trigger
    const thr = 2.05 - this.settings.sensitivity * 0.85;
    let beat = false;
    if (bassE > avg * thr && bassE > 1.5e-5 && bassE > this.prevBassE && (this.time - this.lastBeatTime) > 0.26) {
      beat = true;
      const bdt = this.time - this.lastBeatTime;
      this.lastBeatTime = this.time;
      if (!this.settings.bpmLock && bdt > 0.25 && bdt < 2.0) {
        let norm = bdt;
        while (norm > 0.667) norm *= 0.5;
        while (norm < 0.333) norm *= 2.0;
        const k = Math.abs(norm - this.period) < this.period * 0.2 ? 0.22 : 0.07;
        this.period += (norm - this.period) * k;
        this.bpm = clamp(60 / this.period, 80, 185);
      }
    }
    this.prevBassE = bassE;

    return { bands, rms, bassLin, beat, roll, rollIoi, centroid };
  }

  _analyzeFromSample(sample) {
    const bands = new Float32Array(NB);
    const srcBands = Array.isArray(sample?.bands) ? sample.bands : [];
    for (let b = 0; b < NB; b++) {
      bands[b] = clamp(Number(srcBands[b]) || 0, 0, 1);
    }
    const rms = clamp(Number(sample?.rms) || 0, 0, 1);
    const bassLin = clamp(Number(sample?.bassLin) || ((bands[0] + bands[1] + bands[2]) / 3), 0, 1);
    const bassE = bassLin * bassLin;
    let avg = 0;
    for (let i = 0; i < 86; i++) avg += this.bassHist[i];
    avg /= 86;
    this.bassHist[this.bassHistPos] = bassE;
    this.bassHistPos = (this.bassHistPos + 1) % 86;

    const thr = 2.05 - this.settings.sensitivity * 0.85;
    let beat = Boolean(sample?.beat);
    if (!beat && bassE > avg * thr && bassE > 1.5e-4 && bassE > this.prevBassE && (this.time - this.lastBeatTime) > 0.26) {
      beat = true;
    }
    if (beat) {
      const bdt = this.time - this.lastBeatTime;
      this.lastBeatTime = this.time;
      if (!this.settings.bpmLock && bdt > 0.25 && bdt < 2.0) {
        let norm = bdt;
        while (norm > 0.667) norm *= 0.5;
        while (norm < 0.333) norm *= 2.0;
        const k = Math.abs(norm - this.period) < this.period * 0.2 ? 0.22 : 0.07;
        this.period += (norm - this.period) * k;
        this.bpm = clamp(60 / this.period, 80, 185);
      }
    }
    this.prevBassE = bassE;

    const centroid = Number.isFinite(sample?.centroid) ? Number(sample.centroid) : 0;
    const roll = Boolean(sample?.roll);
    const rollIoi = Number.isFinite(sample?.rollIoi) ? Number(sample.rollIoi) : 1.0;
    return { bands, rms, bassLin, beat, roll, rollIoi, centroid };
  }

  _analyzeDemo(dt) {
    // 64-beat realistic DJ cycle:
    //  0..24: Groove / Verse
    // 24..36: Breakdown (no kick, warm melody)
    // 36..44: Build-Up (snare roll accelerating + riser!)
    // 44..64: MASSIVE DROP!
    const bps = (this.settings.bpmLock ? this.bpm : this.demoBpm) / 60;
    if (!this.settings.bpmLock) {
      this.bpm = this.demoBpm;
      this.period = 60 / this.bpm;
    }
    const prevBeatIdx = Math.floor(this.tb);
    const nextTb = this.tb + dt * bps;
    const curBeatIdx = Math.floor(nextTb);
    const beatPhase = frac(nextTb);
    const cycBeat = ((curBeatIdx % 64) + 64) % 64;

    const isBreak = cycBeat >= 24 && cycBeat < 36;
    const isBuild = cycBeat >= 36 && cycBeat < 44;
    const isDrop  = cycBeat >= 44;
    const buildProg = isBuild ? (cycBeat - 36 + beatPhase) / 8 : 0;

    const kickActive = !isBreak && (!isBuild || cycBeat < 42);
    const beat = curBeatIdx > prevBeatIdx && kickActive;

    const kickEnv = kickActive ? Math.exp(-beatPhase * 7.5) * (isDrop ? 1.0 : 0.78) : 0.04;
    const hatEnv = (!isBreak ? Math.exp(-frac(nextTb * 2 + 0.5) * 14) * (isDrop ? 0.85 : 0.5) : 0.08);
    const leadEnv = 0.35 + 0.3 * Math.sin(this.time * 2.1) + (isDrop ? 0.35 : 0);

    const bands = new Float32Array(NB);
    for (let b = 0; b < NB; b++) {
      if (b < 4) {
        bands[b] = clamp(kickEnv * (1 - b * 0.12) + (isDrop ? 0.18 : 0.06), 0, 1);
      } else if (b < 10) {
        bands[b] = clamp(leadEnv * (0.65 + 0.35 * Math.sin(this.time * (1.5 + b * 0.4))) + buildProg * 0.35, 0, 1);
      } else {
        bands[b] = clamp(hatEnv + buildProg * 0.55 + 0.12 * Math.sin(this.time * 7 + b), 0, 1);
      }
    }

    const rms = isBreak ? 0.06 : isBuild ? 0.10 + buildProg * 0.10 : isDrop ? 0.24 : 0.14;
    const bassLin = kickActive ? kickEnv * (isDrop ? 0.34 : 0.24) : 0.015;
    const roll = isBuild;
    const rollIoi = isBuild ? (0.28 - buildProg * 0.18) : 1.0;
    const centroid = isBreak ? 5.5 : isBuild ? 6 + buildProg * 7.5 : isDrop ? 9.5 : 7.0;

    return { bands, rms, bassLin, beat, roll, rollIoi, centroid };
  }

  step(dt) {
    dt = clamp(dt, 0.001, 0.06);

    // 1. Fixed Calibration / Test Stage Scene overrides normal show cleanly
    if (this.testScene && this.testScene !== 'off') {
      this.time += dt;
      this.phaseLabel = 'TEST';
      return this.buildTestSceneFrame(this.testScene);
    }

    // 2. Standby / Stopped state: calm dark stage, zero DMX show output
    if (!this.running) {
      this.phaseLabel = 'STANDBY';
      this.beatPulse = 0;
      this.strobeVal = 0;
      this.blinder = 0;
      this.build = 0;
      this.L = 0;
      this.bass = 0;
      this.mid = 0;
      this.high = 0;
      this.bands.fill(0);
      return this.buildStandbyFrame();
    }

    if (this.freeze) return this.buildFrameState();

    this.time += dt;
    const hasExternal = this.audioMode === 'external' && this.externalAudio && (Date.now() - this.externalAudioAt < 1500);
    const live = this.audioMode !== 'demo' && (hasExternal || this.analyser !== null);
    const a = hasExternal
      ? this._analyzeFromSample(this.externalAudio)
      : (live ? this._analyzeLive(dt) : this._analyzeDemo(dt));

    const { bands, rms, bassLin, beat, roll, rollIoi, centroid } = a;
    this.rms = rms;

    // Energy tracking
    const em = (bands[0] + bands[1] + bands[2] + bands[3]) * 0.40 +
               (bands[5] + bands[6] + bands[7] + bands[8]) * 0.35 +
               (bands[11] + bands[12] + bands[13] + bands[14]) * 0.25;
    this.peak *= Math.exp(-dt / 32);
    if (em > this.peak) this.peak = em;
    if (this.peak < 0.08) this.peak = 0.08;

    const idleMode = this.settings.idleMode || 'chill';
    const sound = rms > 0.0018;
    let Lraw = sstep(0.28, 0.92, em / this.peak);
    if (sound && Lraw < 0.30) Lraw = 0.30;

    // Break & DROP detection
    this.env *= Math.exp(-dt * 2.2);
    if (bassLin > this.env) this.env = bassLin;
    this.envPeak *= Math.exp(-dt / 40);
    if (this.env > this.envPeak) this.envPeak = this.env;
    if (this.envPeak < 0.02) this.envPeak = 0.02;

    const low = this.env < 0.22 * this.envPeak;
    if (!sound) {
      this.silence += dt;
      if (this.silence > 3.0) this.lowTime = 0;
    } else {
      this.silence = 0;
    }

    const inSilenceIdle = live && this.silence > 1.6;
    if (sound || !live) {
      if (sound) {
        this.lastActiveL += (clamp(Lraw, 0.42, 0.85) - this.lastActiveL) * (1 - Math.exp(-dt * 2.0));
      }
      this.idleBlend += (0 - this.idleBlend) * (1 - Math.exp(-dt * 6.0));
      this.idleLookTimer = 0;
      this.idleSongTimer = 0;
    } else if (inSilenceIdle) {
      this.idleBlend += (1 - this.idleBlend) * (1 - Math.exp(-dt * 1.4));
      this.idleTime += dt;
    }

    if (!sound) {
      if (!live) {
        Lraw = 0.35;
      } else if (idleMode === 'blackout') {
        // Gentle 2.4s grace period so short gaps between songs don't flicker dark
        Lraw = this.silence <= 2.4 ? Math.max(0.32, this.lastActiveL * 0.72) : 0;
      } else if (idleMode === 'continue') {
        Lraw = clamp(this.lastActiveL * 0.82, 0.48, 0.74);
      } else if (idleMode === 'static') {
        Lraw = 0.68;
      } else {
        // 'chill': calm, slow ambient breathing (Slow Demo)
        Lraw = 0.50 + 0.16 * Math.sin(this.idleTime * 0.35);
      }
    }

    // In calm/continue/static silence modes, supply soft ambient band energy so Washes/KLS stay glowing
    if (inSilenceIdle && idleMode !== 'blackout') {
      const wave = idleMode === 'static'
        ? 0.55
        : (idleMode === 'chill'
            ? 0.42 + 0.18 * Math.sin(this.idleTime * 0.6)
            : 0.45 + 0.18 * Math.sin(this.tb * PI * 0.5));
      for (let b = 0; b < NB; b++) {
        bands[b] = Math.max(bands[b], clamp(wave * (0.85 + 0.15 * Math.sin(this.idleTime * 0.4 + b * 0.5)), 0.25, 0.75));
      }
      if (idleMode === 'chill') {
        this.idleLookTimer += dt;
        if (this.idleLookTimer > 18.0) {
          this.idleLookTimer = 0;
          this.slot++;
          this._setLook();
        }
        this.idleSongTimer += dt;
        if (this.idleSongTimer > 34.0) {
          this.idleSongTimer = 0;
          this.newSong('ambient');
        }
      }
    }

    const strong = this.env > 0.50 * this.envPeak;
    if (low) {
      if (sound || this.lowTime > 0) this.lowTime += dt;
      this.retHits = 0;
      this.retT = 0;
      if (this.lowTime > 2.8 || (this.lowTime > 1.1 && this.buildRecent > 0)) {
        this.inBreak = true;
      }
    } else if (this.inBreak) {
      this.retT += dt;
      const heard = this.buildRecent > 0;
      const kedge = bassLin > 0.50 * this.envPeak && this.prevBl <= 0.50 * this.envPeak;
      if ((beat || kedge) && (this.time - this.lastHit) > 0.2 && (heard ? strong : (this.env > 0.62 * this.envPeak && Lraw > 0.50))) {
        this.retHits++;
        this.lastHit = this.time;
      }
      if (this.retHits >= (heard ? 1 : 2)) {
        if (this.dropT > 12 * 60 / this.bpm) this._fireDrop();
        this.inBreak = false;
        this.lowTime = 0;
      } else if (this.retT > 4.0) {
        this.inBreak = false;
        this.lowTime = 0;
      }
    } else {
      this.lowTime = 0;
    }
    if (this.silence > 3.0) this.inBreak = false;
    this.prevBl = bassLin;

    // Build-up (snare roll + brightness riser)
    if (roll) {
      if (this.rollT <= 0) this.rollRef = rollIoi;
      this.rollT += dt;
    } else {
      this.rollT = 0;
    }
    const accel = this.rollT > 0 && rollIoi < 0.74 * this.rollRef;
    const hr = (bands[11] + bands[12] + bands[13] + bands[14]) * 0.25;
    this.cenAcc += dt;
    if (this.cenAcc >= 0.25) {
      this.cenAcc = 0;
      for (let i = 0; i < 15; i++) {
        this.cenHist[i] = this.cenHist[i + 1];
        this.hiHist[i] = this.hiHist[i + 1];
      }
      this.cenHist[15] = centroid;
      this.hiHist[15] = hr;
    }
    let upc = 0, uph = 0;
    for (let i = 1; i < 16; i++) {
      if (this.cenHist[i] > this.cenHist[i - 1] + 0.01) upc++;
      if (this.hiHist[i] > this.hiHist[i - 1] + 0.002) uph++;
    }
    const riser = (upc >= 10 && this.cenHist[15] - this.cenHist[0] > 1.1) ||
                  (uph >= 10 && this.hiHist[15] - this.hiHist[0] > 0.14);
    const rolling = accel || (this.rollT > 1.2 && this.lowTime > 1.0);
    if (rolling || (riser && (this.lowTime > 1.2 || this.rollT > 0.4))) {
      this.buildConf += dt * (accel ? 2.0 : 1.1);
    } else {
      this.buildConf -= dt * 0.75;
    }
    this.buildConf = clamp(this.buildConf, 0, 4);
    if (this.buildConf > 0.9) this.buildRecent = 4.0;
    else if (this.buildRecent > 0) this.buildRecent -= dt;
    this.build = this.buildConf > 0.9 ? clamp(0.35 + (this.buildConf - 0.9) / 3.1, 0, 1) : 0;

    // Song change detection (works for track skips, pauses, DJ crossfades & BPM changes)
    this.songT += dt;
    if (live) {
      // 1. Track pause / skip gap: > 0.85s silence after playing >= 6s -> switch colors when next song enters
      if (this.silence > 0.85 && this.songT > 6.0) {
        this.hadGap = true;
      }
      if (this.hadGap && sound && this.songT > 6.0) {
        this.newSong('gap');
      }

      // 2. BPM shift detection (e.g. mixing into a faster/slower track)
      if (sound && this.songT > 10.0) {
        if (this.bpmRef <= 0) this.bpmRef = this.bpm;
        if (Math.abs(this.bpm - this.bpmRef) > this.bpmRef * 0.045) {
          this.bpmOffT += dt;
        } else {
          this.bpmOffT = Math.max(0, this.bpmOffT - dt * 1.5);
        }
        if (this.bpmOffT > 4.0) {
          this.newSong('bpm');
        }
      }

      // 3. Spectral timbre shift (continuous beatmatched DJ crossfade with zero silence!)
      if (sound && this.L > 0.25) {
        let sum = 0;
        for (let i = 0; i < NB; i++) sum += this.bslow[i];
        if (sum > 0.04) {
          const kSlow = 1 - Math.exp(-dt / 8.0);
          const kFast = 1 - Math.exp(-dt / 3.0);
          for (let i = 0; i < NB; i++) {
            const norm = this.bslow[i] / sum;
            this.fp[i] += (norm - this.fp[i]) * kSlow;
            this.fpFast[i] += (norm - this.fpFast[i]) * kFast;
          }
          this.fpHiT += dt;
          if (!this.fpHaveRef && this.fpHiT > 8.0) {
            this.fpRef.set(this.fp);
            this.fpHaveRef = true;
            this.fpFarT = 0;
          } else if (this.fpHaveRef) {
            let d = 0;
            for (let i = 0; i < NB; i++) d += Math.abs(this.fpFast[i] - this.fpRef[i]);
            if (d > 0.24) this.fpFarT += dt;
            else if (this.fpFarT > 0) this.fpFarT = Math.max(0, this.fpFarT - dt * 1.5);
          }
        }
      }
      if (this.fpHaveRef && this.songT > 16.0 && (this.fpFarT > 7.5 || (this.fpFarT > 4.5 && this.lowTime > 1.2))) {
        this.newSong('timbre');
      }
    } else {
      // Demo mode: rotate song colors every full 64-beat cycle (~30s at 128 BPM)
      const demoCycle = Math.floor(this.tb / 64);
      if (demoCycle > this.lastDemoCycle) {
        this.lastDemoCycle = demoCycle;
        this.newSong('demo');
      }
    }

    // Smooth bands & layers
    const hraw = (bands[11] + bands[12] + bands[13] + bands[14]) * 0.25;
    if (hraw - this.prevH > 0.09) this.hatPulse = 1.0;
    this.prevH = hraw;
    this.hatPulse *= Math.exp(-dt * 20);

    for (let i = 0; i < NB; i++) {
      const k = bands[i] > this.bands[i] ? 30 : 6;
      this.bands[i] += (bands[i] - this.bands[i]) * (1 - Math.exp(-dt * k));
      this.bslow[i] += (this.bands[i] - this.bslow[i]) * (1 - Math.exp(-dt / 3));
    }
    this.bass = (this.bands[0] + this.bands[1] + this.bands[2] + this.bands[3]) * 0.25;
    this.mid  = (this.bands[5] + this.bands[6] + this.bands[7] + this.bands[8] + this.bands[9]) * 0.2;
    this.high = (this.bands[11] + this.bands[12] + this.bands[13] + this.bands[14]) * 0.25;
    this.L += (Lraw - this.L) * (1 - Math.exp(-dt * (Lraw > this.L ? 5.0 : 0.9)));

    // 4 instrument layers
    const braw = (bands[2] + bands[3]) * 0.5;
    this.layV[1] += (braw - this.layV[1]) * (1 - Math.exp(-dt * (braw < this.layV[1] ? 12 : 1.2)));
    const layIn = [
      this.env,
      this.layV[1],
      (this.bslow[6] + this.bslow[7] + this.bslow[8] + this.bslow[9]) * 0.25,
      (this.bslow[11] + this.bslow[12] + this.bslow[13] + this.bslow[14]) * 0.25,
    ];
    for (let k = 0; k < 4; k++) {
      if (k !== 1) this.layV[k] += (layIn[k] - this.layV[k]) * (1 - Math.exp(-dt / 0.8));
      this.layPk[k] *= Math.exp(-dt / 90);
      if (this.layV[k] > this.layPk[k]) this.layPk[k] = this.layV[k];
      const rel = this.layPk[k] > 0.004 ? this.layV[k] / this.layPk[k] : 0;
      let on = Boolean((this.layMask >> k) & 1);
      if (!on && rel > 0.58) on = true;
      else if (on && rel < 0.32) on = false;
      if (!sound) on = false;
      this.layMask = (this.layMask & ~(1 << k)) | ((on ? 1 : 0) << k);
      this.layLv[k] += ((on ? 1 : 0) - this.layLv[k]) * (1 - Math.exp(-dt * 1.5));
    }
    if ((this.layMask & 14) !== (this.lookMask & 14)) this.layHold += dt;
    else this.layHold = 0;

    // Mirror ball in breaks
    const dropb = this.dropT * this.bpm / 60;
    const bt = ((this.inBreak || this.L < 0.36) && sound && this.build < 0.02 && dropb > 16) ? 1 : 0;
    this.ball += (bt - this.ball) * (1 - Math.exp(-dt * (bt > this.ball ? 0.7 : 3.0)));

    // Beat clock with soft phase lock & Silence/Idle motion control
    const quietBlackout = live && idleMode === 'blackout' && this.silence > 2.4;
    const motionRate = (this.blackout || quietBlackout)
      ? 0
      : inSilenceIdle
        ? (idleMode === 'static' ? 0 : idleMode === 'chill' ? 0.38 : 0.72)
        : 1.0;
    this.tb += dt * (this.bpm / 60) * (inSilenceIdle ? Math.max(0.35, motionRate) : 1.0);
    if (motionRate > 0) {
      this.tmv += dt * (this.bpm / 60) * motionRate;
      if (!inSilenceIdle) {
        const errMv = this.tb - this.tmv;
        if (Math.abs(errMv) > 1.5) this.tmv = this.tb;
        else this.tmv += errMv * (1 - Math.exp(-dt * 1.5));
      }
    }
    this.Lmv += (this.L - this.Lmv) * (1 - Math.exp(-dt / 4));

    this.beatPulse *= Math.exp(-dt * 7.0);
    this.sinceBeat += dt;
    this.sinceLook += dt;
    this.dropT += dt;

    if (beat) {
      const err = Math.round(this.tb) - this.tb;
      this.tb += err * 0.35;
      this.beatPulse = 1.0;
      this.sinceBeat = 0;
      this.beatNo++;
      this.lookBeats++;

      if (this.onBeat) {
        this.onBeat({
          beatNo: this.beatNo,
          isDownbeat: (this.beatNo % 4) === 0,
          bpm: this.bpm,
        });
      }

      if (this.beatNo % 4 === 0 && this.layHold > 1.2 && this.lookBeats >= 8 && dropb > 8) {
        this.slot = 0;
        this._setLook();
        this.sinceLook = 0;
        this.lookBeats = 0;
        this.lookL = this.L;
      }

      if (this.beatNo % 8 === 0) {
        const moved = Math.abs(this.L - this.lookL) > 0.18;
        if ((this.lookBeats >= 16 && moved) || this.lookBeats >= 48) {
          this.slot++;
          this._setLook();
          this.sinceLook = 0;
          this.lookBeats = 0;
          this.lookL = this.L;
        }
        if (this.L > 0.6 && this.beatNo % 16 === 0) {
          const m = Math.floor(this.beatNo / 16) % 4;
          if (m === 0) this.blinder = 0.72;
          else if (m === 1) this.co2 = 1.0;
          else if (m === 2) this.spark = 1.0;
          else this.fire = 1.0;
        }
      }
    }

    if (this.sinceBeat > 4.0 && this.sinceLook > 12.0) {
      this.slot++;
      this._setLook();
      this.sinceLook = 0;
    }

    // Decays
    this.blinder *= Math.exp(-dt * 2.4);
    if (this.holdBlinder) this.blinder = 1.0;
    this.co2 = clamp(this.co2 - dt / 1.4, 0, 1);
    this.fire = clamp(this.fire - dt / 1.1, 0, 1);
    this.spark = clamp(this.spark - dt / 3.2, 0, 1);
    if (this.strobeBurst > 0) this.strobeBurst = Math.max(0, this.strobeBurst - dt);

    // Strobe computation
    let sv = 0;
    if (this.holdStrobe || this.strobeBurst > 0) {
      sv = frac(this.time * 15) < 0.45 ? 1.0 : 0.0;
    } else if (this.build > 0.02) {
      const rate = Math.pow(2, Math.floor(this.build * 2.99));
      sv = (this.build > 0.35 && frac(this.tb * rate) < 0.22) ? 0.35 + 0.65 * this.build : 0;
    } else if (this.L > 0.7 && ih(this.look, 933) < this.settings.strobeAmt) {
      const smode = Math.floor(ih(this.look, 540) * 3.999);
      if (smode === 0) sv = (this.beatPulse > 0.6 && this.beatNo % 4 === 0) ? 1 : 0;
      else if (smode === 1) sv = (frac(this.tb * 2) < 0.16 && (this.tb % 8) >= 6) ? 1 : 0;
      else if (smode === 2) sv = ((this.tb % 16) >= 14 && frac(this.tb * 4) < 0.4) ? 1 : 0;
      else sv = ((this.tb % 8) >= 7 && frac(this.tb * 2) < 0.22) ? 1 : 0;
    }
    sv *= clamp(this.settings.strobeAmt * 1.8, 0, 1.5);
    if ((!this.settings.strobeEn || inSilenceIdle) && !this.holdStrobe) sv = 0;
    this.strobeVal = clamp(sv, 0, 1);

    // Blackout / silence fade (respects user idleMode so pauses never accidentally go dark)
    const btBlk = (this.blackout || quietBlackout) ? 1 : 0;
    this.black += (btBlk - this.black) * (1 - Math.exp(-dt * (this.blackout ? 14 : 2.5)));

    // Musical Phase classification (drives Wolfmix MK2 Auto-Presets!)
    let nextPhase = 'GROOVE';
    if (this.blackout || this.black > 0.85) nextPhase = 'BLACKOUT';
    else if (this.holdStrobe || this.strobeBurst > 0.2) nextPhase = 'STROBE';
    else if (this.holdBlinder || this.blinder > 0.65) nextPhase = 'BLINDER';
    else if (inSilenceIdle && idleMode !== 'blackout') nextPhase = 'AMBIENT';
    else if (dropb < 16 && this.dropT < 12) nextPhase = 'DROP';
    else if (this.build > 0.25) nextPhase = 'BUILDUP';
    else if (this.inBreak || this.L < 0.36) nextPhase = 'CHILL';
    else if (this.L > 0.68) nextPhase = 'ENERGY';

    if (nextPhase !== this.phaseLabel) {
      const prev = this.phaseLabel;
      this.phaseLabel = nextPhase;
      if (this.onSectionChange) this.onSectionChange(nextPhase, prev);
    }

    return this.buildFrameState(dt);
  }

  getPalette() {
    if (this.settings.palette === -2) {
      const arr = Array.isArray(this.settings.customColors) ? this.settings.customColors : ['#ff0066', '#00c8ff', '#ffaa00'];
      const cnt = clamp(Number(this.settings.customColorCount) || 2, 1, 3);
      const c1 = hexToRgb01(arr[0] || '#ff0066');
      const c2 = cnt >= 2 ? hexToRgb01(arr[1] || '#00c8ff') : c1;
      const c3 = cnt >= 3 ? hexToRgb01(arr[2] || '#ffaa00') : c2;
      const cAcc = cnt >= 3 ? c3 : [1.0, 0.96, 0.90];
      return [c1, c2, c3, cAcc];
    }
    if (this.settings.palette >= 0 && this.settings.palette < PALETTES.length) {
      return PALETTES[this.settings.palette].cols;
    }
    return genPalette(this.song, this.songHue);
  }

  buildFrameState(dt = 0.016) {
    const pal = this.getPalette();
    let cA = pal[0];
    let cB = pal[1];
    const cT = pal[2];
    const cAcc = pal[3];

    const idleMode = this.settings.idleMode || 'chill';
    const idleColor = this.settings.idleColor || 'auto';
    const ambientIdle = this.idleBlend > 0.25 && idleMode !== 'blackout';
    const staticIdle = ambientIdle && idleMode === 'static';

    const RAINBOW_COLS = [
      [1.0, 0.0, 0.0],
      [1.0, 0.48, 0.0],
      [0.0, 0.32, 1.0],
      [0.62, 0.0, 1.0],
      [0.0, 0.85, 0.55],
    ];
    if (staticIdle) {
      const STATIC_MOODS = [
        [[1.0, 0.48, 0.04], [1.0, 0.78, 0.22]], // Warm Amber & Gold
        [[0.0, 0.24, 1.0],  [0.0, 0.82, 1.0]],  // Deep Blue & Cyan
        [[0.48, 0.0, 1.0],  [1.0, 0.0, 0.65]],  // Violet & Magenta
        [[0.0, 0.75, 0.55], [0.0, 0.35, 1.0]],  // Emerald & Ocean
        [[1.0, 0.0, 0.0],   [1.0, 0.45, 0.0]],  // Deep Red & Amber
        [[0.15, 0.55, 1.0], [0.55, 0.15, 1.0]], // Ice Blue & Purple
      ];
      if (idleColor === 'auto') {
        const segDur = 10.0;
        const pos = this.idleTime / segDur;
        const idx0 = Math.floor(pos) % STATIC_MOODS.length;
        const idx1 = (idx0 + 1) % STATIC_MOODS.length;
        const blend = sstep(0.65, 1.0, frac(pos));
        cA = [0, 1, 2].map(j => STATIC_MOODS[idx0][0][j] * (1 - blend) + STATIC_MOODS[idx1][0][j] * blend);
        cB = [0, 1, 2].map(j => STATIC_MOODS[idx0][1][j] * (1 - blend) + STATIC_MOODS[idx1][1][j] * blend);
      } else if (idleColor === 'warm') {
        cA = STATIC_MOODS[0][0]; cB = STATIC_MOODS[0][1];
      } else if (idleColor === 'blue') {
        cA = STATIC_MOODS[1][0]; cB = STATIC_MOODS[1][1];
      } else if (idleColor === 'purple') {
        cA = STATIC_MOODS[2][0]; cB = STATIC_MOODS[2][1];
      } else if (idleColor === 'red') {
        cA = STATIC_MOODS[4][0]; cB = STATIC_MOODS[4][1];
      } else if (idleColor === 'rainbow') {
        cA = RAINBOW_COLS[0]; cB = RAINBOW_COLS[2];
      }
      // 'palette' keeps current pal[0], pal[1]
    }

    const kw = 1 - Math.exp(-dt * (staticIdle ? 2.2 : 4));
    for (let j = 0; j < 3; j++) {
      this.cAS[j] += (cA[j] - this.cAS[j]) * kw;
      this.cBS[j] += (cB[j] - this.cBS[j]) * kw;
    }

    const master = this.settings.intensity * (1 - this.black);
    const dropb = this.dropT * this.bpm / 60;
    const dens = ambientIdle
      ? 1.0
      : clamp(
          Math.max(0.34 + 0.62 * Math.pow(this.L, 1.15), this.dropLvl * (1 - sstep(8, 24, dropb))),
          0.30, 1.0
        );

    const n = this.fixtures.length;
    const states = new Array(n);
    const ka = 1 - Math.exp(-dt * 12);
    const kc = 1 - Math.exp(-dt * 9);

    // Precompute true left-to-right order & guaranteed mirror-pair rank per fixture type
    // so symmetric fixtures (e.g. 4 Moving Heads or 4 KLS Washes) ALWAYS stay 100% symmetric
    // even if dragged slightly off-center in the rig editor.
    const byType = new Map();
    for (let i = 0; i < n; i++) {
      const grpKey = (this.fixtures[i].t === 0 || this.fixtures[i].t === 9) ? 'mh' : String(this.fixtures[i].t);
      if (!byType.has(grpKey)) byType.set(grpKey, []);
      byType.get(grpKey).push(i);
    }
    const orderInGroup = new Int32Array(n);
    const groupSize = new Int32Array(n);
    const pairRank = new Int32Array(n);
    const isRightHalf = new Uint8Array(n);
    for (const [, indices] of byType.entries()) {
      indices.sort((a, b) => this.fixtures[a].x - this.fixtures[b].x || a - b);
      const cnt = indices.length;
      for (let k = 0; k < cnt; k++) {
        const idx = indices[k];
        orderInGroup[idx] = k;
        groupSize[idx] = cnt;
        pairRank[idx] = Math.min(k, cnt - 1 - k); // 0 = outer pair, 1 = inner pair, etc.
        isRightHalf[idx] = (cnt > 1 && k >= cnt / 2) ? 1 : 0;
      }
    }

    // Generative 3D Pan + Tilt Movement Choreography (8 distinct patterns)
    const cfgMove = this.settings.movePattern;
    let movePat = (typeof cfgMove === 'number' && cfgMove >= 0 && cfgMove < MOVE_PATTERNS.length)
      ? cfgMove
      : Math.floor(ih(this.look, 10) * MOVE_PATTERNS.length);
    if (ambientIdle && idleMode === 'chill' && movePat === 6) {
      movePat = 0; // Keep chill slow-demo smooth instead of snappy beat-step cues
    }
    const moveSpeed = clamp(Number(this.settings.moveSpeed ?? 0.6), 0.1, 2.0);
    const moveSize = clamp(Number(this.settings.moveSize ?? 0.6), 0.0, 1.0);
    // Hardware-friendly base frequencies (1 full cycle every 5..16 beats at 100% Tempo)
    const mFreq = [0.0625, 0.125, 0.125, 0.1875][Math.floor(ih(this.look, 11) * 4)]
      * (this.Lmv < 0.38 ? 0.6 : 1.0)
      * moveSpeed;
    const mAmp = clamp((0.42 + 0.52 * this.Lmv) * (0.7 + 0.3 * ih(this.look, 12)), 0.3, 0.96)
      * moveSize
      * (ambientIdle && idleMode === 'chill' ? 0.72 : 1.0);
    const chaseMode = Math.floor(ih(this.look, 15) * 4);
    const headChannels = [];

    // Summary group levels for MIDI CC & DMX Patcher
    let sumHeads = 0, cntHeads = 0;
    let sumWash  = 0, cntWash  = 0;
    let sumBars  = 0, cntBars  = 0;
    let avgPan = 0.5, avgTilt = 0.5;

    // -------------------------------------------------------------------------
    // Generic Spatial Color-Change & Chase FX Engine (Wash, PAR, Multi-Spot Bars,
    // LED Bars & optionally Moving Heads)
    // -------------------------------------------------------------------------
    const colorFxMix = (this.settings.colorFxMix === 'separate' || this.settings.colorFxMix === 'mixed_bars' || this.settings.colorFxMix === 'all')
      ? this.settings.colorFxMix
      : 'mixed';
    const rawMaxColors = Number(this.settings.colorFxMaxColors ?? 3);
    const colorFxMaxColors = (rawMaxColors === 0) ? 0 : clamp(Math.round(rawMaxColors) || 3, 2, 4);
    const allowAutoRainbow = colorFxMaxColors === 0;
    const cfgColorFx = this.settings.colorFx;
    const isAutoColorFx = !(typeof cfgColorFx === 'number' && cfgColorFx >= 0 && cfgColorFx < COLOR_FX_PATTERNS.length);
    const activeColorFx = isAutoColorFx
      ? selectAutoColorFx(this.look, this.phaseLabel, this.inBreak, this.L, this.build, dropb, ambientIdle, idleMode, 0, allowAutoRainbow)
      : cfgColorFx;
    const colorFxSpeed = clamp(Number(this.settings.colorFxSpeed ?? 1.0), 0.25, 2.0)
      * (ambientIdle && idleMode === 'chill' ? 0.45 : (this.build > 0.22 ? (1.0 + this.build * 0.9) : 1.0));
    const colorFxPhase = this.tb * colorFxSpeed;

    // Build active FX color pool respecting 1/2/3 custom colors and configurable colorFxMaxColors limit
    const isSingleCustomColor = this.settings.palette === -2 && Number(this.settings.customColorCount) === 1;
    let fxColors;
    if (this.settings.palette === -2) {
      const cc = clamp(Number(this.settings.customColorCount) || 2, 1, 3);
      if (cc === 1) fxColors = [this.cAS, WARM];
      else if (cc === 2) fxColors = [this.cAS, this.cBS];
      else fxColors = [this.cAS, this.cBS, cT];
    } else {
      fxColors = [this.cAS, this.cBS, cT, cAcc];
    }
    if (colorFxMaxColors > 0 && fxColors.length > colorFxMaxColors) {
      fxColors = fxColors.slice(0, colorFxMaxColors);
    }

    // Detect multi-segment wash bar accompanied by visual-only sibling spots (e.g. 1 DMX bar + 3 visual spots)
    const multiSegSiblingBindings = new Map();
    const visualOnlyWash = [];
    for (let i = 0; i < n; i++) {
      const f = this.fixtures[i];
      if (f && f.t === 1 && f.dmxEnabled === false) visualOnlyWash.push(i);
    }
    visualOnlyWash.sort((a, b) => this.fixtures[a].x - this.fixtures[b].x || a - b);
    const multiSegWashIndices = [];
    for (let i = 0; i < n; i++) {
      const f = this.fixtures[i];
      if (f && f.t === 1 && f.dmxEnabled !== false && getFixtureSegCount(f) > 1) multiSegWashIndices.push(i);
    }
    if (multiSegWashIndices.length === 1) {
      const mIdx = multiSegWashIndices[0];
      const sc = getFixtureSegCount(this.fixtures[mIdx]);
      if (visualOnlyWash.length === sc - 1) {
        const group = [mIdx, ...visualOnlyWash].sort((a, b) => this.fixtures[a].x - this.fixtures[b].x || a - b);
        multiSegSiblingBindings.set(mIdx, group);
      }
    }

    // Assemble spatial left-to-right color FX chain(s)
    // Each entry: { fxIdx, segIdx (-1 for whole fixture, 0..N-1 for virtual segment), x, chainKey }
    const chains = new Map();
    const fixtureChainEntries = new Map(); // fxIdx -> array of entries
    const includeBarInFx = colorFxMix === 'mixed_bars' || colorFxMix === 'all';
    const includeHeadsInFx = colorFxMix === 'all';
    for (let i = 0; i < n; i++) {
      const f = this.fixtures[i];
      if (!f) continue;
      if (f.profileId === 'dimmer_1ch') continue; // pure monochrome dimmer
      const isWashOrPar = f.t === 1 || f.t === 8;
      const isBar = f.t === 4;
      const isHead = f.t === 0 || f.t === 9;
      if (!isWashOrPar && !(includeBarInFx && isBar) && !(includeHeadsInFx && isHead)) continue;

      const chainKey = colorFxMix === 'separate'
        ? (f.t === 8 ? 'par' : f.t === 4 ? 'bar' : (isHead ? 'head' : 'wash'))
        : 'all';
      if (!chains.has(chainKey)) chains.set(chainKey, []);
      const list = chains.get(chainKey);

      const segCount = getFixtureSegCount(f);
      const hasBoundSiblings = multiSegSiblingBindings.has(i);
      if (segCount > 1 && !hasBoundSiblings && !isHead) {
        // Standalone multi-segment bar: expand into virtual spatial spots across its width
        const halfSpread = 0.045;
        const arr = [];
        for (let s = 0; s < segCount; s++) {
          const offset = segCount > 1 ? ((s / (segCount - 1)) * 2 - 1) * halfSpread : 0;
          const entry = { fxIdx: i, segIdx: s, x: f.x + offset, chainKey, slotIdx: 0, chainLen: 1 };
          list.push(entry);
          arr.push(entry);
        }
        fixtureChainEntries.set(i, arr);
      } else {
        const entry = { fxIdx: i, segIdx: -1, x: f.x, chainKey, slotIdx: 0, chainLen: 1 };
        list.push(entry);
        fixtureChainEntries.set(i, [entry]);
      }
    }

    // Sort each chain strictly left-to-right and evaluate the active color FX per slot
    const slotEvalResult = new Map(); // entry -> { col, intenMul }
    const chainFxPattern = new Map();
    for (const [chainKey, list] of chains.entries()) {
      list.sort((a, b) => a.x - b.x || a.fxIdx - b.fxIdx || a.segIdx - b.segIdx);
      const len = list.length;
      const seedOffset = chainKey === 'par' ? 23 : chainKey === 'bar' ? 47 : 0;
      const fxPat = isAutoColorFx
        ? selectAutoColorFx(this.look, this.phaseLabel, this.inBreak, this.L, this.build, dropb, ambientIdle, idleMode, seedOffset, allowAutoRainbow)
        : activeColorFx;
      chainFxPattern.set(chainKey, fxPat);
      for (let k = 0; k < len; k++) {
        const entry = list[k];
        entry.slotIdx = k;
        entry.chainLen = len;
        slotEvalResult.set(entry, evalColorFxSlot(fxPat, k, len, {
          phase: colorFxPhase,
          beatPulse: this.beatPulse,
          bass: this.bass,
          L: this.L,
          look: this.look + seedOffset,
          colors: fxColors,
          maxColors: colorFxMaxColors,
          isSingleCustomColor,
          isAuto: isAutoColorFx,
        }));
      }
    }

    const kcFast = 1 - Math.exp(-dt * 20);
    const kcSmooth = 1 - Math.exp(-dt * 11);
    const isSnappyColorFx = activeColorFx === 0 || activeColorFx === 3 || activeColorFx === 4 || activeColorFx === 7 || activeColorFx === 8;
    const kcFx = isSnappyColorFx ? kcFast : kcSmooth;
    const kiSeg = 1 - Math.exp(-dt * 24);

    for (let i = 0; i < n; i++) {
      const f = this.fixtures[i];
      const ord = orderInGroup[i];
      const cnt = Math.max(1, groupSize[i]);
      const pRank = pairRank[i];
      const maxRank = Math.max(1, Math.floor((cnt - 1) / 2));
      const symNorm = pRank / maxRank; // 0 = outer pair, 1 = inner pair
      const mirrorSign = isRightHalf[i] ? -1 : 1;

      let ang = f.a * D2R;
      let pan = 0.5;
      let tilt = 0.5;
      let inten = master;
      let col = (pRank % 2 === 0) ? this.cAS : this.cBS;
      let segStates = null;
      const fxEntries = fixtureChainEntries.get(i) || null;
      const inColorFxChain = Boolean(fxEntries && fxEntries.length > 0 && !staticIdle && activeColorFx !== 10);

      if (f.t === 0 || f.t === 9) {
        // Real 3D Pan (-1..+1) & Tilt (-1..+1) choreography per Moving Head
        const tCycle = this.tmv * mFreq * PI * 2;
        const pairPhase = symNorm * 0.85; // symmetric phase lag between outer & inner pair
        const wavePhase = (ord / Math.max(1, cnt - 1)) * PI * 1.1; // left-to-right wave offset
        let panOff = 0;  // -1 .. +1 (mirrored via mirrorSign for symmetric looks)
        let tiltOff = 0; // -1 .. +1

        if (staticIdle) {
          // Calm symmetric static ambient fan across the room (no hectic motor movement!)
          const normX = cnt > 1 ? (ord / (cnt - 1)) * 2 - 1 : 0;
          panOff = normX * 0.42;
          tiltOff = -0.18;
        } else if (movePat === 0) {
          // 0: Circle (3D counter-rotating symmetric circles)
          const p = tCycle + pairPhase;
          panOff = Math.sin(p) * mAmp * mirrorSign;
          tiltOff = Math.cos(p) * mAmp * 0.85;
        } else if (movePat === 1) {
          // 1: Figure-8 (Lissajous infinity loop)
          const p = tCycle + pairPhase;
          panOff = Math.sin(p) * mAmp * mirrorSign;
          tiltOff = Math.sin(p * 2.0) * mAmp * 0.80;
        } else if (movePat === 2) {
          // 2: Tilt-Wave (heads ripple up/down across stage in a Mexican wave)
          panOff = (symNorm * 0.35 - 0.18 + Math.sin(tCycle * 0.5) * 0.25) * moveSize * mirrorSign;
          tiltOff = Math.sin(tCycle * 1.4 - wavePhase) * mAmp;
        } else if (movePat === 3) {
          // 3: Cross-Fan (outer heads cross inward while inner heads fan outward)
          const p = Math.sin(tCycle);
          const dir = (pRank % 2 === 0) ? 1 : -1;
          panOff = p * mAmp * 0.92 * dir * mirrorSign;
          tiltOff = Math.cos(tCycle) * mAmp * 0.65 * dir;
        } else if (movePat === 4) {
          // 4: Diamond / Raute (sharp 4-corner geometric path)
          const p = frac((tCycle + pairPhase) / (2 * PI));
          const triA = 2 * Math.abs(2 * p - 1) - 1;
          const triB = 2 * Math.abs(2 * frac(p + 0.25) - 1) - 1;
          panOff = triA * mAmp * mirrorSign;
          tiltOff = triB * mAmp * 0.85;
        } else if (movePat === 5) {
          // 5: Fan Breathe (opens wide on beat, collapses to center beam cone)
          const breath = Math.sin(tCycle);
          const spreadPos = 0.25 + (1 - symNorm) * 0.75;
          panOff = breath * spreadPos * mAmp * mirrorSign;
          tiltOff = (0.35 - breath * 0.65) * mAmp;
        } else if (movePat === 6) {
          // 6: Beat-Step Position Cues (snaps cleanly to 4 festival positions scaled by moveSpeed)
          const cue = Math.floor(this.tmv * 0.25 * Math.max(0.25, moveSpeed)) % 4;
          const cues = [
            [0.65, -0.55],  // Wide high fan
            [-0.55, 0.35],  // Crossed into crowd
            [0.18, 0.75],   // Straight down/floor
            [0.82, 0.15],   // Wide sweep
          ];
          const c = cues[(cue + (pRank % 2)) % 4];
          panOff = c[0] * mAmp * mirrorSign;
          tiltOff = c[1] * mAmp;
        } else {
          // 7: Wide Hall Sweep (broad symmetric pan with slow vertical arc)
          const p = tCycle + pairPhase * 0.6;
          panOff = Math.sin(p) * mAmp * 0.95 * mirrorSign;
          tiltOff = Math.sin(tCycle * 0.5) * mAmp * 0.7;
        }

        const targetPan = clamp(0.5 + panOff * 0.45, 0.04, 0.96);
        const targetTilt = clamp(0.5 + tiltOff * 0.44, 0.06, 0.94);
        const visSign = Math.sin(f.a * D2R) > 0 ? -1 : 1;
        const targetAng = f.a * D2R + panOff * 0.76 * visSign;

        if (this.angS[i] === 0) this.angS[i] = targetAng;
        const motorK = staticIdle
          ? (1 - Math.exp(-dt * 2.5))
          : (movePat === 6 ? (1 - Math.exp(-dt * 18)) : ka);
        this.angS[i] += (targetAng - this.angS[i]) * motorK;
        this.panS[i] += (targetPan - this.panS[i]) * motorK;
        this.tiltS[i] += (targetTilt - this.tiltS[i]) * motorK;
        ang = this.angS[i];
        pan = this.panS[i];
        tilt = this.tiltS[i];

        // Symmetric rhythmic dimmer pulse (keeps healthy floor & calm glow during pauses!)
        let dim = 0.48 + 0.52 * this.L;
        if (staticIdle) {
          dim = 0.74;
        } else if (ambientIdle) {
          dim = 0.56 + 0.28 * this.L;
        } else {
          if (chaseMode === 1) dim *= 0.48 + 0.52 * this.beatPulse;
          else if (chaseMode === 2) dim *= ((Math.floor(this.tb * 2) + pRank) % 2 === 0) ? 1.0 : 0.48;
          else if (chaseMode === 3) dim *= 0.58 + 0.42 * Math.sin(this.tb * PI + symNorm * PI);
          if (this.build > 0.1) dim = 0.35 + 0.65 * this.build;
          if (dropb < 8) dim = Math.max(dim, 0.92);
        }
        inten = dim * master;

        // Color assignment: follows unified color FX chain when mode='all', else symmetric pairs
        if (staticIdle && idleColor === 'rainbow') {
          col = RAINBOW_COLS[ord % RAINBOW_COLS.length];
        } else if (!staticIdle && includeHeadsInFx && fxEntries && fxEntries.length === 1 && activeColorFx !== 10) {
          const ev = slotEvalResult.get(fxEntries[0]);
          col = ev ? ev.col : ((pRank % 2 === 0) ? this.cAS : this.cBS);
          if (ev) inten = clamp(inten * (0.45 + 0.65 * clamp(ev.intenMul, 0.2, 1.1)), 0, 1.25);
        } else {
          col = (pRank % 2 === 0) ? this.cAS : this.cBS;
          if (!ambientIdle && this.settings.palette === -2 && this.settings.customColorCount === 3 && this.hatPulse > 0.45 && pRank === 1) {
            col = cAcc;
          } else if (!ambientIdle && f.t === 9 && this.hatPulse > 0.4) {
            col = cAcc;
          }
        }

        sumHeads += inten;
        cntHeads++;
        avgPan = pan;
        avgTilt = tilt;
        headChannels.push({
          ord,
          pairRank: pRank,
          pan,
          tilt,
          dim: clamp(inten, 0, 1),
          col: [...col],
        });
      } else if (f.t === 1 || f.t === 8) {
        // Wash / Multi-Spot Bar / LED PAR with dynamic color-change & chase effects
        if (staticIdle) {
          inten = 0.68 * master;
          col = idleColor === 'rainbow'
            ? RAINBOW_COLS[ord % RAINBOW_COLS.length]
            : ((pRank % 2 === 0) ? this.cAS : this.cBS);
        } else if (fxEntries && fxEntries.length > 1) {
          // Standalone multi-segment bar: evaluate all segments along the spatial chain
          segStates = new Array(fxEntries.length);
          let maxSegInten = 0;
          let leadCol = this.cAS;
          for (let s = 0; s < fxEntries.length; s++) {
            const ev = slotEvalResult.get(fxEntries[s]) || { col: this.cAS, intenMul: 0.6 };
            const sInten = clamp(ev.intenMul * master, 0, 1.25);
            segStates[s] = { col: ev.col, inten: sInten };
            if (sInten >= maxSegInten) {
              maxSegInten = sInten;
              leadCol = ev.col;
            }
          }
          inten = maxSegInten;
          col = leadCol;
        } else if (fxEntries && fxEntries.length === 1) {
          const ev = slotEvalResult.get(fxEntries[0]) || { col: this.cAS, intenMul: 0.6 };
          inten = ev.intenMul * master;
          col = ev.col;
        } else {
          // Fallback (e.g. 1ch monochrome dimmer_1ch)
          const pulse = 0.48 + 0.35 * this.bass + 0.20 * this.beatPulse;
          inten = pulse * (0.50 + 0.50 * this.L) * master;
          col = (pRank % 2 === 0) ? this.cAS : this.cBS;
          if (this.settings.palette === -2 && this.settings.customColorCount === 3 && pRank === 1) col = cT;
        }
        sumWash += inten;
        cntWash++;
      } else if (f.t === 2) {
        // Strobe
        inten = this.strobeVal * master;
        col = COLD;
      } else if (f.t === 3) {
        // Laser
        const active = (this.L > 0.45 || this.build > 0.3 || dropb < 16) ? 1 : 0.15;
        ang = f.a * D2R + Math.sin(this.tmv * 0.5 * PI + i) * 0.45 * mirrorSign;
        inten = active * (0.45 + 0.55 * this.mid + 0.35 * this.beatPulse) * master;
        col = ih(this.look, 77 + i) > 0.5 ? this.cAS : this.cBS;
      } else if (f.t === 4 || f.t === 12 || f.t === 13) {
        // LED Bar / Sunstrip (Halogen) / Pixel Matrix
        const baseInten = (0.30 + 0.70 * Math.max(this.high, this.beatPulse * 0.85)) * (0.35 + 0.65 * this.L) * master;
        if (f.t === 12) {
          // Halogen Sunstrip also acts as a warm Blinder on Hold-Blinder (F), Build-Up & Drops
          const blinderAmt = clamp(this.blinder * 1.25 + (this.build > 0.35 ? (this.build - 0.35) * 1.2 : 0), 0, 1.35) * master;
          inten = Math.max(baseInten * 0.75, blinderAmt);
          col = WARM;
        } else if (f.t === 4 && !staticIdle && fxEntries && fxEntries.length > 1) {
          segStates = new Array(fxEntries.length);
          let maxSegInten = 0;
          let leadCol = this.cAS;
          for (let s = 0; s < fxEntries.length; s++) {
            const ev = slotEvalResult.get(fxEntries[s]) || { col: this.cAS, intenMul: 0.6 };
            const sInten = clamp(ev.intenMul * master, 0, 1.25);
            segStates[s] = { col: ev.col, inten: sInten };
            if (sInten >= maxSegInten) {
              maxSegInten = sInten;
              leadCol = ev.col;
            }
          }
          inten = maxSegInten;
          col = leadCol;
        } else if (f.t === 4 && !staticIdle && fxEntries && fxEntries.length === 1) {
          const ev = slotEvalResult.get(fxEntries[0]) || { col: this.cAS, intenMul: 0.6 };
          inten = ev.intenMul * master;
          col = ev.col;
        } else {
          inten = baseInten;
          col = i % 2 === 0 ? this.cAS : this.cBS;
        }
        sumBars += inten;
        cntBars++;
      } else if (f.t === 5) {
        // Blinder
        inten = clamp(this.blinder + (this.build > 0.6 ? (this.build - 0.6) * 1.4 : 0), 0, 1) * master;
        col = WARM;
      } else if (f.t === 6) {
        // CO2
        inten = this.co2 * master;
        col = COLD;
      } else if (f.t === 7) {
        // Flame
        inten = this.fire * master;
        col = [1.0, 0.45, 0.08];
      } else if (f.t === 10) {
        // Spark
        inten = this.spark * master;
        col = [1.0, 0.78, 0.35];
      } else if (f.t === 11) {
        // Mirror Ball
        inten = this.ball * master;
        col = WHITE;
      }

      // Density gating (never turns off outer pair pRank === 0, active color FX chases, or Ambient/Idle!)
      let gate = 1.0;
      const bypassGate = ambientIdle || inColorFxChain || pRank === 0 || f.t === 5 || f.t === 6 || f.t === 7 || f.t === 10 || f.t === 11 || f.t === 2 || (f.t === 12 && (this.blinder > 0.1 || this.build > 0.3));
      if (!bypassGate) {
        if (dens < 0.85 && ih(this.look, 300 + f.t * 17 + pRank) > dens + 0.15) {
          gate = 0.0;
        }
      }
      this.act[i] += (gate - this.act[i]) * (f.t === 2 ? 0.4 : 0.08);
      inten *= this.act[i];

      // Apply optional per-fixture explicit colorRole override ('A' | 'B' | 'Acc' | 'W')
      const pinnedCol = f.colorRole === 'A' ? this.cAS
        : f.colorRole === 'B' ? this.cBS
        : f.colorRole === 'Acc' ? cAcc
        : f.colorRole === 'W' ? WHITE
        : null;
      if (pinnedCol) {
        col = pinnedCol;
        if (segStates) {
          for (let s = 0; s < segStates.length; s++) segStates[s].col = pinnedCol;
        }
      }

      // Apply per-fixture dimmer limit
      const dimScale = (Number.isFinite(f.dimLimit) && f.dimLimit < 100)
        ? clamp(f.dimLimit / 100, 0.1, 1.0)
        : 1.0;
      inten *= dimScale;

      // LED Moving Heads & KLS Washes snap to crisp white strobe during active strobe bursts / Hold Strobe
      const ledStrobeActive = (this.holdStrobe || this.strobeBurst > 0) && (f.t === 0 || f.t === 1 || f.t === 8 || f.t === 9);
      const colSmoothK = inColorFxChain ? kcFx : kc;
      if (ledStrobeActive) {
        col = COLD;
        inten = this.strobeVal * master * 1.25 * dimScale;
        for (let j = 0; j < 3; j++) this.colS[i][j] = col[j];
      } else {
        for (let j = 0; j < 3; j++) {
          this.colS[i][j] += (col[j] - this.colS[i][j]) * colSmoothK;
        }
      }

      let finalSegments = null;
      if (segStates && segStates.length > 0) {
        const segKey = f.id || `fx_${i}`;
        let prevCols = this.segColS.get(segKey);
        let prevInts = this.segIntenS.get(segKey);
        if (!prevCols || prevCols.length !== segStates.length) {
          prevCols = segStates.map(s => [...s.col]);
          this.segColS.set(segKey, prevCols);
        }
        if (!prevInts || prevInts.length !== segStates.length) {
          prevInts = segStates.map(s => s.inten * dimScale * this.act[i]);
          this.segIntenS.set(segKey, prevInts);
        }
        finalSegments = new Array(segStates.length);
        let maxSmoothedInten = 0;
        for (let s = 0; s < segStates.length; s++) {
          if (ledStrobeActive) {
            prevCols[s][0] = COLD[0];
            prevCols[s][1] = COLD[1];
            prevCols[s][2] = COLD[2];
            prevInts[s] = inten;
          } else {
            const targetInt = clamp(segStates[s].inten * dimScale * this.act[i], 0, 1.35);
            for (let j = 0; j < 3; j++) {
              prevCols[s][j] += (segStates[s].col[j] - prevCols[s][j]) * colSmoothK;
            }
            prevInts[s] += (targetInt - prevInts[s]) * kiSeg;
          }
          if (prevInts[s] > maxSmoothedInten) maxSmoothedInten = prevInts[s];
          finalSegments[s] = {
            col: [prevCols[s][0], prevCols[s][1], prevCols[s][2]],
            inten: clamp(prevInts[s], 0, 1.35),
          };
        }
        if (!ledStrobeActive) inten = maxSmoothedInten;
      }

      const stObj = {
        id: f.id,
        ang,
        pan,
        tilt,
        inten: clamp(inten, 0, 1.35),
        col: [this.colS[i][0], this.colS[i][1], this.colS[i][2]],
      };
      if (finalSegments) {
        stObj.segments = finalSegments;
        stObj.segmentsVirtual = true;
      }
      states[i] = stObj;
    }

    // Bind visual-only sibling spots 1:1 onto their multi-segment DMX bar's segments
    for (const [mIdx, groupIndices] of multiSegSiblingBindings.entries()) {
      if (!states[mIdx]) continue;
      const boundSegs = groupIndices.map(gIdx => {
        const gSt = states[gIdx];
        return {
          col: gSt?.col ? [...gSt.col] : [...this.cAS],
          inten: clamp(gSt?.inten ?? 0, 0, 1.35),
        };
      });
      states[mIdx].segments = boundSegs;
      let maxInt = states[mIdx].inten;
      for (const bs of boundSegs) {
        if (bs.inten > maxInt) maxInt = bs.inten;
      }
      states[mIdx].inten = clamp(maxInt, 0, 1.35);
    }

    headChannels.sort((a, b) => a.ord - b.ord);

    return {
      time: this.time,
      tb: this.tb,
      bpm: this.bpm,
      beatNo: this.beatNo,
      beatPulse: this.beatPulse,
      L: this.L,
      bass: this.bass,
      mid: this.mid,
      high: this.high,
      rms: this.rms,
      bands: Array.from(this.bands),
      build: this.build,
      dropT: this.dropT,
      inBreak: this.inBreak,
      blinder: this.blinder,
      strobeVal: this.strobeVal,
      co2: this.co2,
      fire: this.fire,
      spark: this.spark,
      ball: this.ball,
      black: this.black,
      blackout: this.blackout,
      ambientIdle,
      staticIdle,
      idleColor,
      look: this.look,
      song: this.song,
      movePattern: movePat,
      movePatternName: MOVE_PATTERNS[movePat] || '',
      colorFx: activeColorFx,
      colorFxName: COLOR_FX_PATTERNS[activeColorFx] || '',
      colorFxMix,
      colorFxMaxColors,
      phaseLabel: this.phaseLabel,
      cA: [...this.cAS],
      cB: [...this.cBS],
      cAcc: [...cAcc],
      master,
      headChannels,
      groups: {
        master,
        heads: cntHeads ? clamp(sumHeads / cntHeads, 0, 1) : master * this.L,
        wash:  cntWash  ? clamp(sumWash  / cntWash,  0, 1) : master * this.bass,
        bars:  cntBars  ? clamp(sumBars  / cntBars,  0, 1) : master * this.high,
        strobe: clamp(this.strobeVal * master, 0, 1),
        pan: avgPan,
        tilt: avgTilt,
      },
      settings: this.settings,
      states,
    };
  }

  buildStandbyFrame() {
    const n = this.fixtures.length;
    const states = new Array(n);
    for (let i = 0; i < n; i++) {
      const f = this.fixtures[i];
      states[i] = {
        id: f.id,
        ang: (f.a || 90) * D2R,
        pan: 0.5,
        tilt: 0.5,
        inten: 0,
        col: [0, 0, 0],
      };
    }
    return {
      standby: true,
      time: this.time,
      tb: this.tb,
      bpm: this.bpm,
      beatNo: this.beatNo,
      beatPulse: 0,
      L: 0,
      bass: 0,
      mid: 0,
      high: 0,
      rms: 0,
      bands: new Array(NB).fill(0),
      build: 0,
      dropT: 99,
      inBreak: false,
      blinder: 0,
      strobeVal: 0,
      co2: 0,
      fire: 0,
      spark: 0,
      ball: 0,
      black: 1,
      blackout: true,
      look: this.look,
      song: this.song,
      movePattern: 0,
      movePatternName: 'Standby',
      phaseLabel: 'STANDBY',
      cA: [0.3, 0.3, 0.35],
      cB: [0.2, 0.2, 0.25],
      cAcc: [1, 1, 1],
      master: 0,
      headChannels: [],
      groups: { master: 0, heads: 0, wash: 0, bars: 0, strobe: 0, pan: 0.5, tilt: 0.5 },
      settings: this.settings,
      states,
    };
  }

  buildTestSceneFrame(sceneId) {
    const n = this.fixtures.length;
    const states = new Array(n);
    const master = this.blackout ? 0 : clamp(this.settings.intensity ?? 1, 0, 1.2);

    // Group fixtures left-to-right per visual category so Fan / Cross / Color-ID are 100% deterministic
    const byType = new Map();
    for (let i = 0; i < n; i++) {
      const grpKey = (this.fixtures[i].t === 0 || this.fixtures[i].t === 9) ? 'mh' : String(this.fixtures[i].t);
      if (!byType.has(grpKey)) byType.set(grpKey, []);
      byType.get(grpKey).push(i);
    }
    const orderInGroup = new Int32Array(n);
    const groupSize = new Int32Array(n);
    for (const [, indices] of byType.entries()) {
      indices.sort((a, b) => this.fixtures[a].x - this.fixtures[b].x || a - b);
      for (let k = 0; k < indices.length; k++) {
        orderInGroup[indices[k]] = k;
        groupSize[indices[k]] = indices.length;
      }
    }

    const ID_COLORS = [
      [1.0, 0.0, 0.0], // #1 Pure Red
      [0.0, 1.0, 0.0], // #2 Pure Green
      [0.0, 0.0, 1.0], // #3 Pure Blue
      [1.0, 1.0, 1.0], // #4 Pure White
      [1.0, 0.9, 0.0], // #5 Yellow
      [1.0, 0.0, 1.0], // #6 Magenta
      [0.0, 1.0, 1.0], // #7 Cyan
    ];

    let zoomOverride = 0.5;
    let cA = WARM;
    let cB = COLD;
    if (sceneId === 'fan') { cA = [1.0, 0.0, 0.0]; cB = [0.0, 0.0, 1.0]; zoomOverride = 0.35; }
    else if (sceneId === 'cross') { cA = [1.0, 0.55, 0.0]; cB = COLD; zoomOverride = 0.25; }
    else if (sceneId === 'high') { cA = COLD; cB = COLD; zoomOverride = 0.15; }
    else if (sceneId === 'crowd') { cA = WARM; cB = WARM; zoomOverride = 0.85; }
    else if (sceneId === 'colors') { cA = [1.0, 0.0, 0.0]; cB = [0.0, 0.0, 1.0]; zoomOverride = 0.5; }

    for (let i = 0; i < n; i++) {
      const f = this.fixtures[i];
      const ord = orderInGroup[i];
      const cnt = Math.max(1, groupSize[i]);
      const normX = cnt > 1 ? (ord / (cnt - 1)) * 2 - 1 : 0; // -1 (far left) .. +1 (far right)
      const isRight = cnt > 1 ? ord >= cnt / 2 : false;
      const visSign = Math.sin((f.a || 90) * D2R) > 0 ? -1 : 1;

      let pan = 0.5;
      let tilt = 0.5;
      let inten = 0.75 * master;
      let col = WARM;

      if (f.t === 0 || f.t === 9) {
        if (sceneId === 'center') {
          pan = 0.5;
          tilt = 0.5;
          col = WARM;
          inten = 0.82 * master;
        } else if (sceneId === 'fan') {
          // Far-left aims left (pan 0.18), far-right aims right (pan 0.82)
          pan = clamp(0.5 + normX * 0.34, 0.08, 0.92);
          tilt = 0.35;
          col = isRight ? [0.0, 0.0, 1.0] : [1.0, 0.0, 0.0];
          inten = 0.90 * master;
        } else if (sceneId === 'cross') {
          // Left heads aim right (pan 0.72), right heads aim left (pan 0.28)
          pan = clamp(0.5 - normX * 0.32, 0.08, 0.92);
          tilt = 0.45;
          col = isRight ? COLD : [1.0, 0.55, 0.0];
          inten = 0.90 * master;
        } else if (sceneId === 'high') {
          pan = 0.5;
          tilt = 0.12;
          col = COLD;
          inten = 0.88 * master;
        } else if (sceneId === 'crowd') {
          pan = clamp(0.5 + normX * 0.18, 0.2, 0.8);
          tilt = 0.78;
          col = WARM;
          inten = 0.85 * master;
        } else if (sceneId === 'colors') {
          pan = 0.5;
          tilt = 0.5;
          col = ID_COLORS[ord % ID_COLORS.length];
          inten = 0.95 * master;
        }
      } else if (f.t === 1 || f.t === 8 || f.t === 4 || f.t === 13) {
        inten = 0.55 * master;
        if (sceneId === 'fan') col = isRight ? [0.12, 0.45, 1.0] : [1.0, 0.12, 0.12];
        else if (sceneId === 'colors') col = ID_COLORS[ord % ID_COLORS.length];
        else col = cA;
      } else if (f.t === 5 || f.t === 12) {
        inten = (sceneId === 'colors' || sceneId === 'crowd') ? 0.35 * master : 0;
        col = WARM;
      } else {
        inten = 0;
        col = WHITE;
      }

      if (Number.isFinite(f.dimLimit) && f.dimLimit < 100) {
        inten *= clamp(f.dimLimit / 100, 0.1, 1.0);
      }

      const panOff = (pan - 0.5) * 2;
      const ang = (f.a || 90) * D2R + panOff * 0.76 * visSign;
      this.panS[i] = pan;
      this.tiltS[i] = tilt;
      this.angS[i] = ang;

      states[i] = {
        id: f.id,
        ang,
        pan,
        tilt,
        inten: clamp(inten, 0, 1),
        col: [...col],
      };
    }

    const sceneMeta = TEST_SCENES.find(s => s.id === sceneId);
    return {
      standby: false,
      testScene: sceneId,
      zoomOverride,
      time: this.time,
      tb: this.tb,
      bpm: this.bpm,
      beatNo: this.beatNo,
      beatPulse: 0,
      L: 0.5,
      bass: 0,
      mid: 0,
      high: 0,
      rms: 0,
      bands: new Array(NB).fill(0),
      build: 0,
      dropT: 99,
      inBreak: false,
      blinder: (sceneId === 'colors' || sceneId === 'crowd') ? 0.3 : 0,
      strobeVal: 0,
      co2: 0,
      fire: 0,
      spark: 0,
      ball: 0,
      black: this.blackout ? 1 : 0,
      blackout: this.blackout,
      look: 0,
      song: 0,
      movePattern: 0,
      movePatternName: `Test: ${sceneMeta ? sceneMeta.label : sceneId}`,
      phaseLabel: 'TEST',
      cA: [...cA],
      cB: [...cB],
      cAcc: [...WHITE],
      master,
      headChannels: [],
      groups: { master, heads: 0.8 * master, wash: 0.5 * master, bars: 0.5 * master, strobe: 0, pan: 0.5, tilt: 0.5 },
      settings: this.settings,
      states,
    };
  }
}
