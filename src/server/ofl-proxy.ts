/**
 * TAKTLUX — Open Fixture Library (GitHub) Live Search, Direct Import Proxy & Disk Cache
 */

import fs from 'node:fs';
import { OFL_CACHE_FILE } from './config.ts';

const OFL_RAW_BASE = 'https://raw.githubusercontent.com/OpenLightingProject/open-fixture-library/master';
const OFL_TREE_API = 'https://api.github.com/repos/OpenLightingProject/open-fixture-library/git/trees/master?recursive=1';
const OFL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface OflIndexEntry {
  key: string;
  manufacturerKey: string;
  manufacturerName: string;
  fixtureKey: string;
  name: string;
  searchHay: string;
}

export interface OflIndexData {
  cachedAt: number;
  manufacturersMap: Record<string, string>;
  manufacturers: Array<{ key: string; name: string; count: number }>;
  fixtures: OflIndexEntry[];
  stale?: boolean;
  warning?: string;
}

let oflIndexCache: OflIndexData | null = null;
let oflIndexPromise: Promise<OflIndexData> | null = null;
const oflFixtureJsonCache = new Map<string, Record<string, unknown>>();

function formatOflSlug(slug: string): string {
  return String(slug || '')
    .split('-')
    .filter(Boolean)
    .map(w => (/^\d/.test(w) || w.length <= 2) ? w.toUpperCase() : (w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

function loadOflDiskCache(): OflIndexData | null {
  try {
    if (!fs.existsSync(OFL_CACHE_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(OFL_CACHE_FILE, 'utf8'));
    if (raw && Array.isArray(raw.fixtures) && Array.isArray(raw.manufacturers) && raw.manufacturersMap) {
      return raw as OflIndexData;
    }
  } catch (_) {}
  return null;
}

function saveOflDiskCache(data: OflIndexData): void {
  try {
    fs.writeFileSync(OFL_CACHE_FILE, JSON.stringify(data));
  } catch (err: any) {
    console.warn('[ofl] failed to persist cache:', err?.message || err);
  }
}

async function fetchOflJson(url: string): Promise<any> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'TaktLux-DMX-Controller',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} (${res.statusText || 'Fetch error'})`);
  }
  return res.json();
}

export async function getOflIndex(forceRefresh = false): Promise<OflIndexData> {
  if (!oflIndexCache) {
    oflIndexCache = loadOflDiskCache();
  }
  const isFresh = oflIndexCache && (Date.now() - (oflIndexCache.cachedAt || 0) < OFL_CACHE_TTL_MS);
  if (!forceRefresh && isFresh && oflIndexCache) {
    return { ...oflIndexCache, stale: false };
  }
  if (oflIndexPromise) return oflIndexPromise;

  oflIndexPromise = (async () => {
    try {
      const [mfrsRaw, treeRaw] = await Promise.all([
        fetchOflJson(`${OFL_RAW_BASE}/fixtures/manufacturers.json`),
        fetchOflJson(OFL_TREE_API),
      ]);

      const manufacturersMap: Record<string, string> = {};
      for (const [k, v] of Object.entries(mfrsRaw || {})) {
        if (k.startsWith('$') || !v || typeof v !== 'object') continue;
        manufacturersMap[k] = String((v as any).name || formatOflSlug(k));
      }

      const fixtures: OflIndexEntry[] = [];
      const counts = new Map<string, number>();
      const tree = Array.isArray(treeRaw?.tree) ? treeRaw.tree : [];
      for (const item of tree) {
        if (!item || item.type !== 'blob' || typeof item.path !== 'string') continue;
        const m = item.path.match(/^fixtures\/([a-z0-9-]+)\/([a-z0-9-]+)\.json$/i);
        if (!m) continue;
        const mfrKey = m[1];
        const fixKey = m[2];
        const mfrName = manufacturersMap[mfrKey] || formatOflSlug(mfrKey);
        const name = formatOflSlug(fixKey);
        fixtures.push({
          key: `${mfrKey}/${fixKey}`,
          manufacturerKey: mfrKey,
          manufacturerName: mfrName,
          fixtureKey: fixKey,
          name,
          searchHay: `${mfrName} ${mfrKey} ${name} ${fixKey}`.toLowerCase(),
        });
        counts.set(mfrKey, (counts.get(mfrKey) || 0) + 1);
      }

      fixtures.sort((a, b) =>
        a.manufacturerName.localeCompare(b.manufacturerName) || a.name.localeCompare(b.name)
      );

      const manufacturers = Array.from(counts.entries())
        .map(([key, count]) => ({
          key,
          name: manufacturersMap[key] || formatOflSlug(key),
          count,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      oflIndexCache = {
        cachedAt: Date.now(),
        manufacturersMap,
        manufacturers,
        fixtures,
      };
      saveOflDiskCache(oflIndexCache);
      return { ...oflIndexCache, stale: false };
    } catch (err: any) {
      if (oflIndexCache) {
        console.warn('[ofl] refresh failed, serving cached catalog:', err?.message || err);
        return { ...oflIndexCache, stale: true, warning: err?.message || String(err) };
      }
      throw err;
    } finally {
      oflIndexPromise = null;
    }
  })();

  return oflIndexPromise;
}

export function searchOflIndex(index: OflIndexData, query = '', mfr = '', limit = 60) {
  const q = String(query || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const mfrFilter = String(mfr || '').trim().toLowerCase();

  const matches: Array<{ fx: OflIndexEntry; score: number }> = [];
  for (const fx of (index.fixtures || [])) {
    if (mfrFilter && fx.manufacturerKey !== mfrFilter) continue;
    if (tokens.length) {
      let ok = true;
      for (const tok of tokens) {
        if (!fx.searchHay.includes(tok)) { ok = false; break; }
      }
      if (!ok) continue;
    }
    let score = 0;
    if (q) {
      const lowName = fx.name.toLowerCase();
      const lowMfr = fx.manufacturerName.toLowerCase();
      const lowFull = `${lowMfr} ${lowName}`;
      if (lowName === q || lowFull === q) score += 100;
      else if (lowName.startsWith(q) || lowFull.startsWith(q)) score += 50;
      else if (lowName.includes(q)) score += 25;
      if (tokens.length && lowMfr.startsWith(tokens[0])) score += 10;
    }
    matches.push({ fx, score });
  }

  if (q) {
    matches.sort((a, b) =>
      b.score - a.score
      || a.fx.manufacturerName.localeCompare(b.fx.manufacturerName)
      || a.fx.name.localeCompare(b.fx.name)
    );
  }

  const totalMatches = matches.length;
  const results = matches.slice(0, limit).map(({ fx }) => ({
    key: fx.key,
    manufacturerKey: fx.manufacturerKey,
    manufacturerName: fx.manufacturerName,
    fixtureKey: fx.fixtureKey,
    name: fx.name,
  }));

  return { totalMatches, results };
}

export async function fetchOflFixtureByKey(rawKey: string, depth = 0): Promise<Record<string, unknown>> {
  const key = String(rawKey || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/.test(key)) {
    throw new Error('Ungültiger OFL Fixture-Key.');
  }
  if (oflFixtureJsonCache.has(key)) {
    return oflFixtureJsonCache.get(key)!;
  }
  const [mfrKey, fixKey] = key.split('/');
  const data = await fetchOflJson(`${OFL_RAW_BASE}/fixtures/${mfrKey}/${fixKey}.json`);

  if (data && typeof data.redirectTo === 'string' && depth < 2) {
    const targetKey = data.redirectTo.includes('/') ? data.redirectTo : `${mfrKey}/${data.redirectTo}`;
    const redirected = await fetchOflFixtureByKey(targetKey, depth + 1);
    oflFixtureJsonCache.set(key, redirected);
    return redirected;
  }

  let mfrName = oflIndexCache?.manufacturersMap?.[mfrKey];
  if (!mfrName) {
    try {
      const idx = await getOflIndex(false);
      mfrName = idx.manufacturersMap?.[mfrKey];
    } catch (_) {}
  }

  const enriched = {
    ...data,
    manufacturer: data?.manufacturer || mfrName || formatOflSlug(mfrKey),
    oflKey: key,
  };

  if (oflFixtureJsonCache.size > 200) {
    const oldest = oflFixtureJsonCache.keys().next().value;
    if (oldest) oflFixtureJsonCache.delete(oldest);
  }
  oflFixtureJsonCache.set(key, enriched);
  return enriched;
}
