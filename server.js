/**
 * TAKTLUX — DJ Light & Visual Controller Backend
 * Zero-dependency Node.js server providing:
 *  - Static Web App + Visual Stage Window + OBS Browser Source (/visual)
 *  - RFC-6455 WebSocket server for 60Hz state relay & hardware telemetry
 *  - OS2L TCP client bridge for Wolfmix W1 (MK1 & MK2 via WTOOLS)
 *  - Art-Net UDP (port 6454) transmitter for DMX-over-IP / nodes / visualizers
 *  - Windows USB-DMX bridge (Enttec Open DMX / FTDI & Enttec Pro) via dmx-bridge.py
 *  - Persistent config.json + DJ logo storage
 */

'use strict';

const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const dgram = require('node:dgram');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const PORT = Number(process.env.PORT || 8765);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.TAKTLUX_DATA_DIR ? path.resolve(process.env.TAKTLUX_DATA_DIR) : path.join(__dirname, 'data');
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const OFL_CACHE_FILE = path.join(DATA_DIR, 'ofl-index-cache.json');
const OFL_RAW_BASE = 'https://raw.githubusercontent.com/OpenLightingProject/open-fixture-library/master';
const OFL_TREE_API = 'https://api.github.com/repos/OpenLightingProject/open-fixture-library/git/trees/master?recursive=1';
const OFL_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const REQUIRE_AUTH_ENV = /^(1|true|yes)$/i.test(String(process.env.TAKTLUX_REQUIRE_AUTH || ''));
const EXTRA_ALLOWED_ORIGINS = new Set(
  String(process.env.TAKTLUX_ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);
const COMPARE_KEY = crypto.randomBytes(32);
const SESSION_COOKIE_NAME = 'taktlux_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const AUTH_MAX_FAILURES = 10;
const AUTH_WINDOW_MS = 5 * 60 * 1000;
const MAX_WS_PAYLOAD_BYTES = 8 * 1024 * 1024;

if (!fs.existsSync(DATA_DIR)) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}
}

function loadBuiltinFixtures() {
  const map = {};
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
  } catch (err) {
    console.warn('[fixtures] error loading builtin fixtures:', err.message);
  }
  return map;
}

const builtinProfiles = loadBuiltinFixtures();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

// ---------------------------------------------------------------------------
// Persistent Config
// ---------------------------------------------------------------------------
function defaultConfig() {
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
    logoUrl: '',
    security: {
      enabled: true,
      requireLocal: false,
      pin: '',
      token: '',
    },
  };
}

function generatePin() {
  return String(crypto.randomInt(100000, 1000000));
}

function generateToken() {
  return crypto.randomBytes(16).toString('base64url');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHmac('sha256', COMPARE_KEY).update(a).digest();
  const hb = crypto.createHmac('sha256', COMPARE_KEY).update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

let appConfig = defaultConfig();
let configNeedsSave = false;
try {
  if (fs.existsSync(CONFIG_FILE)) {
    const loaded = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    appConfig = {
      ...defaultConfig(),
      ...loaded,
      os2l: { ...defaultConfig().os2l, ...(loaded.os2l || {}) },
      artnet: { ...defaultConfig().artnet, ...(loaded.artnet || {}) },
      sacn: { ...defaultConfig().sacn, ...(loaded.sacn || {}) },
      usbdmx: { ...defaultConfig().usbdmx, ...(loaded.usbdmx || {}) },
      midi: {
        ...defaultConfig().midi,
        ...(loaded.midi || {}),
        notes: { ...defaultConfig().midi.notes, ...((loaded.midi && loaded.midi.notes) || {}) },
        cc: { ...defaultConfig().midi.cc, ...((loaded.midi && loaded.midi.cc) || {}) },
      },
      show: { ...defaultConfig().show, ...(loaded.show || {}) },
      security: { ...defaultConfig().security, ...(loaded.security || {}) },
    };
  }
} catch (err) {
  console.warn('[config] could not read config.json, using defaults:', err.message);
}

if (!appConfig.security || typeof appConfig.security !== 'object') {
  appConfig.security = defaultConfig().security;
  configNeedsSave = true;
}
if (typeof appConfig.security.enabled !== 'boolean') {
  appConfig.security.enabled = true;
  configNeedsSave = true;
}
if (!/^\d{6}$/.test(String(appConfig.security.pin || ''))) {
  appConfig.security.pin = generatePin();
  configNeedsSave = true;
}
if (typeof appConfig.security.token !== 'string' || appConfig.security.token.length < 16) {
  appConfig.security.token = generateToken();
  configNeedsSave = true;
}

function saveConfig() {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(appConfig, null, 2), 'utf8');
  } catch (err) {
    console.warn('[config] save error:', err.message);
  }
}

if (configNeedsSave) {
  saveConfig();
}

function getActivePin() {
  const envPin = String(process.env.TAKTLUX_PIN || '').trim();
  return envPin || String(appConfig.security.pin || '');
}

function getActiveToken() {
  const envTok = String(process.env.TAKTLUX_TOKEN || '').trim();
  return envTok || String(appConfig.security.token || '');
}

function getPublicConfig() {
  const { security, ...rest } = appConfig;
  return {
    ...rest,
    security: {
      enabled: Boolean(security?.enabled),
      requireLocal: Boolean(REQUIRE_AUTH_ENV || security?.requireLocal),
    },
  };
}

// ---------------------------------------------------------------------------
// Origin Validation, Session Auth & Rate Limiting
// ---------------------------------------------------------------------------
const authSessions = new Map(); // sid -> { createdAt, expiresAt }
const authFailures = new Map(); // ip -> { count, resetAt }

function getAllowedHostnames() {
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

function isAllowedOrigin(originHeader, req) {
  if (typeof originHeader !== 'string' || !originHeader) return false;
  if (EXTRA_ALLOWED_ORIGINS.has(originHeader)) return true;

  let parsed;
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

  const allowedHosts = getAllowedHostnames();
  return allowedHosts.has(parsed.hostname.toLowerCase());
}

function parseCookies(req) {
  const out = {};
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

function isAuthRequiredForReq(req) {
  if (!appConfig.security?.enabled) return false;
  if (REQUIRE_AUTH_ENV || appConfig.security?.requireLocal) return true;
  return !isLocalAddress(req.socket?.remoteAddress || '');
}

function getBearerOrHeaderToken(req) {
  const headerTok = req.headers['x-taktlux-token'];
  if (typeof headerTok === 'string' && headerTok.trim()) return headerTok.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function isRequestAuthenticated(req) {
  if (!isAuthRequiredForReq(req)) return true;
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE_NAME];
  if (sid) {
    const sess = authSessions.get(sid);
    if (sess && sess.expiresAt > Date.now()) {
      return true;
    }
    if (sess) authSessions.delete(sid);
  }
  const tok = getBearerOrHeaderToken(req);
  if (tok && safeEqual(tok, getActiveToken())) return true;
  return false;
}

function isHttpsRequest(req) {
  return Boolean(req.socket?.encrypted || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https');
}

function createSessionCookie(req) {
  const sid = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  authSessions.set(sid, { createdAt: now, expiresAt: now + SESSION_TTL_MS });
  const securePart = isHttpsRequest(req) ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${securePart}`;
}

function clearSessionCookie(req) {
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE_NAME];
  if (sid) authSessions.delete(sid);
  const securePart = isHttpsRequest(req) ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${securePart}`;
}

function getClientIp(req) {
  return String(req.socket?.remoteAddress || 'unknown');
}

function isRateLimited(ip) {
  const rec = authFailures.get(ip);
  if (!rec) return false;
  if (rec.resetAt <= Date.now()) {
    authFailures.delete(ip);
    return false;
  }
  return rec.count >= AUTH_MAX_FAILURES;
}

function recordAuthFailure(ip) {
  const now = Date.now();
  const rec = authFailures.get(ip);
  if (!rec || rec.resetAt <= now) {
    authFailures.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
  } else {
    rec.count += 1;
  }
}

function clearAuthFailures(ip) {
  authFailures.delete(ip);
}

function disconnectUnauthenticatedWsClients() {
  for (const c of Array.from(wsClients)) {
    const needsAuth = appConfig.security?.enabled && (REQUIRE_AUTH_ENV || appConfig.security?.requireLocal || !c.isLocal);
    if (needsAuth) {
      try { c.socket.end(); } catch (_) {}
      try { c.socket.destroy(); } catch (_) {}
    }
  }
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'none'");
  res.setHeader('Vary', 'Origin, Sec-Fetch-Site, Sec-Fetch-Mode, Sec-Fetch-Dest');
}

// ---------------------------------------------------------------------------
// Minimal RFC-6455 WebSocket Server
// ---------------------------------------------------------------------------
const wsClients = new Set();

function wsSend(socket, text) {
  if (socket.destroyed || !socket.writable) return;
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  try {
    socket.write(Buffer.concat([header, payload]));
  } catch (_) {
    // ignore broken pipe
  }
}

function wsSendPong(socket, data) {
  if (socket.destroyed || !socket.writable) return;
  const len = Math.min(data.length, 125);
  const frame = Buffer.alloc(2 + len);
  frame[0] = 0x8A;
  frame[1] = len;
  data.copy(frame, 2, 0, len);
  try {
    socket.write(frame);
  } catch (_) {}
}

function isLocalAddress(addr) {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function getNetworkInfo(includeSecrets = false) {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  const virtualRe = /(vethernet|wsl|docker|vbox|vmware|hyper-v|virtual|tailscale|wireguard|zerotier|hamachi|bluetooth|loopback|split|vpn|\btun\d*|\btap\d*)/i;
  const wifiRe = /(wlan|wi-?fi|wireless|airport|^en0$)/i;
  const ethRe = /(ethernet|^eth\d*|^en\d+$|\blan\b)/i;

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!Array.isArray(entries)) continue;
    for (const info of entries) {
      const isV4 = info.family === 'IPv4' || info.family === 4;
      if (!isV4 || info.internal || !info.address) continue;
      if (info.address.startsWith('169.254.')) continue; // link-local APIPA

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

      candidates.push({
        name,
        ip: info.address,
        isVirtual,
        score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const best = candidates[0] || null;
  const lanEnabled = HOST !== '127.0.0.1' && HOST !== '::1' && HOST !== 'localhost';
  const authEnabled = Boolean(appConfig.security?.enabled);
  const token = includeSecrets ? getActiveToken() : '';
  const tokenQuery = (includeSecrets && authEnabled && token) ? `?token=${encodeURIComponent(token)}` : '';
  const primaryUrl = best ? `http://${best.ip}:${PORT}` : `http://localhost:${PORT}`;

  const out = {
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
    out.pin = getActivePin();
    out.token = token;
    out.qrUrl = `${primaryUrl}/${tokenQuery}`;
  }
  return out;
}

function broadcast(obj, exceptClient = null, roleFilter = null) {
  const str = typeof obj === 'string' ? obj : JSON.stringify(obj);
  for (const client of wsClients) {
    if (client === exceptClient) continue;
    if (roleFilter && client.role !== roleFilter) continue;
    wsSend(client.socket, str);
  }
}

function attachWebSocket(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);

  const remoteAddress = req.socket?.remoteAddress || '';
  const client = {
    socket,
    role: 'unknown',
    isLocal: isLocalAddress(remoteAddress),
    preferRemote: false,
    remoteAddress,
    buffer: Buffer.alloc(0),
  };
  wsClients.add(client);

  // Send initial hardware status + latest state
  wsSend(socket, JSON.stringify({ type: 'hw_status', status: getHardwareStatus(true) }));
  if (lastRigPayload) {
    wsSend(socket, lastRigPayload);
  }

  socket.on('data', (chunk) => {
    try {
      if (client.buffer.length + chunk.length > MAX_WS_PAYLOAD_BYTES + 1024) {
        socket.destroy();
        return;
      }
      client.buffer = Buffer.concat([client.buffer, chunk]);
      while (client.buffer.length >= 2) {
        const b0 = client.buffer[0];
        const b1 = client.buffer[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (client.buffer.length < 4) return;
          payloadLen = client.buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (client.buffer.length < 10) return;
          const bigLen = client.buffer.readBigUInt64BE(2);
          if (bigLen > BigInt(MAX_WS_PAYLOAD_BYTES)) {
            socket.destroy();
            return;
          }
          payloadLen = Number(bigLen);
          offset = 10;
        }

        if (payloadLen > MAX_WS_PAYLOAD_BYTES) {
          socket.destroy();
          return;
        }

        const maskLen = masked ? 4 : 0;
        const totalLen = offset + maskLen + payloadLen;
        if (client.buffer.length < totalLen) return;

        let payload = client.buffer.subarray(offset + maskLen, totalLen);
        if (masked) {
          const mask = client.buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i++) {
            unmasked[i] = payload[i] ^ mask[i & 3];
          }
          payload = unmasked;
        }
        client.buffer = client.buffer.subarray(totalLen);

        if (opcode === 0x8) {
          socket.end();
          return;
        } else if (opcode === 0x9) {
          wsSendPong(socket, payload);
        } else if (opcode === 0x1) {
          handleWsMessage(client, payload.toString('utf8'));
        }
      }
    } catch (err) {
      console.warn('[ws] frame error:', err.message);
      try { socket.destroy(); } catch (_) {}
    }
  });

  const cleanup = () => {
    const wasDashboard = client.role === 'dashboard';
    const wasMaster = client === masterClient;
    wsClients.delete(client);
    if (wasDashboard || wasMaster) {
      electMaster();
      broadcastRoleState();
    }
    broadcastStatus();
  };
  socket.on('close', cleanup);
  socket.on('error', cleanup);
}

// ---------------------------------------------------------------------------
// OS2L TCP Client (Wolfmix W1 MK1 & MK2 via WTOOLS)
// ---------------------------------------------------------------------------
const os2lState = {
  connected: false,
  statusText: 'Ausgeschaltet',
  beatsSent: 0,
  socket: null,
  reconnectTimer: null,
};

function disconnectOs2l() {
  if (os2lState.reconnectTimer) {
    clearTimeout(os2lState.reconnectTimer);
    os2lState.reconnectTimer = null;
  }
  if (os2lState.socket) {
    try { os2lState.socket.destroy(); } catch (_) {}
    os2lState.socket = null;
  }
  os2lState.connected = false;
  os2lState.statusText = appConfig.os2l.enabled ? 'Warte auf WTOOLS...' : 'Ausgeschaltet';
}

function connectOs2l() {
  disconnectOs2l();
  if (!appConfig.os2l.enabled) {
    broadcastStatus();
    return;
  }
  const host = appConfig.os2l.host || '127.0.0.1';
  const port = Number(appConfig.os2l.port || 5000);
  os2lState.statusText = `Verbinde zu ${host}:${port}...`;
  broadcastStatus();

  const sock = new net.Socket();
  os2lState.socket = sock;
  sock.setNoDelay(true);

  sock.connect(port, host, () => {
    os2lState.connected = true;
    os2lState.statusText = `Verbunden mit WTOOLS (${host}:${port})`;
    broadcastStatus();
  });

  sock.on('error', (err) => {
    os2lState.connected = false;
    os2lState.statusText = `WTOOLS nicht erreichbar (${err.code || err.message}) — retry...`;
  });

  sock.on('close', () => {
    if (os2lState.socket === sock) {
      os2lState.socket = null;
      os2lState.connected = false;
      if (appConfig.os2l.enabled) {
        os2lState.statusText = `Warte auf WTOOLS (${host}:${port})...`;
        os2lState.reconnectTimer = setTimeout(connectOs2l, 2500);
      } else {
        os2lState.statusText = 'Ausgeschaltet';
      }
      broadcastStatus();
    }
  });
}

function sendOs2l(obj) {
  if (!os2lState.connected || !os2lState.socket || os2lState.socket.destroyed) return;
  try {
    os2lState.socket.write(JSON.stringify(obj) + '\n');
    if (obj.evt === 'beat') os2lState.beatsSent++;
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// Art-Net UDP Transmitter (Port 6454)
// ---------------------------------------------------------------------------
const artnetSocket = dgram.createSocket('udp4');
artnetSocket.bind(() => {
  try { artnetSocket.setBroadcast(true); } catch (_) {}
});

let artnetSeq = 1;
let artnetFrames = 0;

function sendArtNet(dmxBytes) {
  if (!appConfig.artnet.enabled) return;
  const host = appConfig.artnet.host || '255.255.255.255';
  const port = Number(appConfig.artnet.port || 6454);
  const universe = Number(appConfig.artnet.universe || 0) & 0x7fff;

  const pkt = Buffer.alloc(18 + 512);
  pkt.write('Art-Net\0', 0, 'ascii');
  pkt.writeUInt16LE(0x5000, 8); // OpDmx
  pkt.writeUInt16BE(14, 10);    // ProtVer
  pkt[12] = artnetSeq;
  artnetSeq = (artnetSeq % 255) + 1;
  pkt[13] = 0;                  // Physical
  pkt.writeUInt16LE(universe, 14);
  pkt.writeUInt16BE(512, 16);
  dmxBytes.copy(pkt, 18, 0, Math.min(512, dmxBytes.length));

  artnetSocket.send(pkt, port, host, () => {});
  artnetFrames++;
}

// ---------------------------------------------------------------------------
// sACN (ANSI E1.31-2016) UDP Transmitter (Port 5568, Multicast or Unicast)
// ---------------------------------------------------------------------------
const sacnSocket = dgram.createSocket('udp4');
sacnSocket.bind(() => {
  try { sacnSocket.setMulticastTTL(16); } catch (_) {}
});

const SACN_CID = crypto.randomBytes(16);
const SACN_SOURCE_NAME = Buffer.alloc(64);
SACN_SOURCE_NAME.write('TaktLux', 0, 'utf8');
let sacnSeq = 0;
let sacnFrames = 0;

function buildSacnPacket(dmxBytes, universe = 1, seq = 0, priority = 100) {
  const univ = Math.max(1, Math.min(63999, Number(universe) || 1));
  const prio = Math.max(0, Math.min(200, Number(priority) || 100));
  const pkt = Buffer.alloc(638);

  // Root Layer (38 bytes)
  pkt.writeUInt16BE(0x0010, 0);               // Preamble Size
  pkt.writeUInt16BE(0x0000, 2);               // Post-amble Size
  pkt.write('ASC-E1.17\0\0\0', 4, 'ascii');   // ACN Packet Identifier (12 bytes)
  pkt.writeUInt16BE(0x7000 | (638 - 16), 16); // Flags & Length (622)
  pkt.writeUInt32BE(0x00000004, 18);          // VECTOR_ROOT_E131_DATA
  SACN_CID.copy(pkt, 22, 0, 16);              // 16-byte Sender CID

  // E1.31 Framing Layer (77 bytes)
  pkt.writeUInt16BE(0x7000 | (638 - 38), 38); // Flags & Length (600)
  pkt.writeUInt32BE(0x00000002, 40);          // VECTOR_E131_DATA_PACKET
  SACN_SOURCE_NAME.copy(pkt, 44, 0, 64);      // Source Name (64 bytes UTF-8)
  pkt[108] = prio;                            // Priority (0..200)
  pkt.writeUInt16BE(0x0000, 109);             // Synchronization Address
  pkt[111] = seq & 0xFF;                      // Sequence Number
  pkt[112] = 0x00;                            // Options
  pkt.writeUInt16BE(univ, 113);               // Universe (1..63999)

  // DMP Layer (523 bytes)
  pkt.writeUInt16BE(0x7000 | (638 - 115), 115); // Flags & Length (523)
  pkt[117] = 0x02;                              // VECTOR_DMP_SET_PROPERTY
  pkt[118] = 0xA1;                              // Address & Data Type
  pkt.writeUInt16BE(0x0000, 119);               // First Property Address
  pkt.writeUInt16BE(0x0001, 121);               // Address Increment
  pkt.writeUInt16BE(513, 123);                  // Property Value Count (1 start code + 512 ch)
  pkt[125] = 0x00;                              // DMX512 Start Code
  dmxBytes.copy(pkt, 126, 0, Math.min(512, dmxBytes.length));

  return pkt;
}

function sendSacn(dmxBytes) {
  if (!appConfig.sacn.enabled) return;
  const univ = Math.max(1, Math.min(63999, Number(appConfig.sacn.universe) || 1));
  const rawHost = String(appConfig.sacn.host || '').trim();
  const host = (!rawHost || rawHost.toLowerCase() === 'multicast')
    ? `239.255.${(univ >> 8) & 0xFF}.${univ & 0xFF}`
    : rawHost;
  const port = Number(appConfig.sacn.port || 5568);
  const prio = Number(appConfig.sacn.priority ?? 100);

  const pkt = buildSacnPacket(dmxBytes, univ, sacnSeq, prio);
  sacnSeq = (sacnSeq + 1) & 0xFF;
  sacnSocket.send(pkt, port, host, () => {});
  sacnFrames++;
}

// ---------------------------------------------------------------------------
// Cross-Platform USB-DMX Python Bridge (Win32 kernel32 / macOS & Linux POSIX)
// ---------------------------------------------------------------------------
const usbDmxState = {
  available: false,
  connected: false,
  port: '',
  protocol: 'open_dmx',
  ports: [],
  message: 'Initialisiere...',
  proc: null,
};

function startDmxBridge() {
  const scriptPath = path.join(__dirname, 'dmx-bridge.py');
  if (!fs.existsSync(scriptPath)) {
    usbDmxState.message = 'dmx-bridge.py nicht gefunden';
    return;
  }
  const pyBin = process.platform === 'win32' ? 'python' : 'python3';
  const py = spawn(pyBin, [scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
  usbDmxState.proc = py;
  let lineBuf = '';

  py.stdout.on('data', (chunk) => {
    lineBuf += chunk.toString('utf8');
    let idx;
    while ((idx = lineBuf.indexOf('\n')) >= 0) {
      const line = lineBuf.slice(0, idx).trim();
      lineBuf = lineBuf.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.evt === 'ready') {
          usbDmxState.available = true;
          usbDmxState.ports = msg.ports || [];
          usbDmxState.message = usbDmxState.ports.length
            ? `Bereit (${usbDmxState.ports.join(', ')})`
            : 'Bereit (kein COM-Port angeschlossen)';
          if (appConfig.usbdmx.enabled && appConfig.usbdmx.port) {
            sendDmxBridgeCmd({ cmd: 'open', port: appConfig.usbdmx.port, protocol: appConfig.usbdmx.protocol });
          }
          broadcastStatus();
        } else if (msg.evt === 'ports') {
          usbDmxState.ports = msg.ports || [];
          broadcastStatus();
        } else if (msg.evt === 'status') {
          usbDmxState.connected = Boolean(msg.connected);
          usbDmxState.port = msg.port || '';
          usbDmxState.protocol = msg.protocol || usbDmxState.protocol;
          usbDmxState.message = msg.message || '';
          broadcastStatus();
        } else if (msg.evt === 'error') {
          usbDmxState.connected = false;
          usbDmxState.message = msg.message || 'USB-DMX Fehler';
          broadcastStatus();
        }
      } catch (_) {}
    }
  });

  py.on('error', (err) => {
    usbDmxState.available = false;
    usbDmxState.message = `Python nicht verfügbar (${err.message})`;
    broadcastStatus();
  });

  py.on('exit', () => {
    usbDmxState.connected = false;
    usbDmxState.proc = null;
  });
}

function sendDmxBridgeCmd(obj) {
  if (!usbDmxState.proc || !usbDmxState.proc.stdin.writable) return;
  try {
    usbDmxState.proc.stdin.write(JSON.stringify(obj) + '\n');
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// WebSocket Message Routing & Master/Remote Dashboard Sync
// ---------------------------------------------------------------------------
let lastRigPayload = null;
let lastSyncStatePayload = null;
let masterClient = null;
let latestDmx = Buffer.alloc(512);
let lastDmxForward = 0;
let lastRemoteFrameForward = 0;

function electMaster() {
  const dashboards = [];
  for (const c of wsClients) {
    if (c.role === 'dashboard') dashboards.push(c);
  }
  if (!dashboards.length) {
    masterClient = null;
    return null;
  }

  // Priority: local non-remote dashboard > remote non-preferRemote dashboard > preferRemote dashboard
  const rank = (c) => (c.preferRemote ? 0 : c.isLocal ? 2 : 1);
  let best = dashboards[0];
  for (const c of dashboards) {
    if (rank(c) > rank(best)) best = c;
  }

  // Avoid flapping if current master is still connected and has top rank
  if (masterClient && dashboards.includes(masterClient) && rank(masterClient) >= rank(best)) {
    return masterClient;
  }

  masterClient = best;
  return masterClient;
}

function broadcastRoleState() {
  let dashboardClients = 0;
  let remoteClients = 0;
  for (const c of wsClients) {
    if (c.role === 'dashboard') {
      dashboardClients++;
      if (c !== masterClient) remoteClients++;
    }
  }
  for (const c of wsClients) {
    if (c.role !== 'dashboard') continue;
    wsSend(c.socket, JSON.stringify({
      type: 'role_state',
      isMaster: c === masterClient,
      hasMaster: Boolean(masterClient),
      masterIsLocal: Boolean(masterClient?.isLocal),
      isLocal: Boolean(c.isLocal),
      dashboardClients,
      remoteClients,
    }));
  }
}

function getHardwareStatus(includeSecrets = false) {
  let visualClients = 0;
  let dashboardClients = 0;
  let remoteClients = 0;
  for (const c of wsClients) {
    if (c.role === 'visual') visualClients++;
    if (c.role === 'dashboard') {
      dashboardClients++;
      if (masterClient && c !== masterClient) remoteClients++;
    }
  }
  return {
    visualClients,
    dashboardClients,
    remoteClients,
    masterIsLocal: Boolean(masterClient?.isLocal),
    network: getNetworkInfo(includeSecrets),
    os2l: {
      enabled: appConfig.os2l.enabled,
      connected: os2lState.connected,
      statusText: os2lState.statusText,
      beatsSent: os2lState.beatsSent,
    },
    artnet: {
      enabled: appConfig.artnet.enabled,
      host: appConfig.artnet.host,
      port: appConfig.artnet.port,
      universe: appConfig.artnet.universe,
      framesSent: artnetFrames,
    },
    sacn: {
      enabled: appConfig.sacn.enabled,
      host: appConfig.sacn.host,
      port: appConfig.sacn.port,
      universe: appConfig.sacn.universe,
      priority: appConfig.sacn.priority,
      framesSent: sacnFrames,
    },
    usbdmx: {
      available: usbDmxState.available,
      enabled: appConfig.usbdmx.enabled,
      connected: usbDmxState.connected,
      port: usbDmxState.port,
      protocol: usbDmxState.protocol,
      ports: usbDmxState.ports,
      message: usbDmxState.message,
    },
  };
}

function broadcastStatus() {
  broadcast({ type: 'hw_status', status: getHardwareStatus(true) }, null, 'dashboard');
}

function handleWsMessage(client, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (_) {
    return;
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return;
  }

  try {
    switch (msg.type) {
    case 'hello':
      client.role = msg.role || 'unknown';
      if (msg.preferRemote) client.preferRemote = true;
      if (client.role === 'visual' && lastRigPayload) {
        wsSend(client.socket, lastRigPayload);
      }
      if (client.role === 'dashboard') {
        const prevMaster = masterClient;
        electMaster();
        broadcastRoleState();
        if (client !== masterClient) {
          if (lastRigPayload) wsSend(client.socket, lastRigPayload);
          if (lastSyncStatePayload) wsSend(client.socket, lastSyncStatePayload);
          if (masterClient) wsSend(masterClient.socket, JSON.stringify({ type: 'request_sync' }));
        } else if (prevMaster !== masterClient && masterClient) {
          wsSend(masterClient.socket, JSON.stringify({ type: 'request_sync' }));
        }
      }
      broadcastStatus();
      break;

    case 'frame': {
      // Only active Master dashboard drives visual/remote frame stream
      if (masterClient && client !== masterClient) return;
      // Relay visual show frame to all visual windows / OBS browser sources (~40 Hz)
      broadcast(raw, client, 'visual');
      // Also relay live preview frame to connected remote dashboards (~25 Hz)
      const now = Date.now();
      if (now - lastRemoteFrameForward >= 38) {
        lastRemoteFrameForward = now;
        for (const c of wsClients) {
          if (c.role === 'dashboard' && c !== client) {
            wsSend(c.socket, raw);
          }
        }
      }
      break;
    }

    case 'sync_state':
      if (masterClient && client !== masterClient) return;
      lastSyncStatePayload = raw;
      broadcast(raw, client, 'dashboard');
      break;

    case 'remote_cmd':
      if (masterClient && masterClient !== client) {
        wsSend(masterClient.socket, raw);
      }
      break;

    case 'rig':
      lastRigPayload = raw;
      broadcast(raw, client, 'visual');
      broadcast(raw, client, 'dashboard');
      break;

    case 'os2l_beat':
      if (masterClient && client !== masterClient) return;
      sendOs2l({
        evt: 'beat',
        change: Boolean(msg.change),
        pos: Number(msg.pos || 0),
        bpm: Number(msg.bpm || 128),
      });
      break;

    case 'os2l_btn':
      if (masterClient && client !== masterClient) return;
      sendOs2l({
        evt: 'btn',
        name: String(msg.name || ''),
        state: msg.state === 'off' ? 'off' : 'on',
      });
      break;

    case 'dmx_frame': {
      if (masterClient && client !== masterClient) return;
      const now = Date.now();
      if (now - lastDmxForward < 22) return; // cap at ~45 Hz
      lastDmxForward = now;
      if (typeof msg.dmx === 'string') {
        const buf = Buffer.from(msg.dmx, 'base64');
        buf.copy(latestDmx, 0, 0, Math.min(512, buf.length));
        if (appConfig.artnet.enabled) {
          sendArtNet(latestDmx);
        }
        if (appConfig.sacn.enabled) {
          sendSacn(latestDmx);
        }
        if (appConfig.usbdmx.enabled && usbDmxState.connected) {
          sendDmxBridgeCmd({ cmd: 'frame', dmx: msg.dmx });
        }
      }
      break;
    }

    case 'hw_config':
      if (msg.os2l) {
        appConfig.os2l = { ...appConfig.os2l, ...msg.os2l };
        connectOs2l();
      }
      if (msg.artnet) {
        appConfig.artnet = { ...appConfig.artnet, ...msg.artnet };
      }
      if (msg.sacn) {
        appConfig.sacn = { ...appConfig.sacn, ...msg.sacn };
      }
      if (msg.usbdmx) {
        appConfig.usbdmx = { ...appConfig.usbdmx, ...msg.usbdmx };
        if (appConfig.usbdmx.enabled && appConfig.usbdmx.port) {
          sendDmxBridgeCmd({ cmd: 'open', port: appConfig.usbdmx.port, protocol: appConfig.usbdmx.protocol });
        } else {
          sendDmxBridgeCmd({ cmd: 'close' });
        }
      }
      saveConfig();
      broadcastStatus();
      break;

    case 'scan_ports':
      sendDmxBridgeCmd({ cmd: 'ports' });
      break;

    case 'save_config':
      if (msg.midi && typeof msg.midi === 'object') appConfig.midi = { ...appConfig.midi, ...msg.midi };
      if (Array.isArray(msg.dmxPatch)) appConfig.dmxPatch = msg.dmxPatch;
      if (msg.show && typeof msg.show === 'object') appConfig.show = { ...appConfig.show, ...msg.show };
      if ('customFixtures' in msg) appConfig.customFixtures = msg.customFixtures;
      if (Array.isArray(msg.rigFixtures)) appConfig.rigFixtures = msg.rigFixtures;
      if (msg.savedRigs && typeof msg.savedRigs === 'object') appConfig.savedRigs = msg.savedRigs;
      if (msg.customProfiles && typeof msg.customProfiles === 'object') appConfig.customProfiles = msg.customProfiles;
      if (Array.isArray(msg.liveCues)) appConfig.liveCues = msg.liveCues;
      if (Array.isArray(msg.deskScenes)) appConfig.deskScenes = msg.deskScenes;
      else if (Array.isArray(msg.concertScenes)) appConfig.deskScenes = msg.concertScenes;
      saveConfig();
      broadcast({ type: 'config_sync', config: getPublicConfig() }, client, 'dashboard');
      break;

    default:
      break;
    }
  } catch (err) {
    console.warn('[ws] message handler error:', err.message);
  }
}

// ---------------------------------------------------------------------------
// HTTP Server
// ---------------------------------------------------------------------------
function readBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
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

// ---------------------------------------------------------------------------
// Open Fixture Library (GitHub) Live Search & Direct Import Proxy + Disk Cache
// ---------------------------------------------------------------------------
let oflIndexCache = null; // { cachedAt, manufacturersMap, manufacturers, fixtures }
let oflIndexPromise = null;
const oflFixtureJsonCache = new Map(); // key -> enriched OFL JSON

function formatOflSlug(slug) {
  return String(slug || '')
    .split('-')
    .filter(Boolean)
    .map(w => (/^\d/.test(w) || w.length <= 2) ? w.toUpperCase() : (w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

function loadOflDiskCache() {
  try {
    if (!fs.existsSync(OFL_CACHE_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(OFL_CACHE_FILE, 'utf8'));
    if (raw && Array.isArray(raw.fixtures) && Array.isArray(raw.manufacturers) && raw.manufacturersMap) {
      return raw;
    }
  } catch (_) {}
  return null;
}

function saveOflDiskCache(data) {
  try {
    fs.writeFileSync(OFL_CACHE_FILE, JSON.stringify(data));
  } catch (err) {
    console.warn('[ofl] failed to persist cache:', err.message);
  }
}

async function fetchOflJson(url) {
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

async function getOflIndex(forceRefresh = false) {
  if (!oflIndexCache) {
    oflIndexCache = loadOflDiskCache();
  }
  const isFresh = oflIndexCache && (Date.now() - (oflIndexCache.cachedAt || 0) < OFL_CACHE_TTL_MS);
  if (!forceRefresh && isFresh) {
    return { ...oflIndexCache, stale: false };
  }
  if (oflIndexPromise) return oflIndexPromise;

  oflIndexPromise = (async () => {
    try {
      const [mfrsRaw, treeRaw] = await Promise.all([
        fetchOflJson(`${OFL_RAW_BASE}/fixtures/manufacturers.json`),
        fetchOflJson(OFL_TREE_API),
      ]);

      const manufacturersMap = {};
      for (const [k, v] of Object.entries(mfrsRaw || {})) {
        if (k.startsWith('$') || !v || typeof v !== 'object') continue;
        manufacturersMap[k] = String(v.name || formatOflSlug(k));
      }

      const fixtures = [];
      const counts = new Map();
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
    } catch (err) {
      if (oflIndexCache) {
        console.warn('[ofl] refresh failed, serving cached catalog:', err.message);
        return { ...oflIndexCache, stale: true, warning: err.message };
      }
      throw err;
    } finally {
      oflIndexPromise = null;
    }
  })();

  return oflIndexPromise;
}

function searchOflIndex(index, query = '', mfr = '', limit = 60) {
  const q = String(query || '').trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const mfrFilter = String(mfr || '').trim().toLowerCase();

  const matches = [];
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

async function fetchOflFixtureByKey(rawKey, depth = 0) {
  const key = String(rawKey || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/.test(key)) {
    throw new Error('Ungültiger OFL Fixture-Key.');
  }
  if (oflFixtureJsonCache.has(key)) {
    return oflFixtureJsonCache.get(key);
  }
  const [mfrKey, fixKey] = key.split('/');
  const data = await fetchOflJson(`${OFL_RAW_BASE}/fixtures/${mfrKey}/${fixKey}.json`);

  // Follow OFL fixture redirects (e.g. renamed models) up to 2 hops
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
    oflFixtureJsonCache.delete(oldest);
  }
  oflFixtureJsonCache.set(key, enriched);
  return enriched;
}

const server = http.createServer(async (req, res) => {
  try {
    setSecurityHeaders(res);

    let urlObj;
    try {
      urlObj = new URL(req.url, `http://${req.headers.host || `localhost:${PORT}`}`);
    } catch (_) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Ungültige Anfrage-URL.' }));
      return;
    }
    const pathname = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();
    const isStateChanging = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';

    // 1. Strict Origin / Fetch-Metadata / Referer validation (blocks cross-origin & CSWSH/CSRF)
    if (req.headers.origin !== undefined) {
      if (!isAllowedOrigin(req.headers.origin, req)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Fremde Herkunft (Origin) abgewiesen.' }));
        return;
      }
    } else if (isStateChanging && req.headers.referer) {
      let refOrigin = '';
      try {
        refOrigin = new URL(req.headers.referer).origin;
      } catch (_) {}
      if (!refOrigin || !isAllowedOrigin(refOrigin, req)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Fremde Herkunft (Referer) abgewiesen.' }));
        return;
      }
    }

    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    const fetchMode = String(req.headers['sec-fetch-mode'] || '').toLowerCase();
    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      const isSafeNavigation = method === 'GET' && fetchMode === 'navigate' && !pathname.startsWith('/api/') && !pathname.startsWith('/data/');
      if (!isSafeNavigation) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Cross-Site-Anfrage abgewiesen.' }));
        return;
      }
    }

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // 2. QR-Code / Link Token Exchange on /, /backdrop, /wall, /visual -> HttpOnly session cookie + clean redirect
    if (method === 'GET' && urlObj.searchParams.has('token') && (pathname === '/' || pathname === '/backdrop' || pathname === '/wall' || pathname === '/visual')) {
      const ip = getClientIp(req);
      const rawToken = String(urlObj.searchParams.get('token') || '').trim();
      const cleanParams = new URLSearchParams(urlObj.searchParams);
      cleanParams.delete('token');
      const cleanQs = cleanParams.toString();
      const redirectTo = cleanQs ? `${pathname}?${cleanQs}` : pathname;

      if (isRateLimited(ip)) {
        res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('Zu viele Fehlversuche. Bitte kurz warten.');
        return;
      }

      const headers = {
        Location: redirectTo,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      };
      if (rawToken && safeEqual(rawToken, getActiveToken())) {
        clearAuthFailures(ip);
        headers['Set-Cookie'] = createSessionCookie(req);
      } else if (rawToken) {
        recordAuthFailure(ip);
      }
      res.writeHead(302, headers);
      res.end();
      return;
    }

    // 3. Public Auth Endpoints (Origin-protected above)
    if (pathname === '/api/auth/status' && method === 'GET') {
      const authenticated = isRequestAuthenticated(req);
      const payload = {
        enabled: Boolean(appConfig.security?.enabled),
        requireLocal: Boolean(REQUIRE_AUTH_ENV || appConfig.security?.requireLocal),
        authRequired: isAuthRequiredForReq(req),
        authenticated,
        isLocal: isLocalAddress(req.socket?.remoteAddress || ''),
      };
      if (authenticated) {
        payload.pin = getActivePin();
        payload.token = getActiveToken();
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(payload));
      return;
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const ip = getClientIp(req);
      if (isRateLimited(ip)) {
        res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: 'Zu viele Fehlversuche. Bitte kurz warten.' }));
        return;
      }
      let body;
      try {
        body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8'));
      } catch (_) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Ungültiges JSON.' }));
        return;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Ungültige Anfrage.' }));
        return;
      }
      const submittedPin = String(body.pin || '').replace(/\s+/g, '');
      const submittedToken = String(body.token || '').trim();
      const valid = (submittedPin && safeEqual(submittedPin, getActivePin()))
        || (submittedToken && safeEqual(submittedToken, getActiveToken()));
      if (!valid) {
        recordAuthFailure(ip);
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: 'Ungültiger PIN oder Token.' }));
        return;
      }
      clearAuthFailures(ip);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': createSessionCookie(req),
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': clearSessionCookie(req),
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // 4. Enforce PIN / Token Authentication for all protected /api/* and /data/* routes
    if ((pathname.startsWith('/api/') || pathname.startsWith('/data/')) && !isRequestAuthenticated(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: false, authRequired: true, error: 'Zugriff geschützt — bitte PIN eingeben oder QR-Code scannen.' }));
      return;
    }

    // 5. Authenticated Auth Management Endpoints
    if (pathname === '/api/auth/rotate' && method === 'POST') {
      appConfig.security.pin = generatePin();
      appConfig.security.token = generateToken();
      saveConfig();
      authSessions.clear();
      disconnectUnauthenticatedWsClients();
      broadcastStatus();
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      };
      if (isAuthRequiredForReq(req)) {
        headers['Set-Cookie'] = createSessionCookie(req);
      }
      res.writeHead(200, headers);
      res.end(JSON.stringify({ ok: true, pin: getActivePin(), token: getActiveToken(), enabled: Boolean(appConfig.security.enabled) }));
      return;
    }

    if (pathname === '/api/auth/config' && method === 'POST') {
      let body;
      try {
        body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8'));
      } catch (_) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Ungültiges JSON.' }));
        return;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Ungültige Anfrage.' }));
        return;
      }
      if (typeof body.enabled === 'boolean') {
        appConfig.security.enabled = body.enabled;
      }
      if (typeof body.requireLocal === 'boolean' && isLocalAddress(req.socket?.remoteAddress || '')) {
        appConfig.security.requireLocal = body.requireLocal;
      }
      saveConfig();
      if (appConfig.security.enabled) {
        authSessions.clear();
        disconnectUnauthenticatedWsClients();
      }
      broadcastStatus();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        ok: true,
        enabled: Boolean(appConfig.security.enabled),
        requireLocal: Boolean(REQUIRE_AUTH_ENV || appConfig.security.requireLocal),
        pin: getActivePin(),
        token: getActiveToken(),
      }));
      return;
    }

    if (pathname === '/api/config' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(getPublicConfig()));
      return;
    }

    if (pathname === '/api/config' && method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req)).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          throw new Error('Ungültige Konfiguration.');
        }
        const { security: _ignoredSec, __proto__: _ignoredProto, constructor: _ignoredCtor, prototype: _ignoredP, ...safeBody } = body;
        appConfig = { ...appConfig, ...safeBody };
        saveConfig();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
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
          saveConfig();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, logoUrl: '' }));
          return;
        }
        const ext = match[1] === 'svg+xml' ? 'svg' : match[1] === 'jpeg' ? 'jpg' : match[1];
        const fileName = `dj-logo.${ext}`;
        const filePath = path.join(DATA_DIR, fileName);
        fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
        appConfig.logoUrl = `/data/${fileName}?v=${Date.now()}`;
        saveConfig();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, logoUrl: appConfig.logoUrl }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/fixtures' && method === 'GET') {
      const custom = appConfig.customProfiles || {};
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        builtin: builtinProfiles,
        custom,
        all: { ...builtinProfiles, ...custom },
      }));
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
        const saved = {
          id: cleanId,
          manufacturer: String(prof.manufacturer || 'Custom').slice(0, 64),
          name: String(prof.name || cleanId).slice(0, 96),
          category: String(prof.category || 'wash'),
          visualType: Number.isFinite(prof.visualType) ? prof.visualType : 1,
          source: prof.source || 'custom',
          builtin: false,
          channels: prof.channels.slice(0, 64).map(c => ({
            role: String(c?.role || 'fixed'),
            ...(c?.value !== undefined ? { value: Number(c.value) || 0 } : {}),
            ...(c?.segment !== undefined ? { segment: Number(c.segment) || 0 } : {}),
          })),
        };
        appConfig.customProfiles[cleanId] = saved;
        saveConfig();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, profile: saved }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname.startsWith('/api/fixtures/') && method === 'DELETE') {
      let id;
      try {
        id = decodeURIComponent(pathname.slice('/api/fixtures/'.length));
      } catch (_) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Ungültige Fixture-ID (Encoding).' }));
        return;
      }
      if (appConfig.customProfiles && Object.prototype.hasOwnProperty.call(appConfig.customProfiles, id)) {
        delete appConfig.customProfiles[id];
        saveConfig();
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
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
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          ok: true,
          totalFixtures: index.fixtures.length,
          totalMatches,
          cachedAt: index.cachedAt,
          stale: Boolean(index.stale),
          warning: index.warning || null,
          manufacturers: index.manufacturers,
          results,
        }));
      } catch (err) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: `Open Fixture Library nicht erreichbar: ${err.message}` }));
      }
      return;
    }

    if (pathname === '/api/ofl/fixture' && method === 'GET') {
      try {
        const key = urlObj.searchParams.get('key') || '';
        const ofl = await fetchOflFixtureByKey(key);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, key: ofl.oflKey || key, ofl }));
      } catch (err) {
        const status = /Ungültiger OFL/.test(err.message) ? 400 : 502;
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/project/export' && method === 'GET') {
      const bundle = {
        format: 'taktlux-project',
        version: 1,
        exportedAt: new Date().toISOString(),
        show: appConfig.show,
        rigFixtures: appConfig.rigFixtures,
        savedRigs: appConfig.savedRigs,
        customProfiles: appConfig.customProfiles,
        liveCues: appConfig.liveCues,
        deskScenes: appConfig.deskScenes || appConfig.concertScenes || null,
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
        const body = JSON.parse((await readBody(req)).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Ungültige Projektdatei');
        if (body.show && typeof body.show === 'object') appConfig.show = { ...appConfig.show, ...body.show };
        if (Array.isArray(body.rigFixtures)) appConfig.rigFixtures = body.rigFixtures;
        if (body.savedRigs && typeof body.savedRigs === 'object') appConfig.savedRigs = { ...appConfig.savedRigs, ...body.savedRigs };
        if (body.customProfiles && typeof body.customProfiles === 'object') appConfig.customProfiles = { ...appConfig.customProfiles, ...body.customProfiles };
        if (Array.isArray(body.liveCues)) appConfig.liveCues = body.liveCues;
        if (Array.isArray(body.deskScenes)) appConfig.deskScenes = body.deskScenes;
        else if (Array.isArray(body.concertScenes)) appConfig.deskScenes = body.concertScenes;
        if (body.midi && typeof body.midi === 'object') appConfig.midi = { ...appConfig.midi, ...body.midi };
        if (body.os2l && typeof body.os2l === 'object') appConfig.os2l = { ...appConfig.os2l, ...body.os2l };
        if (body.artnet && typeof body.artnet === 'object') appConfig.artnet = { ...appConfig.artnet, ...body.artnet };
        if (body.sacn && typeof body.sacn === 'object') appConfig.sacn = { ...appConfig.sacn, ...body.sacn };
        saveConfig();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, config: getPublicConfig() }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/status' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(getHardwareStatus(true)));
      return;
    }

    if (pathname === '/api/network' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(getNetworkInfo(true)));
      return;
    }

    // Serve uploaded DJ logo image from data/ (never expose config.json or cache files)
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

    // Route /visual -> public/visual.html, /backdrop or /wall -> public/backdrop.html, / -> public/index.html
    let relPath = pathname === '/' ? 'index.html'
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
  } catch (err) {
    console.warn('[http] unhandled request error:', err?.message || err);
    if (!res.headersSent) {
      const status = err instanceof URIError ? 400 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: status === 400 ? 'Ungültige Anfrage.' : 'Interner Serverfehler.' }));
    } else {
      try { res.destroy(); } catch (_) {}
    }
  }
});

server.on('upgrade', (req, socket) => {
  socket.on('error', () => {});
  if ((req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.destroy();
    return;
  }

  const origin = req.headers.origin;
  if (!origin || !isAllowedOrigin(origin, req)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }

  if (!isRequestAuthenticated(req)) {
    socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }

  attachWebSocket(req, socket);
});

// Periodic telemetry push for counters
setInterval(() => {
  if (wsClients.size > 0) broadcastStatus();
}, 1500);

startDmxBridge();
if (appConfig.os2l.enabled) connectOs2l();

server.listen(PORT, HOST, () => {
  const netInfo = getNetworkInfo(true);
  const lanList = netInfo.urls.filter(u => !u.isVirtual);
  console.log('');
  console.log('  ======================================================');
  console.log('   TAKTLUX — DJ Light & Visual Controller');
  console.log(`   Dashboard (PC):  http://localhost:${PORT}`);
  if (netInfo.lanEnabled) {
    if (lanList.length) {
      lanList.forEach((u, i) => {
        const label = i === 0 ? 'Handy / WLAN:   ' : 'Weitere LAN-IP: ';
        console.log(`   ${label} ${u.url}  (${u.name})`);
      });
    } else if (netInfo.urls.length) {
      console.log(`   Handy / WLAN:    ${netInfo.urls[0].url}  (${netInfo.urls[0].name})`);
    } else {
      console.log(`   Handy / WLAN:    http://<PC-IP>:${PORT}`);
    }
    if (netInfo.authEnabled) {
      console.log(`   WLAN-PIN:        ${netInfo.pin}  (oder QR-Code im Dashboard)`);
    }
  }
  console.log(`   Beamer-Visual:   http://localhost:${PORT}/backdrop`);
  console.log(`   Virt. Buehne:    http://localhost:${PORT}/visual`);
  console.log('  ======================================================');
  console.log('');
});

process.on('SIGINT', () => {
  sendDmxBridgeCmd({ cmd: 'quit' });
  disconnectOs2l();
  process.exit(0);
});
