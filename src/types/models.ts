/**
 * TAKTLUX — Shared TypeScript Domain & Protocol Models
 * Uses erasable TypeScript syntax so Node.js (>= 22.18) can execute directly without bundling.
 */

export interface Os2lConfig {
  enabled: boolean;
  host: string;
  port: number;
}

export interface ArtNetConfig {
  enabled: boolean;
  host: string;
  port: number;
  universe: number;
}

export interface SacnConfig {
  enabled: boolean;
  host: string;
  port: number;
  universe: number;
  priority: number;
}

export interface UsbDmxConfig {
  enabled: boolean;
  port: string;
  protocol: 'open_dmx' | 'enttec_pro' | string;
}

export interface MidiConfig {
  enabled: boolean;
  portName: string;
  channel: number;
  sendClock: boolean;
  sendPresets: boolean;
  sendDimmers: boolean;
  notes: Record<string, number>;
  cc: Record<string, number>;
}

export interface ShowSettings {
  preset: string;
  palette: number;
  customColors: string[];
  customColorCount: number;
  backdropPattern: number;
  movePattern: number;
  moveSpeed: number;
  moveSize: number;
  colorFx?: number;
  colorFxSpeed?: number;
  colorFxMix?: 'mixed' | 'mixed_bars' | 'all' | 'separate' | string;
  colorFxMaxColors?: number;
  idleMode: string;
  idleColor: string;
  intensity: number;
  haze: number;
  bloom: number;
  reflect: number;
  strobeEn: boolean;
  strobeAmt: number;
  sensitivity: number;
  truss: boolean;
  ledwall: boolean;
  crowd: boolean;
  booth: boolean;
  beamsOver: number;
  [key: string]: unknown;
}

export interface SecurityConfig {
  enabled: boolean;
  requireLocal: boolean;
  pin: string;
  token: string;
}

export interface FixtureChannelDef {
  role: string;
  value?: number;
  segment?: number;
}

export interface FixtureProfile {
  id: string;
  manufacturer: string;
  name: string;
  category: string;
  visualType: number;
  source?: string;
  builtin?: boolean;
  channels: FixtureChannelDef[];
}

export interface RigFixture {
  id: string;
  name: string;
  t?: number;
  x?: number;
  y?: number;
  a?: number;
  profileId: string;
  dmxEnabled?: boolean;
  universe?: number;
  addr?: number;
  group?: string;
  deskGroup?: string;
  colorRole?: string;
  invertPan?: boolean;
  invertTilt?: boolean;
  panRange?: [number, number];
  tiltRange?: [number, number];
  dimLimit?: number;
  [key: string]: unknown;
}

export interface CueRecord {
  id: string;
  slot: number;
  name: string;
  palette: number;
  customColors: string[];
  customColorCount: number;
  intensity: number;
  movePattern?: number;
  backdropPattern?: number;
  strobeAmt?: number;
  updatedAt?: number;
  [key: string]: unknown;
}

export interface SceneRecord {
  id: string;
  name: string;
  sortOrder?: number;
  fadeTime?: number;
  groupMasters?: Record<string, number>;
  groupMutes?: Record<string, boolean>;
  byGroup?: Record<string, unknown>;
  fixtures?: Record<string, unknown>;
  updatedAt?: number;
  [key: string]: unknown;
}

export type EffectCategory = 'movement' | 'color' | 'strobe' | 'backdrop' | 'custom';

export interface EffectRecord {
  id: string;
  name: string;
  category: EffectCategory;
  pattern: string;
  speed: number;
  size: number;
  spread: number;
  params: Record<string, unknown>;
  builtin: boolean;
  updatedAt?: number;
}

export interface AppConfig {
  os2l: Os2lConfig;
  artnet: ArtNetConfig;
  sacn: SacnConfig;
  usbdmx: UsbDmxConfig;
  midi: MidiConfig;
  dmxPatch: unknown[];
  show: ShowSettings;
  customFixtures: unknown[] | null;
  rigFixtures: RigFixture[];
  savedRigs: Record<string, RigFixture[]>;
  customProfiles: Record<string, FixtureProfile>;
  liveCues: CueRecord[] | null;
  deskScenes: SceneRecord[] | null;
  concertScenes?: SceneRecord[] | null;
  effects?: EffectRecord[];
  logoUrl: string;
  security: SecurityConfig;
}

export interface AudioMetricsFrame {
  bands: number[];
  rms: number;
  bassLin: number;
  beat: boolean;
  roll: boolean;
  rollIoi: number;
  centroid: number;
  bpm?: number;
}

export interface NetworkUrlEntry {
  name: string;
  ip: string;
  url: string;
  backdropUrl: string;
  visualUrl: string;
  qrUrl?: string;
  backdropAuthUrl?: string;
  visualAuthUrl?: string;
  recommended: boolean;
  isVirtual: boolean;
}

export interface NetworkInfo {
  port: number;
  host: string;
  lanEnabled: boolean;
  authEnabled: boolean;
  hostname: string;
  primaryUrl: string;
  urls: NetworkUrlEntry[];
  pin?: string;
  token?: string;
  qrUrl?: string;
}

export interface EngineStatus {
  running: boolean;
  serverDriven: boolean;
  appMode: 'live' | 'show';
  deskLive: boolean;
  phaseLabel: string;
  bpm: number;
  blackout: boolean;
  fixtureCount: number;
  activeUniverses: number[];
  audioSource: 'demo' | 'external';
}

export interface HardwareStatus {
  visualClients: number;
  dashboardClients: number;
  remoteClients: number;
  masterIsLocal: boolean;
  activeUniverses: number[];
  engine: EngineStatus;
  network: NetworkInfo;
  os2l: {
    enabled: boolean;
    connected: boolean;
    statusText: string;
    beatsSent: number;
  };
  artnet: {
    enabled: boolean;
    host: string;
    port: number;
    universe: number;
    framesSent: number;
  };
  sacn: {
    enabled: boolean;
    host: string;
    port: number;
    universe: number;
    priority: number;
    framesSent: number;
  };
  usbdmx: {
    available: boolean;
    enabled: boolean;
    connected: boolean;
    port: string;
    protocol: string;
    ports: string[];
    message: string;
  };
}
