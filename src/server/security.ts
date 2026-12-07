/**
 * TAKTLUX — Security, Origin Validation, PIN/Token Sessions & Network Discovery
 */

import crypto from 'node:crypto';
import type http from 'node:http';
import os from 'node:os';
import type { AppConfig, NetworkInfo } from '../types/models.ts';
import { EXTRA_ALLOWED_ORIGINS, HOST, PORT, REQUIRE_AUTH_ENV } from './config.ts';

const COMPARE_KEY = crypto.randomBytes(32);
export const SESSION_COOKIE_NAME = 'taktlux_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const AUTH_MAX_FAILURES = 10;
const AUTH_WINDOW_MS = 5 * 60 * 1000;

export function generatePin(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateToken(): string {
  return crypto.randomBytes(16).toString('base64url');
}

export function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHmac('sha256', COMPARE_KEY).update(a).digest();
  const hb = crypto.createHmac('sha256', COMPARE_KEY).update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function isLocalAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function getAllowedHostnames(): Set<string> {
  const hosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  const hn = os.hostname().toLowerCase();
  if (hn) {
    hosts.add(hn);
    hosts.add(`${hn}.local`);
  }
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!Array.isArray(entries)) continue;
    for (const info of entries) {
      if (!info || !info.address) continue;
      const addr = info.address.toLowerCase();
      hosts.add(addr);
      if (addr.includes(':')) hosts.add(`[${addr}]`);
    }
  }
  return hosts;
}

export function isAllowedOrigin(originHeader: string | undefined, req: http.IncomingMessage): boolean {
  if (typeof originHeader !== 'string' || !originHeader) return false;
  if (EXTRA_ALLOWED_ORIGINS.has(originHeader)) return true;

  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch (_) {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const reqHost = String(req.headers.host || '').trim().toLowerCase();
  if (!reqHost || parsed.host.toLowerCase() !== reqHost) return false;

  const originPort = parsed.port ? Number(parsed.port) : (parsed.protocol === 'https:' ? 443 : 80);
  if (originPort !== PORT) return false;

  return getAllowedHostnames().has(parsed.hostname.toLowerCase());
}

export function parseCookies(req: http.IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  const header = req.headers.cookie;
  if (typeof header !== 'string' || !header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

export function setSecurityHeaders(res: http.ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'none'");
  res.setHeader('Vary', 'Origin, Sec-Fetch-Site, Sec-Fetch-Mode, Sec-Fetch-Dest');
}

export class AuthManager {
  getConfig: () => AppConfig;
  sessions = new Map<string, { createdAt: number; expiresAt: number }>();
  failures = new Map<string, { count: number; resetAt: number }>();

  constructor(getConfig: () => AppConfig) {
    this.getConfig = getConfig;
  }

  ensureCredentials(cfg: AppConfig): boolean {
    let changed = false;
    if (!cfg.security || typeof cfg.security !== 'object') {
      cfg.security = { enabled: true, requireLocal: false, pin: '', token: '' };
      changed = true;
    }
    if (typeof cfg.security.enabled !== 'boolean') {
      cfg.security.enabled = true;
      changed = true;
    }
    if (!/^\d{6}$/.test(String(cfg.security.pin || ''))) {
      cfg.security.pin = generatePin();
      changed = true;
    }
    if (typeof cfg.security.token !== 'string' || cfg.security.token.length < 16) {
      cfg.security.token = generateToken();
      changed = true;
    }
    return changed;
  }

  getActivePin(): string {
    const envPin = String(process.env.TAKTLUX_PIN || '').trim();
    return envPin || String(this.getConfig().security.pin || '');
  }

  getActiveToken(): string {
    const envTok = String(process.env.TAKTLUX_TOKEN || '').trim();
    return envTok || String(this.getConfig().security.token || '');
  }

  isAuthRequiredForReq(req: http.IncomingMessage): boolean {
    const sec = this.getConfig().security;
    if (!sec?.enabled) return false;
    if (REQUIRE_AUTH_ENV || sec.requireLocal) return true;
    return !isLocalAddress(req.socket?.remoteAddress || '');
  }

  getBearerOrHeaderToken(req: http.IncomingMessage): string {
    const headerTok = req.headers['x-taktlux-token'];
    if (typeof headerTok === 'string' && headerTok.trim()) return headerTok.trim();
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
      return auth.slice(7).trim();
    }
    return '';
  }

  isRequestAuthenticated(req: http.IncomingMessage): boolean {
    if (!this.isAuthRequiredForReq(req)) return true;
    const cookies = parseCookies(req);
    const sid = cookies[SESSION_COOKIE_NAME];
    if (sid) {
      const sess = this.sessions.get(sid);
      if (sess && sess.expiresAt > Date.now()) return true;
      if (sess) this.sessions.delete(sid);
    }
    const tok = this.getBearerOrHeaderToken(req);
    if (tok && safeEqual(tok, this.getActiveToken())) return true;
    return false;
  }

  isHttpsRequest(req: http.IncomingMessage): boolean {
    return Boolean((req.socket as any)?.encrypted || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https');
  }

  createSessionCookie(req: http.IncomingMessage): string {
    const sid = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    this.sessions.set(sid, { createdAt: now, expiresAt: now + SESSION_TTL_MS });
    const securePart = this.isHttpsRequest(req) ? '; Secure' : '';
    return `${SESSION_COOKIE_NAME}=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${securePart}`;
  }

  clearSessionCookie(req: http.IncomingMessage): string {
    const cookies = parseCookies(req);
    const sid = cookies[SESSION_COOKIE_NAME];
    if (sid) this.sessions.delete(sid);
    const securePart = this.isHttpsRequest(req) ? '; Secure' : '';
    return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${securePart}`;
  }

  getClientIp(req: http.IncomingMessage): string {
    return String(req.socket?.remoteAddress || 'unknown');
  }

  isRateLimited(ip: string): boolean {
    const rec = this.failures.get(ip);
    if (!rec) return false;
    if (rec.resetAt <= Date.now()) {
      this.failures.delete(ip);
      return false;
    }
    return rec.count >= AUTH_MAX_FAILURES;
  }

  recordAuthFailure(ip: string): void {
    const now = Date.now();
    const rec = this.failures.get(ip);
    if (!rec || rec.resetAt <= now) {
      this.failures.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
    } else {
      rec.count += 1;
    }
  }

  clearAuthFailures(ip: string): void {
    this.failures.delete(ip);
  }

  clearAllSessions(): void {
    this.sessions.clear();
  }

  getNetworkInfo(includeSecrets = false): NetworkInfo {
    const ifaces = os.networkInterfaces();
    const candidates: Array<{ name: string; ip: string; isVirtual: boolean; score: number }> = [];
    const virtualRe = /(vethernet|wsl|docker|vbox|vmware|hyper-v|virtual|tailscale|wireguard|zerotier|hamachi|bluetooth|loopback|split|vpn|\btun\d*|\btap\d*)/i;
    const wifiRe = /(wlan|wi-?fi|wireless|airport|^en0$)/i;
    const ethRe = /(ethernet|^eth\d*|^en\d+$|\blan\b)/i;

    for (const [name, entries] of Object.entries(ifaces)) {
      if (!Array.isArray(entries)) continue;
      for (const info of entries) {
        const isV4 = info.family === 'IPv4' || (info.family as unknown) === 4;
        if (!isV4 || info.internal || !info.address) continue;
        if (info.address.startsWith('169.254.')) continue;

        const isVirtual = virtualRe.test(name)
          || info.netmask === '255.255.255.255'
          || info.mac === '00:00:00:00:00:00';

        let score = 0;
        if (!isVirtual) score += 100;
        if (wifiRe.test(name)) score += 40;
        else if (ethRe.test(name)) score += 30;
        if (info.address.startsWith('192.168.')) score += 20;
        else if (info.address.startsWith('10.')) score += 10;
        else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(info.address)) score += 5;

        candidates.push({ name, ip: info.address, isVirtual, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    const best = candidates[0] || null;
    const lanEnabled = HOST !== '127.0.0.1' && HOST !== '::1' && HOST !== 'localhost';
    const authEnabled = Boolean(this.getConfig().security?.enabled);
    const token = includeSecrets ? this.getActiveToken() : '';
    const tokenQuery = (includeSecrets && authEnabled && token) ? `?token=${encodeURIComponent(token)}` : '';
    const primaryUrl = best ? `http://${best.ip}:${PORT}` : `http://localhost:${PORT}`;

    const out: NetworkInfo = {
      port: PORT,
      host: HOST,
      lanEnabled,
      authEnabled,
      hostname: os.hostname(),
      primaryUrl,
      urls: candidates.map((item, idx) => ({
        name: item.name,
        ip: item.ip,
        url: `http://${item.ip}:${PORT}`,
        backdropUrl: `http://${item.ip}:${PORT}/backdrop`,
        visualUrl: `http://${item.ip}:${PORT}/visual`,
        ...(includeSecrets ? {
          qrUrl: `http://${item.ip}:${PORT}/${tokenQuery}`,
          backdropAuthUrl: `http://${item.ip}:${PORT}/backdrop${tokenQuery}`,
          visualAuthUrl: `http://${item.ip}:${PORT}/visual${tokenQuery}`,
        } : {}),
        recommended: idx === 0 && !item.isVirtual,
        isVirtual: item.isVirtual,
      })),
    };

    if (includeSecrets) {
      out.pin = this.getActivePin();
      out.token = token;
      out.qrUrl = `${primaryUrl}/${tokenQuery}`;
    }
    return out;
  }
}
