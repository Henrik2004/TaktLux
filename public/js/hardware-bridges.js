/**
 * TAKTLUX — Hardware Bridges (Client Side)
 *  1. WolfmixMidiController: Web MIDI API (24 PPQN Clock, Auto-Presets, Group Dimmer CCs, MIDI Learn)
 *  2. DmxUniverseEngine: Generic Channel-Driven DMX512 Compiler supporting ANY custom/OFL/QXF profile,
 *     per-fixture Pan/Tilt limits & invert, 16-bit fine channels, multi-segment bars, Halogen pre-heat
 *     and pure white LED strobe overrides.
 */

'use strict';

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function clampByte(v) {
  const n = Math.round(v);
  return n < 0 ? 0 : (n > 255 ? 255 : n);
}
function clamp7(v) {
  const n = Math.round(v);
  return n < 0 ? 0 : (n > 127 ? 127 : n);
}

export class WolfmixMidiController {
  constructor(config) {
    this.config = config;
    this.midiAccess = null;
    this.output = null;
    this.supported = typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
    this.ports = [];
    this.lastPhaseSent = '';
    this.lastPhaseTime = 0;
    this.lastCC = {};
    this.clockTimer = null;
    this.currentBpm = 128;
    this.clockPulses = 0;
    this.notesSent = 0;
    this.onPortsChanged = null;
  }

  async init() {
    if (!this.supported) return false;
    try {
      this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      this._refreshPorts();
      this.midiAccess.onstatechange = () => this._refreshPorts();
      return true;
    } catch (_) {
      return false;
    }
  }

  _refreshPorts() {
    if (!this.midiAccess) return;
    const list = [];
    for (const out of this.midiAccess.outputs.values()) {
      list.push({ id: out.id, name: out.name || out.id, port: out });
    }
    this.ports = list;
    this.selectPort(this.config.portName || (list[0] ? list[0].name : ''));
    if (this.onPortsChanged) this.onPortsChanged(list);
  }

  selectPort(portName) {
    this.config.portName = portName;
    const found = this.ports.find(p => p.name === portName);
    this.output = found ? found.port : null;
    this._syncClockTimer();
  }

  updateConfig(partial) {
    Object.assign(this.config, partial);
    if (partial.portName !== undefined) this.selectPort(partial.portName);
    this._syncClockTimer();
  }

  _syncClockTimer() {
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    if (this.config.enabled && this.config.sendClock && this.output) {
      try { this.output.send([0xFA]); } catch (_) {}
      const schedule = () => {
        if (!this.config.enabled || !this.config.sendClock || !this.output) return;
        try {
          this.output.send([0xF8]);
          this.clockPulses++;
        } catch (_) {}
      };
      const ms = Math.max(8, 60000 / (Math.max(60, this.currentBpm) * 24));
      this.clockTimer = setInterval(schedule, ms);
    }
  }

  setBpm(bpm) {
    if (Math.abs(bpm - this.currentBpm) > 0.6) {
      this.currentBpm = bpm;
      if (this.clockTimer) this._syncClockTimer();
    }
  }

  sendNote(noteNum, velocity = 127, durationMs = 120) {
    if (!this.output) return false;
    const ch = (clamp7((this.config.channel || 1) - 1)) & 0x0F;
    const n = clamp7(noteNum);
    const v = clamp7(velocity);
    try {
      this.output.send([0x90 | ch, n, v]);
      this.notesSent++;
      if (durationMs > 0) {
        setTimeout(() => {
          try { this.output && this.output.send([0x80 | ch, n, 0]); } catch (_) {}
        }, durationMs);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  sendCC(ccNum, value01, force = false) {
    if (!this.output) return false;
    const ch = (clamp7((this.config.channel || 1) - 1)) & 0x0F;
    const cc = clamp7(ccNum);
    const val = clamp7(value01 * 127);
    if (!force && this.lastCC[cc] === val) return false;
    this.lastCC[cc] = val;
    try {
      this.output.send([0xB0 | ch, cc, val]);
      return true;
    } catch (_) {
      return false;
    }
  }

  learnNote(slotKey) {
    const note = this.config.notes?.[slotKey];
    if (note === undefined) return false;
    return this.sendNote(note, 127, 180);
  }

  learnCC(groupKey) {
    const cc = this.config.cc?.[groupKey];
    if (cc === undefined) return false;
    this.sendCC(cc, 0, true);
    setTimeout(() => this.sendCC(cc, 1, true), 60);
    setTimeout(() => this.sendCC(cc, 0.5, true), 140);
    return true;
  }

  onShowFrame(frame) {
    if (!this.config.enabled || !this.output) return;
    this.setBpm(frame.bpm);

    if (this.config.sendPresets) {
      const phaseKey = frame.phaseLabel.toLowerCase();
      const note = this.config.notes?.[phaseKey];
      const now = performance.now();
      const isUrgent = phaseKey === 'drop' || phaseKey === 'blackout' || phaseKey === 'strobe' || phaseKey === 'blinder';
      if (note !== undefined && phaseKey !== this.lastPhaseSent && (isUrgent || now - this.lastPhaseTime > 1200)) {
        this.sendNote(note, 127, 120);
        this.lastPhaseSent = phaseKey;
        this.lastPhaseTime = now;
      }
    }

    if (this.config.sendDimmers && frame.groups) {
      const cc = this.config.cc || {};
      if (cc.master) this.sendCC(cc.master, frame.groups.master);
      if (cc.heads)  this.sendCC(cc.heads,  frame.groups.heads);
      if (cc.wash)   this.sendCC(cc.wash,   frame.groups.wash);
      if (cc.bars)   this.sendCC(cc.bars,   frame.groups.bars);
      if (cc.strobe) this.sendCC(cc.strobe, frame.groups.strobe);
    }
  }
}

// ---------------------------------------------------------------------------
// Generic Channel-Driven DMX512 Compiler
// ---------------------------------------------------------------------------
export class DmxUniverseEngine {
  constructor() {
    this.universe = new Uint8Array(512);
    this.universes = new Map([[0, this.universe]]);
    this.locateId = null;
    this.locateUntil = 0;
    this.testPose = null; // { id, pan, tilt, until }
  }

  getUniverseBuffer(uNum = 0) {
    const u = Math.max(0, Math.min(15, Number(uNum) || 0));
    let buf = this.universes.get(u);
    if (!buf) {
      buf = new Uint8Array(512);
      this.universes.set(u, buf);
    }
    return buf;
  }

  getActiveUniverseIds() {
    return Array.from(this.universes.keys()).sort((a, b) => a - b);
  }

  locateFixture(id, durationMs = 2000) {
    this.locateId = id;
    this.locateUntil = performance.now() + durationMs;
  }

  setTestPose(id, panNorm, tiltNorm, durationMs = 6000) {
    this.testPose = {
      id,
      pan: clamp(Number(panNorm), 0, 1),
      tilt: clamp(Number(tiltNorm), 0, 1),
      until: performance.now() + durationMs,
    };
  }

  clearTestPose() {
    this.testPose = null;
  }

  hasActiveOverride() {
    const now = performance.now();
    return Boolean((this.locateId && now < this.locateUntil) || (this.testPose && now < this.testPose.until));
  }

  compute(frame, rigFixtures, profileMap = {}) {
    this.computeUniverses(frame, rigFixtures, profileMap);
    return this.universe;
  }

  computeUniverses(frame, rigFixtures, profileMap = {}) {
    for (const buf of this.universes.values()) buf.fill(0);
    if (!frame || !Array.isArray(rigFixtures)) return this.universes;

    const now = performance.now();
    const locating = this.locateId && now < this.locateUntil ? this.locateId : null;
    const activePose = this.testPose && now < this.testPose.until ? this.testPose : null;
    if (this.testPose && !activePose) this.testPose = null;

    // In STANDBY (show stopped) without active Locate/Test-Pose, keep all DMX channels across all universes at 0
    if (frame.standby && !locating && !activePose) {
      return this.universes;
    }
    const cA = frame.cA || [1, 0, 0.5];
    const cB = frame.cB || [0, 0.8, 1];
    const cAcc = frame.cAcc || [1, 1, 1];
    const g = frame.groups || { master: 1, heads: 0.5, wash: 0.5, bars: 0.5, strobe: 0, pan: 0.5, tilt: 0.5 };
    const states = Array.isArray(frame.states) ? frame.states : [];

    // Build quick lookup by fixture ID as well as index
    const stateById = new Map();
    for (let i = 0; i < states.length; i++) {
      if (states[i]?.id) stateById.set(states[i].id, states[i]);
    }

    const chaseStep = Math.floor((frame.tb || 0) * 2) % 4;

    for (let idx = 0; idx < rigFixtures.length; idx++) {
      const fx = rigFixtures[idx];
      if (!fx || fx.dmxEnabled === false) continue;

      const profile = profileMap[fx.profileId || fx.type];
      if (!profile || !Array.isArray(profile.channels)) continue;

      const uBuf = this.getUniverseBuffer(fx.universe);
      const base = Math.max(0, Math.min(511, (Number(fx.addr) || 1) - 1));
      const isLoc = locating === fx.id;
      const isPose = activePose && activePose.id === fx.id;
      const st = stateById.get(fx.id) || states[idx] || null;

      // Determine if this fixture has a dedicated dimmer channel or is RGB-direct (e.g. 3ch PAR)
      const hasDimmerCh = profile.channels.some(c => c.role === 'dimmer' || c.role === 'halogen_dim' || c.role === 'halogen_dim_2');
      const hasColorMix = profile.channels.some(c => c.role === 'r' || c.role === 'g' || c.role === 'b' || c.role === 'cyan' || c.role === 'magenta' || c.role === 'yellow' || c.role === 'seg_r');
      const isHalogenOnly = profile.channels.every(c => c.role === 'halogen_dim' || c.role === 'halogen_dim_2' || c.role === 'fixed');
      const isFogOnly = profile.channels.every(c => c.role === 'fog' || c.role === 'fixed');
      const isManualDesk = Boolean(st?.manualDesk);
      let maxSeg = -1;
      let hasPanTilt = false;
      for (let k = 0; k < profile.channels.length; k++) {
        const cr = profile.channels[k].role;
        if (cr === 'pan' || cr === 'tilt') hasPanTilt = true;
        if (cr === 'seg_r' || cr === 'seg_g' || cr === 'seg_b' || cr === 'seg_w') {
          const s = Math.max(0, Math.min(7, Number(profile.channels[k].segment) || 0));
          if (s > maxSeg) maxSeg = s;
        }
      }
      const isRingHead = hasPanTilt && maxSeg === 2;

      // Base color & dimmer from live unified stage state (1:1 truth!)
      let col = st?.col ? [...st.col] : (fx.colorRole === 'B' ? cB : fx.colorRole === 'W' ? [1, 1, 1] : fx.colorRole === 'Acc' ? cAcc : cA);
      let dim = st ? clamp(st.inten, 0, 1) : (fx.group === 'wash' ? g.wash : fx.group === 'bars' ? g.bars : fx.group === 'strobe' ? g.strobe : g.heads);

      // Apply per-fixture dimmer cap
      const lim = clamp((Number(fx.dimLimit ?? 100)) / 100, 0.1, 1.0);
      dim = clamp(dim * lim, 0, 1);

      // Pure white LED strobe override (never applied to Halogen Blinders or Fog machines!)
      const isStrobing = !isLoc && !isHalogenOnly && !isFogOnly && (frame.strobeVal || 0) > 0.08;
      const strobeWhite = isStrobing && frame.strobeVal > 0.35;

      if (isLoc) {
        col = [1, 1, 1];
        dim = 1.0;
      } else if (isPose) {
        col = [1, 0.92, 0.72];
        dim = clamp(0.85 * lim, 0.25, 1.0);
      } else if (isStrobing) {
        col = [1, 1, 1];
        dim = strobeWhite ? clamp((frame.master ?? 1) * lim, 0, 1) : 0;
      }

      // Compute Pan & Tilt with per-fixture invert + range limits [min%, max%]
      let rawPan = isLoc ? 0.5 : isPose ? activePose.pan : clamp(st?.pan ?? g.pan ?? 0.5, 0, 1);
      let rawTilt = isLoc ? 0.5 : isPose ? activePose.tilt : clamp(st?.tilt ?? g.tilt ?? 0.5, 0, 1);
      if (!isLoc) {
        if (fx.invertPan) rawPan = 1 - rawPan;
        if (fx.invertTilt) rawTilt = 1 - rawTilt;
      }
      const pMin = clamp((fx.panRange?.[0] ?? 0) / 100, 0, 1);
      const pMax = clamp((fx.panRange?.[1] ?? 100) / 100, 0, 1);
      const tMin = clamp((fx.tiltRange?.[0] ?? 0) / 100, 0, 1);
      const tMax = clamp((fx.tiltRange?.[1] ?? 100) / 100, 0, 1);
      const finalPan = isLoc ? (pMin + pMax) * 0.5 : (pMin + rawPan * (pMax - pMin));
      const finalTilt = isLoc ? (tMin + tMax) * 0.5 : (tMin + rawTilt * (tMax - tMin));

      const pan16 = Math.round(clamp(finalPan, 0, 1) * 65535);
      const tilt16 = Math.round(clamp(finalTilt, 0, 1) * 65535);
      const dim16 = Math.round(clamp(dim, 0, 1) * 65535);

      const rgbScale = hasDimmerCh ? 1.0 : dim;
      const rByte = clampByte(col[0] * rgbScale * 255);
      const gByte = clampByte(col[1] * rgbScale * 255);
      const bByte = clampByte(col[2] * rgbScale * 255);

      // Saturation-aware White channel: keep saturated colors (Red/Blue/Green) 100% pure
      // without White-LED washout (prevents Red turning Pink on RGBW fixtures!).
      const minRgb = Math.min(col[0], col[1], col[2]);
      const maxRgb = Math.max(col[0], col[1], col[2], 0.001);
      const sat = (maxRgb - minRgb) / maxRgb;
      const whiteMix = Number.isFinite(st?.white) ? clamp(st.white, 0, 1) : (sat < 0.20 ? minRgb * (1 - sat / 0.20) : 0);
      const wByte = isLoc
        ? 255
        : isStrobing
          ? (strobeWhite ? clampByte((frame.master ?? 1) * lim * 255) : 0)
          : clampByte(whiteMix * rgbScale * 255);
      // Subtractive CMY color mixing (e.g. Futurelight DMH-300 CMY): 0 = full light, 255 = full filter
      const cyanByte = (isLoc || strobeWhite) ? 0 : clampByte((1 - clamp(col[0], 0, 1)) * 255);
      const magentaByte = (isLoc || strobeWhite) ? 0 : clampByte((1 - clamp(col[1], 0, 1)) * 255);
      const yellowByte = (isLoc || strobeWhite) ? 0 : clampByte((1 - clamp(col[2], 0, 1)) * 255);
      const ctoByte = (isLoc || strobeWhite) ? 0 : clampByte(Number.isFinite(st?.cto) ? st.cto : 0);
      const amberByte = clampByte(((col[0] * 0.75 + col[1] * 0.25) * rgbScale * 255) + ((frame.blinder || 0) * 140));
      const uvByte = clampByte((col[2] > 0.5 && col[0] > 0.3 ? col[2] * rgbScale * 220 : 0));
      const isBlackout = !isLoc && !isPose && ((frame.black || 0) > 0.8 || (!isStrobing && dim <= 0.001));
      const fxStrobeNorm = Number.isFinite(st?.strobe) ? clamp(st.strobe, 0, 1) : 0;
      const effStrobe = Math.max(fxStrobeNorm, (frame.strobeVal || 0));
      const strobeByte = (isLoc || (frame.black || 0) > 0.8)
        ? 0
        : (effStrobe > 0.05 ? Math.min(254, clampByte(100 + effStrobe * 154)) : 0);

      // Halogen tungsten curve (6% pre-heat + 85% max safety cap)
      const halPreheat = (frame.black || 0) > 0.8 ? 0 : 15;
      const halBuild = (frame.build || 0) > 0.25 ? (frame.build - 0.25) * 0.85 : 0;
      const halDrop = frame.blinder || 0;
      const halAccent = ((frame.L || 0) > 0.72 && ((frame.beatNo || 0) % 4 === 0)) ? (frame.beatPulse || 0) * 0.45 : 0;
      const halCap = Math.min(0.85, lim);
      const halRaw = isLoc ? halCap : Math.max(halDrop, halBuild, halAccent) * (frame.master ?? 1);
      const halMain = Math.max(halPreheat, clampByte(Math.min(halCap, halRaw) * 255));
      const halSplitL = (halDrop > 0.3 || halBuild > 0.3 || isLoc) ? 1 : (((frame.beatNo || 0) % 2 === 0) ? 1 : 0.25);
      const halSplitR = (halDrop > 0.3 || halBuild > 0.3 || isLoc) ? 1 : (((frame.beatNo || 0) % 2 === 1) ? 1 : 0.25);

      for (let chIdx = 0; chIdx < profile.channels.length; chIdx++) {
        const dmxIdx = base + chIdx;
        if (dmxIdx >= 512) break;
        const ch = profile.channels[chIdx];
        let val = 0;

        // Direct per-channel raw DMX override from Show Desk (disabled on Blackout/Standby)
        if (!isLoc && (frame.black || 0) <= 0.8 && st?.rawOverrides && Number.isFinite(st.rawOverrides[chIdx])) {
          uBuf[dmxIdx] = clampByte(st.rawOverrides[chIdx]);
          continue;
        }

        switch (ch.role) {
          case 'dimmer':        val = (dim16 >> 8) & 255; break;
          case 'dimmer_fine':   val = dim16 & 255; break;
          case 'r':             val = rByte; break;
          case 'g':             val = gByte; break;
          case 'b':             val = bByte; break;
          case 'w':             val = wByte; break;
          case 'amber':         val = amberByte; break;
          case 'uv':            val = uvByte; break;
          case 'cyan':          val = cyanByte; break;
          case 'magenta':       val = magentaByte; break;
          case 'yellow':        val = yellowByte; break;
          case 'cto':           val = ctoByte; break;
          case 'pan':           val = (pan16 >> 8) & 255; break;
          case 'pan_fine':      val = pan16 & 255; break;
          case 'tilt':          val = (tilt16 >> 8) & 255; break;
          case 'tilt_fine':     val = tilt16 & 255; break;
          // 0 = fastest hardware tracking (software smoothly interpolates Pan/Tilt at 40 Hz -> zero Freeze lag!)
          case 'speed':         val = Number.isFinite(st?.speed) ? clampByte(st.speed) : 0; break;
          case 'zoom': {
            if (isLoc || isPose) val = 128;
            else if (Number.isFinite(st?.zoom)) val = clampByte(st.zoom);
            else if (Number.isFinite(frame.zoomOverride)) val = clampByte(frame.zoomOverride * 255);
            else {
              // Dynamic zoom: wide wash in chill/breaks, tighter punchy beam on drops/high energy
              const energy = clamp(frame.L || 0.5, 0, 1);
              const dropTight = (frame.dropT ?? 99) < 8 ? 0.35 : 0;
              const zoomNorm = clamp(0.82 - energy * 0.45 - dropTight - (frame.beatPulse || 0) * 0.12, 0.08, 0.92);
              val = clampByte(zoomNorm * 255);
            }
            break;
          }
          case 'focus':         val = Number.isFinite(st?.focus) ? clampByte(st.focus) : 128; break;
          case 'frost':         val = Number.isFinite(st?.frost) ? clampByte(st.frost) : 0; break;
          case 'iris':          val = Number.isFinite(st?.iris) ? clampByte(st.iris) : clampByte(ch.value ?? 255); break;
          case 'strobe':        val = strobeByte; break;
          case 'shutter': {
            // Discharge / Mechanical shutter: 0 = Closed, 255 = Open, 100..239 = Strobe
            const openVal = clampByte(ch.value ?? 255);
            if (!isLoc && ((frame.black || 0) > 0.8 || st?.shutterClosed)) val = 0;
            else if (!isLoc && effStrobe > 0.05) val = clampByte(100 + effStrobe * 139);
            else val = openVal;
            break;
          }
          case 'color_wheel': {
            if (Number.isFinite(st?.colorWheel)) {
              val = isBlackout && !hasDimmerCh ? 0 : clampByte(st.colorWheel);
            } else if (hasDimmerCh) {
              if (isLoc || (isManualDesk && hasColorMix)) {
                val = 0; // Keep dichroic wheel Open when CMY/RGB mixes colors or during Locate
              } else if (isManualDesk && !hasColorMix) {
                // Dichroic beam wheel: map RGB swatch to standard wheel slot
                if (sat < 0.22) val = 0; // Open White
                else if (col[0] > 0.7 && col[1] < 0.3 && col[2] < 0.3) val = 10; // Red
                else if (col[0] > 0.7 && col[1] >= 0.3 && col[1] < 0.7 && col[2] < 0.3) val = 20; // Orange/Amber
                else if (col[0] > 0.7 && col[1] >= 0.7 && col[2] < 0.3) val = 48; // Yellow
                else if (col[1] > 0.6 && col[0] < 0.35 && col[2] < 0.35) val = 38; // Green
                else if (col[1] > 0.6 && col[2] > 0.6 && col[0] < 0.35) val = 28; // Cyan / Light Blue
                else if (col[2] > 0.6 && col[0] < 0.35 && col[1] < 0.35) val = 68; // Deep Blue
                else if (col[0] > 0.5 && col[2] > 0.5 && col[1] < 0.35) val = 58; // Magenta / Pink
                else val = 0;
              } else {
                val = clampByte(((frame.song || 1) % 7) * 35);
              }
            } else if (isBlackout) {
              val = 0;
            } else if (isLoc) {
              val = 32;
            } else if (isStrobing) {
              val = strobeWhite ? 32 : 0;
            } else if (sat < 0.25) {
              val = 32;
            } else if (col[0] > 0.6 && col[1] < 0.35 && col[2] < 0.35) {
              val = 12;
            } else if (col[0] > 0.6 && col[1] >= 0.35 && col[2] < 0.35) {
              val = 27;
            } else if (col[1] > 0.6 && col[0] < 0.35 && col[2] < 0.35) {
              val = 17;
            } else if (col[2] > 0.6 && col[0] < 0.35 && col[1] < 0.35) {
              val = 22;
            } else {
              val = 45 + ((((frame.look || 0) + (frame.song || 0)) % 8 + 8) % 8) * 24;
            }
            break;
          }
          case 'gobo':          val = Number.isFinite(st?.gobo) ? clampByte(st.gobo) : (isManualDesk ? 0 : clampByte(((frame.look || 0) % 6) * 40)); break;
          case 'gobo_rot':      val = Number.isFinite(st?.goboRot) ? clampByte(st.goboRot) : 0; break;
          case 'prism':         val = Number.isFinite(st?.prism) ? clampByte(st.prism) : 0; break;
          case 'prism_rot':     val = Number.isFinite(st?.prismRot) ? clampByte(st.prismRot) : 0; break;
          case 'control':       val = Number.isFinite(st?.control) ? clampByte(st.control) : 0; break;
          case 'halogen_dim':
            val = isManualDesk
              ? ((frame.black || 0) > 0.8 ? 0 : Math.max(halPreheat, clampByte(Math.min(halCap, dim) * 255)))
              : Math.max(halPreheat, clampByte(halMain * halSplitL));
            break;
          case 'halogen_dim_2':
            val = isManualDesk
              ? ((frame.black || 0) > 0.8 ? 0 : Math.max(halPreheat, clampByte(Math.min(halCap, dim) * 255)))
              : Math.max(halPreheat, clampByte(halMain * halSplitR));
            break;
          case 'laser_mode': {
            if (isBlackout) {
              val = 0;
            } else if (isLoc || frame.testScene) {
              val = 200;
            } else if (isManualDesk) {
              val = dim > 0.05 ? clampByte(Number.isFinite(st?.gobo) && st.gobo > 10 ? st.gobo : 200) : 0;
            } else if ((frame.L || 0) > 0.42 || (frame.build || 0) > 0.3 || (frame.dropT ?? 99) < 8) {
              val = 160 + ((((frame.look || 0) % 4) + 4) % 4) * 24;
            } else {
              val = 0;
            }
            break;
          }
          case 'laser_pattern':
            val = isManualDesk
              ? (Number.isFinite(st?.gobo) ? clampByte(st.gobo) : 0)
              : clampByte(((frame.look || 0) % 16) * 16);
            break;
          case 'fx_speed': {
            if (isBlackout) val = 0;
            else if (isLoc) val = 128;
            else if (isManualDesk) val = Number.isFinite(st?.speed) && st.speed > 0 ? clampByte(st.speed) : clampByte(dim * 180);
            else if (frame.staticIdle) val = 30;
            else val = clampByte((0.20 + 0.70 * clamp(frame.L || 0.5, 0, 1)) * 255);
            break;
          }
          case 'fx_rotation': {
            if (isBlackout || frame.staticIdle) val = 0;
            else if (isLoc) val = 64;
            else if (isManualDesk) val = Number.isFinite(st?.prismRot) && st.prismRot > 0 ? clampByte(st.prismRot) : (dim > 0.05 ? 64 : 0);
            else {
              const energy = clamp(frame.L || 0.5, 0.15, 1.0);
              const dir = Math.floor((frame.beatNo || 0) / 8) % 2;
              val = dir === 0
                ? clampByte(25 + energy * 85)
                : clampByte(145 + energy * 95);
            }
            break;
          }
          case 'fx_program': {
            if (isBlackout) val = 0;
            else if (isLoc) val = 15;
            else if (isManualDesk) val = (Number.isFinite(st?.prism) && st.prism > 0) ? clampByte(st.prism) : (effStrobe > 0.05 || (frame.blinder || 0) > 0.15 ? 15 : 0);
            else if (isStrobing || (frame.blinder || 0) > 0.15) val = 15;
            else if ((frame.dropT ?? 99) < 4) val = 15 + (((frame.beatNo || 0) % 8) * 10);
            else val = 0;
            break;
          }
          case 'fog':
            val = isManualDesk
              ? ((!isBlackout && dim > 0.05) ? clampByte(dim * 255) : 0)
              : ((isLoc || (frame.co2 || 0) > 0.35 || (frame.dropT ?? 99) < 1.2) ? 255 : 0);
            break;
          case 'fixed':         val = clampByte(ch.value ?? 0); break;
          case 'seg_r':
          case 'seg_g':
          case 'seg_b':
          case 'seg_w': {
            const seg = Math.max(0, Math.min(7, Number(ch.segment) || 0));
            if (isLoc || isStrobing) {
              val = (isLoc || strobeWhite) ? 255 : 0;
            } else if (!isPose && ((frame.black || 0) > 0.8 || dim <= 0.001)) {
              val = 0;
            } else {
              let sCol;
              let pulse = 1.0;
              if (isPose || isManualDesk) {
                sCol = col;
              } else if (isRingHead) {
                // 3-Ring Concentric RGBW Moving Head (e.g. UP-MH1915 23ch: Ring 1 / Ring 2 / Ring 3)
                if (frame.testScene) {
                  sCol = col;
                } else if (frame.staticIdle) {
                  const distA = Math.abs(col[0] - cA[0]) + Math.abs(col[1] - cA[1]) + Math.abs(col[2] - cA[2]);
                  const distB = Math.abs(col[0] - cB[0]) + Math.abs(col[1] - cB[1]) + Math.abs(col[2] - cB[2]);
                  const altCol = distA <= distB ? cB : cA;
                  sCol = seg === 1 ? altCol : col;
                  pulse = 1.0;
                } else {
                  const distA = Math.abs(col[0] - cA[0]) + Math.abs(col[1] - cA[1]) + Math.abs(col[2] - cA[2]);
                  const distB = Math.abs(col[0] - cB[0]) + Math.abs(col[1] - cB[1]) + Math.abs(col[2] - cB[2]);
                  const altCol = distA <= distB ? cB : cA;
                  const bp = frame.beatPulse || 0;
                  if ((frame.dropT ?? 99) < 6) {
                    // Punchy 2-color drop look: Center & Outer = primary, Mid ring = contrast
                    sCol = seg === 1 ? altCol : col;
                    pulse = seg === 1 ? (0.7 + 0.3 * bp) : 1.0;
                  } else {
                    const ringMode = ((frame.look || 0) % 3 + 3) % 3;
                    if (ringMode === 0) {
                      // Two-tone eye: inner core contrast, outer rings primary
                      sCol = seg === 0 ? altCol : col;
                      pulse = seg === 0 ? (0.75 + 0.25 * bp) : 1.0;
                    } else if (ringMode === 1) {
                      // Concentric ring ripple synced to beat
                      const activeRing = ((frame.beatNo || 0) % 3 + 3) % 3;
                      sCol = seg === activeRing ? altCol : col;
                      pulse = seg === activeRing ? 1.0 : (0.55 + 0.45 * bp);
                    } else {
                      // Core + Halo bullseye
                      sCol = seg === 1 ? altCol : col;
                      pulse = seg === 1 ? (0.85 + 0.15 * bp) : 1.0;
                    }
                  }
                }
              } else if (frame.testScene === 'colors') {
                const idCols = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1]];
                sCol = idCols[seg % 4];
              } else if (frame.testScene === 'fan') {
                sCol = seg < 2 ? cA : cB;
              } else if (frame.testScene) {
                sCol = (seg === 0 || seg === 3) ? cA : cB;
              } else if (frame.staticIdle) {
                if (frame.idleColor === 'rainbow') {
                  const rbCols = [[1, 0, 0], [1, 0.48, 0], [0, 0.32, 1], [0.62, 0, 1]];
                  sCol = rbCols[seg % 4];
                } else {
                  const pRank = seg < 4 ? Math.min(seg, 3 - seg) : (seg % 2);
                  sCol = (pRank % 2 === 0) ? cA : cB;
                }
                pulse = 1.0;
              } else if (Array.isArray(st?.segments) && st.segments.length > 0) {
                // 1:1 per-segment color & relative intensity from ShowEngine Color FX
                const segSt = st.segments[seg % st.segments.length];
                sCol = segSt?.col || col;
                const baseInten = Math.max(0.001, Number(st.inten) || 0);
                pulse = clamp((Number(segSt?.inten) || 0) / baseInten, 0, 1);
              } else {
                // Fallback mirror symmetry for 4-segment bars: [A, B, B, A]
                const pRank = seg < 4 ? Math.min(seg, 3 - seg) : (seg % 2);
                sCol = (pRank % 2 === 0) ? cA : cB;
                pulse = (frame.dropT ?? 99) < 6 || frame.ambientIdle
                  ? 1.0
                  : ((seg % 4 === chaseStep || seg % 4 === (3 - chaseStep)) ? 1.0 : 0.45 + 0.40 * (frame.beatPulse || 0));
              }

              if (ch.role === 'seg_w') {
                // Saturation-aware White LED: 0 on pure colors (no pink washout!), bright on white
                const sMin = Math.min(sCol[0], sCol[1], sCol[2]);
                const sMax = Math.max(sCol[0], sCol[1], sCol[2], 0.001);
                const sSat = (sMax - sMin) / sMax;
                const sWhiteMix = sSat < 0.20 ? sMin * (1 - sSat / 0.20) : 0;
                val = clampByte(sWhiteMix * pulse * rgbScale * 255);
              } else {
                const comp = ch.role === 'seg_r' ? sCol[0] : ch.role === 'seg_g' ? sCol[1] : sCol[2];
                val = clampByte(comp * pulse * rgbScale * 255);
              }
            }
            break;
          }
          default:
            val = 0;
        }
        uBuf[dmxIdx] = val;
      }
    }
    return this.universes;
  }

  toBase64(uNum = 0) {
    const buf = this.universes.get(uNum) || this.universe;
    if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
      return Buffer.from(buf).toString('base64');
    }
    let bin = '';
    for (let i = 0; i < 512; i++) bin += String.fromCharCode(buf[i]);
    return btoa(bin);
  }

  toMultiUniverseBase64() {
    const out = {};
    for (const [uNum] of this.universes) {
      out[String(uNum)] = this.toBase64(uNum);
    }
    return out;
  }
}
