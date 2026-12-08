/**
 * TAKTLUX — Server Paths, Defaults, MIME Types & Built-in Fixtures Loader
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppConfig, EffectRecord, FixtureProfile } from '../types/models.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const PORT = Number(process.env.PORT || 8765);
export const HOST = process.env.HOST || '0.0.0.0';
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const DATA_DIR = process.env.TAKTLUX_DATA_DIR
  ? path.resolve(process.env.TAKTLUX_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
export const FIXTURES_DIR = path.join(ROOT_DIR, 'fixtures');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
export const DB_FILE = path.join(DATA_DIR, 'taktlux.db');
export const OFL_CACHE_FILE = path.join(DATA_DIR, 'ofl-index-cache.json');
export const REQUIRE_AUTH_ENV = /^(1|true|yes)$/i.test(String(process.env.TAKTLUX_REQUIRE_AUTH || ''));
export const EXTRA_ALLOWED_ORIGINS = new Set(
  String(process.env.TAKTLUX_ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);
export const MAX_WS_PAYLOAD_BYTES = 8 * 1024 * 1024;

if (!fs.existsSync(DATA_DIR)) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}
}

export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

export function loadBuiltinFixtures(): Record<string, FixtureProfile> {
  const map: Record<string, FixtureProfile> = {};
  if (!fs.existsSync(FIXTURES_DIR)) return map;
  try {
    const files = fs.readdirSync(FIXTURES_DIR).filter(f => f.endsWith('.json')).sort();
    for (const file of files) {
      const parsed = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (item && item.id && Array.isArray(item.channels)) {
          map[item.id] = { ...item, builtin: true };
        }
      }
    }
  } catch (err: any) {
    console.warn('[fixtures] error loading builtin fixtures:', err?.message || err);
  }
  return map;
}

export function defaultEffects(): EffectRecord[] {
  return [
    {
      id: 'fx_circle_smooth',
      name: 'Kreis Smooth',
      category: 'movement',
      pattern: 'circle',
      speed: 0.45,
      size: 0.35,
      spread: 0.25,
      params: { mirrorLR: true },
      builtin: true,
    },
    {
      id: 'fx_figure8_wide',
      name: 'Acht (Figure-8)',
      category: 'movement',
      pattern: 'figure8',
      speed: 0.55,
      size: 0.45,
      spread: 0.30,
      params: { mirrorLR: true },
      builtin: true,
    },
    {
      id: 'fx_tilt_wave',
      name: 'Tilt-Welle',
      category: 'movement',
      pattern: 'tilt_wave',
      speed: 0.60,
      size: 0.40,
      spread: 0.40,
      params: {},
      builtin: true,
    },
    {
      id: 'fx_strobe_burst',
      name: 'LED White Strobe',
      category: 'strobe',
      pattern: 'white_burst',
      speed: 1.0,
      size: 1.0,
      spread: 0.0,
      params: { protectHalogen: true },
      builtin: true,
    },
    {
      id: 'fx_color_chase',
      name: 'Dual Color Chase',
      category: 'color',
      pattern: 'ab_chase',
      speed: 0.50,
      size: 1.0,
      spread: 0.50,
      params: { pureRgbw: true },
      builtin: true,
    },
  ];
}

export function defaultConfig(): AppConfig {
  return {
    os2l: { enabled: false, host: '127.0.0.1', port: 5000 },
    artnet: { enabled: false, host: '255.255.255.255', port: 6454, universe: 0 },
    sacn: { enabled: false, host: '', port: 5568, universe: 1, priority: 100 },
    usbdmx: { enabled: false, port: '', protocol: 'open_dmx' },
    midi: {
      enabled: false,
      portName: '',
      channel: 1,
      sendClock: true,
      sendPresets: true,
      sendDimmers: true,
      notes: {
        chill: 36,
        groove: 37,
        energy: 38,
        buildup: 39,
        drop: 40,
        strobe: 41,
        blinder: 42,
        blackout: 43,
      },
      cc: {
        master: 1,
        heads: 2,
        wash: 3,
        bars: 4,
        strobe: 5,
      },
    },
    dmxPatch: [],
    show: {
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
    },
    customFixtures: null,
    rigFixtures: [],
    savedRigs: {},
    customProfiles: {},
    liveCues: null,
    deskScenes: null,
    effects: defaultEffects(),
    logoUrl: '',
    security: {
      enabled: true,
      requireLocal: false,
      pin: '',
      token: '',
    },
  };
}

export function mergeConfigDefaults(loaded: Partial<AppConfig> | null | undefined): AppConfig {
  const def = defaultConfig();
  const src = (loaded && typeof loaded === 'object') ? loaded : {};
  return {
    ...def,
    ...src,
    os2l: { ...def.os2l, ...(src.os2l || {}) },
    artnet: { ...def.artnet, ...(src.artnet || {}) },
    sacn: { ...def.sacn, ...(src.sacn || {}) },
    usbdmx: { ...def.usbdmx, ...(src.usbdmx || {}) },
    midi: {
      ...def.midi,
      ...(src.midi || {}),
      notes: { ...def.midi.notes, ...(src.midi?.notes || {}) },
      cc: { ...def.midi.cc, ...(src.midi?.cc || {}) },
    },
    show: { ...def.show, ...(src.show || {}) },
    security: { ...def.security, ...(src.security || {}) },
  };
}

export function getPublicConfig(appConfig: AppConfig): Omit<AppConfig, 'security'> & { security: { enabled: boolean; requireLocal: boolean } } {
  const { security, ...rest } = appConfig;
  return {
    ...rest,
    security: {
      enabled: Boolean(security?.enabled),
      requireLocal: Boolean(REQUIRE_AUTH_ENV || security?.requireLocal),
    },
  };
}
