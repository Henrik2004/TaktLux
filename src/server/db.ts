/**
 * TAKTLUX — Local SQLite Database (built-in node:sqlite, WAL mode)
 * Structured relational storage for Cues, Scenes, Effects, Rigs, Fixture Profiles & Settings.
 * Automatically migrates legacy data/config.json on first boot.
 */

import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type {
  AppConfig,
  CueRecord,
  EffectRecord,
  FixtureProfile,
  RigFixture,
  SceneRecord,
} from '../types/models.ts';
import { CONFIG_FILE, DB_FILE, defaultConfig, defaultEffects, mergeConfigDefaults } from './config.ts';

const KV_KEYS = [
  'os2l',
  'artnet',
  'sacn',
  'usbdmx',
  'midi',
  'dmxPatch',
  'show',
  'customFixtures',
  'rigFixtures',
  'logoUrl',
  'security',
] as const;

export class TaktLuxDatabase {
  dbPath: string;
  db: DatabaseSync;

  constructor(dbPath = DB_FILE, legacyJsonPath = CONFIG_FILE) {
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this._initSchema();
    this._migrateFromLegacyJsonIfNeeded(legacyJsonPath);
    this._seedEffectsIfEmpty();
  }

  private _initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kv_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cues (
        id TEXT PRIMARY KEY,
        slot INTEGER NOT NULL,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scenes (
        id TEXT PRIMARY KEY,
        sort_order INTEGER NOT NULL,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS effects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        builtin INTEGER NOT NULL DEFAULT 0,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rigs (
        name TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fixture_profiles (
        id TEXT PRIMARY KEY,
        manufacturer TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  private _migrateFromLegacyJsonIfNeeded(legacyJsonPath: string): void {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM kv_settings').get() as { cnt: number };
    if (row && row.cnt > 0) return;

    if (legacyJsonPath && fs.existsSync(legacyJsonPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(legacyJsonPath, 'utf8'));
        const merged = mergeConfigDefaults(raw);
        this.saveAppConfig(merged);
        return;
      } catch (err: any) {
        console.warn('[db] could not migrate legacy config.json, using defaults:', err?.message || err);
      }
    }
    this.saveAppConfig(defaultConfig());
  }

  private _seedEffectsIfEmpty(): void {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM effects').get() as { cnt: number };
    if (row && row.cnt > 0) return;
    const now = Date.now();
    const stmt = this.db.prepare(
      'INSERT OR REPLACE INTO effects (id, name, category, builtin, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    this._transaction(() => {
      for (const eff of defaultEffects()) {
        stmt.run(eff.id, eff.name, eff.category, eff.builtin ? 1 : 0, JSON.stringify(eff), now);
      }
    });
  }

  private _transaction(fn: () => void): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      fn();
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch (_) {}
      throw err;
    }
  }

  // ---- Key/Value Settings ----
  getSetting<T = unknown>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM kv_settings WHERE key = ?').get(key) as { value: string } | undefined;
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch (_) {
      return fallback;
    }
  }

  setSetting(key: string, value: unknown): void {
    this.db.prepare(
      'INSERT OR REPLACE INTO kv_settings (key, value, updated_at) VALUES (?, ?, ?)'
    ).run(key, JSON.stringify(value ?? null), Date.now());
  }

  // ---- Cues ----
  getCues(): CueRecord[] {
    const rows = this.db.prepare('SELECT id, slot, name, data, updated_at FROM cues ORDER BY slot ASC').all() as Array<{
      id: string;
      slot: number;
      name: string;
      data: string;
      updated_at: number;
    }>;
    return rows.map((r) => {
      try {
        return { ...JSON.parse(r.data), id: r.id, slot: r.slot, name: r.name, updatedAt: r.updated_at };
      } catch (_) {
        return {
          id: r.id,
          slot: r.slot,
          name: r.name,
          palette: -1,
          customColors: ['#ff0066', '#00c8ff', '#ffaa00'],
          customColorCount: 2,
          intensity: 1,
          updatedAt: r.updated_at,
        };
      }
    });
  }

  replaceCues(cues: CueRecord[] | null): CueRecord[] {
    const list = Array.isArray(cues) ? cues : [];
    const now = Date.now();
    const delStmt = this.db.prepare('DELETE FROM cues');
    const insStmt = this.db.prepare(
      'INSERT INTO cues (id, slot, name, data, updated_at) VALUES (?, ?, ?, ?, ?)'
    );
    this._transaction(() => {
      delStmt.run();
      list.forEach((cue, idx) => {
        if (!cue || typeof cue !== 'object') return;
        const id = String(cue.id || `cue_${idx + 1}`);
        const slot = Number.isFinite(cue.slot) ? Number(cue.slot) : idx;
        const name = String(cue.name || `Cue ${idx + 1}`).slice(0, 64);
        const normalized = { ...cue, id, slot, name, updatedAt: now };
        insStmt.run(id, slot, name, JSON.stringify(normalized), now);
      });
    });
    return this.getCues();
  }

  upsertCue(cue: Partial<CueRecord>): CueRecord {
    const now = Date.now();
    const id = String(cue.id || `cue_${Date.now()}`).slice(0, 64);
    const slot = Number.isFinite(cue.slot) ? Number(cue.slot) : this.getCues().length;
    const name = String(cue.name || 'Cue').slice(0, 64);
    const normalized: CueRecord = {
      palette: -1,
      customColors: ['#ff0066', '#00c8ff', '#ffaa00'],
      customColorCount: 2,
      intensity: 1,
      ...cue,
      id,
      slot,
      name,
      updatedAt: now,
    };
    this.db.prepare(
      'INSERT OR REPLACE INTO cues (id, slot, name, data, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, slot, name, JSON.stringify(normalized), now);
    return normalized;
  }

  deleteCue(id: string): boolean {
    const res = this.db.prepare('DELETE FROM cues WHERE id = ?').run(id);
    return Number(res.changes || 0) > 0;
  }

  // ---- Scenes ----
  getScenes(): SceneRecord[] {
    const rows = this.db.prepare('SELECT id, sort_order, name, data, updated_at FROM scenes ORDER BY sort_order ASC').all() as Array<{
      id: string;
      sort_order: number;
      name: string;
      data: string;
      updated_at: number;
    }>;
    return rows.map((r) => {
      try {
        return { ...JSON.parse(r.data), id: r.id, sortOrder: r.sort_order, name: r.name, updatedAt: r.updated_at };
      } catch (_) {
        return { id: r.id, sortOrder: r.sort_order, name: r.name, updatedAt: r.updated_at };
      }
    });
  }

  replaceScenes(scenes: SceneRecord[] | null): SceneRecord[] {
    const list = Array.isArray(scenes) ? scenes : [];
    const now = Date.now();
    const delStmt = this.db.prepare('DELETE FROM scenes');
    const insStmt = this.db.prepare(
      'INSERT INTO scenes (id, sort_order, name, data, updated_at) VALUES (?, ?, ?, ?, ?)'
    );
    this._transaction(() => {
      delStmt.run();
      list.forEach((sc, idx) => {
        if (!sc || typeof sc !== 'object') return;
        const id = String(sc.id || `sc_${idx + 1}`);
        const sortOrder = Number.isFinite(sc.sortOrder) ? Number(sc.sortOrder) : idx;
        const name = String(sc.name || `Szene ${idx + 1}`).slice(0, 64);
        const normalized = { ...sc, id, sortOrder, name, updatedAt: now };
        insStmt.run(id, sortOrder, name, JSON.stringify(normalized), now);
      });
    });
    return this.getScenes();
  }

  upsertScene(scene: Partial<SceneRecord>): SceneRecord {
    const now = Date.now();
    const id = String(scene.id || `sc_${Date.now()}`).slice(0, 64);
    const sortOrder = Number.isFinite(scene.sortOrder) ? Number(scene.sortOrder) : this.getScenes().length;
    const name = String(scene.name || 'Szene').slice(0, 64);
    const normalized: SceneRecord = {
      ...scene,
      id,
      sortOrder,
      name,
      updatedAt: now,
    };
    this.db.prepare(
      'INSERT OR REPLACE INTO scenes (id, sort_order, name, data, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, sortOrder, name, JSON.stringify(normalized), now);
    return normalized;
  }

  deleteScene(id: string): boolean {
    const res = this.db.prepare('DELETE FROM scenes WHERE id = ?').run(id);
    return Number(res.changes || 0) > 0;
  }

  // ---- Effects ----
  getEffects(): EffectRecord[] {
    const rows = this.db.prepare('SELECT id, name, category, builtin, data, updated_at FROM effects ORDER BY builtin DESC, name ASC').all() as Array<{
      id: string;
      name: string;
      category: string;
      builtin: number;
      data: string;
      updated_at: number;
    }>;
    return rows.map((r) => {
      try {
        return {
          ...JSON.parse(r.data),
          id: r.id,
          name: r.name,
          category: r.category,
          builtin: Boolean(r.builtin),
          updatedAt: r.updated_at,
        };
      } catch (_) {
        return {
          id: r.id,
          name: r.name,
          category: 'custom',
          pattern: 'circle',
          speed: 0.5,
          size: 0.4,
          spread: 0.25,
          params: {},
          builtin: Boolean(r.builtin),
          updatedAt: r.updated_at,
        };
      }
    });
  }

  upsertEffect(eff: Partial<EffectRecord>): EffectRecord {
    const now = Date.now();
    const rawId = String(eff.id || `fx_${Date.now()}`).toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 64);
    const validCats = new Set(['movement', 'color', 'strobe', 'backdrop', 'custom']);
    const category = validCats.has(String(eff.category)) ? (eff.category as EffectRecord['category']) : 'custom';
    const normalized: EffectRecord = {
      id: rawId,
      name: String(eff.name || rawId).slice(0, 80),
      category,
      pattern: String(eff.pattern || 'circle').slice(0, 64),
      speed: Number.isFinite(eff.speed) ? Number(eff.speed) : 0.5,
      size: Number.isFinite(eff.size) ? Number(eff.size) : 0.4,
      spread: Number.isFinite(eff.spread) ? Number(eff.spread) : 0.25,
      params: (eff.params && typeof eff.params === 'object' && !Array.isArray(eff.params)) ? eff.params : {},
      builtin: Boolean(eff.builtin),
      updatedAt: now,
    };
    this.db.prepare(
      'INSERT OR REPLACE INTO effects (id, name, category, builtin, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(normalized.id, normalized.name, normalized.category, normalized.builtin ? 1 : 0, JSON.stringify(normalized), now);
    return normalized;
  }

  deleteEffect(id: string): boolean {
    const res = this.db.prepare('DELETE FROM effects WHERE id = ? AND builtin = 0').run(id);
    return Number(res.changes || 0) > 0;
  }

  // ---- Saved Rigs ----
  getRigs(): Record<string, RigFixture[]> {
    const rows = this.db.prepare('SELECT name, data FROM rigs ORDER BY name ASC').all() as Array<{ name: string; data: string }>;
    const out: Record<string, RigFixture[]> = {};
    for (const r of rows) {
      try {
        const parsed = JSON.parse(r.data);
        if (Array.isArray(parsed)) out[r.name] = parsed;
      } catch (_) {}
    }
    return out;
  }

  replaceRigs(savedRigs: Record<string, RigFixture[]>): void {
    const now = Date.now();
    const delStmt = this.db.prepare('DELETE FROM rigs');
    const insStmt = this.db.prepare('INSERT INTO rigs (name, data, updated_at) VALUES (?, ?, ?)');
    this._transaction(() => {
      delStmt.run();
      for (const [name, list] of Object.entries(savedRigs || {})) {
        if (!name || !Array.isArray(list)) continue;
        insStmt.run(name.slice(0, 80), JSON.stringify(list), now);
      }
    });
  }

  // ---- Custom Fixture Profiles ----
  getCustomProfiles(): Record<string, FixtureProfile> {
    const rows = this.db.prepare('SELECT id, data FROM fixture_profiles ORDER BY name ASC').all() as Array<{ id: string; data: string }>;
    const out: Record<string, FixtureProfile> = {};
    for (const r of rows) {
      try {
        out[r.id] = JSON.parse(r.data);
      } catch (_) {}
    }
    return out;
  }

  upsertCustomProfile(profile: FixtureProfile): FixtureProfile {
    const now = Date.now();
    this.db.prepare(
      'INSERT OR REPLACE INTO fixture_profiles (id, manufacturer, name, category, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(profile.id, profile.manufacturer, profile.name, profile.category, JSON.stringify(profile), now);
    return profile;
  }

  deleteCustomProfile(id: string): boolean {
    const res = this.db.prepare('DELETE FROM fixture_profiles WHERE id = ?').run(id);
    return Number(res.changes || 0) > 0;
  }

  replaceCustomProfiles(profiles: Record<string, FixtureProfile>): void {
    const now = Date.now();
    const delStmt = this.db.prepare('DELETE FROM fixture_profiles');
    const insStmt = this.db.prepare(
      'INSERT INTO fixture_profiles (id, manufacturer, name, category, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    this._transaction(() => {
      delStmt.run();
      for (const [id, prof] of Object.entries(profiles || {})) {
        if (!prof || typeof prof !== 'object') continue;
        insStmt.run(
          id,
          String(prof.manufacturer || 'Custom').slice(0, 64),
          String(prof.name || id).slice(0, 96),
          String(prof.category || 'wash'),
          JSON.stringify(prof),
          now
        );
      }
    });
  }

  // ---- Full AppConfig Facade (100% backward compatible with existing API & tests) ----
  loadAppConfig(): AppConfig {
    const def = defaultConfig();
    const loaded: Partial<AppConfig> = {};
    const defRec = def as unknown as Record<string, unknown>;
    for (const key of KV_KEYS) {
      (loaded as Record<string, unknown>)[key] = this.getSetting(key, defRec[key]);
    }
    const cues = this.getCues();
    const scenes = this.getScenes();
    loaded.liveCues = cues.length ? cues : null;
    loaded.deskScenes = scenes.length ? scenes : null;
    loaded.effects = this.getEffects();
    loaded.savedRigs = this.getRigs();
    loaded.customProfiles = this.getCustomProfiles();
    return mergeConfigDefaults(loaded);
  }

  saveAppConfig(cfg: AppConfig): void {
    const now = Date.now();
    const kvStmt = this.db.prepare('INSERT OR REPLACE INTO kv_settings (key, value, updated_at) VALUES (?, ?, ?)');
    const cfgRec = cfg as unknown as Record<string, unknown>;
    this._transaction(() => {
      for (const key of KV_KEYS) {
        kvStmt.run(key, JSON.stringify(cfgRec[key] ?? null), now);
      }
    });
    if (Array.isArray(cfg.liveCues)) {
      this.replaceCues(cfg.liveCues);
    }
    const scenesList = Array.isArray(cfg.deskScenes)
      ? cfg.deskScenes
      : (Array.isArray(cfg.concertScenes) ? cfg.concertScenes : null);
    if (scenesList) {
      this.replaceScenes(scenesList);
    }
    if (cfg.savedRigs && typeof cfg.savedRigs === 'object') {
      this.replaceRigs(cfg.savedRigs);
    }
    if (cfg.customProfiles && typeof cfg.customProfiles === 'object') {
      this.replaceCustomProfiles(cfg.customProfiles);
    }
  }

  close(): void {
    try { this.db.close(); } catch (_) {}
  }
}
