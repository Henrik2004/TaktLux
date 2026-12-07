/**
 * TAKTLUX — Node.js Headless Show + Desk + Multi-Universe DMX Engine Host
 * Runs ShowEngine, ShowDesk and DmxUniverseEngine natively in Node.js (zero DOM) at 40 Hz.
 * Accepts external audio features from browser capture or runs headless Demo / SHOW Desk shows,
 * compiling all active DMX universes directly to Art-Net, sACN & USB-DMX without browser jitter.
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AppConfig, AudioMetricsFrame, EngineStatus, FixtureProfile, RigFixture } from '../types/models.ts';
import { ROOT_DIR } from './config.ts';
import type { DmxOutputManager } from './dmx-output.ts';

export interface EngineHostCallbacks {
  getConfig: () => AppConfig;
  getAllProfiles: () => Record<string, FixtureProfile>;
  dmxOutput: DmxOutputManager;
  broadcastFrame: (framePayload: string) => void;
}

export class ServerEngineHost {
  callbacks: EngineHostCallbacks;
  showEngine: any = null;
  showDesk: any = null;
  dmxEngine: any = null;
  normalizeFixtureInstance: ((f: any, idx: number, profiles: any) => RigFixture) | null = null;
  migrateLegacyConfig: ((cfg: any, profiles: any) => RigFixture[]) | null = null;

  appMode: 'live' | 'show' = 'live';
  serverDriven = false;
  lastStepAt = Date.now();
  lastClientDmxAt = 0;
  tickTimer: ReturnType<typeof setInterval> | null = null;
  lastFrame: any = null;

  constructor(callbacks: EngineHostCallbacks) {
    this.callbacks = callbacks;
  }

  async init(): Promise<void> {
    const showMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public', 'js', 'show-engine.js')).href);
    const deskMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public', 'js', 'show-desk.js')).href);
    const hwMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public', 'js', 'hardware-bridges.js')).href);
    const fixMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public', 'js', 'fixture-library.js')).href);

    this.showEngine = new showMod.ShowEngine();
    this.showDesk = new deskMod.ShowDesk();
    this.dmxEngine = new hwMod.DmxUniverseEngine();
    this.normalizeFixtureInstance = fixMod.normalizeFixtureInstance;
    this.migrateLegacyConfig = fixMod.migrateLegacyConfig;

    this.showEngine.onBeat = ({ isDownbeat, bpm }: { isDownbeat: boolean; bpm: number }) => {
      if (this.serverDriven) {
        this.callbacks.dmxOutput.sendOs2l({
          evt: 'beat',
          change: Boolean(isDownbeat),
          pos: 0,
          bpm: Number(bpm || 128),
        });
      }
    };

    this.syncFromConfig();
    this.startLoop();
  }

  syncFromConfig(): void {
    if (!this.showEngine || !this.showDesk) return;
    const cfg = this.callbacks.getConfig();
    const profiles = this.callbacks.getAllProfiles();

    Object.assign(this.showEngine.settings, cfg.show || {});
    const presetVal = String(cfg.show?.preset || 'festival');

    const migrated = this.migrateLegacyConfig ? this.migrateLegacyConfig(cfg, profiles) : [];
    if (migrated.length > 0) {
      this.showEngine.fixtures = migrated;
    } else if (presetVal.startsWith('saved:') && cfg.savedRigs?.[presetVal.slice(6)]) {
      this.showEngine.fixtures = cfg.savedRigs[presetVal.slice(6)].map((f, i) =>
        this.normalizeFixtureInstance ? this.normalizeFixtureInstance(f, i, profiles) : f
      );
    } else if (Array.isArray(cfg.rigFixtures) && cfg.rigFixtures.length > 0) {
      this.showEngine.fixtures = cfg.rigFixtures.map((f, i) =>
        this.normalizeFixtureInstance ? this.normalizeFixtureInstance(f, i, profiles) : f
      );
    } else {
      this.showEngine.loadRigPreset(presetVal);
    }
    this.showEngine.act.fill(1);
    this.showDesk.loadScenes(cfg.deskScenes || cfg.concertScenes || null);
    this.showDesk.syncFixtures(this.showEngine.fixtures);
  }

  noteClientDmxActivity(): void {
    this.lastClientDmxAt = Date.now();
  }

  feedAudioMetrics(metrics: AudioMetricsFrame): void {
    if (!this.showEngine) return;
    this.showEngine.feedExternalAudio(metrics);
  }

  handleCommand(msg: Record<string, unknown>): EngineStatus {
    if (!this.showEngine || !this.showDesk) return this.getStatus();
    const cmd = String(msg.cmd || '');

    switch (cmd) {
      case 'start':
      case 'set_running': {
        const running = cmd === 'start' ? true : Boolean(msg.running);
        this.serverDriven = running || this.showDesk.dmxLive;
        this.showEngine.setRunning(running);
        if (!running) this.dmxEngine.clearTestPose();
        break;
      }
      case 'stop': {
        this.showEngine.setRunning(false);
        this.showDesk.dmxLive = false;
        this.dmxEngine.clearTestPose();
        this.serverDriven = false;
        // Emit one zeroed standby frame across all active universes
        this.stepOnce(0.025, true);
        break;
      }
      case 'set_server_driven':
        this.serverDriven = Boolean(msg.enabled);
        break;
      case 'set_app_mode':
        this.appMode = msg.mode === 'show' ? 'show' : 'live';
        break;
      case 'blackout':
        if (this.appMode === 'show') {
          this.showDesk.blackout = typeof msg.value === 'boolean' ? msg.value : !this.showDesk.blackout;
        } else {
          this.showEngine.blackout = typeof msg.value === 'boolean' ? msg.value : !this.showEngine.blackout;
        }
        break;
      case 'drop':
        this.showEngine.triggerDrop();
        break;
      case 'strobe':
        this.showEngine.manualStrobe = Boolean(msg.value);
        break;
      case 'blinder':
        this.showEngine.manualBlinder = Boolean(msg.value);
        break;
      case 'next_look':
        this.showEngine.nextLook();
        break;
      case 'new_song':
        this.showEngine.newSong();
        break;
      case 'freeze':
        this.showEngine.freeze = typeof msg.value === 'boolean' ? msg.value : !this.showEngine.freeze;
        break;
      case 'tap':
        this.showEngine.tapTempo();
        break;
      case 'demo_audio':
        this.showEngine.useDemoMode(Number(msg.bpm) || 128);
        break;
      case 'set_test_scene':
        this.showEngine.setTestScene(String(msg.scene || 'off'));
        if (this.showEngine.testScene !== 'off') this.serverDriven = true;
        break;
      case 'locate':
        if (typeof msg.id === 'string' && msg.id) {
          this.dmxEngine.locateFixture(msg.id, Number(msg.ms) || 2000);
          this.serverDriven = true;
        }
        break;
      case 'desk_live':
        this.appMode = 'show';
        this.showDesk.dmxLive = typeof msg.value === 'boolean' ? msg.value : !this.showDesk.dmxLive;
        this.serverDriven = this.showDesk.dmxLive || this.showEngine.running;
        break;
      case 'desk_recall_scene':
        if (typeof msg.sceneId === 'string') {
          this.appMode = 'show';
          this.showDesk.dmxLive = true;
          this.serverDriven = true;
          this.showDesk.recallScene(msg.sceneId, this.showEngine.fixtures, Number(msg.fadeTime ?? this.showDesk.fadeTime));
        }
        break;
      case 'sync_config':
        this.syncFromConfig();
        break;
      default:
        break;
    }

    if (this.serverDriven) {
      this.lastClientDmxAt = 0;
      this.stepOnce(0.025, true);
    }
    return this.getStatus();
  }

  startLoop(): void {
    if (this.tickTimer) return;
    this.lastStepAt = Date.now();
    this.tickTimer = setInterval(() => {
      const now = Date.now();
      const dt = Math.max(0.005, Math.min(0.06, (now - this.lastStepAt) / 1000));
      this.lastStepAt = now;
      if (!this.serverDriven) return;
      // Yield DMX output if a browser dashboard explicitly sent DMX frames within the last 500ms
      if (now - this.lastClientDmxAt < 500) return;
      this.stepOnce(dt, false);
    }, 25);
  }

  stepOnce(dt = 0.025, forceDmx = false): any {
    if (!this.showEngine || !this.showDesk || !this.dmxEngine) return null;
    const profiles = this.callbacks.getAllProfiles();
    const frame = this.appMode === 'show'
      ? this.showDesk.step(dt, this.showEngine.fixtures, profiles)
      : this.showEngine.step(dt);

    this.lastFrame = frame;
    const universesMap = this.dmxEngine.computeUniverses(frame, this.showEngine.fixtures, profiles);
    this.callbacks.dmxOutput.sendMultiUniverse(universesMap, forceDmx);
    this.callbacks.broadcastFrame(JSON.stringify({ type: 'frame', frame, serverDriven: true }));
    return frame;
  }

  getStatus(): EngineStatus {
    return {
      running: Boolean(this.showEngine?.running),
      serverDriven: Boolean(this.serverDriven),
      appMode: this.appMode,
      deskLive: Boolean(this.showDesk?.dmxLive),
      phaseLabel: String(this.lastFrame?.phaseLabel || this.showEngine?.phaseLabel || 'STANDBY'),
      bpm: Number(this.showEngine?.bpm || 128),
      blackout: Boolean(this.appMode === 'show' ? this.showDesk?.blackout : this.showEngine?.blackout),
      fixtureCount: Array.isArray(this.showEngine?.fixtures) ? this.showEngine.fixtures.length : 0,
      activeUniverses: this.dmxEngine ? this.dmxEngine.getActiveUniverseIds() : [0],
      audioSource: this.showEngine?.audioMode === 'external' ? 'external' : 'demo',
    };
  }

  shutdown(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }
}
