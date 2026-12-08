/**
 * TAKTLUX — Fixture Profile Library, OFL JSON & QLC+ .qxf Importer,
 * DMX Collision Checker & Unified Fixture Migration
 */

'use strict';

export const CHANNEL_ROLES = [
  { id: 'dimmer',        label: 'Dimmer (Master)' },
  { id: 'dimmer_fine',   label: 'Dimmer Fine (16-bit)' },
  { id: 'r',             label: 'Rot (Red)' },
  { id: 'g',             label: 'Grün (Green)' },
  { id: 'b',             label: 'Blau (Blue)' },
  { id: 'w',             label: 'Weiß (White)' },
  { id: 'amber',         label: 'Amber / Warmweiß' },
  { id: 'uv',            label: 'UV' },
  { id: 'cyan',          label: 'Cyan (CMY)' },
  { id: 'magenta',       label: 'Magenta (CMY)' },
  { id: 'yellow',        label: 'Yellow / Gelb (CMY)' },
  { id: 'cto',           label: 'CTO (Warm-Korrektur)' },
  { id: 'pan',           label: 'Pan (Horizontal)' },
  { id: 'pan_fine',      label: 'Pan Fine (16-bit)' },
  { id: 'tilt',          label: 'Tilt (Vertikal)' },
  { id: 'tilt_fine',     label: 'Tilt Fine (16-bit)' },
  { id: 'speed',         label: 'Pan/Tilt Speed' },
  { id: 'zoom',          label: 'Zoom (Beam ↔ Wash)' },
  { id: 'focus',         label: 'Focus' },
  { id: 'frost',         label: 'Frost-Filter' },
  { id: 'iris',          label: 'Iris' },
  { id: 'strobe',        label: 'Shutter / Strobe' },
  { id: 'shutter',       label: 'Shutter (Offen / Strobe)' },
  { id: 'color_wheel',   label: 'Color Wheel / Farbrad' },
  { id: 'gobo',          label: 'Gobo' },
  { id: 'gobo_rot',      label: 'Gobo-Rotation' },
  { id: 'prism',         label: 'Prisma (Ein/Aus)' },
  { id: 'prism_rot',     label: 'Prisma-Rotation' },
  { id: 'control',       label: 'Steuerung / Lamp / Reset' },
  { id: 'halogen_dim',   label: 'Halogen Blinder (Pre-Heat + Cap)' },
  { id: 'halogen_dim_2', label: 'Halogen Blinder Ch 2 (R / Pre-Heat)' },
  { id: 'seg_r',         label: 'Segment Rot (Multi-Spot / Bar / Ring)' },
  { id: 'seg_g',         label: 'Segment Grün (Multi-Spot / Bar / Ring)' },
  { id: 'seg_b',         label: 'Segment Blau (Multi-Spot / Bar / Ring)' },
  { id: 'seg_w',         label: 'Segment Weiß (Ring / Bar)' },
  { id: 'laser_mode',    label: 'Laser Mode / Enable' },
  { id: 'laser_pattern', label: 'Laser Pattern' },
  { id: 'fx_speed',      label: 'Effekt-Speed (Derby / Macro)' },
  { id: 'fx_rotation',   label: 'Effekt-Rotation (CW / CCW)' },
  { id: 'fx_program',    label: 'Effekt-Programm / Strobe-Macro' },
  { id: 'fog',           label: 'Nebel / Haze / CO2' },
  { id: 'fixed',         label: 'Fixwert (0–255)' },
];

export const DEFAULT_PROFILE_BY_VISUAL = {
  0: 'moving_head',
  1: 'rgb_par',
  2: 'strobe',
  3: 'laser',
  4: 'led_bar',
  5: 'halogen_blinder',
  6: 'fog',
  7: 'fog',
  8: 'rgb_par',
  9: 'moving_head',
  10: 'fog',
  11: 'rgb_par',
  12: 'halogen_blinder_2',
  13: 'led_bar',
};

export const GROUP_BY_VISUAL = {
  0: 'head',
  1: 'wash',
  2: 'strobe',
  3: 'head',
  4: 'bars',
  5: 'strobe',
  6: 'strobe',
  7: 'strobe',
  8: 'wash',
  9: 'head',
  10: 'strobe',
  11: 'bars',
  12: 'strobe',
  13: 'bars',
};

export function profileChannelCount(profile) {
  return Array.isArray(profile?.channels) ? Math.max(1, profile.channels.length) : 1;
}

export function slugifyId(str) {
  return String(str || 'custom')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'custom-fixture';
}

export function normalizeFixtureInstance(raw, idx = 0, profileMap = {}) {
  const t = Number.isFinite(raw?.t) ? raw.t : (Number.isFinite(raw?.visualType) ? raw.visualType : 0);
  const profileId = (raw?.profileId && profileMap[raw.profileId])
    ? raw.profileId
    : (raw?.type && profileMap[raw.type])
      ? raw.type
      : (DEFAULT_PROFILE_BY_VISUAL[t] || 'rgb_par');

  const panRange = Array.isArray(raw?.panRange) && raw.panRange.length === 2
    ? [Math.max(0, Math.min(100, Number(raw.panRange[0]) || 0)), Math.max(0, Math.min(100, Number(raw.panRange[1]) ?? 100))]
    : [0, 100];
  const tiltRange = Array.isArray(raw?.tiltRange) && raw.tiltRange.length === 2
    ? [Math.max(0, Math.min(100, Number(raw.tiltRange[0]) || 0)), Math.max(0, Math.min(100, Number(raw.tiltRange[1]) ?? 100))]
    : [0, 100];

  const prof = profileMap[profileId];
  let segmentCount = 1;
  if (Array.isArray(prof?.channels)) {
    let maxSeg = -1;
    let hasPanTilt = false;
    for (const ch of prof.channels) {
      if (ch.role === 'pan' || ch.role === 'tilt') hasPanTilt = true;
      if (ch.role === 'seg_r' || ch.role === 'seg_g' || ch.role === 'seg_b' || ch.role === 'seg_w') {
        const s = Math.max(0, Math.min(7, Number(ch.segment) || 0));
        if (s > maxSeg) maxSeg = s;
      }
    }
    if (!hasPanTilt && maxSeg >= 1) segmentCount = maxSeg + 1;
  }

  return {
    id: raw?.id || `fx_${idx + 1}_${Math.floor(Math.random() * 10000)}`,
    name: raw?.name || `Fixture ${idx + 1}`,
    t,
    x: Math.max(0.02, Math.min(0.98, Number(raw?.x ?? 0.5))),
    y: Math.max(0.03, Math.min(0.92, Number(raw?.y ?? 0.5))),
    a: ((Number(raw?.a ?? 90) % 360) + 360) % 360,
    profileId,
    segmentCount,
    dmxEnabled: raw?.dmxEnabled !== undefined ? Boolean(raw.dmxEnabled) : false,
    universe: Math.max(0, Math.min(15, Number(raw?.universe) || 0)),
    addr: Math.max(1, Math.min(512, Number(raw?.addr) || 1)),
    group: raw?.group || GROUP_BY_VISUAL[t] || 'wash',
    deskGroup: raw?.deskGroup || '',
    colorRole: raw?.colorRole || raw?.role || 'auto',
    invertPan: Boolean(raw?.invertPan),
    invertTilt: Boolean(raw?.invertTilt),
    panRange,
    tiltRange,
    dimLimit: Math.max(10, Math.min(100, Number(raw?.dimLimit ?? 100))),
  };
}

/**
 * Detect overlapping DMX channels among enabled fixtures in the same universe.
 * Returns array of { universe, a, b, from, to }.
 */
export function detectDmxCollisions(rigFixtures, profileMap = {}) {
  const ranges = [];
  for (const fx of (rigFixtures || [])) {
    if (!fx || !fx.dmxEnabled) continue;
    const prof = profileMap[fx.profileId];
    const chCount = profileChannelCount(prof);
    const start = Math.max(1, Math.min(512, Number(fx.addr) || 1));
    const end = Math.min(512, start + chCount - 1);
    ranges.push({ fx, universe: Number(fx.universe) || 0, start, end });
  }
  const collisions = [];
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length; j++) {
      const r1 = ranges[i], r2 = ranges[j];
      if (r1.universe !== r2.universe) continue;
      const ovStart = Math.max(r1.start, r2.start);
      const ovEnd = Math.min(r1.end, r2.end);
      if (ovStart <= ovEnd) {
        collisions.push({
          universe: r1.universe,
          a: r1.fx,
          b: r2.fx,
          from: ovStart,
          to: ovEnd,
        });
      }
    }
  }
  return collisions;
}

/**
 * Find next free DMX start address in universe 0..15 for a given channel count.
 */
export function findNextFreeAddress(rigFixtures, profileMap = {}, chCount = 4, universe = 0) {
  const occupied = new Uint8Array(513);
  for (const fx of (rigFixtures || [])) {
    if (!fx || !fx.dmxEnabled || (Number(fx.universe) || 0) !== universe) continue;
    const len = profileChannelCount(profileMap[fx.profileId]);
    const start = Math.max(1, Number(fx.addr) || 1);
    for (let c = start; c < Math.min(513, start + len); c++) occupied[c] = 1;
  }
  for (let start = 1; start <= 513 - chCount; start++) {
    let free = true;
    for (let k = 0; k < chCount; k++) {
      if (occupied[start + k]) { free = false; break; }
    }
    if (free) return start;
  }
  return 1;
}

// ---------------------------------------------------------------------------
// Open Fixture Library (OFL) JSON Parser
// ---------------------------------------------------------------------------
function mapOflCapability(cap, chName = '') {
  const type = String(cap?.type || '');
  const lowName = String(chName || '').toLowerCase();

  if (type === 'Pan' || type === 'PanContinuous') return { role: 'pan' };
  if (type === 'Tilt' || type === 'TiltContinuous') return { role: 'tilt' };
  if (type === 'Intensity') return { role: 'dimmer' };
  if (type === 'PanTiltSpeed') return { role: 'speed' };
  if (type === 'Zoom') return { role: 'zoom' };
  if (type === 'Focus') return { role: 'focus' };
  if (type === 'Frost') return { role: 'frost' };
  if (type === 'Iris') return { role: 'iris' };
  if (type === 'Prism') return { role: 'prism' };
  if (type === 'PrismRotation') return { role: 'prism_rot' };
  if (type === 'ColorTemperature') return { role: 'cto' };
  if (type === 'ShutterStrobe') {
    const eff = String(cap?.shutterEffect || '').toLowerCase();
    // Do not misclassify Program/Color/Laser channels whose 0..9 blackout slot is ShutterStrobe(Closed)
    if (eff !== 'closed' && eff !== 'open') return { role: 'strobe' };
    if (lowName.includes('strobe') || lowName.includes('shutter')) return { role: 'strobe' };
  }
  if (type === 'ColorPreset' || type === 'WheelShake') {
    if (lowName.includes('laser')) return { role: 'laser_mode' };
    return { role: 'color_wheel' };
  }
  if (type === 'WheelSlot' || type === 'WheelRotation') {
    return lowName.includes('color') || lowName.includes('colour') ? { role: 'color_wheel' } : { role: 'gobo' };
  }
  if (type === 'Fog' || type === 'FogOutput') return { role: 'fog' };
  if (type === 'EffectSpeed' || type === 'EffectDuration') return { role: 'fx_speed' };
  if (type === 'Rotation') return { role: 'fx_rotation' };
  if (type === 'Effect') {
    if (lowName.includes('laser')) return { role: 'laser_mode' };
    return { role: 'fx_program' };
  }

  if (type === 'ColorIntensity') {
    const c = String(cap.color || '').toLowerCase();
    if (c === 'red') return { role: 'r' };
    if (c === 'green') return { role: 'g' };
    if (c === 'blue') return { role: 'b' };
    if (c === 'white' || c === 'cold white') return { role: 'w' };
    if (c === 'amber' || c === 'warm white') return { role: 'amber' };
    if (c === 'uv') return { role: 'uv' };
    if (c === 'cyan') return { role: 'cyan' };
    if (c === 'magenta') return { role: 'magenta' };
    if (c === 'yellow') return { role: 'yellow' };
  }

  // Fallback heuristics on channel name
  if (lowName.includes('pan') && lowName.includes('fine')) return { role: 'pan_fine' };
  if (lowName.includes('tilt') && lowName.includes('fine')) return { role: 'tilt_fine' };
  if (lowName.includes('pan')) return { role: 'pan' };
  if (lowName.includes('tilt')) return { role: 'tilt' };
  if (lowName.includes('dimmer') || lowName.includes('intensity')) return { role: 'dimmer' };
  if (lowName.includes('zoom')) return { role: 'zoom' };
  if (lowName.includes('strobe') || lowName.includes('shutter')) return { role: 'strobe' };
  if (lowName.includes('rotat')) return { role: 'fx_rotation' };
  if (lowName.includes('speed')) return { role: 'fx_speed' };
  if (lowName.includes('laser')) return { role: 'laser_mode' };
  if (lowName === 'red' || lowName.startsWith('red ')) return { role: 'r' };
  if (lowName === 'green' || lowName.startsWith('green ')) return { role: 'g' };
  if (lowName === 'blue' || lowName.startsWith('blue ')) return { role: 'b' };
  if (lowName === 'white' || lowName.startsWith('white ')) return { role: 'w' };
  if (lowName.includes('amber')) return { role: 'amber' };
  if (lowName === 'uv') return { role: 'uv' };

  return { role: 'fixed', value: 0 };
}

function classifyOflChannel(chDef, chName) {
  if (!chDef) return { role: 'fixed', value: 0 };
  if (chDef.capability) {
    const mapped = mapOflCapability(chDef.capability, chName);
    if (mapped.role === 'fixed' && Number.isFinite(chDef.defaultValue)) {
      mapped.value = Math.max(0, Math.min(255, Number(chDef.defaultValue)));
    }
    return mapped;
  }
  if (Array.isArray(chDef.capabilities) && chDef.capabilities.length) {
    // Detect Master Mode / Program channels that require a dedicated "DMX mode" value range
    // (e.g. Showtec Dominator CH1: 0-9 Closed, 10-219 Auto/Sound, 220-255 DMX mode)
    const dmxModeCap = chDef.capabilities.find(c => {
      const text = `${c?.comment || ''} ${c?.effectName || ''} ${c?.effectPreset || ''}`.toLowerCase();
      return /\bdmx\b|\bmanual\s*mode\b/.test(text) && !/\bauto\b|\bsound\b/.test(text);
    });
    if (dmxModeCap && Array.isArray(dmxModeCap.dmxRange) && dmxModeCap.dmxRange.length === 2) {
      const mid = Math.round((Number(dmxModeCap.dmxRange[0]) + Number(dmxModeCap.dmxRange[1])) / 2);
      return { role: 'fixed', value: Math.max(0, Math.min(255, mid)) };
    }

    // Prefer truly active capabilities over NoFunction / Maintenance / ShutterStrobe(Closed|Open)
    const isPassiveCap = (c) => {
      if (!c || !c.type) return true;
      if (c.type === 'NoFunction' || c.type === 'Maintenance') return true;
      if (c.type === 'ShutterStrobe') {
        const eff = String(c.shutterEffect || '').toLowerCase();
        if (eff === 'closed' || eff === 'open') return true;
      }
      return false;
    };
    const primary = chDef.capabilities.find(c => !isPassiveCap(c))
      || chDef.capabilities.find(c => c.type && c.type !== 'NoFunction' && c.type !== 'Maintenance')
      || chDef.capabilities[0];
    const mapped = mapOflCapability(primary, chName);
    if (mapped.role === 'fixed') {
      const def = Number.isFinite(chDef.defaultValue) ? Number(chDef.defaultValue) : 0;
      mapped.value = Math.max(0, Math.min(255, def));
    }
    return mapped;
  }
  return mapOflCapability({}, chName);
}

function guessVisualCategory(categories = [], channels = []) {
  const cats = categories.map(c => String(c).toLowerCase());
  const hasPanTilt = channels.some(c => c.role === 'pan' || c.role === 'tilt');
  if (cats.includes('moving head') || hasPanTilt) return { category: 'head', visualType: 0 };
  if (cats.includes('strobe')) return { category: 'strobe', visualType: 2 };
  if (cats.includes('blinder')) return { category: 'strobe', visualType: 5 };
  if (cats.includes('laser')) return { category: 'head', visualType: 3 };
  if (cats.includes('smoke') || cats.includes('hazer')) return { category: 'strobe', visualType: 6 };
  if (cats.includes('pixel bar') || cats.includes('led bar')) return { category: 'bars', visualType: 4 };
  return { category: 'wash', visualType: 1 };
}

/**
 * Inspect an Open Fixture Library JSON object and return metadata + available modes + converter.
 */
export function parseOflFixture(oflJson) {
  if (!oflJson || typeof oflJson !== 'object' || !Array.isArray(oflJson.modes) || !oflJson.modes.length) {
    throw new Error('Ungültige Open Fixture Library JSON (modes fehlt).');
  }
  const avail = oflJson.availableChannels || {};
  const templates = oflJson.templateChannels || {};
  const fineMap = new Map();

  for (const [chName, chDef] of Object.entries(avail)) {
    if (Array.isArray(chDef?.fineChannelAliases)) {
      const baseMapped = classifyOflChannel(chDef, chName);
      const fineRole = baseMapped.role === 'pan' ? 'pan_fine'
        : baseMapped.role === 'tilt' ? 'tilt_fine'
        : baseMapped.role === 'dimmer' ? 'dimmer_fine'
        : 'fixed';
      for (const alias of chDef.fineChannelAliases) {
        fineMap.set(alias, { role: fineRole, value: 0 });
      }
    }
  }

  // Expand simple pixel template channel references if present
  const resolveChannel = (chKey) => {
    if (!chKey || typeof chKey !== 'string') return { role: 'fixed', value: 0 };
    if (fineMap.has(chKey)) return { ...fineMap.get(chKey) };
    if (avail[chKey]) return classifyOflChannel(avail[chKey], chKey);

    // Match pixel template e.g. "Red 1", "Green 2" or "$pixelKey"
    for (const [tplKey, tplDef] of Object.entries(templates)) {
      const prefix = tplKey.replace(/\$pixelKey/g, '').trim().toLowerCase();
      if (prefix && chKey.toLowerCase().includes(prefix)) {
        const base = classifyOflChannel(tplDef, chKey);
        const numMatch = chKey.match(/(\d+)/);
        const seg = numMatch ? Math.max(0, Math.min(7, Number(numMatch[1]) - 1)) : 0;
        if (base.role === 'r') return { role: 'seg_r', segment: seg };
        if (base.role === 'g') return { role: 'seg_g', segment: seg };
        if (base.role === 'b') return { role: 'seg_b', segment: seg };
        if (base.role === 'w') return { role: 'seg_w', segment: seg };
        return base;
      }
    }
    return mapOflCapability({}, chKey);
  };

  const modes = oflJson.modes.map((mode, idx) => {
    const rawList = Array.isArray(mode.channels) ? mode.channels : [];
    const flatChannels = [];
    for (const entry of rawList) {
      if (typeof entry === 'string' || entry === null) {
        flatChannels.push(resolveChannel(entry));
      } else if (entry && typeof entry === 'object' && Array.isArray(entry.templateChannels)) {
        // Matrix repeat block
        const repeatCount = Array.isArray(oflJson.matrix?.pixelKeys)
          ? oflJson.matrix.pixelKeys.flat().filter(Boolean).length
          : 4;
        const maxSeg = Math.min(8, Math.max(1, repeatCount));
        for (let seg = 0; seg < maxSeg; seg++) {
          for (const tk of entry.templateChannels) {
            const mapped = resolveChannel(String(tk).replace(/\$pixelKey/g, String(seg + 1)));
            flatChannels.push(mapped);
          }
        }
      }
    }
    const { category, visualType } = guessVisualCategory(oflJson.categories, flatChannels);
    const modeName = mode.name || `${flatChannels.length}ch`;
    const baseName = oflJson.name || 'OFL Fixture';
    return {
      index: idx,
      name: modeName,
      channelCount: flatChannels.length,
      profile: {
        id: `ofl-${slugifyId(baseName)}-${slugifyId(mode.shortName || modeName)}`,
        manufacturer: oflJson.manufacturer || 'OFL Import',
        name: `${baseName} (${modeName})`,
        category,
        visualType,
        source: 'ofl',
        channels: flatChannels,
      },
    };
  });

  return {
    name: oflJson.name || 'OFL Fixture',
    manufacturer: oflJson.manufacturer || 'OFL Import',
    modes,
  };
}

// ---------------------------------------------------------------------------
// QLC+ (.qxf) XML Parser (works in Browser DOMParser & Node.js fallback)
// ---------------------------------------------------------------------------
function mapQxfChannel(group, colour, byteVal, chName) {
  const g = String(group || '').toLowerCase();
  const c = String(colour || '').toLowerCase();
  const isFine = String(byteVal) === '1' || String(chName).toLowerCase().includes('fine');

  if (g === 'pan') return { role: isFine ? 'pan_fine' : 'pan' };
  if (g === 'tilt') return { role: isFine ? 'tilt_fine' : 'tilt' };
  if (g === 'speed') return { role: 'speed' };
  if (g === 'shutter') return { role: 'strobe' };
  if (g === 'gobo') return { role: 'gobo' };
  if (g === 'colour') return { role: 'color_wheel' };
  if (g === 'intensity') {
    if (c === 'red') return { role: 'r' };
    if (c === 'green') return { role: 'g' };
    if (c === 'blue') return { role: 'b' };
    if (c === 'white') return { role: 'w' };
    if (c === 'amber') return { role: 'amber' };
    if (c === 'uv') return { role: 'uv' };
    return { role: isFine ? 'dimmer_fine' : 'dimmer' };
  }
  return mapOflCapability({}, chName);
}

export function parseQxfFixture(xmlText) {
  const text = String(xmlText || '');
  if (!text.includes('<FixtureDefinition')) {
    throw new Error('Ungültige QLC+ .qxf Datei (<FixtureDefinition> fehlt).');
  }

  let manufacturer = 'QLC+ Import';
  let model = 'Imported Fixture';
  let typeTag = '';
  const channelDefs = new Map();
  const rawModes = [];

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    manufacturer = doc.querySelector('Manufacturer')?.textContent?.trim() || manufacturer;
    model = doc.querySelector('Model')?.textContent?.trim() || model;
    typeTag = doc.querySelector('Type')?.textContent?.trim() || '';

    doc.querySelectorAll('FixtureDefinition > Channel').forEach((chEl) => {
      const name = chEl.getAttribute('Name') || '';
      const groupEl = chEl.querySelector('Group');
      const group = groupEl?.textContent?.trim() || '';
      const byteAttr = groupEl?.getAttribute('Byte') || '0';
      const colour = chEl.querySelector('Colour')?.textContent?.trim() || '';
      channelDefs.set(name, mapQxfChannel(group, colour, byteAttr, name));
    });

    doc.querySelectorAll('FixtureDefinition > Mode').forEach((mEl) => {
      const mName = mEl.getAttribute('Name') || 'Mode';
      const chEntries = [];
      mEl.querySelectorAll('Channel').forEach((cEl) => {
        const num = Number(cEl.getAttribute('Number') || chEntries.length);
        chEntries.push({ num, name: cEl.textContent?.trim() || '' });
      });
      chEntries.sort((a, b) => a.num - b.num);
      rawModes.push({ name: mName, chNames: chEntries.map(e => e.name) });
    });
  } else {
    // Lightweight Node.js fallback parser for automated tests
    manufacturer = (text.match(/<Manufacturer>([^<]+)<\/Manufacturer>/)?.[1] || manufacturer).trim();
    model = (text.match(/<Model>([^<]+)<\/Model>/)?.[1] || model).trim();
    typeTag = (text.match(/<Type>([^<]+)<\/Type>/)?.[1] || '').trim();

    const chRegex = /<Channel\s+Name="([^"]+)"[^>]*>([\s\S]*?)<\/Channel>/g;
    let m;
    while ((m = chRegex.exec(text)) !== null) {
      const name = m[1];
      const inner = m[2];
      const gMatch = inner.match(/<Group(?:\s+Byte="(\d+)")?[^>]*>([^<]+)<\/Group>/);
      const colMatch = inner.match(/<Colour>([^<]+)<\/Colour>/);
      channelDefs.set(name, mapQxfChannel(gMatch?.[2], colMatch?.[1], gMatch?.[1] || '0', name));
    }

    const modeRegex = /<Mode\s+Name="([^"]+)"[^>]*>([\s\S]*?)<\/Mode>/g;
    while ((m = modeRegex.exec(text)) !== null) {
      const mName = m[1];
      const inner = m[2];
      const chEntries = [];
      const mcRegex = /<Channel\s+Number="(\d+)"[^>]*>([^<]+)<\/Channel>/g;
      let cm;
      while ((cm = mcRegex.exec(inner)) !== null) {
        chEntries.push({ num: Number(cm[1]), name: cm[2].trim() });
      }
      chEntries.sort((a, b) => a.num - b.num);
      rawModes.push({ name: mName, chNames: chEntries.map(e => e.name) });
    }
  }

  if (!rawModes.length) {
    throw new Error('Keine Modi in der QLC+ .qxf Datei gefunden.');
  }

  const modes = rawModes.map((rm, idx) => {
    const channels = rm.chNames.map((n) => channelDefs.get(n) || mapOflCapability({}, n));
    const { category, visualType } = guessVisualCategory([typeTag], channels);
    return {
      index: idx,
      name: rm.name,
      channelCount: channels.length,
      profile: {
        id: `qxf-${slugifyId(model)}-${slugifyId(rm.name)}`,
        manufacturer,
        name: `${model} (${rm.name})`,
        category,
        visualType,
        source: 'qxf',
        channels,
      },
    };
  });

  return { name: model, manufacturer, modes };
}

// ---------------------------------------------------------------------------
// Lossless Migration from Legacy (customFixtures + dmxPatch) -> rigFixtures[]
// ---------------------------------------------------------------------------
export function migrateLegacyConfig(cfg, profileMap = {}) {
  if (Array.isArray(cfg.rigFixtures) && cfg.rigFixtures.length > 0) {
    return cfg.rigFixtures.map((f, i) => normalizeFixtureInstance(f, i, profileMap));
  }

  const visualList = Array.isArray(cfg.customFixtures) && cfg.customFixtures.length
    ? cfg.customFixtures
    : null;
  const legacyPatch = Array.isArray(cfg.dmxPatch) ? cfg.dmxPatch : [];

  if (!visualList && !legacyPatch.length) return [];

  // If both exist, merge DMX patch metadata onto matching visual fixtures by type/group order!
  if (visualList) {
    const usedPatch = new Set();
    const unified = visualList.map((vf, idx) => {
      const fx = normalizeFixtureInstance(vf, idx, profileMap);
      // Match first unused legacy DMX patch entry of compatible visual group
      const matchIdx = legacyPatch.findIndex((dp, pi) => {
        if (usedPatch.has(pi)) return false;
        if ((vf.t === 0 || vf.t === 9) && dp.group === 'head') return true;
        if ((vf.t === 1 || vf.t === 8) && dp.group === 'wash') return true;
        if ((vf.t === 5 || vf.t === 12) && (dp.type === 'halogen_blinder' || dp.type === 'halogen_blinder_2' || dp.type === 'blinder')) return true;
        if (vf.t === 2 && dp.type === 'strobe') return true;
        if ((vf.t === 4 || vf.t === 11 || vf.t === 13) && dp.group === 'bars') return true;
        return false;
      });
      if (matchIdx >= 0) {
        usedPatch.add(matchIdx);
        const dp = legacyPatch[matchIdx];
        fx.id = dp.id || fx.id;
        fx.name = dp.name || fx.name;
        fx.profileId = profileMap[dp.type] ? dp.type : fx.profileId;
        fx.dmxEnabled = true;
        fx.addr = dp.addr || 1;
        fx.group = dp.group || fx.group;
        fx.colorRole = dp.role || 'auto';
      }
      return fx;
    });

    // Preserve any remaining unmerged DMX patch entries (so zero DMX channels are ever lost!)
    legacyPatch.forEach((dp, pi) => {
      if (usedPatch.has(pi)) return;
      const prof = profileMap[dp.type];
      const vt = prof?.visualType ?? 1;
      unified.push(normalizeFixtureInstance({
        id: dp.id,
        name: dp.name,
        t: vt,
        x: 0.15 + ((pi * 0.14) % 0.7),
        y: 0.18,
        a: 90,
        profileId: dp.type,
        dmxEnabled: true,
        addr: dp.addr,
        group: dp.group,
        colorRole: dp.role || 'auto',
      }, unified.length, profileMap));
    });
    return unified;
  }

  return legacyPatch.map((dp, idx) => {
    const prof = profileMap[dp.type];
    const vt = prof?.visualType ?? 1;
    return normalizeFixtureInstance({
      id: dp.id,
      name: dp.name,
      t: vt,
      x: 0.15 + ((idx * 0.15) % 0.7),
      y: vt === 0 ? 0.68 : 0.14,
      a: vt === 0 ? 270 : 90,
      profileId: dp.type,
      dmxEnabled: true,
      addr: dp.addr,
      group: dp.group,
      colorRole: dp.role || 'auto',
    }, idx, profileMap);
  });
}

// ---------------------------------------------------------------------------
// Ergonomic Rig Editor Helpers (Snap, Mirror L<->R, Align, Distribute, Auto-Patch)
// ---------------------------------------------------------------------------
export const TRUSS_SNAP_Y = [0.07, 0.14, 0.66, 0.745];

export function snapStageCoords(rawX, rawY, snapEnabled = true) {
  let x = Math.max(0.02, Math.min(0.98, Number(rawX) || 0.5));
  let y = Math.max(0.03, Math.min(0.92, Number(rawY) || 0.5));
  if (!snapEnabled) return { x, y };

  if (Math.abs(x - 0.5) < 0.018) x = 0.5;
  else x = Math.round(x / 0.025) * 0.025;

  let snappedY = false;
  for (const gy of TRUSS_SNAP_Y) {
    if (Math.abs(y - gy) < 0.018) {
      y = gy;
      snappedY = true;
      break;
    }
  }
  if (!snappedY) y = Math.round(y / 0.025) * 0.025;

  return {
    x: Number(Math.max(0.02, Math.min(0.98, x)).toFixed(4)),
    y: Number(Math.max(0.03, Math.min(0.92, y)).toFixed(4)),
  };
}

export function mirrorFixtureLR(src, rigFixtures = [], profileMap = {}) {
  const chCount = profileChannelCount(profileMap[src.profileId]);
  const nextAddr = findNextFreeAddress(rigFixtures, profileMap, chCount, src.universe || 0);
  const mx = Number(Math.max(0.02, Math.min(0.98, 1 - src.x)).toFixed(4));
  const ma = ((180 - (Number(src.a) || 90)) % 360 + 360) % 360;

  let mName = String(src.name || 'Fixture');
  if (/\blinks\b/i.test(mName)) mName = mName.replace(/\blinks\b/i, 'Rechts');
  else if (/\brechts\b/i.test(mName)) mName = mName.replace(/\brechts\b/i, 'Links');
  else if (/\bleft\b/i.test(mName)) mName = mName.replace(/\bleft\b/i, 'Right');
  else if (/\bright\b/i.test(mName)) mName = mName.replace(/\bright\b/i, 'Left');
  else if (/\(L\)/i.test(mName)) mName = mName.replace(/\(L\)/i, '(R)');
  else if (/\(R\)/i.test(mName)) mName = mName.replace(/\(R\)/i, '(L)');
  else mName = `${mName} (${mx >= 0.5 ? 'R' : 'L'})`;

  return normalizeFixtureInstance({
    ...src,
    id: `fx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: mName,
    x: mx,
    a: Math.round(ma),
    addr: src.dmxEnabled ? nextAddr : src.addr,
    panRange: Array.isArray(src.panRange) ? [...src.panRange] : [0, 100],
    tiltRange: Array.isArray(src.tiltRange) ? [...src.tiltRange] : [0, 100],
  }, rigFixtures.length, profileMap);
}

export function autoPatchRig(rigFixtures = [], profileMap = {}, startAddr = 1) {
  const byUniv = new Map();
  for (const fx of rigFixtures) {
    if (!fx || !fx.dmxEnabled) continue;
    const u = Number(fx.universe) || 0;
    if (!byUniv.has(u)) byUniv.set(u, []);
    byUniv.get(u).push(fx);
  }
  let patchedCount = 0;
  for (const list of byUniv.values()) {
    list.sort((a, b) => (Number(a.addr) || 1) - (Number(b.addr) || 1) || (a.x - b.x));
    let cursor = Math.max(1, Number(startAddr) || 1);
    for (const fx of list) {
      const chCount = profileChannelCount(profileMap[fx.profileId]);
      if (cursor + chCount - 1 > 512) cursor = Math.max(1, 513 - chCount);
      fx.addr = cursor;
      cursor += chCount;
      patchedCount++;
    }
  }
  return patchedCount;
}

function sameTypeGroup(a, b) {
  const ga = (a.t === 0 || a.t === 9) ? 'mh' : String(a.t);
  const gb = (b.t === 0 || b.t === 9) ? 'mh' : String(b.t);
  return ga === gb;
}

export function alignFixturesY(rigFixtures = [], targetFixture) {
  if (!targetFixture) return 0;
  let count = 0;
  for (const fx of rigFixtures) {
    if (sameTypeGroup(fx, targetFixture)) {
      fx.y = targetFixture.y;
      count++;
    }
  }
  return count;
}

export function distributeFixturesX(rigFixtures = [], targetFixture) {
  if (!targetFixture) return 0;
  const peers = rigFixtures.filter(fx => sameTypeGroup(fx, targetFixture));
  if (peers.length < 2) return 0;
  peers.sort((a, b) => a.x - b.x);
  let left = peers[0].x;
  let right = peers[peers.length - 1].x;
  if (right - left < 0.08) {
    left = 0.16;
    right = 0.84;
  } else {
    // Make bounds symmetric around 0.5 when close to symmetric
    const margin = Math.max(0.08, Math.min(0.42, (left + (1 - right)) * 0.5));
    left = margin;
    right = 1 - margin;
  }
  for (let i = 0; i < peers.length; i++) {
    const t = i / (peers.length - 1);
    peers[i].x = Number((left + t * (right - left)).toFixed(4));
  }
  return peers.length;
}

export const BUILDER_TEMPLATES = [
  {
    id: 'tpl_rgbw_par',
    manufacturer: 'Template',
    name: 'RGBW LED PAR (5ch)',
    category: 'wash',
    visualType: 1,
    channels: [{ role: 'dimmer' }, { role: 'r' }, { role: 'g' }, { role: 'b' }, { role: 'w' }],
  },
  {
    id: 'tpl_mh_8ch',
    manufacturer: 'Template',
    name: 'Moving Head RGBW (8ch)',
    category: 'head',
    visualType: 0,
    channels: [
      { role: 'pan' }, { role: 'tilt' }, { role: 'dimmer' }, { role: 'strobe' },
      { role: 'r' }, { role: 'g' }, { role: 'b' }, { role: 'w' },
    ],
  },
  {
    id: 'tpl_mh_14ch',
    manufacturer: 'Template',
    name: 'Moving Head 16-bit Spot (14ch)',
    category: 'head',
    visualType: 9,
    channels: [
      { role: 'pan' }, { role: 'pan_fine' }, { role: 'tilt' }, { role: 'tilt_fine' },
      { role: 'speed' }, { role: 'dimmer' }, { role: 'strobe' }, { role: 'color_wheel' },
      { role: 'gobo' }, { role: 'r' }, { role: 'g' }, { role: 'b' }, { role: 'w' }, { role: 'fixed', value: 0 },
    ],
  },
  {
    id: 'tpl_bar_4seg',
    manufacturer: 'Template',
    name: 'LED Bar 4-Segment (12ch)',
    category: 'bars',
    visualType: 4,
    channels: [
      { role: 'seg_r', segment: 0 }, { role: 'seg_g', segment: 0 }, { role: 'seg_b', segment: 0 },
      { role: 'seg_r', segment: 1 }, { role: 'seg_g', segment: 1 }, { role: 'seg_b', segment: 1 },
      { role: 'seg_r', segment: 2 }, { role: 'seg_g', segment: 2 }, { role: 'seg_b', segment: 2 },
      { role: 'seg_r', segment: 3 }, { role: 'seg_g', segment: 3 }, { role: 'seg_b', segment: 3 },
    ],
  },
  {
    id: 'tpl_strobe_3ch',
    manufacturer: 'Template',
    name: 'LED Strobe (3ch)',
    category: 'strobe',
    visualType: 2,
    channels: [{ role: 'dimmer' }, { role: 'strobe' }, { role: 'fixed', value: 0 }],
  },
  {
    id: 'tpl_halogen_2ch',
    manufacturer: 'Template',
    name: 'Halogen Blinder L/R (2ch)',
    category: 'strobe',
    visualType: 12,
    channels: [{ role: 'halogen_dim' }, { role: 'halogen_dim_2' }],
  },
];
