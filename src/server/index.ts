/**
 * TAKTLUX — Modular Backend Bootstrap
 * Wires SQLite DB, Security/Auth, Multi-Universe DMX Output, Node Engine Host, `ws` Hub & HTTP Router.
 */

import http from 'node:http';
import type { AppConfig } from '../types/models.ts';
import { HOST, PORT, loadBuiltinFixtures } from './config.ts';
import { TaktLuxDatabase } from './db.ts';
import { DmxOutputManager } from './dmx-output.ts';
import { ServerEngineHost } from './engine-host.ts';
import { createHttpHandler } from './http-routes.ts';
import { AuthManager } from './security.ts';
import { WsHub } from './ws-hub.ts';

export async function startServer(): Promise<http.Server> {
  const builtinProfiles = loadBuiltinFixtures();
  const db = new TaktLuxDatabase();
  let appConfig: AppConfig = db.loadAppConfig();

  const getConfig = () => appConfig;
  const setConfig = (next: AppConfig) => { appConfig = next; };
  const saveConfig = () => db.saveAppConfig(appConfig);
  const getAllProfiles = () => ({ ...builtinProfiles, ...(appConfig.customProfiles || {}) });

  const auth = new AuthManager(getConfig);
  if (auth.ensureCredentials(appConfig)) {
    saveConfig();
  }

  let wsHub: WsHub;

  const dmxOutput = new DmxOutputManager(getConfig, () => {
    if (wsHub) wsHub.broadcastStatus();
  });

  const engineHost = new ServerEngineHost({
    getConfig,
    getAllProfiles,
    dmxOutput,
    broadcastFrame: (rawJson) => {
      if (wsHub) wsHub.broadcastServerFrame(rawJson);
    },
  });

  wsHub = new WsHub({
    getConfig,
    saveConfig,
    auth,
    dmxOutput,
    engineHost,
  });

  await engineHost.init();

  const httpHandler = createHttpHandler({
    getConfig,
    setConfig,
    saveConfig,
    builtinProfiles,
    db,
    auth,
    wsHub,
    engineHost,
  });

  const server = http.createServer((req, res) => {
    void httpHandler(req, res);
  });

  server.on('upgrade', (req, socket, head) => {
    wsHub.handleUpgrade(req, socket, head);
  });

  const telemetryTimer = setInterval(() => {
    if (wsHub.clients.size > 0) wsHub.broadcastStatus();
  }, 1500);

  dmxOutput.startDmxBridge();
  if (appConfig.os2l.enabled) dmxOutput.connectOs2l();

  const shutdown = () => {
    clearInterval(telemetryTimer);
    engineHost.shutdown();
    wsHub.shutdown();
    dmxOutput.shutdown();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await new Promise<void>((resolve) => {
    server.listen(PORT, HOST, () => {
      const netInfo = auth.getNetworkInfo(true);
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
      console.log(`   Datenbank:       ${db.dbPath}`);
      console.log('  ======================================================');
      console.log('');
      resolve();
    });
  });

  return server;
}

startServer().catch((err) => {
  console.error('[server] fatal startup error:', err);
  process.exit(1);
});
