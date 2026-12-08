/**
 * TAKTLUX — Modular HTTP Request Router
 * Covers Security/Origin checks, PIN/QR-Token Auth, SQLite CRUD (/api/cues, /api/scenes, /api/effects),
 * Node Engine API (/api/engine/*), Fixtures/OFL Proxy, Project Export/Import, and Static Assets.
 */

import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type { AppConfig, FixtureProfile } from '../types/models.ts';
import { DATA_DIR, MIME, PORT, PUBLIC_DIR, REQUIRE_AUTH_ENV, getPublicConfig } from './config.ts';
import type { TaktLuxDatabase } from './db.ts';
import type { ServerEngineHost } from './engine-host.ts';
import { fetchOflFixtureByKey, getOflIndex, searchOflIndex } from './ofl-proxy.ts';
import {
  type AuthManager,
  generatePin,
  generateToken,
  isAllowedOrigin,
  isLocalAddress,
  safeEqual,
  setSecurityHeaders,
} from './security.ts';
import type { WsHub } from './ws-hub.ts';

export interface HttpRouterContext {
  getConfig: () => AppConfig;
  setConfig: (next: AppConfig) => void;
  saveConfig: () => void;
  builtinProfiles: Record<string, FixtureProfile>;
  db: TaktLuxDatabase;
  auth: AuthManager;
  wsHub: WsHub;
  engineHost: ServerEngineHost;
}

function readBody(req: http.IncomingMessage, maxBytes = 8 * 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown, extraHeaders: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(payload));
}

export function createHttpHandler(ctx: HttpRouterContext) {
  return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    try {
      setSecurityHeaders(res);

      let urlObj: URL;
      try {
        urlObj = new URL(req.url || '/', `http://${req.headers.host || `localhost:${PORT}`}`);
      } catch (_) {
        sendJson(res, 400, { ok: false, error: 'Ungültige Anfrage-URL.' });
        return;
      }

      const pathname = urlObj.pathname;
      const method = (req.method || 'GET').toUpperCase();
      const isStateChanging = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';

      // 1. Strict Origin / Referer / Fetch Metadata Validation
      if (req.headers.origin !== undefined) {
        if (!isAllowedOrigin(req.headers.origin, req)) {
          sendJson(res, 403, { ok: false, error: 'Fremde Herkunft (Origin) abgewiesen.' });
          return;
        }
      } else if (isStateChanging && req.headers.referer) {
        let refOrigin = '';
        try { refOrigin = new URL(req.headers.referer).origin; } catch (_) {}
        if (!refOrigin || !isAllowedOrigin(refOrigin, req)) {
          sendJson(res, 403, { ok: false, error: 'Fremde Herkunft (Referer) abgewiesen.' });
          return;
        }
      }

      const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      const fetchMode = String(req.headers['sec-fetch-mode'] || '').toLowerCase();
      if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
        const isSafeNavigation = method === 'GET' && fetchMode === 'navigate' && !pathname.startsWith('/api/') && !pathname.startsWith('/data/');
        if (!isSafeNavigation) {
          sendJson(res, 403, { ok: false, error: 'Cross-Site-Anfrage abgewiesen.' });
          return;
        }
      }

      if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      // 2. QR-Code / Link Token Exchange -> HttpOnly session cookie + clean 302 redirect
      if (method === 'GET' && urlObj.searchParams.has('token') && (pathname === '/' || pathname === '/backdrop' || pathname === '/wall' || pathname === '/visual')) {
        const ip = ctx.auth.getClientIp(req);
        const rawToken = String(urlObj.searchParams.get('token') || '').trim();
        const cleanParams = new URLSearchParams(urlObj.searchParams);
        cleanParams.delete('token');
        const cleanQs = cleanParams.toString();
        const redirectTo = cleanQs ? `${pathname}?${cleanQs}` : pathname;

        if (ctx.auth.isRateLimited(ip)) {
          res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('Zu viele Fehlversuche. Bitte kurz warten.');
          return;
        }

        const headers: Record<string, string> = {
          Location: redirectTo,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        };
        if (rawToken && safeEqual(rawToken, ctx.auth.getActiveToken())) {
          ctx.auth.clearAuthFailures(ip);
          headers['Set-Cookie'] = ctx.auth.createSessionCookie(req);
        } else if (rawToken) {
          ctx.auth.recordAuthFailure(ip);
        }
        res.writeHead(302, headers);
        res.end();
        return;
      }

      // 3. Public Auth Endpoints
      if (pathname === '/api/auth/status' && method === 'GET') {
        const authenticated = ctx.auth.isRequestAuthenticated(req);
        const cfg = ctx.getConfig();
        const payload: Record<string, unknown> = {
          enabled: Boolean(cfg.security?.enabled),
          requireLocal: Boolean(REQUIRE_AUTH_ENV || cfg.security?.requireLocal),
          authRequired: ctx.auth.isAuthRequiredForReq(req),
          authenticated,
          isLocal: isLocalAddress(req.socket?.remoteAddress || ''),
        };
        if (authenticated) {
          payload.pin = ctx.auth.getActivePin();
          payload.token = ctx.auth.getActiveToken();
        }
        sendJson(res, 200, payload, { 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const ip = ctx.auth.getClientIp(req);
        if (ctx.auth.isRateLimited(ip)) {
          sendJson(res, 429, { ok: false, error: 'Zu viele Fehlversuche. Bitte kurz warten.' }, { 'Cache-Control': 'no-store' });
          return;
        }
        let body: any;
        try {
          body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8'));
        } catch (_) {
          sendJson(res, 400, { ok: false, error: 'Ungültiges JSON.' });
          return;
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          sendJson(res, 400, { ok: false, error: 'Ungültige Anfrage.' });
          return;
        }
        const submittedPin = String(body.pin || '').replace(/\s+/g, '');
        const submittedToken = String(body.token || '').trim();
        const valid = (submittedPin && safeEqual(submittedPin, ctx.auth.getActivePin()))
          || (submittedToken && safeEqual(submittedToken, ctx.auth.getActiveToken()));
        if (!valid) {
          ctx.auth.recordAuthFailure(ip);
          sendJson(res, 401, { ok: false, error: 'Ungültiger PIN oder Token.' }, { 'Cache-Control': 'no-store' });
          return;
        }
        ctx.auth.clearAuthFailures(ip);
        sendJson(res, 200, { ok: true }, {
          'Cache-Control': 'no-store',
          'Set-Cookie': ctx.auth.createSessionCookie(req),
        });
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        sendJson(res, 200, { ok: true }, {
          'Cache-Control': 'no-store',
          'Set-Cookie': ctx.auth.clearSessionCookie(req),
        });
        return;
      }

      // 4. Enforce PIN / Token Authentication for all protected /api/* and /data/* routes
      if ((pathname.startsWith('/api/') || pathname.startsWith('/data/')) && !ctx.auth.isRequestAuthenticated(req)) {
        sendJson(res, 401, { ok: false, authRequired: true, error: 'Zugriff geschützt — bitte PIN eingeben oder QR-Code scannen.' }, { 'Cache-Control': 'no-store' });
        return;
      }

      const appConfig = ctx.getConfig();

      // 5. Auth Management Endpoints
      if (pathname === '/api/auth/rotate' && method === 'POST') {
        appConfig.security.pin = generatePin();
        appConfig.security.token = generateToken();
        ctx.saveConfig();
        ctx.auth.clearAllSessions();
        ctx.wsHub.disconnectUnauthenticatedClients();
        ctx.wsHub.broadcastStatus();
        const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
        if (ctx.auth.isAuthRequiredForReq(req)) {
          headers['Set-Cookie'] = ctx.auth.createSessionCookie(req);
        }
        sendJson(res, 200, { ok: true, pin: ctx.auth.getActivePin(), token: ctx.auth.getActiveToken(), enabled: Boolean(appConfig.security.enabled) }, headers);
        return;
      }

      if (pathname === '/api/auth/config' && method === 'POST') {
        let body: any;
        try {
          body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8'));
        } catch (_) {
          sendJson(res, 400, { ok: false, error: 'Ungültiges JSON.' });
          return;
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          sendJson(res, 400, { ok: false, error: 'Ungültige Anfrage.' });
          return;
        }
        if (typeof body.enabled === 'boolean') appConfig.security.enabled = body.enabled;
        if (typeof body.requireLocal === 'boolean' && isLocalAddress(req.socket?.remoteAddress || '')) {
          appConfig.security.requireLocal = body.requireLocal;
        }
        ctx.saveConfig();
        if (appConfig.security.enabled) {
          ctx.auth.clearAllSessions();
          ctx.wsHub.disconnectUnauthenticatedClients();
        }
        ctx.wsHub.broadcastStatus();
        sendJson(res, 200, {
          ok: true,
          enabled: Boolean(appConfig.security.enabled),
          requireLocal: Boolean(REQUIRE_AUTH_ENV || appConfig.security.requireLocal),
          pin: ctx.auth.getActivePin(),
          token: ctx.auth.getActiveToken(),
        }, { 'Cache-Control': 'no-store' });
        return;
      }

      // 6. Structured Database Endpoints: Cues, Scenes, Effects
      if (pathname === '/api/cues' && method === 'GET') {
        sendJson(res, 200, { ok: true, cues: ctx.db.getCues() });
        return;
      }
      if (pathname === '/api/cues' && method === 'POST') {
        try {
          const body = JSON.parse((await readBody(req)).toString('utf8'));
          if (Array.isArray(body?.cues)) {
            const cues = ctx.db.replaceCues(body.cues);
            appConfig.liveCues = cues;
            sendJson(res, 200, { ok: true, cues });
          } else if (body && typeof body === 'object' && !Array.isArray(body)) {
            const cue = ctx.db.upsertCue(body.cue || body);
            appConfig.liveCues = ctx.db.getCues();
            sendJson(res, 200, { ok: true, cue, cues: appConfig.liveCues });
          } else {
            throw new Error('Ungültige Cue-Daten.');
          }
        } catch (err: any) {
          sendJson(res, 400, { ok: false, error: err?.message || 'Ungültige Anfrage.' });
        }
        return;
      }
      if (pathname.startsWith('/api/cues/') && method === 'DELETE') {
        let id: string;
        try { id = decodeURIComponent(pathname.slice('/api/cues/'.length)); } catch (_) {
          sendJson(res, 400, { ok: false, error: 'Ungültige Cue-ID.' });
          return;
        }
        ctx.db.deleteCue(id);
        appConfig.liveCues = ctx.db.getCues();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/scenes' && method === 'GET') {
        sendJson(res, 200, { ok: true, scenes: ctx.db.getScenes() });
        return;
      }
      if (pathname === '/api/scenes' && method === 'POST') {
        try {
          const body = JSON.parse((await readBody(req)).toString('utf8'));
          if (Array.isArray(body?.scenes)) {
            const scenes = ctx.db.replaceScenes(body.scenes);
            appConfig.deskScenes = scenes;
            ctx.engineHost.syncFromConfig();
            sendJson(res, 200, { ok: true, scenes });
          } else if (body && typeof body === 'object' && !Array.isArray(body)) {
            const scene = ctx.db.upsertScene(body.scene || body);
            appConfig.deskScenes = ctx.db.getScenes();
            ctx.engineHost.syncFromConfig();
            sendJson(res, 200, { ok: true, scene, scenes: appConfig.deskScenes });
          } else {
            throw new Error('Ungültige Szenen-Daten.');
          }
        } catch (err: any) {
          sendJson(res, 400, { ok: false, error: err?.message || 'Ungültige Anfrage.' });
        }
        return;
      }
      if (pathname.startsWith('/api/scenes/') && method === 'DELETE') {
        let id: string;
        try { id = decodeURIComponent(pathname.slice('/api/scenes/'.length)); } catch (_) {
          sendJson(res, 400, { ok: false, error: 'Ungültige Szenen-ID.' });
          return;
        }
        ctx.db.deleteScene(id);
        appConfig.deskScenes = ctx.db.getScenes();
        ctx.engineHost.syncFromConfig();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/effects' && method === 'GET') {
        sendJson(res, 200, { ok: true, effects: ctx.db.getEffects() });
        return;
      }
      if (pathname === '/api/effects' && method === 'POST') {
        try {
          const body = JSON.parse((await readBody(req)).toString('utf8'));
          const effInput = (body && typeof body === 'object' && !Array.isArray(body)) ? (body.effect || body) : null;
          if (!effInput || typeof effInput !== 'object') throw new Error('Ungültiger Effekt.');
          const effect = ctx.db.upsertEffect(effInput);
          appConfig.effects = ctx.db.getEffects();
          sendJson(res, 200, { ok: true, effect, effects: appConfig.effects });
        } catch (err: any) {
          sendJson(res, 400, { ok: false, error: err?.message || 'Ungültige Anfrage.' });
        }
        return;
      }
      if (pathname.startsWith('/api/effects/') && method === 'DELETE') {
        let id: string;
        try { id = decodeURIComponent(pathname.slice('/api/effects/'.length)); } catch (_) {
          sendJson(res, 400, { ok: false, error: 'Ungültige Effekt-ID.' });
          return;
        }
        const deleted = ctx.db.deleteEffect(id);
        appConfig.effects = ctx.db.getEffects();
        sendJson(res, 200, { ok: true, deleted });
        return;
      }

      // 7. Node.js Server Engine Host Endpoints
      if (pathname === '/api/engine/status' && method === 'GET') {
        sendJson(res, 200, { ok: true, engine: ctx.engineHost.getStatus() }, { 'Cache-Control': 'no-store' });
        return;
      }
      if (pathname === '/api/engine/command' && method === 'POST') {
        try {
          const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8'));
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Ungültiges Engine-Kommando.');
          const status = ctx.engineHost.handleCommand(body);
          ctx.wsHub.broadcast({ type: 'engine_status', status }, null, 'dashboard');
          sendJson(res, 200, { ok: true, engine: status });
        } catch (err: any) {
          sendJson(res, 400, { ok: false, error: err?.message || 'Ungültige Anfrage.' });
        }
        return;
      }

      // 8. Legacy-Compatible Config, Logo, Fixtures, OFL & Project Routes
      if (pathname === '/api/config' && method === 'GET') {
        sendJson(res, 200, getPublicConfig(appConfig), { 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/config' && method === 'POST') {
        try {
          const body = JSON.parse((await readBody(req)).toString('utf8'));
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            throw new Error('Ungültige Konfiguration.');
          }
          const { security: _s, __proto__: _p, constructor: _c, prototype: _pr, ...safeBody } = body;
          const next = { ...appConfig, ...safeBody };
          ctx.setConfig(next);
          ctx.saveConfig();
          ctx.engineHost.syncFromConfig();
          sendJson(res, 200, { ok: true });
        } catch (err: any) {
          sendJson(res, 400, { ok: false, error: err?.message || 'Ungültige Anfrage.' });
        }
        return;
      }

      if (pathname === '/api/logo' && method === 'POST') {
        try {
          const body = JSON.parse((await readBody(req)).toString('utf8'));
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            throw new Error('Ungültige Logo-Anfrage.');
          }
          const dataUrl = String(body.dataUrl || '');
          const match = dataUrl.match(/^data:image\/(png|jpeg|webp|svg\+xml);base64,(.+)$/);
          if (!match) {
            appConfig.logoUrl = '';
            ctx.saveConfig();
            sendJson(res, 200, { ok: true, logoUrl: '' });
            return;
          }
          const ext = match[1] === 'svg+xml' ? 'svg' : match[1] === 'jpeg' ? 'jpg' : match[1];
          const fileName = `dj-logo.${ext}`;
          const filePath = path.join(DATA_DIR, fileName);
          fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
          appConfig.logoUrl = `/data/${fileName}?v=${Date.now()}`;
          ctx.saveConfig();
          sendJson(res, 200, { ok: true, logoUrl: appConfig.logoUrl });
        } catch (err: any) {
          sendJson(res, 400, { ok: false, error: err?.message || 'Ungültige Anfrage.' });
        }
        return;
      }

      if (pathname === '/api/fixtures' && method === 'GET') {
        const custom = appConfig.customProfiles || {};
        sendJson(res, 200, {
          builtin: ctx.builtinProfiles,
          custom,
          all: { ...ctx.builtinProfiles, ...custom },
        });
        return;
      }

      if (pathname === '/api/fixtures' && method === 'POST') {
        try {
          const body = JSON.parse((await readBody(req)).toString('utf8'));
          const prof = (body && typeof body === 'object') ? (body.profile || body) : null;
          if (!prof || typeof prof !== 'object' || !prof.id || !Array.isArray(prof.channels) || !prof.channels.length) {
            throw new Error('Ungültiges Fixture-Profil (id und channels erforderlich).');
          }
          if (!appConfig.customProfiles || typeof appConfig.customProfiles !== 'object') {
            appConfig.customProfiles = {};
          }
          const cleanId = String(prof.id).toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 64);
          const saved: FixtureProfile = {
            id: cleanId,
            manufacturer: String(prof.manufacturer || 'Custom').slice(0, 64),
            name: String(prof.name || cleanId).slice(0, 96),
            category: String(prof.category || 'wash'),
            visualType: Number.isFinite(prof.visualType) ? prof.visualType : 1,
            source: prof.source || 'custom',
            builtin: false,
            channels: prof.channels.slice(0, 64).map((c: any) => ({
              role: String(c?.role || 'fixed'),
              ...(c?.value !== undefined ? { value: Number(c.value) || 0 } : {}),
              ...(c?.segment !== undefined ? { segment: Number(c.segment) || 0 } : {}),
            })),
          };
          appConfig.customProfiles[cleanId] = saved;
          ctx.db.upsertCustomProfile(saved);
          sendJson(res, 200, { ok: true, profile: saved });
        } catch (err: any) {
          sendJson(res, 400, { ok: false, error: err?.message || 'Ungültige Anfrage.' });
        }
        return;
      }

      if (pathname.startsWith('/api/fixtures/') && method === 'DELETE') {
        let id: string;
        try {
          id = decodeURIComponent(pathname.slice('/api/fixtures/'.length));
        } catch (_) {
          sendJson(res, 400, { ok: false, error: 'Ungültige Fixture-ID (Encoding).' });
          return;
        }
        if (appConfig.customProfiles && Object.prototype.hasOwnProperty.call(appConfig.customProfiles, id)) {
          delete appConfig.customProfiles[id];
          ctx.db.deleteCustomProfile(id);
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/ofl/search' && method === 'GET') {
        try {
          const q = urlObj.searchParams.get('q') || '';
          const mfr = urlObj.searchParams.get('mfr') || '';
          const refresh = urlObj.searchParams.get('refresh') === '1';
          const limit = Math.max(10, Math.min(120, Number(urlObj.searchParams.get('limit')) || 60));
          const index = await getOflIndex(refresh);
          const { totalMatches, results } = searchOflIndex(index, q, mfr, limit);
          sendJson(res, 200, {
            ok: true,
            totalFixtures: index.fixtures.length,
            totalMatches,
            cachedAt: index.cachedAt,
            stale: Boolean(index.stale),
            warning: index.warning || null,
            manufacturers: index.manufacturers,
            results,
          });
        } catch (err: any) {
          sendJson(res, 502, { ok: false, error: `Open Fixture Library nicht erreichbar: ${err?.message || err}` });
        }
        return;
      }

      if (pathname === '/api/ofl/fixture' && method === 'GET') {
        try {
          const key = urlObj.searchParams.get('key') || '';
          const ofl = await fetchOflFixtureByKey(key);
          sendJson(res, 200, { ok: true, key: (ofl as any).oflKey || key, ofl });
        } catch (err: any) {
          const status = /Ungültiger OFL/.test(String(err?.message)) ? 400 : 502;
          sendJson(res, status, { ok: false, error: err?.message || String(err) });
        }
        return;
      }

      if (pathname === '/api/project/export' && method === 'GET') {
        let logoDataUrl = '';
        if (typeof appConfig.logoUrl === 'string' && appConfig.logoUrl.startsWith('/data/')) {
          const cleanName = path.basename(appConfig.logoUrl.split('?')[0]);
          const mLogo = cleanName.match(/^dj-logo\.(png|jpg|jpeg|webp|svg)$/i);
          if (mLogo) {
            const fp = path.resolve(DATA_DIR, cleanName);
            if (fp.startsWith(DATA_DIR + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
              try {
                const ext = mLogo[1].toLowerCase();
                const mimeType = ext === 'svg' ? 'image/svg+xml' : (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : `image/${ext}`;
                logoDataUrl = `data:${mimeType};base64,${fs.readFileSync(fp).toString('base64')}`;
              } catch (_) {}
            }
          }
        }
        const bundle = {
          format: 'taktlux-project',
          version: 3,
          exportedAt: new Date().toISOString(),
          show: appConfig.show,
          rigFixtures: appConfig.rigFixtures,
          savedRigs: appConfig.savedRigs,
          customProfiles: appConfig.customProfiles,
          liveCues: appConfig.liveCues,
          deskScenes: appConfig.deskScenes || appConfig.concertScenes || null,
          effects: ctx.db.getEffects().filter(e => !e.builtin),
          logoDataUrl,
          usbdmx: {
            enabled: false,
            port: appConfig.usbdmx?.port || '',
            protocol: appConfig.usbdmx?.protocol || 'open_dmx',
          },
          midi: appConfig.midi,
          os2l: appConfig.os2l,
          artnet: appConfig.artnet,
          sacn: appConfig.sacn,
        };
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="show.taktlux.json"',
        });
        res.end(JSON.stringify(bundle, null, 2));
        return;
      }

      if (pathname === '/api/project/import' && method === 'POST') {
        try {
          const body = JSON.parse((await readBody(req, 16 * 1024 * 1024)).toString('utf8'));
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Ungültige Projektdatei');
          if (body.show && typeof body.show === 'object') appConfig.show = { ...appConfig.show, ...body.show };
          if (Array.isArray(body.rigFixtures)) appConfig.rigFixtures = body.rigFixtures;
          if (body.savedRigs && typeof body.savedRigs === 'object') appConfig.savedRigs = { ...appConfig.savedRigs, ...body.savedRigs };
          if (body.customProfiles && typeof body.customProfiles === 'object') appConfig.customProfiles = { ...appConfig.customProfiles, ...body.customProfiles };
          if (Array.isArray(body.liveCues)) appConfig.liveCues = body.liveCues;
          if (Array.isArray(body.deskScenes)) appConfig.deskScenes = body.deskScenes;
          else if (Array.isArray(body.concertScenes)) appConfig.deskScenes = body.concertScenes;
          if (Array.isArray(body.effects)) {
            for (const eff of body.effects) ctx.db.upsertEffect({ ...eff, builtin: false });
            appConfig.effects = ctx.db.getEffects();
          }
          if (typeof body.logoDataUrl === 'string') {
            const match = body.logoDataUrl.match(/^data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/);
            if (match) {
              const ext = match[1] === 'svg+xml' ? 'svg' : match[1] === 'jpeg' ? 'jpg' : match[1];
              const fileName = `dj-logo.${ext}`;
              fs.writeFileSync(path.join(DATA_DIR, fileName), Buffer.from(match[2], 'base64'));
              appConfig.logoUrl = `/data/${fileName}?v=${Date.now()}`;
            } else if (body.logoDataUrl === '') {
              appConfig.logoUrl = '';
            }
          }
          if (body.usbdmx && typeof body.usbdmx === 'object') {
            appConfig.usbdmx = {
              ...appConfig.usbdmx,
              port: typeof body.usbdmx.port === 'string' ? body.usbdmx.port : (appConfig.usbdmx?.port || ''),
              protocol: typeof body.usbdmx.protocol === 'string' ? body.usbdmx.protocol : (appConfig.usbdmx?.protocol || 'open_dmx'),
              enabled: false,
            };
          }
          if (body.midi && typeof body.midi === 'object') appConfig.midi = { ...appConfig.midi, ...body.midi };
          if (body.os2l && typeof body.os2l === 'object') appConfig.os2l = { ...appConfig.os2l, ...body.os2l };
          if (body.artnet && typeof body.artnet === 'object') appConfig.artnet = { ...appConfig.artnet, ...body.artnet };
          if (body.sacn && typeof body.sacn === 'object') appConfig.sacn = { ...appConfig.sacn, ...body.sacn };
          ctx.saveConfig();
          ctx.engineHost.syncFromConfig();
          sendJson(res, 200, { ok: true, config: getPublicConfig(appConfig) });
        } catch (err: any) {
          sendJson(res, 400, { ok: false, error: err?.message || 'Ungültige Projektdatei.' });
        }
        return;
      }

      if (pathname === '/api/status' && method === 'GET') {
        sendJson(res, 200, ctx.wsHub.getHardwareStatus(true), { 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/network' && method === 'GET') {
        sendJson(res, 200, ctx.auth.getNetworkInfo(true), { 'Cache-Control': 'no-store' });
        return;
      }

      // 9. Uploaded DJ Logo only (never expose config.json, taktlux.db or cache files)
      if (pathname.startsWith('/data/')) {
        const safeName = path.basename(pathname);
        if (/^dj-logo\.(png|jpg|jpeg|webp|svg)$/i.test(safeName)) {
          const fp = path.resolve(DATA_DIR, safeName);
          if (fp.startsWith(DATA_DIR + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
            const ext = path.extname(fp).toLowerCase();
            res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
            fs.createReadStream(fp).pipe(res);
            return;
          }
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      // 10. Static Public Files & SPA Routes
      const relPath = pathname === '/' ? 'index.html'
        : pathname === '/visual' ? 'visual.html'
        : (pathname === '/backdrop' || pathname === '/wall') ? 'backdrop.html'
        : pathname.replace(/^\/+/, '');
      const fullPath = path.resolve(PUBLIC_DIR, relPath);
      if ((fullPath !== PUBLIC_DIR && !fullPath.startsWith(PUBLIC_DIR + path.sep)) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      fs.createReadStream(fullPath).pipe(res);
    } catch (err: any) {
      console.warn('[http] unhandled request error:', err?.message || err);
      if (!res.headersSent) {
        const status = err instanceof URIError ? 400 : 500;
        sendJson(res, status, { ok: false, error: status === 400 ? 'Ungültige Anfrage.' : 'Interner Serverfehler.' });
      } else {
        try { res.destroy(); } catch (_) {}
      }
    }
  };
}
