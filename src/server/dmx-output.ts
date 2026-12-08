/**
 * TAKTLUX — Multi-Universe Hardware DMX Output Manager
 * Handles:
 *  - Multi-Universe Art-Net UDP (port 6454, per-universe sequence counters)
 *  - Multi-Universe sACN / ANSI E1.31-2016 UDP (port 5568, per-universe multicast & sequence)
 *  - Cross-Platform USB-DMX Python Bridge (dmx-bridge.py, universe 0)
 *  - OS2L TCP Client Bridge for Wolfmix W1 (MK1 & MK2 via WTOOLS)
 */

import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { AppConfig } from '../types/models.ts';
import { ROOT_DIR } from './config.ts';
import { resolvePythonCommand } from './python-runtime.ts';

const SACN_CID = crypto.randomBytes(16);
const SACN_SOURCE_NAME = Buffer.alloc(64);
SACN_SOURCE_NAME.write('TaktLux', 0, 'utf8');

export function buildSacnPacket(dmxBytes: Uint8Array | Buffer, universe = 1, seq = 0, priority = 100): Buffer {
  const univ = Math.max(1, Math.min(63999, Number(universe) || 1));
  const prio = Math.max(0, Math.min(200, Number(priority) || 100));
  const pkt = Buffer.alloc(638);

  // Root Layer (38 bytes)
  pkt.writeUInt16BE(0x0010, 0);
  pkt.writeUInt16BE(0x0000, 2);
  pkt.write('ASC-E1.17\0\0\0', 4, 'ascii');
  pkt.writeUInt16BE(0x7000 | (638 - 16), 16);
  pkt.writeUInt32BE(0x00000004, 18);
  SACN_CID.copy(pkt, 22, 0, 16);

  // E1.31 Framing Layer (77 bytes)
  pkt.writeUInt16BE(0x7000 | (638 - 38), 38);
  pkt.writeUInt32BE(0x00000002, 40);
  SACN_SOURCE_NAME.copy(pkt, 44, 0, 64);
  pkt[108] = prio;
  pkt.writeUInt16BE(0x0000, 109);
  pkt[111] = seq & 0xFF;
  pkt[112] = 0x00;
  pkt.writeUInt16BE(univ, 113);

  // DMP Layer (523 bytes)
  pkt.writeUInt16BE(0x7000 | (638 - 115), 115);
  pkt[117] = 0x02;
  pkt[118] = 0xA1;
  pkt.writeUInt16BE(0x0000, 119);
  pkt.writeUInt16BE(0x0001, 121);
  pkt.writeUInt16BE(513, 123);
  pkt[125] = 0x00;
  const src = Buffer.isBuffer(dmxBytes) ? dmxBytes : Buffer.from(dmxBytes.buffer, dmxBytes.byteOffset, dmxBytes.byteLength);
  src.copy(pkt, 126, 0, Math.min(512, src.length));

  return pkt;
}

export class DmxOutputManager {
  getConfig: () => AppConfig;
  onStatusChanged: () => void;

  // Multi-universe buffers (universe 0..15 -> 512 bytes)
  universes = new Map<number, Buffer>([[0, Buffer.alloc(512)]]);
  lastDmxForward = 0;

  // Art-Net UDP
  artnetSocket: dgram.Socket;
  artnetSeqByUniv = new Map<number, number>();
  artnetFrames = 0;

  // sACN UDP
  sacnSocket: dgram.Socket;
  sacnSeqByUniv = new Map<number, number>();
  sacnFrames = 0;

  // OS2L TCP
  os2lState: {
    connected: boolean;
    statusText: string;
    beatsSent: number;
    socket: net.Socket | null;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
  } = {
    connected: false,
    statusText: 'Ausgeschaltet',
    beatsSent: 0,
    socket: null,
    reconnectTimer: null,
  };

  // USB-DMX Python Bridge
  private _shuttingDown = false;
  usbDmxState: {
    available: boolean;
    connected: boolean;
    port: string;
    protocol: string;
    ports: string[];
    message: string;
    proc: ChildProcess | null;
  } = {
    available: false,
    connected: false,
    port: '',
    protocol: 'open_dmx',
    ports: [],
    message: 'Initialisiere...',
    proc: null,
  };

  constructor(getConfig: () => AppConfig, onStatusChanged: () => void) {
    this.getConfig = getConfig;
    this.onStatusChanged = onStatusChanged;

    this.artnetSocket = dgram.createSocket('udp4');
    this.artnetSocket.bind(() => {
      try { this.artnetSocket.setBroadcast(true); } catch (_) {}
    });

    this.sacnSocket = dgram.createSocket('udp4');
    this.sacnSocket.bind(() => {
      try { this.sacnSocket.setMulticastTTL(16); } catch (_) {}
    });
  }

  getActiveUniverses(): number[] {
    return Array.from(this.universes.keys()).sort((a, b) => a - b);
  }

  private _getUniverseBuffer(univ: number): Buffer {
    const u = Math.max(0, Math.min(15, Math.floor(Number(univ) || 0)));
    let buf = this.universes.get(u);
    if (!buf) {
      buf = Buffer.alloc(512);
      this.universes.set(u, buf);
    }
    return buf;
  }

  // ---- Art-Net Multi-Universe ----
  sendArtNetUniverse(dmxBytes: Uint8Array | Buffer, universeOffset = 0): void {
    const cfg = this.getConfig();
    if (!cfg.artnet.enabled) return;
    const host = cfg.artnet.host || '255.255.255.255';
    const port = Number(cfg.artnet.port || 6454);
    const universe = (Number(cfg.artnet.universe || 0) + Math.max(0, universeOffset)) & 0x7fff;

    const seq = this.artnetSeqByUniv.get(universe) || 1;
    this.artnetSeqByUniv.set(universe, (seq % 255) + 1);

    const pkt = Buffer.alloc(18 + 512);
    pkt.write('Art-Net\0', 0, 'ascii');
    pkt.writeUInt16LE(0x5000, 8);
    pkt.writeUInt16BE(14, 10);
    pkt[12] = seq;
    pkt[13] = 0;
    pkt.writeUInt16LE(universe, 14);
    pkt.writeUInt16BE(512, 16);
    const src = Buffer.isBuffer(dmxBytes) ? dmxBytes : Buffer.from(dmxBytes.buffer, dmxBytes.byteOffset, dmxBytes.byteLength);
    src.copy(pkt, 18, 0, Math.min(512, src.length));

    this.artnetSocket.send(pkt, port, host, () => {});
    this.artnetFrames++;
  }

  // ---- sACN Multi-Universe ----
  sendSacnUniverse(dmxBytes: Uint8Array | Buffer, universeOffset = 0): void {
    const cfg = this.getConfig();
    if (!cfg.sacn.enabled) return;
    const baseUniv = Math.max(1, Math.min(63999, Number(cfg.sacn.universe) || 1));
    const univ = Math.max(1, Math.min(63999, baseUniv + Math.max(0, universeOffset)));
    const rawHost = String(cfg.sacn.host || '').trim();
    const host = (!rawHost || rawHost.toLowerCase() === 'multicast')
      ? `239.255.${(univ >> 8) & 0xFF}.${univ & 0xFF}`
      : rawHost;
    const port = Number(cfg.sacn.port || 5568);
    const prio = Number(cfg.sacn.priority ?? 100);

    const seq = this.sacnSeqByUniv.get(univ) || 0;
    this.sacnSeqByUniv.set(univ, (seq + 1) & 0xFF);

    const pkt = buildSacnPacket(dmxBytes, univ, seq, prio);
    this.sacnSocket.send(pkt, port, host, () => {});
    this.sacnFrames++;
  }

  /**
   * Dispatch one or more DMX universes to Art-Net, sACN & USB-DMX (capped at ~45 Hz).
   */
  sendMultiUniverse(universeMap: Map<number, Uint8Array | Buffer>, bypassRateLimit = false): void {
    const now = Date.now();
    if (!bypassRateLimit && now - this.lastDmxForward < 22) return;
    this.lastDmxForward = now;

    const cfg = this.getConfig();
    const sorted = Array.from(universeMap.entries()).sort((a, b) => a[0] - b[0]);

    for (const [uNum, raw] of sorted) {
      const u = Math.max(0, Math.min(15, Math.floor(Number(uNum) || 0)));
      const buf = this._getUniverseBuffer(u);
      buf.fill(0);
      const src = Buffer.isBuffer(raw) ? raw : Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
      src.copy(buf, 0, 0, Math.min(512, src.length));

      if (cfg.artnet.enabled) this.sendArtNetUniverse(buf, u);
      if (cfg.sacn.enabled) this.sendSacnUniverse(buf, u);
      if (u === 0 && cfg.usbdmx.enabled && this.usbDmxState.connected) {
        this.sendDmxBridgeCmd({ cmd: 'frame', dmx: buf.toString('base64') });
      }
    }
  }

  /**
   * Accepts either legacy single-universe base64 (`dmx`) or multi-universe map (`universes: { "0": b64, "1": b64 }`).
   */
  handleClientDmxFrame(msg: { dmx?: unknown; universes?: unknown }): void {
    const map = new Map<number, Buffer>();
    if (msg.universes && typeof msg.universes === 'object' && !Array.isArray(msg.universes)) {
      for (const [k, v] of Object.entries(msg.universes as Record<string, unknown>)) {
        if (typeof v !== 'string') continue;
        const u = Math.max(0, Math.min(15, Math.floor(Number(k) || 0)));
        map.set(u, Buffer.from(v, 'base64'));
      }
    } else if (typeof msg.dmx === 'string') {
      map.set(0, Buffer.from(msg.dmx, 'base64'));
    }
    if (map.size > 0) {
      this.sendMultiUniverse(map, false);
    }
  }

  // ---- OS2L TCP Client ----
  disconnectOs2l(): void {
    if (this.os2lState.reconnectTimer) {
      clearTimeout(this.os2lState.reconnectTimer);
      this.os2lState.reconnectTimer = null;
    }
    if (this.os2lState.socket) {
      try { this.os2lState.socket.destroy(); } catch (_) {}
      this.os2lState.socket = null;
    }
    this.os2lState.connected = false;
    this.os2lState.statusText = this.getConfig().os2l.enabled ? 'Warte auf WTOOLS...' : 'Ausgeschaltet';
  }

  connectOs2l(): void {
    this.disconnectOs2l();
    const cfg = this.getConfig();
    if (!cfg.os2l.enabled) {
      this.onStatusChanged();
      return;
    }
    const host = cfg.os2l.host || '127.0.0.1';
    const port = Number(cfg.os2l.port || 5000);
    this.os2lState.statusText = `Verbinde zu ${host}:${port}...`;
    this.onStatusChanged();

    const sock = new net.Socket();
    this.os2lState.socket = sock;
    sock.setNoDelay(true);

    sock.connect(port, host, () => {
      this.os2lState.connected = true;
      this.os2lState.statusText = `Verbunden mit WTOOLS (${host}:${port})`;
      this.onStatusChanged();
    });

    sock.on('error', (err: any) => {
      this.os2lState.connected = false;
      this.os2lState.statusText = `WTOOLS nicht erreichbar (${err.code || err.message}) — retry...`;
    });

    sock.on('close', () => {
      if (this.os2lState.socket === sock) {
        this.os2lState.socket = null;
        this.os2lState.connected = false;
        if (this.getConfig().os2l.enabled) {
          this.os2lState.statusText = `Warte auf WTOOLS (${host}:${port})...`;
          this.os2lState.reconnectTimer = setTimeout(() => this.connectOs2l(), 2500);
        } else {
          this.os2lState.statusText = 'Ausgeschaltet';
        }
        this.onStatusChanged();
      }
    });
  }

  sendOs2l(obj: Record<string, unknown>): void {
    if (!this.os2lState.connected || !this.os2lState.socket || this.os2lState.socket.destroyed) return;
    try {
      this.os2lState.socket.write(JSON.stringify(obj) + '\n');
      if (obj.evt === 'beat') this.os2lState.beatsSent++;
    } catch (_) {}
  }

  // ---- Python USB-DMX Bridge ----
  startDmxBridge(): void {
    if (this.usbDmxState.proc && this.usbDmxState.proc.stdin?.writable) return;

    const scriptPath = path.join(ROOT_DIR, 'dmx-bridge.py');
    if (!fs.existsSync(scriptPath)) {
      this.usbDmxState.available = false;
      this.usbDmxState.message = 'dmx-bridge.py nicht gefunden';
      this.onStatusChanged();
      return;
    }

    const pyRuntime = resolvePythonCommand(ROOT_DIR);
    if (!pyRuntime) {
      this.usbDmxState.available = false;
      this.usbDmxState.connected = false;
      this.usbDmxState.ports = [];
      this.usbDmxState.message = process.platform === 'win32'
        ? 'Python 3 nicht gefunden — bitte setup.bat ausführen oder Python 3 installieren'
        : 'Python 3 nicht gefunden — bitte setup.sh ausführen oder Python 3 installieren';
      this.onStatusChanged();
      return;
    }

    const py = spawn(pyRuntime.command, [...pyRuntime.prefixArgs, scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.usbDmxState.proc = py;
    let lineBuf = '';
    let stderrBuf = '';
    let receivedReady = false;

    py.stderr?.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 1024) {
        stderrBuf += chunk.toString('utf8');
      }
    });

    py.stdout?.on('data', (chunk: Buffer) => {
      lineBuf += chunk.toString('utf8');
      let idx: number;
      while ((idx = lineBuf.indexOf('\n')) >= 0) {
        const line = lineBuf.slice(0, idx).trim();
        lineBuf = lineBuf.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.evt === 'ready') {
            receivedReady = true;
            this.usbDmxState.available = true;
            this.usbDmxState.ports = msg.ports || [];
            this.usbDmxState.message = this.usbDmxState.ports.length
              ? `Bereit (${this.usbDmxState.ports.join(', ')})`
              : 'Bereit (kein COM-Port angeschlossen)';
            const cfg = this.getConfig();
            if (cfg.usbdmx.enabled && cfg.usbdmx.port) {
              this.sendDmxBridgeCmd({ cmd: 'open', port: cfg.usbdmx.port, protocol: cfg.usbdmx.protocol });
            }
            this.onStatusChanged();
          } else if (msg.evt === 'ports') {
            this.usbDmxState.ports = msg.ports || [];
            if (!this.usbDmxState.connected) {
              this.usbDmxState.message = this.usbDmxState.ports.length
                ? `Bereit (${this.usbDmxState.ports.join(', ')})`
                : 'Bereit (kein COM-Port angeschlossen)';
            }
            this.onStatusChanged();
          } else if (msg.evt === 'status') {
            this.usbDmxState.connected = Boolean(msg.connected);
            this.usbDmxState.port = msg.port || '';
            this.usbDmxState.protocol = msg.protocol || this.usbDmxState.protocol;
            this.usbDmxState.message = msg.message || '';
            this.onStatusChanged();
          } else if (msg.evt === 'error') {
            this.usbDmxState.connected = false;
            this.usbDmxState.message = msg.message || 'USB-DMX Fehler';
            this.onStatusChanged();
          }
        } catch (_) {}
      }
    });

    py.on('error', (err) => {
      if (this.usbDmxState.proc === py) this.usbDmxState.proc = null;
      this.usbDmxState.available = false;
      this.usbDmxState.connected = false;
      this.usbDmxState.message = `Python nicht verfügbar (${err.message})`;
      this.onStatusChanged();
    });

    py.on('exit', (code, signal) => {
      if (this.usbDmxState.proc === py) this.usbDmxState.proc = null;
      this.usbDmxState.connected = false;
      if (!this._shuttingDown) {
        if (!receivedReady) {
          this.usbDmxState.available = false;
          const detail = stderrBuf.trim().split(/\r?\n/).pop() || `Exit ${code ?? signal ?? 'unbekannt'}`;
          this.usbDmxState.message = `USB-DMX Bridge nicht gestartet (${detail})`;
        } else if (code !== 0 && code !== null) {
          this.usbDmxState.available = false;
          this.usbDmxState.message = `USB-DMX Bridge beendet (Exit ${code})`;
        }
        this.onStatusChanged();
      }
    });
  }

  scanUsbDmxPorts(): void {
    if (!this.usbDmxState.proc || !this.usbDmxState.proc.stdin?.writable) {
      this.startDmxBridge();
      return;
    }
    this.sendDmxBridgeCmd({ cmd: 'ports' });
  }

  configureUsbDmx(enabled: boolean, port: string, protocol: string): void {
    if (enabled && port) {
      if (!this.usbDmxState.proc || !this.usbDmxState.proc.stdin?.writable) {
        this.startDmxBridge();
        return;
      }
      this.sendDmxBridgeCmd({ cmd: 'open', port, protocol });
    } else {
      this.sendDmxBridgeCmd({ cmd: 'close' });
    }
  }

  sendDmxBridgeCmd(obj: Record<string, unknown>): void {
    if (!this.usbDmxState.proc || !this.usbDmxState.proc.stdin?.writable) return;
    try {
      this.usbDmxState.proc.stdin.write(JSON.stringify(obj) + '\n');
    } catch (_) {}
  }

  shutdown(): void {
    this._shuttingDown = true;
    this.sendDmxBridgeCmd({ cmd: 'quit' });
    this.disconnectOs2l();
    try { this.artnetSocket.close(); } catch (_) {}
    try { this.sacnSocket.close(); } catch (_) {}
  }
}
