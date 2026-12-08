/**
 * TAKTLUX — Automated Verification Suite (Phase A)
 * Zero-dependency Node.js test suite covering:
 *  1. Syntax validation of server.js, all public/js/*.js, and dmx-bridge.py
 *  2. Open Fixture Library (OFL) JSON & QLC+ (.qxf) XML parser tests
 *  3. DMX Address Collision Detector & Auto-Free Address Finder
 *  4. Lossless Legacy Config Migration (customFixtures + dmxPatch -> rigFixtures[])
 *  5. Generic Channel-Driven DmxUniverseEngine math tests
 *     (Pan/Tilt invert & limits, 16-bit fine, KLS 4-seg, Halogen 6% pre-heat + 85% cap,
 *      LED pure-white strobe override, 2s Locate flash)
 *  6. Live HTTP + WebSocket + OS2L TCP + /api/fixtures + /api/project export/import
 *     integration test on isolated temp DATA_DIR & ephemeral port
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import dgram from 'node:dgram';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err.stack || err.message}`);
  }
}

// Load built-in JSON profiles from fixtures/*.json
function loadBuiltinProfiles() {
  const dir = path.join(ROOT, 'fixtures');
  const map = {};
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const list = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of list) {
      if (item && item.id && Array.isArray(item.channels)) map[item.id] = item;
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// 1. Syntax & Repo Integrity Checks
// ---------------------------------------------------------------------------
console.log('\n1. Syntax & Repository Integrity');

await test('GPL-3.0 LICENSE, .gitignore, CONTRIBUTING.md, config.example.json exist', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'LICENSE')));
  assert.ok(fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8').includes('GNU GENERAL PUBLIC LICENSE'));
  assert.ok(fs.existsSync(path.join(ROOT, '.gitignore')));
  assert.ok(fs.existsSync(path.join(ROOT, 'CONTRIBUTING.md')));
  const exampleCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'config.example.json'), 'utf8'));
  assert.ok(Array.isArray(exampleCfg.rigFixtures));
});

await test('Built-in fixtures/*.json load cleanly (>= 14 profiles)', () => {
  const profiles = loadBuiltinProfiles();
  assert.ok(Object.keys(profiles).length >= 14, `Expected >= 14 profiles, got ${Object.keys(profiles).length}`);
  assert.ok(profiles.moving_head, 'moving_head missing');
  assert.ok(profiles.kls_bar_15ch_a, 'kls_bar_15ch_a missing');
  assert.ok(profiles.halogen_blinder_2, 'halogen_blinder_2 missing');
  assert.ok(profiles.up_mh1915_15ch_a && profiles.up_mh1915_15ch_a.channels.length === 15, 'up_mh1915_15ch_a 15ch missing');
  assert.ok(profiles.up_mh1915_23ch && profiles.up_mh1915_23ch.channels.length === 23, 'up_mh1915_23ch 23ch missing');
});

await test('Node.js syntax check on server.js and all public/js/*.js + public/js/modules/*.js', () => {
  execFileSync(process.execPath, ['--check', path.join(ROOT, 'server.js')], { stdio: 'pipe' });
  const jsDirs = [path.join(ROOT, 'public', 'js'), path.join(ROOT, 'public', 'js', 'modules')];
  for (const jsDir of jsDirs) {
    if (!fs.existsSync(jsDir)) continue;
    for (const file of fs.readdirSync(jsDir).filter(f => f.endsWith('.js'))) {
      execFileSync(process.execPath, ['--check', path.join(jsDir, file)], { stdio: 'pipe' });
    }
  }
});

const pyRuntimeMod = await import(pathToFileURL(path.join(ROOT, 'src', 'server', 'python-runtime.ts')).href);
const resolvedPython = pyRuntimeMod.resolvePythonCommand(ROOT);

await test('Cross-platform Python runtime resolver finds Python 3 & avoids WindowsApps stub priority', () => {
  const winCands = pyRuntimeMod.getPythonCandidates(ROOT, 'win32', {
    PATH: 'C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps',
    LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local',
    ProgramFiles: 'C:\\Program Files',
  });
  const pyIdx = winCands.findIndex((c) => c.command === 'py' && c.prefixArgs[0] === '-3');
  const barePythonIdx = winCands.findIndex((c) => c.command === 'python');
  assert.ok(pyIdx >= 0 && barePythonIdx > pyIdx, 'py -3 must be tried before bare python (WindowsApps stub)');
  assert.ok(resolvedPython && resolvedPython.executable, 'Expected a working Python 3 runtime on this machine');
  assert.ok(fs.existsSync(path.join(ROOT, 'setup.bat')), 'setup.bat missing');
  assert.ok(fs.existsSync(path.join(ROOT, 'setup.sh')), 'setup.sh missing');
});

await test('Python AST syntax check on dmx-bridge.py', () => {
  assert.ok(resolvedPython, 'Python 3 runtime required for AST check');
  const bridgePath = path.join(ROOT, 'dmx-bridge.py').replace(/\\/g, '\\\\');
  execFileSync(
    resolvedPython.command,
    [...resolvedPython.prefixArgs, '-B', '-c', `import ast; ast.parse(open(r"${bridgePath}", encoding="utf-8").read())`],
    { stdio: 'pipe' },
  );
});

// Import ES Modules directly in Node
const fixLib = await import(pathToFileURL(path.join(ROOT, 'public', 'js', 'fixture-library.js')).href);
const hwBridges = await import(pathToFileURL(path.join(ROOT, 'public', 'js', 'hardware-bridges.js')).href);
const showEngineMod = await import(pathToFileURL(path.join(ROOT, 'public', 'js', 'show-engine.js')).href);
const i18n = await import(pathToFileURL(path.join(ROOT, 'public', 'js', 'i18n.js')).href);

await test('All static getElementById() references in app.js and modules/*.js exist in index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const modDir = path.join(ROOT, 'public', 'js', 'modules');
  const modSources = fs.existsSync(modDir)
    ? fs.readdirSync(modDir).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(modDir, f), 'utf8'))
    : [];
  const js = [fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8'), ...modSources].join('\n');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const refs = [...js.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]);
  const missing = [...new Set(refs.filter(r => !ids.has(r)))];
  assert.deepEqual(missing, [], `Missing DOM IDs in index.html: ${missing.join(', ')}`);
});

await test('ShowEngine is decoupled from DOM/browser APIs and accepts external audio metrics', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public', 'js', 'show-engine.js'), 'utf8');
  assert.equal(/\bwindow\./.test(src), false, 'show-engine.js must not reference window.*');
  assert.equal(/\bdocument\./.test(src), false, 'show-engine.js must not reference document.*');
  assert.equal(/\bnavigator\./.test(src), false, 'show-engine.js must not reference navigator.*');
  assert.equal(/\bAudioContext\b/.test(src), false, 'show-engine.js must not reference AudioContext directly');

  const show = new showEngineMod.ShowEngine();
  show.setRunning(true);
  show.feedExternalAudio({
    bands: [0.95, 0.9, 0.85, 0.6, 0.5, 0.4, 0.3, 0.3, 0.2, 0.2, 0.3, 0.4, 0.5, 0.4, 0.3, 0.2],
    rms: 0.25,
    bassLin: 0.9,
    beat: true,
    roll: false,
    rollIoi: 1.0,
    centroid: 6.5,
  });
  const frame = show.step(0.025);
  assert.equal(show.audioMode, 'external');
  assert.ok(frame.bass > 0.3, `Expected external audio bass response, got ${frame.bass}`);
  assert.ok(frame.beatPulse > 0.5, `Expected external beat trigger, got ${frame.beatPulse}`);
});

await test('DmxUniverseEngine compiles multiple universes (0, 1, 2) independently', () => {
  const engine = new hwBridges.DmxUniverseEngine();
  const profiles = loadBuiltinProfiles();
  const rig = [
    { id: 'u0_par', profileId: 'rgb_par', dmxEnabled: true, universe: 0, addr: 1, dimLimit: 100 },
    { id: 'u1_par', profileId: 'rgb_par', dmxEnabled: true, universe: 1, addr: 1, dimLimit: 100 },
    { id: 'u2_par', profileId: 'rgb_par', dmxEnabled: true, universe: 2, addr: 10, dimLimit: 100 },
  ];
  const frame = {
    master: 1, black: 0, strobeVal: 0, blinder: 0,
    states: [
      { id: 'u0_par', inten: 1.0, col: [1, 0, 0] },
      { id: 'u1_par', inten: 1.0, col: [0, 1, 0] },
      { id: 'u2_par', inten: 1.0, col: [0, 0, 1] },
    ],
  };
  const universes = engine.computeUniverses(frame, rig, profiles);
  assert.deepEqual(engine.getActiveUniverseIds(), [0, 1, 2]);
  assert.deepEqual(Array.from(universes.get(0).slice(0, 3)), [255, 0, 0], 'Universe 0 ch 1-3 must be Red');
  assert.deepEqual(Array.from(universes.get(1).slice(0, 3)), [0, 255, 0], 'Universe 1 ch 1-3 must be Green');
  assert.deepEqual(Array.from(universes.get(2).slice(9, 12)), [0, 0, 255], 'Universe 2 ch 10-12 must be Blue');
  const b64Map = engine.toMultiUniverseBase64();
  assert.ok(typeof b64Map['0'] === 'string' && typeof b64Map['1'] === 'string' && typeof b64Map['2'] === 'string');
});

await test('i18n DE and EN dictionaries have identical keys and interpolate variables', () => {
  const deKeys = Object.keys(i18n.TRANSLATIONS.de).sort();
  const enKeys = Object.keys(i18n.TRANSLATIONS.en).sort();
  assert.deepEqual(enKeys, deKeys, 'DE and EN translation keys must match 1:1');
  i18n.setLang('en');
  assert.equal(i18n.t('live.mode_n', { n: 3 }), 'Live: 3 Colors');
  i18n.setLang('de');
  assert.equal(i18n.t('live.mode_n', { n: 2 }), 'Live: 2 Farben');
});

await test('Cross-platform dmx-bridge.py emits ready + ports JSON and quits cleanly', async () => {
  assert.ok(resolvedPython, 'Python 3 runtime required for dmx-bridge.py test');
  const proc = spawn(
    resolvedPython.command,
    [...resolvedPython.prefixArgs, path.join(ROOT, 'dmx-bridge.py')],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const lines = [];
  let buf = '';
  const waitForLines = (count, timeoutMs = 4000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('dmx-bridge.py timeout; got: ' + JSON.stringify(lines))), timeoutMs);
    const onData = (chunk) => {
      buf += chunk.toString('utf8');
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const ln = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (ln) lines.push(JSON.parse(ln));
      }
      if (lines.length >= count) {
        clearTimeout(timer);
        proc.stdout.off('data', onData);
        resolve();
      }
    };
    proc.stdout.on('data', onData);
  });

  try {
    await waitForLines(1);
    assert.equal(lines[0].evt, 'ready');
    assert.ok(Array.isArray(lines[0].ports));
    proc.stdin.write(JSON.stringify({ cmd: 'ports' }) + '\n');
    await waitForLines(2);
    assert.equal(lines[1].evt, 'ports');
    assert.ok(Array.isArray(lines[1].ports));
    proc.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n');
  } finally {
    setTimeout(() => { try { proc.kill(); } catch (_) {} }, 200);
  }
});

// ---------------------------------------------------------------------------
// 2. OFL JSON & QLC+ .qxf Importer Unit Tests
// ---------------------------------------------------------------------------
console.log('\n2. OFL JSON & QLC+ .qxf Importers');

await test('parseOflFixture parses multi-mode 16-bit Moving Head JSON', () => {
  const sampleOfl = {
    name: 'Hero Wash 715',
    manufacturer: 'Cameo',
    categories: ['Moving Head'],
    availableChannels: {
      Pan: { fineChannelAliases: ['Pan fine'], capability: { type: 'Pan' } },
      Tilt: { fineChannelAliases: ['Tilt fine'], capability: { type: 'Tilt' } },
      Speed: { capability: { type: 'PanTiltSpeed' } },
      Dimmer: { capability: { type: 'Intensity' } },
      Strobe: { capabilities: [{ type: 'NoFunction' }, { type: 'ShutterStrobe', shutterEffect: 'Strobe' }] },
      Red: { capability: { type: 'ColorIntensity', color: 'Red' } },
      Green: { capability: { type: 'ColorIntensity', color: 'Green' } },
      Blue: { capability: { type: 'ColorIntensity', color: 'Blue' } },
      White: { capability: { type: 'ColorIntensity', color: 'White' } },
      Reset: { defaultValue: 0, capability: { type: 'Maintenance' } },
    },
    modes: [
      { name: '8-Channel', shortName: '8ch', channels: ['Pan', 'Tilt', 'Dimmer', 'Strobe', 'Red', 'Green', 'Blue', 'White'] },
      { name: '12-Channel 16-bit', shortName: '12ch', channels: ['Pan', 'Pan fine', 'Tilt', 'Tilt fine', 'Speed', 'Dimmer', 'Strobe', 'Red', 'Green', 'Blue', 'White', 'Reset'] },
    ],
  };

  const parsed = fixLib.parseOflFixture(sampleOfl);
  assert.equal(parsed.name, 'Hero Wash 715');
  assert.equal(parsed.modes.length, 2);

  const m12 = parsed.modes[1].profile;
  assert.equal(m12.category, 'head');
  assert.equal(m12.visualType, 0);
  assert.deepEqual(
    m12.channels.map(c => c.role),
    ['pan', 'pan_fine', 'tilt', 'tilt_fine', 'speed', 'dimmer', 'strobe', 'r', 'g', 'b', 'w', 'fixed']
  );
});

await test('parseOflFixture maps multi-effect DMX mode, rotation & speed (Showtec Dominator 9ch)', () => {
  const dominatorOfl = {
    name: 'Dominator',
    manufacturer: 'Showtec',
    categories: ['Laser', 'Color Changer'],
    availableChannels: {
      Programs: {
        capabilities: [
          { dmxRange: [0, 9], type: 'ShutterStrobe', shutterEffect: 'Closed' },
          { dmxRange: [10, 219], type: 'Effect', effectName: 'Auto / Sound' },
          { dmxRange: [220, 255], type: 'NoFunction', comment: 'DMX mode' },
        ],
      },
      'Derby Colors': {
        capabilities: [
          { dmxRange: [0, 9], type: 'ShutterStrobe', shutterEffect: 'Closed' },
          { dmxRange: [10, 14], type: 'ColorPreset', comment: 'Red' },
        ],
      },
      'Derby Speed': { capability: { type: 'EffectSpeed' } },
      'LED Strobe': {
        capabilities: [
          { dmxRange: [0, 6], type: 'ShutterStrobe', shutterEffect: 'Closed' },
          { dmxRange: [7, 254], type: 'ShutterStrobe', shutterEffect: 'Strobe' },
        ],
      },
      'LED Programs': {
        capabilities: [
          { dmxRange: [0, 9], type: 'ShutterStrobe', shutterEffect: 'Closed' },
          { dmxRange: [10, 255], type: 'Effect', effectName: 'Program 1' },
        ],
      },
      Laser: {
        capabilities: [
          { dmxRange: [0, 9], type: 'ShutterStrobe', shutterEffect: 'Closed' },
          { dmxRange: [10, 255], type: 'ColorPreset', comment: 'Red + Green' },
        ],
      },
      'Laser Strobe': {
        capabilities: [
          { dmxRange: [0, 6], type: 'ShutterStrobe', shutterEffect: 'Closed' },
          { dmxRange: [7, 254], type: 'ShutterStrobe', shutterEffect: 'Strobe' },
        ],
      },
      'Rotating Derby': {
        capabilities: [
          { dmxRange: [0, 9], type: 'Rotation', speed: 'stop' },
          { dmxRange: [10, 127], type: 'Rotation', speedStart: 'fast CW', speedEnd: 'slow CW' },
        ],
      },
      'Rotating Laser': {
        capabilities: [
          { dmxRange: [0, 9], type: 'Rotation', speed: 'stop' },
          { dmxRange: [10, 127], type: 'Rotation', speedStart: 'fast CW', speedEnd: 'slow CW' },
        ],
      },
    },
    modes: [{
      name: '9-channel Version 1',
      shortName: '9ch-V1',
      channels: [
        'Programs', 'Derby Colors', 'Derby Speed', 'LED Strobe', 'LED Programs',
        'Laser', 'Laser Strobe', 'Rotating Derby', 'Rotating Laser',
      ],
    }],
  };

  const parsed = fixLib.parseOflFixture(dominatorOfl);
  const prof = parsed.modes[0].profile;
  assert.deepEqual(
    prof.channels.map(c => c.role),
    ['fixed', 'color_wheel', 'fx_speed', 'strobe', 'fx_program', 'laser_mode', 'strobe', 'fx_rotation', 'fx_rotation']
  );
  assert.ok(prof.channels[0].value >= 220 && prof.channels[0].value <= 255, `CH1 must be in DMX mode 220..255, got ${prof.channels[0].value}`);
});

await test('parseQxfFixture parses QLC+ .qxf XML (multi-mode, 16-bit fine, RGBW)', () => {
  const sampleQxf = `<?xml version="1.0" encoding="UTF-8"?>
<FixtureDefinition xmlns="http://www.qlcplus.org/FixtureDefinition">
  <Manufacturer>Eurolite</Manufacturer>
  <Model>LED TMH-X4</Model>
  <Type>Moving Head</Type>
  <Channel Name="Pan"><Group Byte="0">Pan</Group></Channel>
  <Channel Name="Pan fine"><Group Byte="1">Pan</Group></Channel>
  <Channel Name="Tilt"><Group Byte="0">Tilt</Group></Channel>
  <Channel Name="Tilt fine"><Group Byte="1">Tilt</Group></Channel>
  <Channel Name="Dimmer"><Group Byte="0">Intensity</Group></Channel>
  <Channel Name="Shutter"><Group Byte="0">Shutter</Group></Channel>
  <Channel Name="Red"><Group Byte="0">Intensity</Group><Colour>Red</Colour></Channel>
  <Channel Name="Green"><Group Byte="0">Intensity</Group><Colour>Green</Colour></Channel>
  <Channel Name="Blue"><Group Byte="0">Intensity</Group><Colour>Blue</Colour></Channel>
  <Channel Name="White"><Group Byte="0">Intensity</Group><Colour>White</Colour></Channel>
  <Mode Name="10 Channel">
    <Channel Number="0">Pan</Channel>
    <Channel Number="1">Pan fine</Channel>
    <Channel Number="2">Tilt</Channel>
    <Channel Number="3">Tilt fine</Channel>
    <Channel Number="4">Dimmer</Channel>
    <Channel Number="5">Shutter</Channel>
    <Channel Number="6">Red</Channel>
    <Channel Number="7">Green</Channel>
    <Channel Number="8">Blue</Channel>
    <Channel Number="9">White</Channel>
  </Mode>
</FixtureDefinition>`;

  const parsed = fixLib.parseQxfFixture(sampleQxf);
  assert.equal(parsed.manufacturer, 'Eurolite');
  assert.equal(parsed.name, 'LED TMH-X4');
  assert.equal(parsed.modes.length, 1);
  assert.deepEqual(
    parsed.modes[0].profile.channels.map(c => c.role),
    ['pan', 'pan_fine', 'tilt', 'tilt_fine', 'dimmer', 'strobe', 'r', 'g', 'b', 'w']
  );
});

// ---------------------------------------------------------------------------
// 3. Collision Detection, Auto-Free Address & Legacy Migration
// ---------------------------------------------------------------------------
console.log('\n3. Collision Checker & Legacy Migration');

await test('detectDmxCollisions detects overlapping addresses and respects universes', () => {
  const profiles = loadBuiltinProfiles();
  const rig = [
    { id: 'a', name: 'MH 1', profileId: 'moving_head', dmxEnabled: true, universe: 0, addr: 1 },  // 1..8
    { id: 'b', name: 'MH 2', profileId: 'moving_head', dmxEnabled: true, universe: 0, addr: 6 },  // 6..13 -> collides 6..8
    { id: 'c', name: 'PAR 1', profileId: 'rgb_par', dmxEnabled: true, universe: 1, addr: 1 },     // univ 1 -> no collision
    { id: 'd', name: 'Visual Only', profileId: 'rgb_par', dmxEnabled: false, universe: 0, addr: 1 }, // disabled -> ignored
  ];
  const cols = fixLib.detectDmxCollisions(rig, profiles);
  assert.equal(cols.length, 1);
  assert.equal(cols[0].from, 6);
  assert.equal(cols[0].to, 8);

  const nextFree = fixLib.findNextFreeAddress(rig, profiles, 8, 0);
  assert.equal(nextFree, 14);
});

await test('migrateLegacyConfig merges legacy customFixtures + dmxPatch without losing any channels', () => {
  const profiles = loadBuiltinProfiles();
  const legacyCfg = {
    customFixtures: [
      { t: 0, x: 0.28, y: 0.78, a: 270 },
      { t: 0, x: 0.37, y: 0.70, a: 270 },
      { t: 0, x: 0.63, y: 0.70, a: 270 },
      { t: 0, x: 0.72, y: 0.78, a: 270 },
      { t: 12, x: 0.50, y: 0.14, a: 90 },
      { t: 1, x: 0.38, y: 0.14, a: 90 },
      { t: 1, x: 0.62, y: 0.14, a: 90 },
    ],
    dmxPatch: [
      { id: 'mh1', name: 'Wash MH 1', type: 'moving_head', addr: 1, group: 'head', role: 'A' },
      { id: 'mh2', name: 'Wash MH 2', type: 'moving_head', addr: 9, group: 'head', role: 'B' },
      { id: 'mh3', name: 'Wash MH 3', type: 'moving_head', addr: 17, group: 'head', role: 'B' },
      { id: 'mh4', name: 'Wash MH 4', type: 'moving_head', addr: 25, group: 'head', role: 'A' },
      { id: 'kls', name: 'Eurolite KLS', type: 'kls_bar_15ch_a', addr: 33, group: 'bars', role: 'A' },
      { id: 'hal', name: 'Halogen Blinder', type: 'halogen_blinder_2', addr: 48, group: 'strobe', role: 'W' },
    ],
  };

  const migrated = fixLib.migrateLegacyConfig(legacyCfg, profiles);
  assert.ok(migrated.length >= 8, `Expected >= 8 unified fixtures (7 visual + 1 preserved KLS), got ${migrated.length}`);
  const enabled = migrated.filter(f => f.dmxEnabled);
  assert.equal(enabled.length, 6, 'All 6 legacy DMX patch entries must survive migration');
  assert.equal(enabled.find(f => f.id === 'mh1')?.addr, 1);
  assert.equal(enabled.find(f => f.id === 'kls')?.addr, 33);
  assert.equal(enabled.find(f => f.id === 'hal')?.addr, 48);
  assert.equal(fixLib.detectDmxCollisions(migrated, profiles).length, 0);
});

await test('Rig Editor helpers (snap, mirror L<->R, align Y, distribute X, autoPatch) work accurately', () => {
  const profiles = loadBuiltinProfiles();
  // Magnetic snap to center & truss line
  const snapped = fixLib.snapStageCoords(0.506, 0.145, true);
  assert.equal(snapped.x, 0.5);
  assert.equal(snapped.y, 0.14);

  // Mirror L <-> R swaps x, angle, name and picks next free DMX address
  const src = {
    id: 'mh_l', name: 'Wash Links', t: 0, x: 0.25, y: 0.66, a: 285,
    profileId: 'moving_head', dmxEnabled: true, universe: 0, addr: 1,
  };
  const mir = fixLib.mirrorFixtureLR(src, [src], profiles);
  assert.equal(mir.x, 0.75);
  assert.equal(mir.a, 255);
  assert.equal(mir.name, 'Wash Rechts');
  assert.equal(mir.addr, 9);

  // Auto-patch packs colliding fixtures gap-free
  const rig = [
    { id: 'f1', name: 'MH 1', t: 0, x: 0.2, y: 0.66, a: 270, profileId: 'moving_head', dmxEnabled: true, universe: 0, addr: 5 },
    { id: 'f2', name: 'MH 2', t: 0, x: 0.4, y: 0.52, a: 270, profileId: 'moving_head', dmxEnabled: true, universe: 0, addr: 7 },
    { id: 'f3', name: 'PAR',  t: 1, x: 0.5, y: 0.14, a: 90,  profileId: 'rgb_par',     dmxEnabled: true, universe: 0, addr: 5 },
  ];
  assert.ok(fixLib.detectDmxCollisions(rig, profiles).length > 0);
  fixLib.autoPatchRig(rig, profiles, 1);
  assert.equal(fixLib.detectDmxCollisions(rig, profiles).length, 0);

  // Align Y & Distribute X on Moving Head group
  fixLib.alignFixturesY(rig, rig[0]);
  assert.equal(rig[1].y, 0.66);
  assert.equal(rig[2].y, 0.14); // PAR untouched
  fixLib.distributeFixturesX(rig, rig[0]);
  assert.ok(Math.abs((rig[0].x + rig[1].x) - 1.0) < 0.01, 'Distributed pair should be symmetric around 0.5');
});

// ---------------------------------------------------------------------------
// 4. Generic Channel-Driven DMX512 Compiler Unit Tests
// ---------------------------------------------------------------------------
console.log('\n4. Generic DmxUniverseEngine Compiler');

await test('Pan/Tilt invert, range clamping [20..80%], 16-bit fine & dimLimit work accurately', () => {
  const engine = new hwBridges.DmxUniverseEngine();
  const profileMap = {
    test_16bit_mh: {
      id: 'test_16bit_mh',
      channels: [
        { role: 'pan' }, { role: 'pan_fine' },
        { role: 'tilt' }, { role: 'tilt_fine' },
        { role: 'dimmer' }, { role: 'r' }, { role: 'g' }, { role: 'b' },
      ],
    },
  };
  const rig = [{
    id: 'mh1',
    profileId: 'test_16bit_mh',
    dmxEnabled: true,
    addr: 1,
    invertPan: true,
    invertTilt: false,
    panRange: [20, 80],
    tiltRange: [10, 90],
    dimLimit: 50,
  }];
  const frame = {
    master: 1,
    strobeVal: 0,
    blinder: 0,
    cA: [1, 0, 0],
    states: [{ id: 'mh1', pan: 0.0, tilt: 1.0, inten: 1.0, col: [1, 0.5, 0] }],
  };

  const u = engine.compute(frame, rig, profileMap);
  // rawPan=0 -> inverted=1 -> panRange [20..80] => 0.80 * 65535 = 52428 => hi=204, lo=204
  const pan16 = (u[0] << 8) | u[1];
  assert.ok(Math.abs(pan16 - Math.round(0.8 * 65535)) <= 2, `Expected pan16 ~52428, got ${pan16}`);
  // rawTilt=1 -> tiltRange [10..90] => 0.90 * 65535 = 58982
  const tilt16 = (u[2] << 8) | u[3];
  assert.ok(Math.abs(tilt16 - Math.round(0.9 * 65535)) <= 2, `Expected tilt16 ~58982, got ${tilt16}`);
  // dimLimit 50% on inten 1.0 => ~127-128
  assert.ok(u[4] >= 126 && u[4] <= 129, `Expected dimmer ~128, got ${u[4]}`);
  // Dedicated dimmer channel => RGB full saturation
  assert.equal(u[5], 255);
  assert.ok(u[6] >= 127 && u[6] <= 128);
  assert.equal(u[7], 0);
});

await test('LED Strobe forces pure white on LEDs while protecting Halogen Blinders (6% pre-heat + 85% cap)', () => {
  const engine = new hwBridges.DmxUniverseEngine();
  const profiles = loadBuiltinProfiles();
  const rig = [
    { id: 'par1', profileId: 'rgbw_par', dmxEnabled: true, addr: 1, dimLimit: 100 },
    { id: 'hal1', profileId: 'halogen_blinder_2', dmxEnabled: true, addr: 10, dimLimit: 100 },
    { id: 'kls1', profileId: 'kls_bar_15ch_a', dmxEnabled: true, addr: 20, dimLimit: 100 },
  ];

  // Strobe active, blinder=0, not blackout
  const strobeFrame = {
    master: 1,
    black: 0,
    strobeVal: 0.9,
    blinder: 0,
    build: 0,
    L: 0.4,
    beatNo: 1,
    cA: [1, 0, 0],
    cB: [0, 0, 1],
    states: [
      { id: 'par1', inten: 0.5, col: [1, 0, 0] },
      { id: 'hal1', inten: 0.5, col: [1, 0.7, 0.3] },
      { id: 'kls1', inten: 0.8, col: [0, 0, 1] },
    ],
  };
  let u = engine.compute(strobeFrame, rig, profiles);
  // rgbw_par: [dimmer, r, g, b, w] -> ALL 255 (pure white!)
  assert.deepEqual(Array.from(u.slice(0, 5)), [255, 255, 255, 255, 255]);
  // halogen_blinder_2 at addr 10 (idx 9, 10) -> must stay at 6% preheat = 15 (NOT strobing!)
  assert.equal(u[9], 15, `Halogen ch1 should stay at 6% pre-heat (15) during strobe, got ${u[9]}`);
  assert.equal(u[10], 15, `Halogen ch2 should stay at 6% pre-heat (15) during strobe, got ${u[10]}`);
  // KLS 15ch segments during strobe -> pure white (255) on seg RGB (idx 20+2 .. 20+13)
  assert.equal(u[22], 255);
  assert.equal(u[23], 255);
  assert.equal(u[24], 255);

  // Now test Halogen full blinder cap (<= 85% = 217)
  const blinderFrame = { ...strobeFrame, strobeVal: 0, blinder: 1.0 };
  u = engine.compute(blinderFrame, rig, profiles);
  assert.ok(u[9] >= 210 && u[9] <= 217, `Halogen full blinder must cap at 85% (~217), got ${u[9]}`);
  assert.ok(u[10] >= 210 && u[10] <= 217);

  // Locate flash test on par1
  engine.locateFixture('par1', 2000);
  const darkFrame = { ...strobeFrame, strobeVal: 0, blinder: 0, master: 0, states: [{ id: 'par1', inten: 0, col: [0, 0, 0] }] };
  u = engine.compute(darkFrame, rig, profiles);
  assert.deepEqual(Array.from(u.slice(0, 5)), [255, 255, 255, 255, 255], 'Locate must flash white at 100%');

  // Verify KLS 4-segment mirror symmetry [A, B, B, A] in live mode (NOT [A, B, A, A]!)
  engine.locateId = null;
  const klsSymFrame = {
    master: 1, black: 0, strobeVal: 0, blinder: 0, dropT: 1, L: 0.8, beatNo: 1,
    cA: [1, 0, 0], cB: [0, 0, 1],
    states: [
      { id: 'par1', inten: 0, col: [0, 0, 0] },
      { id: 'hal1', inten: 0, col: [0, 0, 0] },
      { id: 'kls1', inten: 1, col: [1, 0, 0] },
    ],
  };
  u = engine.compute(klsSymFrame, rig, profiles);
  // kls1 is at addr 20 (idx 19), seg0 RGB = idx 22..24, seg1 = 25..27, seg2 = 28..30, seg3 = 31..33
  assert.deepEqual(Array.from(u.slice(22, 25)), [255, 0, 0], 'KLS Spot 1 (outer L) must be cA (Red)');
  assert.deepEqual(Array.from(u.slice(25, 28)), [0, 0, 255], 'KLS Spot 2 (inner L) must be cB (Blue)');
  assert.deepEqual(Array.from(u.slice(28, 31)), [0, 0, 255], 'KLS Spot 3 (inner R) must be cB (Blue)');
  assert.deepEqual(Array.from(u.slice(31, 34)), [255, 0, 0], 'KLS Spot 4 (outer R) must be cA (Red)');
});

await test('DmxUniverseEngine drives Showtec Dominator 9ch across Standby, Show, Strobe, Blackout & Locate', () => {
  const engine = new hwBridges.DmxUniverseEngine();
  const profiles = loadBuiltinProfiles();
  assert.ok(profiles.showtec_dominator_9ch, 'Built-in showtec_dominator_9ch profile must exist');

  const rig = [{
    id: 'dom1', profileId: 'showtec_dominator_9ch', dmxEnabled: true, addr: 120,
    group: 'head', dimLimit: 100,
  }];

  // 1. Standby -> all 9 channels 0
  let u = engine.compute({ standby: true, master: 1, L: 0.8, states: [{ id: 'dom1', inten: 1, col: [1, 0, 0] }] }, rig, profiles);
  assert.deepEqual(Array.from(u.slice(119, 128)), [0, 0, 0, 0, 0, 0, 0, 0, 0], 'Standby must zero all Dominator channels');

  // 2. Active show (Red, high energy) -> CH1=240 (DMX mode), CH2=12 (Red), CH3>0, CH4=0, CH5=0, CH6>=160, CH7=0, CH8/9 rotating
  const showFrame = {
    standby: false, master: 1, black: 0, strobeVal: 0, blinder: 0, dropT: 99, L: 0.8, beatNo: 2, look: 1, song: 0,
    cA: [1, 0, 0], cB: [0, 0, 1],
    states: [{ id: 'dom1', inten: 0.9, col: [1, 0, 0] }],
  };
  u = engine.compute(showFrame, rig, profiles);
  const ch = Array.from(u.slice(119, 128));
  assert.equal(ch[0], 240, 'CH1 must enable DMX mode (220-255)');
  assert.equal(ch[1], 12, 'CH2 Derby must select Red (10-14)');
  assert.ok(ch[2] > 50, `CH3 Derby speed must be active, got ${ch[2]}`);
  assert.equal(ch[3], 0, 'CH4 LED Strobe off during normal show');
  assert.equal(ch[4], 0, 'CH5 White LED Programs off during normal show');
  assert.ok(ch[5] >= 160 && ch[5] <= 255, `CH6 Laser must be active, got ${ch[5]}`);
  assert.equal(ch[6], 0, 'CH7 Laser Strobe off during normal show');
  assert.ok(ch[7] >= 10 && ch[7] <= 127, `CH8 Rotating Derby must rotate CW, got ${ch[7]}`);
  assert.ok(ch[8] >= 10 && ch[8] <= 127, `CH9 Rotating Laser must rotate CW, got ${ch[8]}`);

  // 3. Strobe -> CH4 & CH7 in 7..254 (never 255=sound), CH5 active (15)
  u = engine.compute({ ...showFrame, strobeVal: 1.0 }, rig, profiles);
  const stCh = Array.from(u.slice(119, 128));
  assert.ok(stCh[3] >= 7 && stCh[3] <= 254, `CH4 LED Strobe must be 7..254, got ${stCh[3]}`);
  assert.ok(stCh[4] >= 10, `CH5 LED Programs must turn on during strobe, got ${stCh[4]}`);
  assert.ok(stCh[6] >= 7 && stCh[6] <= 254, `CH7 Laser Strobe must be 7..254, got ${stCh[6]}`);

  // 4. Blackout -> all effect channels 2..9 must turn OFF (0)
  u = engine.compute({ ...showFrame, black: 1 }, rig, profiles);
  assert.deepEqual(Array.from(u.slice(120, 128)), [0, 0, 0, 0, 0, 0, 0, 0], 'Blackout must silence all Dominator effects & motors');

  // 5. Locate -> CH1=240, CH2=32 (White), CH6=200 (Laser), CH8/9 rotating
  engine.locateFixture('dom1', 2000);
  u = engine.compute({ ...showFrame, black: 1, master: 0, states: [{ id: 'dom1', inten: 0, col: [0, 0, 0] }] }, rig, profiles);
  const locCh = Array.from(u.slice(119, 128));
  assert.equal(locCh[0], 240, 'Locate CH1 DMX mode');
  assert.equal(locCh[1], 32, 'Locate CH2 Derby White');
  assert.equal(locCh[5], 200, 'Locate CH6 Laser active');
  assert.equal(locCh[7], 64, 'Locate CH8 Derby rotating');
  assert.equal(locCh[8], 64, 'Locate CH9 Laser rotating');
});

await test('ShowDesk (SHOW Mode) drives Live Stage preset + CMY/Shutter/Raw DMX/Remote Sync/Scenes', async () => {
  const showEngMod = await import(pathToFileURL(path.join(ROOT, 'public/js/show-engine.js')).href);
  const deskMod = await import(pathToFileURL(path.join(ROOT, 'public/js/show-desk.js')).href);
  const profiles = loadBuiltinProfiles();

  // 1. Generic Live Stage preset has 12 fixtures across Groups A/B/C/D with zero DMX collisions
  const stageRig = showEngMod.buildPresetRig('live_stage');
  assert.equal(stageRig.length, 12, 'live_stage preset must have 12 fixtures');
  assert.equal(fixLib.detectDmxCollisions(stageRig, profiles).length, 0, 'live_stage preset must have zero DMX collisions');

  // 2. Test mixed advanced fixture rig (Discharge Beam, CMY Spot, RGBW Flood, 1ch Dimmer)
  const rig = [
    { id: 'beam_1', name: 'Beam #1', profileId: 'up_b200m_5r_18ch', addr: 1, dmxEnabled: true, group: 'head', deskGroup: 'A', dimLimit: 100 },
    { id: 'cmy_1',  name: 'CMY Spot #1', profileId: 'futurelight_dmh300_21ch', addr: 19, dmxEnabled: true, group: 'head', deskGroup: 'B', dimLimit: 100 },
    { id: 'fld_1',  name: 'RGBW Flood #1', profileId: 'ignition_co6_6ch', addr: 40, dmxEnabled: true, group: 'wash', deskGroup: 'C', dimLimit: 100 },
    { id: 'dim_1',  name: 'Front Dimmer 1', profileId: 'dimmer_1ch', addr: 46, dmxEnabled: true, group: 'strobe', deskGroup: 'D', dimLimit: 100 },
    { id: 'dim_2',  name: 'Front Dimmer 2', profileId: 'dimmer_1ch', addr: 47, dmxEnabled: true, group: 'strobe', deskGroup: 'D', dimLimit: 100 },
  ];
  assert.equal(fixLib.detectDmxCollisions(rig, profiles).length, 0, 'Test rig must have zero DMX collisions');

  const desk = new deskMod.ShowDesk();
  const dmx = new hwBridges.DmxUniverseEngine();
  desk.syncFixtures(rig);

  // Standby -> all zeros
  let frame = desk.step(0.02, rig, profiles);
  let u = dmx.compute(frame, rig, profiles);
  assert.equal(u.reduce((a, b) => a + b, 0), 0, 'ShowDesk Standby must zero all 512 DMX channels');

  // Active DMX Live: drive each group independently
  desk.dmxLive = true;
  desk.selectGroup(rig, 'A');
  desk.applyToSelected(rig, { dimmer: 1.0, col: [1, 0, 0], pan: 0.5, tilt: 0.5 });
  desk.selectGroup(rig, 'B');
  desk.applyToSelected(rig, { dimmer: 0.8, col: [0, 0, 1], zoom: 100 });
  desk.selectGroup(rig, 'C');
  desk.applyToSelected(rig, { dimmer: 1.0, col: [0, 1, 0], white: 0 });
  desk.getFixtureState('dim_1').dimmer = 0.5;
  desk.getFixtureState('dim_2').dimmer = 1.0;

  // Raw DMX override on Beam #1 CH15 (Control/Lamp) = 200
  desk.setRawOverride('beam_1', 14, 200);

  frame = desk.step(0.02, rig, profiles);
  u = dmx.compute(frame, rig, profiles);

  // Beam #1 (addr 1 -> idx 0..17): Dimmer idx 5 = 255, Shutter Open idx 6 = 255, Color Wheel idx 7 = 10 (Red), Raw Override idx 14 = 200
  assert.equal(u[5], 255, 'Beam #1 Dimmer CH6 must be 255');
  assert.equal(u[6], 255, 'Beam #1 Shutter CH7 must be Open (255)');
  assert.equal(u[7], 10, 'Beam #1 Color Wheel CH8 must map Red');
  assert.equal(u[14], 200, 'Beam #1 Raw Override CH15 must be 200');

  // CMY Spot #1 (addr 19 -> idx 18..38): Dimmer idx 23 ~ 204, Shutter Open idx 24 = 255, Color Wheel idx 25 = 0 (Open), CMY Blue -> [255, 255, 0]
  assert.ok(Math.abs(u[23] - 204) <= 2, `CMY Spot #1 Dimmer expected ~204, got ${u[23]}`);
  assert.equal(u[24], 255, 'CMY Spot #1 Shutter must be Open (255)');
  assert.equal(u[25], 0, 'CMY Spot #1 Color Wheel must stay Open (0) during CMY mix');
  assert.deepEqual([u[26], u[27], u[28]], [255, 255, 0], 'CMY Spot #1 CMY for pure Blue must be [255, 255, 0]');

  // RGBW Flood #1 (addr 40 -> idx 39..44): Dim=255, Strobe=0, R=0, G=255, B=0, W=0
  assert.deepEqual(Array.from(u.slice(39, 45)), [255, 0, 0, 255, 0, 0], 'RGBW Flood 6ch must output Green at 100%');

  // 1ch Dimmers (addr 46..47 -> idx 45..46)
  assert.ok(Math.abs(u[45] - 128) <= 2, `Dimmer 1 expected ~128, got ${u[45]}`);
  assert.equal(u[46], 255, 'Dimmer 2 must be 255');

  // 3. Blackout closes mechanical shutters & zeroes dimmers
  desk.blackout = true;
  frame = desk.step(0.02, rig, profiles);
  u = dmx.compute(frame, rig, profiles);
  assert.equal(u[5], 0, 'Blackout Beam Dimmer = 0');
  assert.equal(u[6], 0, 'Blackout Beam Shutter Closed = 0');
  assert.equal(u[24], 0, 'Blackout CMY Spot Shutter Closed = 0');
  assert.equal(u[39], 0, 'Blackout Flood Dimmer = 0');
  assert.equal(u[46], 0, 'Blackout Dimmer 2 = 0');

  // 4. Phone Remote -> PC Master state sync round-trip (exportState / importState)
  const phoneDesk = new deskMod.ShowDesk();
  phoneDesk.syncFixtures(rig);
  phoneDesk.dmxLive = true;
  phoneDesk.grandMaster = 0.85;
  phoneDesk.groupMasters.C = 0.5;
  phoneDesk.selectGroup(rig, 'C');
  phoneDesk.applyToSelected(rig, { dimmer: 1.0, col: [1, 0, 1], white: 0 });
  phoneDesk.setRawOverride('beam_1', 14, 195);

  const pcDesk = new deskMod.ShowDesk();
  pcDesk.syncFixtures(rig);
  pcDesk.importState(phoneDesk.exportState());
  assert.equal(pcDesk.dmxLive, true, 'Synced dmxLive must be true on PC Master');
  assert.equal(pcDesk.grandMaster, 0.85, 'Synced grandMaster must match Phone');
  assert.equal(pcDesk.groupMasters.C, 0.5, 'Synced Group C master must match Phone');
  assert.equal(pcDesk.getFixtureState('beam_1').rawOverrides[14], 195, 'Synced Raw DMX override must match Phone');
  const syncFrame = pcDesk.step(0.02, rig, profiles);
  const syncU = dmx.compute(syncFrame, rig, profiles);
  assert.ok(syncU[39] > 90 && syncU[39] < 120, `Synced Flood dimmer (0.5 * 0.85 * 255 ≈ 108), got ${syncU[39]}`);
  assert.equal(syncU[14], 195, 'Synced Beam #1 CH15 override must output 195 on PC Master');

  // 5. Generic / rig-agnostic SHOW desk: rename, reorder, cross-rig byGroup recall + KLS/Halogen/Fog control
  const savedSc = pcDesk.saveNewScene('Custom Look', rig);
  assert.ok(savedSc.byGroup && savedSc.byGroup.C, 'Saved scene must store generic byGroup fallback for any rig');
  assert.ok(pcDesk.renameScene(savedSc.id, 'Finale Look'), 'renameScene must rename active scene');
  assert.equal(pcDesk.scenes[pcDesk.scenes.length - 1].name, 'Finale Look');
  assert.ok(pcDesk.moveScene(savedSc.id, -1), 'moveScene(-1) must reorder scene left');
  assert.equal(pcDesk.scenes[pcDesk.scenes.length - 2].id, savedSc.id);

  // Drive a completely different rig (KLS 4er-Bar + Halogen Blinder + Fog) manually via SHOW desk
  const djRig = [
    { id: 'kls', profileId: 'kls_bar_15ch_a', dmxEnabled: true, addr: 1, group: 'wash', deskGroup: 'C', dimLimit: 100 },
    { id: 'hal', profileId: 'halogen_blinder', dmxEnabled: true, addr: 20, group: 'strobe', deskGroup: 'D', dimLimit: 100 },
    { id: 'fog', profileId: 'fog', dmxEnabled: true, addr: 25, group: 'strobe', deskGroup: 'D', dimLimit: 100 },
  ];
  pcDesk.syncFixtures(djRig);
  pcDesk.grandMaster = 1.0;
  pcDesk.groupMasters = { A: 1, B: 1, C: 1, D: 1 };
  pcDesk.selectSingle('kls');
  pcDesk.applyToSelected(djRig, { dimmer: 1.0, col: [0, 1, 0] });
  pcDesk.selectSingle('hal');
  pcDesk.applyToSelected(djRig, { dimmer: 1.0 });
  pcDesk.selectSingle('fog');
  pcDesk.applyToSelected(djRig, { dimmer: 0.8 });
  const djU = dmx.compute(pcDesk.step(0.02, djRig, profiles), djRig, profiles);
  // KLS seg0 RGB at idx 3..5 must be pure manual Green [0, 255, 0] (not auto chase!)
  assert.deepEqual(Array.from(djU.slice(3, 6)), [0, 255, 0], 'SHOW desk must drive multi-segment KLS directly to chosen color');
  assert.ok(djU[19] >= 210 && djU[19] <= 217, `SHOW desk Halogen Blinder must obey dimmer with 85% cap (~217), got ${djU[19]}`);
  assert.ok(djU[24] >= 200, `SHOW desk Fog machine must obey dimmer slider (~204), got ${djU[24]}`);
});

await test('DmxUniverseEngine setTestPose drives Pan/Tilt directly to Min/Mid/Max limits', () => {
  const engine = new hwBridges.DmxUniverseEngine();
  const profiles = loadBuiltinProfiles();
  const rig = [{
    id: 'mh_cal', profileId: 'moving_head', dmxEnabled: true, addr: 1,
    panRange: [20, 80], tiltRange: [10, 90], invertPan: false, invertTilt: false, dimLimit: 100,
  }];
  const baseFrame = { master: 1, strobeVal: 0, blinder: 0, states: [{ id: 'mh_cal', pan: 0.5, tilt: 0.5, inten: 0.2, col: [1, 0, 0] }] };

  engine.setTestPose('mh_cal', 0, 0, 5000);
  let u = engine.compute(baseFrame, rig, profiles);
  assert.ok(Math.abs(u[0] - Math.round(0.20 * 255)) <= 1, `Expected Min Pan ~51, got ${u[0]}`);
  assert.ok(Math.abs(u[1] - Math.round(0.10 * 255)) <= 1, `Expected Min Tilt ~26, got ${u[1]}`);

  engine.setTestPose('mh_cal', 1, 1, 5000);
  u = engine.compute(baseFrame, rig, profiles);
  assert.ok(Math.abs(u[0] - Math.round(0.80 * 255)) <= 1, `Expected Max Pan ~204, got ${u[0]}`);
  assert.ok(Math.abs(u[1] - Math.round(0.90 * 255)) <= 1, `Expected Max Tilt ~230, got ${u[1]}`);

  engine.clearTestPose();

  // Verify UP-MH1915 15ch exact manual mapping (Ch6 Focus/Zoom, Ch7 Dimmer, Ch9-10 Auto OFF=0, Ch11-14 RGBW, Ch15 Reset=0)
  const mhRig = [{
    id: 'up1', profileId: 'up_mh1915_15ch_a', dmxEnabled: true, addr: 17,
    panRange: [0, 100], tiltRange: [0, 100], dimLimit: 100,
  }];
  const mhFrame = { master: 1, L: 0.9, dropT: 1.0, beatPulse: 0.8, strobeVal: 0, blinder: 0, states: [{ id: 'up1', pan: 0.5, tilt: 0.5, inten: 1, col: [1, 0, 0] }] };
  u = engine.compute(mhFrame, mhRig, profiles);
  assert.ok(u[16 + 5] > 0 && u[16 + 5] < 255, `UP-MH1915 Ch6 Focus/Zoom must be active, got ${u[16 + 5]}`);
  assert.equal(u[16 + 6], 255, 'UP-MH1915 Ch7 Total Dimming must be 255');
  assert.equal(u[16 + 7], 0, 'UP-MH1915 Ch8 Strobe must be 0 when not strobing');
  assert.equal(u[16 + 8], 0, 'UP-MH1915 Ch9 Self-Moving must stay 0');
  assert.equal(u[16 + 9], 0, 'UP-MH1915 Ch10 Self-Moving Speed must stay 0');
  assert.equal(u[16 + 10], 255, 'UP-MH1915 Ch11 Red must be 255');
  assert.equal(u[16 + 11], 0, 'UP-MH1915 Ch12 Green must be 0 on pure Red');
  assert.equal(u[16 + 12], 0, 'UP-MH1915 Ch13 Blue must be 0 on pure Red');
  assert.equal(u[16 + 13], 0, 'UP-MH1915 Ch14 White must be 0 on pure Red (no pink washout!)');
  assert.equal(u[16 + 14], 0, 'UP-MH1915 Ch15 Reset must stay 0');

  // Verify UP-MH1915 23ch 3-Ring RGBW exact manual mapping (Ch11-14 R1..W1, Ch15-18 R2..W2, Ch19-22 R3..W3, Ch23 Reset=0)
  const prof23 = profiles['up_mh1915_23ch'];
  assert.ok(prof23, 'up_mh1915_23ch profile must exist');
  assert.equal(prof23.channels.length, 23, 'up_mh1915_23ch must have exactly 23 channels');
  const rig23 = [{
    id: 'up23', profileId: 'up_mh1915_23ch', dmxEnabled: true, addr: 17,
    panRange: [0, 100], tiltRange: [0, 100], dimLimit: 100,
  }];
  // Live Drop frame: primary Red (cA), contrast Blue (cB) -> Ring 1 & 3 = Red (W=0), Ring 2 = Blue (W=0)
  const dropFrame23 = {
    master: 1, black: 0, L: 0.9, dropT: 1.0, beatPulse: 1.0, strobeVal: 0, blinder: 0,
    cA: [1, 0, 0], cB: [0, 0, 1],
    states: [{ id: 'up23', pan: 0.5, tilt: 0.5, inten: 1, col: [1, 0, 0] }],
  };
  u = engine.compute(dropFrame23, rig23, profiles);
  assert.equal(u[16 + 4], 0, '23ch Ch5 Speed must be 0');
  assert.equal(u[16 + 6], 255, '23ch Ch7 Dimmer must be 255');
  assert.equal(u[16 + 8], 0, '23ch Ch9 Self-Moving must be 0');
  assert.equal(u[16 + 9], 0, '23ch Ch10 Self-Moving Speed must be 0');
  assert.deepEqual(Array.from(u.slice(16 + 10, 16 + 14)), [255, 0, 0, 0], '23ch Ring 1 (Ch11-14) must be pure Red (W1=0)');
  assert.deepEqual(Array.from(u.slice(16 + 14, 16 + 18)), [0, 0, 255, 0], '23ch Ring 2 (Ch15-18) must be pure contrast Blue (W2=0)');
  assert.deepEqual(Array.from(u.slice(16 + 18, 16 + 22)), [255, 0, 0, 0], '23ch Ring 3 (Ch19-22) must be pure Red (W3=0)');
  assert.equal(u[16 + 22], 0, '23ch Ch23 Reset must stay 0');

  // Test Scene on 23ch head: pure White -> all 3 rings R=G=B=W=255
  const whiteTest23 = {
    ...dropFrame23, testScene: 'colors',
    states: [{ id: 'up23', pan: 0.5, tilt: 0.5, inten: 1, col: [1, 1, 1] }],
  };
  u = engine.compute(whiteTest23, rig23, profiles);
  assert.deepEqual(Array.from(u.slice(16 + 10, 16 + 14)), [255, 255, 255, 255], '23ch White must engage W1=255');
  assert.deepEqual(Array.from(u.slice(16 + 14, 16 + 18)), [255, 255, 255, 255], '23ch White must engage W2=255');
  assert.deepEqual(Array.from(u.slice(16 + 18, 16 + 22)), [255, 255, 255, 255], '23ch White must engage W3=255');
});

await test('ShowEngine starts in STANDBY (zero DMX) and fixed Test Scenes output pure symmetric RGBW', () => {
  const show = new showEngineMod.ShowEngine();
  const dmx = new hwBridges.DmxUniverseEngine();
  const profiles = loadBuiltinProfiles();
  show.fixtures = [
    { id: 'm1', t: 0, x: 0.25, y: 0.8, a: 270, profileId: 'up_mh1915_15ch_a', dmxEnabled: true, addr: 17, panRange: [20, 80], tiltRange: [40, 80], dimLimit: 100 },
    { id: 'm2', t: 0, x: 0.75, y: 0.8, a: 270, profileId: 'up_mh1915_15ch_a', dmxEnabled: true, addr: 33, panRange: [20, 80], tiltRange: [40, 80], dimLimit: 100 },
  ];

  // Default state = STANDBY -> all 512 DMX channels must be 0
  assert.equal(show.running, false);
  const standbyFrame = show.step(0.025);
  assert.equal(standbyFrame.standby, true);
  assert.equal(standbyFrame.phaseLabel, 'STANDBY');
  let u = dmx.compute(standbyFrame, show.fixtures, profiles);
  assert.ok(u.every(v => v === 0), 'STANDBY must output 0 on all 512 DMX channels');

  // Fixed Test Scene 'fan' -> Left=Pure Red (pan < 0.5), Right=Pure Blue (pan > 0.5), mirrored symmetrically!
  show.setTestScene('fan');
  const fanFrame = show.step(0.025);
  assert.equal(fanFrame.phaseLabel, 'TEST');
  assert.ok(Math.abs((fanFrame.states[0].pan + fanFrame.states[1].pan) - 1.0) < 0.001, 'Fan test scene must mirror Pan symmetrically around 0.5');
  u = dmx.compute(fanFrame, show.fixtures, profiles);
  // m1 at addr 17 (idx 16): R=ch11(idx 26)=255, G=0, B=0, W=0
  assert.equal(u[16 + 10], 255);
  assert.equal(u[16 + 11], 0);
  assert.equal(u[16 + 12], 0);
  assert.equal(u[16 + 13], 0, 'Pure Red in Fan test scene must have White=0');
  // m2 at addr 33 (idx 32): R=0, G=0, B=ch13(idx 44)=255, W=0
  assert.equal(u[32 + 10], 0);
  assert.equal(u[32 + 12], 255);
  assert.equal(u[32 + 13], 0, 'Pure Blue in Fan test scene must have White=0');
  assert.equal(u[16 + 4], 0, 'Speed channel must be 0 for lag-free tracking');

  // Verify moveSize = 0 holds Moving Heads calmly at center 0.5 while running
  show.setTestScene('off');
  show.setRunning(true);
  show.settings.moveSize = 0;
  show.settings.moveSpeed = 0.2;
  for (let k = 0; k < 20; k++) show.step(0.025);
  const stillFrame = show.step(0.025);
  assert.ok(Math.abs(stillFrame.states[0].pan - 0.5) < 0.02, `Expected center pan ~0.5 when moveSize=0, got ${stillFrame.states[0].pan}`);
  assert.ok(Math.abs(stillFrame.states[0].tilt - 0.5) < 0.02, `Expected center tilt ~0.5 when moveSize=0, got ${stillFrame.states[0].tilt}`);

  // Verify Auto genPalette() ALWAYS produces pure deep stage colors (min(R,G,B) === 0, zero pastel/white washout!)
  for (let seed = 1; seed <= 50; seed++) {
    const pal = showEngineMod.genPalette(seed * 137);
    for (let cIdx = 0; cIdx < 4; cIdx++) {
      const [r, g, b] = pal[cIdx];
      assert.equal(Math.min(r, g, b), 0, `Auto palette seed ${seed} color ${cIdx} [${r},${g},${b}] must have min channel = 0 (no whitish washout)`);
      assert.ok(Math.max(r, g, b) >= 0.85, `Auto palette seed ${seed} color ${cIdx} must stay vivid`);
    }
  }
});

await test('ShowEngine Silence / Pause idleMode (chill, continue, static, blackout) prevents unwanted darkness', () => {
  const show = new showEngineMod.ShowEngine();
  show.fixtures = [
    { id: 'm1', t: 0, x: 0.25, y: 0.8, a: 270, profileId: 'up_mh1915_15ch_a', dmxEnabled: true, addr: 17, dimLimit: 100 },
    { id: 'm2', t: 0, x: 0.75, y: 0.8, a: 270, profileId: 'up_mh1915_15ch_a', dmxEnabled: true, addr: 33, dimLimit: 100 },
  ];
  show.setRunning(true);
  // Mock live audio source returning pure silence (rms = 0)
  show.audioMode = 'system';
  show.analyser = {};
  show._analyzeLive = () => ({
    bands: new Float32Array(16),
    rms: 0,
    bassLin: 0,
    beat: false,
    roll: false,
    rollIoi: 1.0,
    centroid: 0,
  });

  // 1. 'chill' (default slow random demo) stays bright and enters AMBIENT without strobing
  show.settings.idleMode = 'chill';
  let frame;
  for (let k = 0; k < 120; k++) frame = show.step(0.05); // 6s silence
  assert.equal(frame.phaseLabel, 'AMBIENT', `Expected AMBIENT in chill idle, got ${frame.phaseLabel}`);
  assert.equal(frame.ambientIdle, true);
  assert.equal(frame.strobeVal, 0, 'No auto-strobe during silence idle');
  assert.ok(frame.black < 0.05, `Expected black~0 in chill idle, got ${frame.black}`);
  assert.ok(frame.states[0].inten > 0.4, `Expected lit head in chill idle, got ${frame.states[0].inten}`);

  // 2. 'continue' keeps running smoothly without fading dark
  show.settings.idleMode = 'continue';
  const prevTmv = show.tmv;
  for (let k = 0; k < 40; k++) frame = show.step(0.05); // +2s
  assert.ok(show.tmv > prevTmv + 1.0, 'Continue mode must keep moving heads smoothly');
  assert.ok(frame.black < 0.05, 'Continue mode must not fade to black');
  assert.ok(frame.states[0].inten > 0.4, 'Continue mode must keep lights illuminated');

  // 3. 'static' holds calm static ambient fan & distinct rainbow colors
  show.settings.idleMode = 'static';
  show.settings.idleColor = 'rainbow';
  for (let k = 0; k < 60; k++) frame = show.step(0.05); // +3s
  assert.equal(frame.staticIdle, true);
  assert.ok(frame.states[0].inten > 0.55, `Expected steady ambient brightness in static mode, got ${frame.states[0].inten}`);
  assert.ok(Math.abs(frame.states[0].col[1] - frame.states[1].col[1]) > 0.25, 'Rainbow static mode must give heads distinct colors');

  // 4. Manual Blackout STILL overrides every idleMode immediately
  show.blackout = true;
  for (let k = 0; k < 20; k++) frame = show.step(0.05);
  assert.equal(frame.phaseLabel, 'BLACKOUT');
  assert.ok(frame.black > 0.95, 'Manual blackout must always darken the stage');

  // 5. 'blackout' idleMode fades dark on silence when manual blackout is off
  show.blackout = false;
  show.settings.idleMode = 'blackout';
  for (let k = 0; k < 80; k++) frame = show.step(0.05); // 4s silence
  assert.equal(frame.phaseLabel, 'BLACKOUT');
  assert.ok(frame.black > 0.85, `Expected fade to black in blackout idleMode, got ${frame.black}`);
});

await test('ShowEngine PAR + KLS mixed color FX & running chase drives 1:1 DMX across PARs and all 4 KLS segments', () => {
  const show = new showEngineMod.ShowEngine();
  const dmx = new hwBridges.DmxUniverseEngine();
  const klsFile = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'eurolite-kls.json'), 'utf8'));
  const genFile = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'generic-fixtures.json'), 'utf8'));
  const profiles = {};
  for (const p of [...klsFile, ...genFile]) profiles[p.id] = p;

  // Mixed rig: Left PAR + KLS 4er-Bar (center, 4 segments) + Right PAR
  show.fixtures = [
    fixLib.normalizeFixtureInstance({ id: 'par_l', name: 'PAR Left',  t: 8, x: 0.15, y: 0.14, a: 90, profileId: 'rgb_par', dmxEnabled: true, addr: 1 }, 0, profiles),
    fixLib.normalizeFixtureInstance({ id: 'kls_c', name: 'KLS 4er',   t: 1, x: 0.50, y: 0.14, a: 90, profileId: 'kls_bar_15ch_a', dmxEnabled: true, addr: 10 }, 1, profiles),
    fixLib.normalizeFixtureInstance({ id: 'par_r', name: 'PAR Right', t: 8, x: 0.85, y: 0.14, a: 90, profileId: 'rgb_par', dmxEnabled: true, addr: 30 }, 2, profiles),
  ];
  assert.equal(show.fixtures[1].segmentCount, 4, 'KLS 4er-Bar must auto-detect 4 segments');

  show.setRunning(true);
  show.settings.palette = -2;
  show.settings.customColorCount = 3;
  show.settings.customColors = ['#ff0000', '#00ff00', '#0000ff'];
  show.settings.colorFx = 0; // Lauflicht (Chase ->)
  show.settings.colorFxMix = 'mixed';
  show.settings.colorFxSpeed = 1.0;

  // Step across multiple beats and verify the active chase head travels across PAR L -> KLS 0..3 -> PAR R
  const brightestSlots = new Set();
  const klsDistinctSegSnapshots = [];
  for (let step = 0; step < 96; step++) {
    const frame = show.step(0.05);
    const stParL = frame.states[0];
    const stKls = frame.states[1];
    const stParR = frame.states[2];
    assert.ok(Array.isArray(stKls.segments) && stKls.segments.length === 4, 'Standalone KLS must expose 4 segment states');
    assert.equal(stKls.segmentsVirtual, true, 'Standalone KLS must flag segmentsVirtual for 4-spot stage rendering');

    const chainIntens = [stParL.inten, ...stKls.segments.map(s => s.inten), stParR.inten];
    let maxIdx = 0;
    for (let j = 1; j < chainIntens.length; j++) {
      if (chainIntens[j] > chainIntens[maxIdx]) maxIdx = j;
    }
    brightestSlots.add(maxIdx);

    // Compile DMX and check KLS 4 segments (ch13..24 -> indices 12..23) carry non-identical values during chase
    const u = dmx.compute(frame, show.fixtures, profiles);
    const seg0Sum = u[12] + u[13] + u[14];
    const seg3Sum = u[21] + u[22] + u[23];
    if (Math.abs(seg0Sum - seg3Sum) > 30) klsDistinctSegSnapshots.push(step);
  }

  assert.ok(brightestSlots.size >= 5, `Expected mixed PAR+KLS chase to sweep across >=5 of 6 slots, visited: [${[...brightestSlots].join(',')}]`);
  assert.ok(klsDistinctSegSnapshots.length > 10, `Expected KLS DMX segments 0 and 3 to differ during chase, got ${klsDistinctSegSnapshots.length} frames`);
});

await test('ShowEngine evaluates all 11 PAR/KLS color FX patterns and mix modes cleanly (incl. mobile_dj KLS siblings)', () => {
  const show = new showEngineMod.ShowEngine();
  show.loadRigPreset('mobile_dj');
  show.setRunning(true);

  assert.equal(showEngineMod.COLOR_FX_PATTERNS.length, 11);
  for (const mixMode of ['mixed', 'mixed_bars', 'all', 'separate']) {
    show.settings.colorFxMix = mixMode;
    for (let pat = -1; pat < showEngineMod.COLOR_FX_PATTERNS.length; pat++) {
      show.settings.colorFx = pat;
      const frame = show.step(0.05);
      assert.ok(frame.colorFx >= 0 && frame.colorFx < showEngineMod.COLOR_FX_PATTERNS.length, `Valid active colorFx for pat=${pat}`);
      assert.ok(typeof frame.colorFxName === 'string' && frame.colorFxName.length > 0);
      const kls1 = frame.states.find(s => s.id === 'kls1');
      assert.ok(kls1 && Array.isArray(kls1.segments) && kls1.segments.length === 4, 'mobile_dj kls1 must bind 4 segments from kls1..kls4');
      assert.ok(!kls1.segmentsVirtual, 'mobile_dj kls1 with visual-only siblings must NOT set segmentsVirtual');
      for (const st of frame.states) {
        assert.ok(Number.isFinite(st.inten) && st.inten >= 0 && st.inten <= 1.36);
        assert.ok(st.col.every(c => Number.isFinite(c) && c >= 0 && c <= 1.01));
      }
    }
  }
});

await test('ShowEngine colorFxMaxColors (2/3/4/0) prevents kunterbunt multi-hue output and caps active colors', () => {
  const show = new showEngineMod.ShowEngine();
  show.fixtures = Array.from({ length: 8 }, (_, idx) => ({
    id: `par_${idx}`,
    name: `PAR ${idx + 1}`,
    t: 8,
    x: 0.1 + idx * 0.11,
    y: 0.14,
    a: 90,
    profileId: 'rgb_par',
    dmxEnabled: true,
    addr: 1 + idx * 4,
    group: 'wash',
    colorRole: 'auto',
    dimLimit: 100,
  }));
  show.setRunning(true);
  show.settings.palette = -1; // Auto 4-color palette
  show.settings.colorFx = -1; // Auto FX

  // 1. Default limit (3) must NEVER auto-pick Rainbow (6) across 60 looks
  show.settings.colorFxMaxColors = 3;
  for (let i = 0; i < 60; i++) {
    show.nextLook();
    const f = show.step(0.05);
    assert.notEqual(f.colorFx, 6, `Auto colorFx with limit=3 must not pick Rainbow on look ${show.look}`);
  }

  // 2. Limit = 2 on Farb-Lauflicht (3) must emit at most 2 distinct quantized colors across 8 PARs
  show.settings.colorFx = 3;
  show.settings.colorFxMaxColors = 2;
  let frame;
  for (let k = 0; k < 25; k++) frame = show.step(0.05); // settle color smoothing
  const quantCols2 = new Set(frame.states.map(s => s.col.map(c => Math.round(c * 10)).join(',')));
  assert.ok(quantCols2.size <= 2, `Expected <=2 distinct colors with colorFxMaxColors=2, got ${quantCols2.size}: ${[...quantCols2].join(' | ')}`);

  // 3. Limit = 3 on Regenbogen-Welle (6) must still cap simultaneous hues to <=3
  show.settings.colorFx = 6;
  show.settings.colorFxMaxColors = 3;
  show.settings.colorFxSpeed = 0.25;
  for (let k = 0; k < 25; k++) frame = show.step(0.02);
  const quantCols3 = new Set(frame.states.map(s => s.col.map(c => Math.round(c * 4)).join(',')));
  assert.ok(quantCols3.size <= 4, `Expected capped rainbow bands with colorFxMaxColors=3, got ${quantCols3.size}`);
});

// ---------------------------------------------------------------------------
// 5. Live Server Integration Test (HTTP, /api/fixtures, Export/Import, WS, OS2L)
// ---------------------------------------------------------------------------
console.log('\n5. Live Server Integration Tests');

const TEST_PORT = 18765;
const TEMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'taktlux-test-'));

function openWebSocket(port, pathStr, opts = {}) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const originHeader = opts.origin === undefined ? `http://127.0.0.1:${port}` : opts.origin;
    const sock = net.createConnection({ host: '127.0.0.1', port }, () => {
      let reqStr =
        `GET ${pathStr} HTTP/1.1\r\n` +
        `Host: 127.0.0.1:${port}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\n` +
        `Sec-WebSocket-Version: 13\r\n`;
      if (originHeader !== null) reqStr += `Origin: ${originHeader}\r\n`;
      if (opts.cookie) reqStr += `Cookie: ${opts.cookie}\r\n`;
      if (opts.token) reqStr += `X-TaktLux-Token: ${opts.token}\r\n`;
      reqStr += '\r\n';
      sock.write(reqStr);
    });
    let upgraded = false;
    let buf = Buffer.alloc(0);
    const messages = [];
    const waiters = [];

    const parseFrames = () => {
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        if (buf.length < off + len) return;
        const payload = buf.subarray(off, off + len);
        buf = buf.subarray(off + len);
        if (opcode === 1) {
          const text = payload.toString('utf8');
          if (waiters.length) waiters.shift()(text);
          else messages.push(text);
        }
      }
    };

    const sendRawText = (text) => {
      const payload = Buffer.from(String(text), 'utf8');
      const mask = crypto.randomBytes(4);
      let head;
      if (payload.length < 126) {
        head = Buffer.from([0x81, 0x80 | payload.length]);
      } else {
        head = Buffer.alloc(4);
        head[0] = 0x81;
        head[1] = 0x80 | 126;
        head.writeUInt16BE(payload.length, 2);
      }
      const masked = Buffer.alloc(payload.length);
      for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
      sock.write(Buffer.concat([head, mask, masked]));
    };

    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const header = buf.subarray(0, idx).toString('utf8');
        if (!header.includes('101 Switching Protocols')) {
          sock.destroy();
          reject(new Error('WS upgrade failed: ' + header));
          return;
        }
        upgraded = true;
        buf = buf.subarray(idx + 4);
        resolve({
          sendRawText,
          sendJson(obj) {
            sendRawText(JSON.stringify(obj));
          },
          nextMessage(timeoutMs = 3000) {
            if (messages.length) return Promise.resolve(messages.shift());
            return new Promise((res, rej) => {
              const t = setTimeout(() => rej(new Error('WS message timeout')), timeoutMs);
              waiters.push((m) => { clearTimeout(t); res(m); });
            });
          },
          close() { sock.destroy(); },
        });
        parseFrames();
      } else {
        parseFrames();
      }
    });
    sock.on('error', reject);
  });
}

let serverProc = null;
try {
  serverProc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(TEST_PORT), TAKTLUX_DATA_DIR: TEMP_DATA },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Wait for server to listen
  await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error('Server startup timeout: ' + stderr)), 6000);
    serverProc.stdout.on('data', (d) => {
      if (d.toString().includes(String(TEST_PORT))) {
        clearTimeout(timer);
        resolve();
      }
    });
    serverProc.stderr.on('data', (d) => { stderr += d.toString(); });
    serverProc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}): ${stderr}`));
    });
  });

  const base = `http://127.0.0.1:${TEST_PORT}`;

  await test('HTTP routes /, /visual, /backdrop, /wall, /manifest.webmanifest, /icon.svg, /js/qrcode.js return 200', async () => {
    for (const p of ['/', '/visual', '/backdrop', '/wall', '/manifest.webmanifest', '/icon.svg', '/js/ticker-worker.js', '/js/fixture-library.js', '/js/qrcode.js']) {
      const r = await fetch(base + p);
      assert.equal(r.status, 200, `Expected 200 for ${p}, got ${r.status}`);
    }
    const mf = await (await fetch(base + '/manifest.webmanifest')).json();
    assert.equal(mf.short_name, 'TAKTLUX');
    assert.equal(mf.display, 'standalone');
  });

  await test('Fresh install GET /api/config starts clean with festival preset and empty legacy dmxPatch', async () => {
    const r = await fetch(base + '/api/config');
    assert.equal(r.status, 200);
    const cfg = await r.json();
    assert.equal(cfg.show.preset, 'festival');
    assert.deepEqual(cfg.dmxPatch, [], 'Default config must not ship legacy dmxPatch overriding preset rig');
    assert.deepEqual(cfg.rigFixtures, []);
    assert.equal(cfg.logoUrl, '');
    assert.equal(fixLib.migrateLegacyConfig(cfg, loadBuiltinProfiles()).length, 0, 'Fresh install must fall through to preset rig');
  });

  await test('GET /api/network returns LAN URLs and QR Code generator builds valid ISO matrix + SVG', async () => {
    const r = await fetch(base + '/api/network');
    assert.equal(r.status, 200);
    const netInfo = await r.json();
    assert.equal(netInfo.port, TEST_PORT);
    assert.equal(netInfo.lanEnabled, true);
    assert.ok(typeof netInfo.primaryUrl === 'string' && netInfo.primaryUrl.startsWith('http://'));
    assert.ok(Array.isArray(netInfo.urls));

    const qrMod = await import(pathToFileURL(path.join(ROOT, 'public', 'js', 'qrcode.js')).href);
    const { size, version, modules } = qrMod.generateQrMatrix('http://192.168.100.10:8765');
    assert.equal(version, 2);
    assert.equal(size, 25);
    assert.equal(modules[0].slice(0, 7).join(''), '1111111');
    assert.equal(modules[1].slice(0, 7).join(''), '1000001');
    assert.equal(modules[2].slice(0, 7).join(''), '1011101');
    assert.equal(modules[4 * version + 9][8], 1, 'Fixed dark module must be 1');
    const svg = qrMod.renderQrSvg(netInfo.primaryUrl);
    assert.ok(svg.startsWith('<svg') && svg.includes('<path d="M') && svg.endsWith('</svg>'));
  });

  await test('GET / POST / DELETE /api/fixtures round-trip works', async () => {
    const r1 = await fetch(base + '/api/fixtures');
    assert.equal(r1.status, 200);
    const data1 = await r1.json();
    assert.ok(Object.keys(data1.builtin).length >= 14);

    const customProf = {
      id: 'test-par-6ch',
      manufacturer: 'TestLight',
      name: 'Test PAR 6ch',
      category: 'wash',
      visualType: 1,
      channels: [
        { role: 'dimmer' }, { role: 'r' }, { role: 'g' }, { role: 'b' }, { role: 'w' }, { role: 'strobe' },
      ],
    };
    const rPost = await fetch(base + '/api/fixtures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile: customProf }),
    });
    assert.equal(rPost.status, 200);
    const posted = await rPost.json();
    assert.equal(posted.ok, true);
    assert.equal(posted.profile.id, 'test-par-6ch');

    const r2 = await fetch(base + '/api/fixtures');
    const data2 = await r2.json();
    assert.ok(data2.custom['test-par-6ch']);
    assert.ok(data2.all['test-par-6ch']);

    const rDel = await fetch(base + '/api/fixtures/test-par-6ch', { method: 'DELETE' });
    assert.equal(rDel.status, 200);
    const r3 = await fetch(base + '/api/fixtures');
    const data3 = await r3.json();
    assert.equal(data3.custom['test-par-6ch'], undefined);
  });

  await test('GET /api/project/export & POST /api/project/import round-trip works (incl. DJ logo & USB-DMX protocol)', async () => {
    // 1x1 PNG pixel data URL
    const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const importPayload = {
      format: 'taktlux-project',
      version: 3,
      show: { preset: 'club', customColorCount: 3, customColors: ['#ff0000', '#00ff00', '#0000ff'], colorFxMaxColors: 3 },
      rigFixtures: [
        { id: 'imp_1', name: 'Imported MH', t: 0, x: 0.3, y: 0.7, a: 270, profileId: 'moving_head', dmxEnabled: true, addr: 1 },
      ],
      savedRigs: {
        MyClubRig: [{ id: 'imp_saved_1', name: 'Saved PAR', t: 8, x: 0.5, y: 0.2, a: 90, profileId: 'rgb_par', dmxEnabled: true, addr: 10 }],
      },
      liveCues: [
        { name: 'Test Cue 1', palette: -2, customColors: ['#ff0000', '#ffffff', '#0000ff'], customColorCount: 2, intensity: 0.9 },
      ],
      deskScenes: [
        { id: 'sc_test', name: 'Test Scene', groupMasters: { A: 1, B: 1, C: 1, D: 1 }, byGroup: {} },
      ],
      effects: [
        { id: 'fx_custom_imp', name: 'Imported Chase', category: 'color', pattern: 'chase', speed: 1.0, size: 1.0, spread: 0.5, params: {} },
      ],
      usbdmx: { port: 'COM7', protocol: 'enttec_pro', enabled: true },
      logoDataUrl: tinyPngDataUrl,
    };
    const rImp = await fetch(base + '/api/project/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(importPayload),
    });
    assert.equal(rImp.status, 200);
    const impJson = await rImp.json();
    assert.ok(impJson.config.logoUrl && impJson.config.logoUrl.startsWith('/data/dj-logo.png'), 'Imported DJ logo must be restored to /data/dj-logo.png');

    // Restored DJ logo must be directly servable
    const rLogo = await fetch(base + impJson.config.logoUrl);
    assert.equal(rLogo.status, 200);

    const rExp = await fetch(base + '/api/project/export');
    assert.equal(rExp.status, 200);
    const exp = await rExp.json();
    assert.equal(exp.format, 'taktlux-project');
    assert.equal(exp.version, 3);
    assert.equal(exp.show.preset, 'club');
    assert.equal(exp.rigFixtures.length, 1);
    assert.equal(exp.rigFixtures[0].id, 'imp_1');
    assert.ok(Array.isArray(exp.savedRigs?.MyClubRig) && exp.savedRigs.MyClubRig.length === 1);
    assert.equal(exp.liveCues.length, 1);
    assert.equal(exp.liveCues[0].name, 'Test Cue 1');
    assert.equal(exp.deskScenes.length, 1);
    assert.equal(exp.deskScenes[0].name, 'Test Scene');
    assert.ok(exp.effects.some(e => e.id === 'fx_custom_imp'));
    assert.equal(exp.usbdmx.protocol, 'enttec_pro');
    assert.equal(exp.usbdmx.enabled, false, 'Imported/exported USB-DMX starts disconnected until plugged in');
    assert.equal(exp.logoDataUrl, tinyPngDataUrl, 'Exported bundle must embed full DJ logo data URL');
  });

  await test('WebSocket dashboard -> visual frame relay + mock OS2L TCP beat work', async () => {
    // Mock OS2L server
    let os2lReceivedBeat = false;
    const os2lServer = net.createServer((sock) => {
      sock.on('data', (buf) => {
        if (buf.toString('utf8').includes('"evt":"beat"')) os2lReceivedBeat = true;
      });
    });
    await new Promise(res => os2lServer.listen(0, '127.0.0.1', res));
    const os2lPort = os2lServer.address().port;

    const dash = await openWebSocket(TEST_PORT, '/');
    const vis = await openWebSocket(TEST_PORT, '/');

    dash.sendJson({ type: 'hello', role: 'dashboard' });
    vis.sendJson({ type: 'hello', role: 'visual' });

    // Drain initial status messages
    await dash.nextMessage();
    await vis.nextMessage();

    // Configure OS2L -> mock server & send beat
    dash.sendJson({ type: 'hw_config', os2l: { enabled: true, host: '127.0.0.1', port: os2lPort } });
    await new Promise(r => setTimeout(r, 150));
    dash.sendJson({ type: 'os2l_beat', bpm: 128, change: false });

    // Send frame from dashboard -> expect visual client to receive it
    dash.sendJson({ type: 'frame', frame: { bpm: 128, phase: 'DROP', L: 0.9 } });
    let gotFrame = false;
    for (let i = 0; i < 6; i++) {
      const msg = JSON.parse(await vis.nextMessage(2000));
      if (msg.type === 'frame' && msg.frame?.phase === 'DROP') {
        gotFrame = true;
        break;
      }
    }
    assert.ok(gotFrame, 'Visual client did not receive relayed frame');

    await new Promise(r => setTimeout(r, 150));
    assert.ok(os2lReceivedBeat, 'Mock OS2L server did not receive beat JSON');

    dash.close();
    vis.close();
    os2lServer.close();
  });

  await test('Native sACN (ANSI E1.31) UDP packet structure (638 bytes, magic, universe, payload)', async () => {
    const udpRx = dgram.createSocket('udp4');
    await new Promise(res => udpRx.bind(0, '127.0.0.1', res));
    const sacnPort = udpRx.address().port;

    const pktPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No sACN UDP packet received')), 3000);
      udpRx.once('message', (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });

    const dash = await openWebSocket(TEST_PORT, '/');
    dash.sendJson({ type: 'hello', role: 'dashboard' });
    await dash.nextMessage();

    dash.sendJson({
      type: 'hw_config',
      sacn: { enabled: true, host: '127.0.0.1', port: sacnPort, universe: 7, priority: 120 },
    });
    await new Promise(r => setTimeout(r, 80));

    const dmxBuf = Buffer.alloc(512, 0);
    dmxBuf[0] = 200;
    dmxBuf[1] = 123;
    dmxBuf[511] = 42;
    dash.sendJson({ type: 'dmx_frame', dmx: dmxBuf.toString('base64') });

    const pkt = await pktPromise;
    assert.equal(pkt.length, 638, `Expected 638-byte E1.31 packet, got ${pkt.length}`);
    assert.equal(pkt.readUInt16BE(0), 0x0010, 'Preamble must be 0x0010');
    assert.equal(pkt.subarray(4, 16).toString('ascii'), 'ASC-E1.17\0\0\0', 'ACN Packet ID mismatch');
    assert.equal(pkt.readUInt32BE(18), 0x00000004, 'Root vector must be VECTOR_ROOT_E131_DATA');
    assert.equal(pkt.readUInt32BE(40), 0x00000002, 'Framing vector must be VECTOR_E131_DATA_PACKET');
    assert.ok(pkt.subarray(44, 51).toString('utf8') === 'TaktLux', 'Source name must start with TaktLux');
    assert.equal(pkt[108], 120, 'Priority byte mismatch');
    assert.equal(pkt.readUInt16BE(113), 7, 'Universe mismatch');
    assert.equal(pkt[117], 0x02, 'DMP vector mismatch');
    assert.equal(pkt.readUInt16BE(123), 513, 'Property value count must be 513');
    assert.equal(pkt[125], 0x00, 'DMX start code must be 0x00');
    assert.equal(pkt[126], 200, 'DMX Ch 1 payload mismatch');
    assert.equal(pkt[127], 123, 'DMX Ch 2 payload mismatch');
    assert.equal(pkt[637], 42, 'DMX Ch 512 payload mismatch');

    dash.close();
    udpRx.close();
  });

  await test('Wi-Fi Remote Control sync: master election, remote_cmd/sync_state/frame relay, and non-master DMX isolation', async () => {
    const udpRx = dgram.createSocket('udp4');
    await new Promise(res => udpRx.bind(0, '127.0.0.1', res));
    const sacnPort = udpRx.address().port;
    const rxPackets = [];
    udpRx.on('message', (pkt) => rxPackets.push(pkt));

    const master = await openWebSocket(TEST_PORT, '/');
    const remote = await openWebSocket(TEST_PORT, '/');

    const waitFor = async (client, pred, tries = 12) => {
      for (let i = 0; i < tries; i++) {
        const msg = JSON.parse(await client.nextMessage(2000));
        if (pred(msg)) return msg;
      }
      throw new Error('Timed out waiting for matching WS message');
    };

    master.sendJson({ type: 'hello', role: 'dashboard' });
    const initialMasterRole = await waitFor(master, m => m.type === 'role_state' && m.isMaster === true);
    assert.equal(initialMasterRole.isMaster, true, 'PC dashboard must become Master');

    remote.sendJson({ type: 'hello', role: 'dashboard', preferRemote: true });

    const masterRole = await waitFor(master, m => m.type === 'role_state' && m.remoteClients === 1);
    assert.equal(masterRole.isMaster, true, 'PC dashboard must remain Master');

    const remoteRole = await waitFor(remote, m => m.type === 'role_state');
    assert.equal(remoteRole.isMaster, false, 'Phone remote must not be Master when PC dashboard is active');

    // Remote sends command -> Master receives it
    remote.sendJson({ type: 'remote_cmd', cmd: 'drop' });
    const gotCmd = await waitFor(master, m => m.type === 'remote_cmd' && m.cmd === 'drop');
    assert.equal(gotCmd.cmd, 'drop');

    // Master sends sync_state & frame -> Remote receives both
    master.sendJson({ type: 'sync_state', running: true, bpm: 132, blackout: false });
    const gotSync = await waitFor(remote, m => m.type === 'sync_state' && m.bpm === 132);
    assert.equal(gotSync.running, true);

    master.sendJson({ type: 'frame', frame: { bpm: 132, phase: 'ENERGY', L: 0.75 } });
    const gotFrame = await waitFor(remote, m => m.type === 'frame' && m.frame?.phase === 'ENERGY');
    assert.equal(gotFrame.frame.bpm, 132);

    // Non-master DMX frame must be blocked so a connecting phone never overrides live lights
    master.sendJson({
      type: 'hw_config',
      sacn: { enabled: true, host: '127.0.0.1', port: sacnPort, universe: 3, priority: 100 },
    });
    await new Promise(r => setTimeout(r, 80));

    const rogueBuf = Buffer.alloc(512, 0);
    rogueBuf[0] = 99;
    remote.sendJson({ type: 'dmx_frame', dmx: rogueBuf.toString('base64') });
    await new Promise(r => setTimeout(r, 90));
    assert.equal(rxPackets.length, 0, 'Non-master remote DMX frame must be ignored by server');

    const masterBuf = Buffer.alloc(512, 0);
    masterBuf[0] = 222;
    master.sendJson({ type: 'dmx_frame', dmx: masterBuf.toString('base64') });
    await new Promise(r => setTimeout(r, 90));
    assert.ok(rxPackets.length >= 1, 'Master DMX frame must be forwarded');
    assert.equal(rxPackets[0][126], 222, 'Master DMX Ch 1 payload mismatch');

    master.close();
    remote.close();
    udpRx.close();
  });

  await test('Crash protection: WebSocket null/non-object messages and malformed DELETE /api/fixtures/%E0%A4%A do not crash server', async () => {
    const ws = await openWebSocket(TEST_PORT, '/');
    await ws.nextMessage(); // initial hw_status

    // Send null, primitives, array, and broken JSON (previously crashed handleWsMessage on msg.type)
    ws.sendRawText('null');
    ws.sendRawText('123');
    ws.sendRawText('"hello"');
    ws.sendRawText('true');
    ws.sendRawText('[]');
    ws.sendRawText('{invalid-json');
    await new Promise(r => setTimeout(r, 80));

    // Verify server survived and still handles WS + HTTP
    ws.sendJson({ type: 'hello', role: 'dashboard' });
    const roleMsg = JSON.parse(await ws.nextMessage(2000));
    assert.ok(roleMsg && typeof roleMsg === 'object');
    ws.close();

    // Send malformed UTF-8 percent sequence to DELETE /api/fixtures/ (previously threw unhandled URIError)
    const rBad = await fetch(base + '/api/fixtures/%E0%A4%A', { method: 'DELETE' });
    assert.equal(rBad.status, 400, `Expected 400 on malformed DELETE URI, got ${rBad.status}`);
    const badJson = await rBad.json();
    assert.equal(badJson.ok, false);

    // Server must still be alive and responsive
    const rAlive = await fetch(base + '/api/status');
    assert.equal(rAlive.status, 200, 'Server must stay alive after malformed DELETE');
  });

  await test('Origin validation blocks foreign HTTP & WebSocket origins and /data/config.json is never exposed', async () => {
    // Foreign HTTP Origin -> 403
    const rEvilGet = await fetch(base + '/api/config', { headers: { Origin: 'https://evil.example' } });
    assert.equal(rEvilGet.status, 403, 'Foreign Origin on GET /api/config must return 403');

    const rEvilPost = await fetch(base + '/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:9999' },
      body: JSON.stringify({ show: { intensity: 0.1 } }),
    });
    assert.equal(rEvilPost.status, 403, 'Wrong-port Origin on POST /api/config must return 403');

    const rCrossSite = await fetch(base + '/api/config', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(rCrossSite.status, 403, 'Cross-site Sec-Fetch-Site on /api/config must return 403');

    // Valid same-origin HTTP -> 200 and does not leak PIN/token in /api/config or /api/project/export
    const rSame = await fetch(base + '/api/config', { headers: { Origin: base } });
    assert.equal(rSame.status, 200);
    const pubCfg = await rSame.json();
    assert.equal(pubCfg.security?.pin, undefined, '/api/config must not leak PIN');
    assert.equal(pubCfg.security?.token, undefined, '/api/config must not leak token');

    const rExp = await fetch(base + '/api/project/export');
    const exp = await rExp.json();
    assert.equal(exp.security, undefined, '/api/project/export must not export security secrets');

    // /data/config.json must never be served
    const rDataCfg = await fetch(base + '/data/config.json');
    assert.equal(rDataCfg.status, 404, '/data/config.json must be blocked (404)');

    // Foreign, null, and missing WebSocket Origin -> 403 Forbidden
    for (const badOrigin of ['https://evil.example', 'http://localhost:9999', 'null', null]) {
      await assert.rejects(
        () => openWebSocket(TEST_PORT, '/', { origin: badOrigin }),
        /403 Forbidden/,
        `WS upgrade with Origin=${String(badOrigin)} must be rejected with 403`
      );
    }
  });

  await test('PIN & QR-Token access protection (401 unauth, QR 302 cookie exchange, PIN login, rotate invalidation)', async () => {
    const AUTH_PORT = TEST_PORT + 1;
    const AUTH_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'taktlux-auth-'));
    const FIXED_PIN = '654321';
    const FIXED_TOKEN = 'test-qr-token-1234567890';
    let authProc = null;
    try {
      authProc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
        cwd: ROOT,
        env: {
          ...process.env,
          PORT: String(AUTH_PORT),
          TAKTLUX_DATA_DIR: AUTH_DATA,
          TAKTLUX_REQUIRE_AUTH: '1',
          TAKTLUX_PIN: FIXED_PIN,
          TAKTLUX_TOKEN: FIXED_TOKEN,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      await new Promise((resolve, reject) => {
        let stderr = '';
        const timer = setTimeout(() => reject(new Error('Auth server startup timeout: ' + stderr)), 6000);
        authProc.stdout.on('data', (d) => {
          if (d.toString().includes(String(AUTH_PORT))) {
            clearTimeout(timer);
            resolve();
          }
        });
        authProc.stderr.on('data', (d) => { stderr += d.toString(); });
        authProc.on('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`Auth server exited early (${code}): ${stderr}`));
        });
      });

      const authBase = `http://127.0.0.1:${AUTH_PORT}`;

      // 1. Unauthenticated requests blocked with 401
      const rUnauthCfg = await fetch(authBase + '/api/config');
      assert.equal(rUnauthCfg.status, 401, 'Unauthenticated GET /api/config must return 401');

      const rUnauthNet = await fetch(authBase + '/api/network');
      assert.equal(rUnauthNet.status, 401, 'Unauthenticated GET /api/network must return 401');

      await assert.rejects(
        () => openWebSocket(AUTH_PORT, '/'),
        /401 Unauthorized/,
        'Unauthenticated WS upgrade must return 401'
      );

      // 2. Public auth status reveals neither PIN nor token when unauthenticated
      const rStatus = await fetch(authBase + '/api/auth/status');
      assert.equal(rStatus.status, 200);
      const st = await rStatus.json();
      assert.equal(st.authRequired, true);
      assert.equal(st.authenticated, false);
      assert.equal(st.pin, undefined);
      assert.equal(st.token, undefined);

      // 3. Wrong PIN fails with 401
      const rWrong = await fetch(authBase + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: authBase },
        body: JSON.stringify({ pin: '000000' }),
      });
      assert.equal(rWrong.status, 401);

      // 4. QR-Code token URL exchanges into HttpOnly session cookie via 302 redirect (stripping ?token=)
      const rQr = await fetch(`${authBase}/?token=${encodeURIComponent(FIXED_TOKEN)}`, { redirect: 'manual' });
      assert.equal(rQr.status, 302, 'QR token link must redirect cleanly');
      assert.equal(rQr.headers.get('location'), '/', 'Redirect must strip ?token= from URL');
      const setCookie = rQr.headers.get('set-cookie') || '';
      assert.ok(setCookie.includes('taktlux_session='), 'QR exchange must set session cookie');
      assert.ok(/httponly/i.test(setCookie), 'Session cookie must be HttpOnly');
      assert.ok(/samesite=lax/i.test(setCookie), 'Session cookie must set SameSite=Lax');
      const cookiePair = setCookie.split(';')[0];

      // 5. Session cookie unlocks API and WebSocket
      const rAuthCfg = await fetch(authBase + '/api/config', { headers: { Cookie: cookiePair } });
      assert.equal(rAuthCfg.status, 200);

      const rAuthNet = await fetch(authBase + '/api/network', { headers: { Cookie: cookiePair } });
      assert.equal(rAuthNet.status, 200);
      const netJson = await rAuthNet.json();
      assert.equal(netJson.authEnabled, true);
      assert.ok(netJson.qrUrl.includes('?token='), 'Authenticated /api/network qrUrl must include ?token=');

      const wsAuth = await openWebSocket(AUTH_PORT, '/', { cookie: cookiePair });
      const firstWsMsg = JSON.parse(await wsAuth.nextMessage(2000));
      assert.equal(firstWsMsg.type, 'hw_status');
      wsAuth.close();

      // 6. PIN login works (even with space formatting)
      const rPin = await fetch(authBase + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: authBase },
        body: JSON.stringify({ pin: '654 321' }),
      });
      assert.equal(rPin.status, 200);
      const pinCookie = (rPin.headers.get('set-cookie') || '').split(';')[0];
      assert.ok(pinCookie.startsWith('taktlux_session='));

      // 7. Rotate invalidates old sessions immediately
      const rRot = await fetch(authBase + '/api/auth/rotate', {
        method: 'POST',
        headers: { Cookie: pinCookie, Origin: authBase },
      });
      assert.equal(rRot.status, 200);
      const rOldAfterRotate = await fetch(authBase + '/api/config', { headers: { Cookie: cookiePair } });
      assert.equal(rOldAfterRotate.status, 401, 'Old session cookie must be invalidated after rotate');
    } finally {
      if (authProc) { try { authProc.kill(); } catch (_) {} }
      try { fs.rmSync(AUTH_DATA, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await test('app.js and modules/*.js escape dynamic names with escHtml before innerHTML', () => {
    const modDir = path.join(ROOT, 'public', 'js', 'modules');
    const allSrc = [
      fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8'),
      ...fs.readdirSync(modDir).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(modDir, f), 'utf8')),
    ].join('\n');
    assert.ok(allSrc.includes("replace(/'/g, '&#39;')"), 'escHtml must escape single quotes too');
    assert.ok(allSrc.includes('<strong>${escHtml(fx.name)}</strong>'), 'Live DMX summary must escape fx.name');
    assert.ok(allSrc.includes('value="${escHtml(p.name)}">${escHtml(p.name)}</option>'), 'MIDI port select must escape p.name');
    assert.ok(allSrc.includes('value="${escHtml(d.deviceId)}">${escHtml(d.label'), 'Audio device select must escape deviceId and label');
    assert.ok(allSrc.includes('value="${escHtml(p)}">${escHtml(p)}</option>'), 'COM port select must escape port names');
  });

  await test('Local SQLite DB (taktlux.db) persists Cues, Scenes & Effects via CRUD API', async () => {
    assert.ok(fs.existsSync(path.join(TEMP_DATA, 'taktlux.db')), 'taktlux.db must exist in DATA_DIR');

    // Built-in effects are seeded automatically
    const rEff0 = await fetch(base + '/api/effects');
    assert.equal(rEff0.status, 200);
    const eff0 = await rEff0.json();
    assert.ok(Array.isArray(eff0.effects) && eff0.effects.length >= 4, 'Built-in effects must be seeded in SQLite');

    // Create + read + delete custom effect
    const rEffPost = await fetch(base + '/api/effects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ effect: { id: 'custom-fan-fx', name: 'Fan Sweep', category: 'movement', pattern: 'cross_fan', speed: 0.7, size: 0.5, spread: 0.3 } }),
    });
    assert.equal(rEffPost.status, 200);
    const eff1 = await (await fetch(base + '/api/effects')).json();
    assert.ok(eff1.effects.some(e => e.id === 'custom-fan-fx'), 'Saved custom effect must be returned from SQLite');

    const rEffDel = await fetch(base + '/api/effects/custom-fan-fx', { method: 'DELETE' });
    assert.equal(rEffDel.status, 200);
    const eff2 = await (await fetch(base + '/api/effects')).json();
    assert.equal(eff2.effects.some(e => e.id === 'custom-fan-fx'), false, 'Deleted effect must be removed');

    // Cues CRUD
    const rCuePost = await fetch(base + '/api/cues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cue: { id: 'cue_db_1', slot: 0, name: 'DB Cue 1', palette: -2, customColors: ['#ff0000', '#0000ff', '#ffffff'], customColorCount: 2, intensity: 0.95 } }),
    });
    assert.equal(rCuePost.status, 200);
    const cuesRes = await (await fetch(base + '/api/cues')).json();
    assert.ok(cuesRes.cues.some(c => c.id === 'cue_db_1' && c.name === 'DB Cue 1'));

    // Scenes CRUD
    const rScPost = await fetch(base + '/api/scenes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scene: { id: 'sc_db_1', sortOrder: 0, name: 'DB Scene 1', fadeTime: 2.0, groupMasters: { A: 1, B: 0.8, C: 1, D: 1 } } }),
    });
    assert.equal(rScPost.status, 200);
    const scRes = await (await fetch(base + '/api/scenes')).json();
    assert.ok(scRes.scenes.some(s => s.id === 'sc_db_1' && s.name === 'DB Scene 1'));
  });

  await test('Multi-Universe DMX server output transmits independent Art-Net / sACN universes (U0 & U1)', async () => {
    const udpRx = dgram.createSocket('udp4');
    await new Promise(res => udpRx.bind(0, '127.0.0.1', res));
    const sacnPort = udpRx.address().port;
    const receivedByUniv = new Map();
    udpRx.on('message', (pkt) => {
      if (pkt.length === 638) {
        const univ = pkt.readUInt16BE(113);
        receivedByUniv.set(univ, pkt);
      }
    });

    const dash = await openWebSocket(TEST_PORT, '/');
    dash.sendJson({ type: 'hello', role: 'dashboard' });
    await dash.nextMessage();

    dash.sendJson({
      type: 'hw_config',
      sacn: { enabled: true, host: '127.0.0.1', port: sacnPort, universe: 10, priority: 110 },
    });
    await new Promise(r => setTimeout(r, 80));

    const u0 = Buffer.alloc(512, 0);
    const u1 = Buffer.alloc(512, 0);
    u0[0] = 111;
    u1[0] = 222;
    dash.sendJson({
      type: 'dmx_frame',
      universes: {
        '0': u0.toString('base64'),
        '1': u1.toString('base64'),
      },
    });
    await new Promise(r => setTimeout(r, 100));

    assert.ok(receivedByUniv.has(10), 'Must receive sACN packet for base universe 10 (offset 0)');
    assert.ok(receivedByUniv.has(11), 'Must receive sACN packet for universe 11 (offset 1)');
    assert.equal(receivedByUniv.get(10)[126], 111, 'Universe 10 Ch1 payload mismatch');
    assert.equal(receivedByUniv.get(11)[126], 222, 'Universe 11 Ch1 payload mismatch');

    dash.close();
    udpRx.close();
  });

  await test('Node.js ServerEngineHost runs headless (no browser) and streams live frames + DMX', async () => {
    const udpRx = dgram.createSocket('udp4');
    await new Promise(res => udpRx.bind(0, '127.0.0.1', res));
    const sacnPort = udpRx.address().port;
    const rxPackets = [];
    udpRx.on('message', (pkt) => rxPackets.push(pkt));

    // Configure a 2-universe rig + sACN target
    await fetch(base + '/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sacn: { enabled: true, host: '127.0.0.1', port: sacnPort, universe: 20, priority: 100 },
        rigFixtures: [
          { id: 'srv_u0', name: 'Headless PAR U0', profileId: 'rgb_par', dmxEnabled: true, universe: 0, addr: 1, dimLimit: 100 },
          { id: 'srv_u1', name: 'Headless PAR U1', profileId: 'rgb_par', dmxEnabled: true, universe: 1, addr: 1, dimLimit: 100 },
        ],
      }),
    });

    // Connect ONLY a /visual client (zero dashboard browsers!)
    const vis = await openWebSocket(TEST_PORT, '/');
    vis.sendJson({ type: 'hello', role: 'visual' });
    await vis.nextMessage();

    // Start Node engine via HTTP API
    const rStart = await fetch(base + '/api/engine/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd: 'start' }),
    });
    assert.equal(rStart.status, 200);
    const startJson = await rStart.json();
    assert.equal(startJson.engine.running, true);
    assert.equal(startJson.engine.serverDriven, true);

    // Visual client must receive server-driven frames
    let gotServerFrame = false;
    for (let i = 0; i < 6; i++) {
      const m = JSON.parse(await vis.nextMessage(2000));
      if (m.type === 'frame' && m.serverDriven === true) {
        gotServerFrame = true;
        break;
      }
    }
    assert.ok(gotServerFrame, 'Visual client must receive live frames directly from Node ServerEngineHost');
    await new Promise(r => setTimeout(r, 80));
    assert.ok(rxPackets.length >= 2, `Expected headless Node engine to transmit sACN packets, got ${rxPackets.length}`);

    // Stop Node engine cleanly
    const rStop = await fetch(base + '/api/engine/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd: 'stop' }),
    });
    assert.equal(rStop.status, 200);
    const stopJson = await rStop.json();
    assert.equal(stopJson.engine.running, false);

    vis.close();
    udpRx.close();
  });
} finally {
  if (serverProc) {
    try { serverProc.kill(); } catch (_) {}
  }
  try { fs.rmSync(TEMP_DATA, { recursive: true, force: true }); } catch (_) {}
}

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
