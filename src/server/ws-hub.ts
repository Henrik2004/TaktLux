/**
 * TAKTLUX — WebSocket Hub powered by `ws` (RFC-6455, fragmentation, ping/pong & backpressure)
 * Handles:
 *  - Strict Origin & PIN/Token Session Authentication on HTTP upgrade
 *  - Master / Remote Dashboard Election & Synchronization
 *  - Multi-Universe DMX Frame Relay & Node Engine Commands / Audio Metrics
 */

import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { AppConfig, HardwareStatus } from '../types/models.ts';
import { MAX_WS_PAYLOAD_BYTES, REQUIRE_AUTH_ENV, getPublicConfig } from './config.ts';
import type { DmxOutputManager } from './dmx-output.ts';
import type { ServerEngineHost } from './engine-host.ts';
import { type AuthManager, isAllowedOrigin, isLocalAddress } from './security.ts';

export interface WsClientMeta {
  ws: WebSocket;
  role: string;
  isLocal: boolean;
  preferRemote: boolean;
  remoteAddress: string;
}

export interface WsHubContext {
  getConfig: () => AppConfig;
  saveConfig: () => void;
  auth: AuthManager;
  dmxOutput: DmxOutputManager;
  engineHost: ServerEngineHost;
}

export class WsHub {
  ctx: WsHubContext;
  wss: WebSocketServer;
  clients = new Set<WsClientMeta>();
  masterClient: WsClientMeta | null = null;
  lastRigPayload: string | null = null;
  lastSyncStatePayload: string | null = null;
  lastRemoteFrameForward = 0;

  constructor(ctx: WsHubContext) {
    this.ctx = ctx;
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_WS_PAYLOAD_BYTES,
    });
  }

  handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): void {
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

    if (!this.ctx.auth.isRequestAuthenticated(req)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this._attachClient(req, ws);
    });
  }

  private _attachClient(req: http.IncomingMessage, ws: WebSocket): void {
    const remoteAddress = req.socket?.remoteAddress || '';
    const client: WsClientMeta = {
      ws,
      role: 'unknown',
      isLocal: isLocalAddress(remoteAddress),
      preferRemote: false,
      remoteAddress,
    };
    this.clients.add(client);

    this.sendText(ws, JSON.stringify({ type: 'hw_status', status: this.getHardwareStatus(true) }));
    if (this.lastRigPayload) {
      this.sendText(ws, this.lastRigPayload);
    }

    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const raw = typeof data === 'string' ? data : data.toString('utf8');
      this._handleMessage(client, raw);
    });

    const cleanup = () => {
      if (!this.clients.has(client)) return;
      const wasDashboard = client.role === 'dashboard';
      const wasMaster = client === this.masterClient;
      this.clients.delete(client);
      if (wasDashboard || wasMaster) {
        this.electMaster();
        this.broadcastRoleState();
      }
      this.broadcastStatus();
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  }

  sendText(ws: WebSocket, text: string): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    // Basic backpressure guard for slow visual/remote clients on Wi-Fi
    if (ws.bufferedAmount > 2 * 1024 * 1024) return;
    try {
      ws.send(text);
    } catch (_) {}
  }

  broadcast(obj: string | Record<string, unknown>, exceptClient: WsClientMeta | null = null, roleFilter: string | null = null): void {
    const str = typeof obj === 'string' ? obj : JSON.stringify(obj);
    for (const client of this.clients) {
      if (client === exceptClient) continue;
      if (roleFilter && client.role !== roleFilter) continue;
      this.sendText(client.ws, str);
    }
  }

  broadcastServerFrame(rawFrameJson: string): void {
    this.broadcast(rawFrameJson, null, 'visual');
    const now = Date.now();
    if (now - this.lastRemoteFrameForward >= 38) {
      this.lastRemoteFrameForward = now;
      this.broadcast(rawFrameJson, null, 'dashboard');
    }
  }

  electMaster(): WsClientMeta | null {
    const dashboards: WsClientMeta[] = [];
    for (const c of this.clients) {
      if (c.role === 'dashboard') dashboards.push(c);
    }
    if (!dashboards.length) {
      this.masterClient = null;
      return null;
    }

    const rank = (c: WsClientMeta) => (c.preferRemote ? 0 : c.isLocal ? 2 : 1);
    let best = dashboards[0];
    for (const c of dashboards) {
      if (rank(c) > rank(best)) best = c;
    }

    if (this.masterClient && dashboards.includes(this.masterClient) && rank(this.masterClient) >= rank(best)) {
      return this.masterClient;
    }

    this.masterClient = best;
    return this.masterClient;
  }

  broadcastRoleState(): void {
    let dashboardClients = 0;
    let remoteClients = 0;
    for (const c of this.clients) {
      if (c.role === 'dashboard') {
        dashboardClients++;
        if (c !== this.masterClient) remoteClients++;
      }
    }
    for (const c of this.clients) {
      if (c.role !== 'dashboard') continue;
      this.sendText(c.ws, JSON.stringify({
        type: 'role_state',
        isMaster: c === this.masterClient,
        hasMaster: Boolean(this.masterClient),
        masterIsLocal: Boolean(this.masterClient?.isLocal),
        isLocal: Boolean(c.isLocal),
        dashboardClients,
        remoteClients,
      }));
    }
  }

  getHardwareStatus(includeSecrets = false): HardwareStatus {
    let visualClients = 0;
    let dashboardClients = 0;
    let remoteClients = 0;
    for (const c of this.clients) {
      if (c.role === 'visual') visualClients++;
      if (c.role === 'dashboard') {
        dashboardClients++;
        if (this.masterClient && c !== this.masterClient) remoteClients++;
      }
    }
    const cfg = this.ctx.getConfig();
    return {
      visualClients,
      dashboardClients,
      remoteClients,
      masterIsLocal: Boolean(this.masterClient?.isLocal),
      activeUniverses: this.ctx.dmxOutput.getActiveUniverses(),
      engine: this.ctx.engineHost.getStatus(),
      network: this.ctx.auth.getNetworkInfo(includeSecrets),
      os2l: {
        enabled: cfg.os2l.enabled,
        connected: this.ctx.dmxOutput.os2lState.connected,
        statusText: this.ctx.dmxOutput.os2lState.statusText,
        beatsSent: this.ctx.dmxOutput.os2lState.beatsSent,
      },
      artnet: {
        enabled: cfg.artnet.enabled,
        host: cfg.artnet.host,
        port: cfg.artnet.port,
        universe: cfg.artnet.universe,
        framesSent: this.ctx.dmxOutput.artnetFrames,
      },
      sacn: {
        enabled: cfg.sacn.enabled,
        host: cfg.sacn.host,
        port: cfg.sacn.port,
        universe: cfg.sacn.universe,
        priority: cfg.sacn.priority,
        framesSent: this.ctx.dmxOutput.sacnFrames,
      },
      usbdmx: {
        available: this.ctx.dmxOutput.usbDmxState.available,
        enabled: cfg.usbdmx.enabled,
        connected: this.ctx.dmxOutput.usbDmxState.connected,
        port: this.ctx.dmxOutput.usbDmxState.port,
        protocol: this.ctx.dmxOutput.usbDmxState.protocol,
        ports: this.ctx.dmxOutput.usbDmxState.ports,
        message: this.ctx.dmxOutput.usbDmxState.message,
      },
    };
  }

  broadcastStatus(): void {
    this.broadcast({ type: 'hw_status', status: this.getHardwareStatus(true) }, null, 'dashboard');
  }

  disconnectUnauthenticatedClients(): void {
    const cfg = this.ctx.getConfig();
    for (const c of Array.from(this.clients)) {
      const needsAuth = cfg.security?.enabled && (REQUIRE_AUTH_ENV || cfg.security?.requireLocal || !c.isLocal);
      if (needsAuth) {
        try { c.ws.close(4001, 'Re-authentication required'); } catch (_) {}
      }
    }
  }

  private _handleMessage(client: WsClientMeta, raw: string): void {
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch (_) {
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      return;
    }

    try {
      const cfg = this.ctx.getConfig();
      switch (msg.type) {
        case 'hello':
          client.role = typeof msg.role === 'string' ? msg.role : 'unknown';
          if (msg.preferRemote) client.preferRemote = true;
          if (client.role === 'visual' && this.lastRigPayload) {
            this.sendText(client.ws, this.lastRigPayload);
          }
          if (client.role === 'dashboard') {
            const prevMaster = this.masterClient;
            this.electMaster();
            this.broadcastRoleState();
            if (client !== this.masterClient) {
              if (this.lastRigPayload) this.sendText(client.ws, this.lastRigPayload);
              if (this.lastSyncStatePayload) this.sendText(client.ws, this.lastSyncStatePayload);
              if (this.masterClient) this.sendText(this.masterClient.ws, JSON.stringify({ type: 'request_sync' }));
            } else if (prevMaster !== this.masterClient && this.masterClient) {
              this.sendText(this.masterClient.ws, JSON.stringify({ type: 'request_sync' }));
            }
          }
          this.broadcastStatus();
          break;

        case 'frame': {
          if (this.masterClient && client !== this.masterClient) return;
          this.broadcast(raw, client, 'visual');
          const now = Date.now();
          if (now - this.lastRemoteFrameForward >= 38) {
            this.lastRemoteFrameForward = now;
            for (const c of this.clients) {
              if (c.role === 'dashboard' && c !== client) {
                this.sendText(c.ws, raw);
              }
            }
          }
          break;
        }

        case 'sync_state':
          if (this.masterClient && client !== this.masterClient) return;
          this.lastSyncStatePayload = raw;
          this.broadcast(raw, client, 'dashboard');
          break;

        case 'remote_cmd':
          if (this.masterClient && this.masterClient !== client) {
            this.sendText(this.masterClient.ws, raw);
          }
          break;

        case 'rig':
          this.lastRigPayload = raw;
          this.broadcast(raw, client, 'visual');
          this.broadcast(raw, client, 'dashboard');
          break;

        case 'os2l_beat':
          if (this.masterClient && client !== this.masterClient) return;
          this.ctx.dmxOutput.sendOs2l({
            evt: 'beat',
            change: Boolean(msg.change),
            pos: Number(msg.pos || 0),
            bpm: Number(msg.bpm || 128),
          });
          break;

        case 'os2l_btn':
          if (this.masterClient && client !== this.masterClient) return;
          this.ctx.dmxOutput.sendOs2l({
            evt: 'btn',
            name: String(msg.name || ''),
            state: msg.state === 'off' ? 'off' : 'on',
          });
          break;

        case 'dmx_frame':
          if (this.masterClient && client !== this.masterClient) return;
          this.ctx.engineHost.noteClientDmxActivity();
          this.ctx.dmxOutput.handleClientDmxFrame(msg);
          break;

        case 'audio_metrics':
          if (this.masterClient && client !== this.masterClient) return;
          this.ctx.engineHost.feedAudioMetrics(msg);
          break;

        case 'engine_cmd': {
          const status = this.ctx.engineHost.handleCommand(msg);
          this.broadcast({ type: 'engine_status', status }, null, 'dashboard');
          break;
        }

        case 'hw_config':
          if (msg.os2l && typeof msg.os2l === 'object') {
            cfg.os2l = { ...cfg.os2l, ...msg.os2l };
            this.ctx.dmxOutput.connectOs2l();
          }
          if (msg.artnet && typeof msg.artnet === 'object') {
            cfg.artnet = { ...cfg.artnet, ...msg.artnet };
          }
          if (msg.sacn && typeof msg.sacn === 'object') {
            cfg.sacn = { ...cfg.sacn, ...msg.sacn };
          }
          if (msg.usbdmx && typeof msg.usbdmx === 'object') {
            cfg.usbdmx = { ...cfg.usbdmx, ...msg.usbdmx };
            if (cfg.usbdmx.enabled && cfg.usbdmx.port) {
              this.ctx.dmxOutput.sendDmxBridgeCmd({ cmd: 'open', port: cfg.usbdmx.port, protocol: cfg.usbdmx.protocol });
            } else {
              this.ctx.dmxOutput.sendDmxBridgeCmd({ cmd: 'close' });
            }
          }
          this.ctx.saveConfig();
          this.broadcastStatus();
          break;

        case 'scan_ports':
          this.ctx.dmxOutput.sendDmxBridgeCmd({ cmd: 'ports' });
          break;

        case 'save_config':
          if (msg.midi && typeof msg.midi === 'object') cfg.midi = { ...cfg.midi, ...msg.midi };
          if (Array.isArray(msg.dmxPatch)) cfg.dmxPatch = msg.dmxPatch;
          if (msg.show && typeof msg.show === 'object') cfg.show = { ...cfg.show, ...msg.show };
          if ('customFixtures' in msg) cfg.customFixtures = msg.customFixtures;
          if (Array.isArray(msg.rigFixtures)) cfg.rigFixtures = msg.rigFixtures;
          if (msg.savedRigs && typeof msg.savedRigs === 'object') cfg.savedRigs = msg.savedRigs;
          if (msg.customProfiles && typeof msg.customProfiles === 'object') cfg.customProfiles = msg.customProfiles;
          if (Array.isArray(msg.liveCues)) cfg.liveCues = msg.liveCues;
          if (Array.isArray(msg.deskScenes)) cfg.deskScenes = msg.deskScenes;
          else if (Array.isArray(msg.concertScenes)) cfg.deskScenes = msg.concertScenes;
          this.ctx.saveConfig();
          this.ctx.engineHost.syncFromConfig();
          this.broadcast({ type: 'config_sync', config: getPublicConfig(cfg) }, client, 'dashboard');
          break;

        default:
          break;
      }
    } catch (err: any) {
      console.warn('[ws] message handler error:', err?.message || err);
    }
  }

  shutdown(): void {
    try { this.wss.close(); } catch (_) {}
  }
}
