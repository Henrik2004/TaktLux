/**
 * TAKTLUX — Hardware Bridges (Client Side)
 *  1. WolfmixMidiController: Web MIDI API (24 PPQN Clock, Auto-Presets, Group Dimmer CCs, MIDI Learn)
 *  2. DmxUniverseEngine: Maps ShowEngine state + custom DMX fixture patch -> 512-ch DMX512 frame
 */

'use strict';

function clampByte(v) {
  const n = Math.round(v);
  return n < 0 ? 0 : (n > 255 ? 255 : n);
}

function clamp7(v) {
  const n = Math.round(v);
  return n < 0 ? 0 : (n > 127 ? 127 : n);
}

export const DMX_PROFILES = {
  kls_bar_15ch_a:    { label: 'Eurolite KLS 4er-Bar (15ch: Prog/Dim/Strobe + 4×RGB)', channels: 15 },
  kls_bar_15ch_b:    { label: 'Eurolite KLS 4er-Bar (15ch: 4×RGB + Strobe/Spd/Dim)', channels: 15 },
  halogen_blinder:   { label: 'Glühbirnen-Blinder (1ch: Dimmer + 6% Pre-Heat)',      channels: 1  },
  halogen_blinder_2: { label: 'Glühbirnen-Blinder 2-Lite (2ch: L/R + Pre-Heat)',     channels: 2  },
  rgb_3ch:           { label: 'LED PAR / Wash (3ch: R, G, B)',                       channels: 3  },
  rgb_par:        { label: 'LED PAR / Wash (4ch: R, G, B, Dim)',               channels: 4  },
  rgbw_par:       { label: 'LED PAR / Wash (5ch: Dim, R, G, B, W)',            channels: 5  },
  moving_head:    { label: 'Moving Head (8ch: Pan, Tilt, Dim, Strobe, RGBW)',  channels: 8  },
  moving_head_11: { label: 'Moving Head (11ch: 16bit Pan/Tilt, Dim, Strobe, RGBW)', channels: 11 },
  strobe:         { label: 'Strobe / Atomic (3ch: Dim, Speed, Effect)',        channels: 3  },
  led_bar:        { label: 'LED Bar (6ch: Dim, Strobe, R, G, B, FX)',          channels: 6  },
  blinder:        { label: 'Blinder / Sunstrip (2ch: Dim, Strobe)',            channels: 2  },
  laser:          { label: 'DMX Laser (5ch: Mode, Pattern, X, Y, Color)',      channels: 5  },
  fog:            { label: 'Nebel / CO2 / Spark (1ch: Output)',                channels: 1  },
};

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
      try { this.output.send([0xFA]); } catch (_) {} // MIDI Start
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

  // Triggered during Wolfmix MK2 MIDI Learn (SHIFT + Preset or Encoder)
  learnNote(slotKey) {
    const note = this.config.notes?.[slotKey];
    if (note === undefined) return false;
    return this.sendNote(note, 127, 180);
  }

  learnCC(groupKey) {
    const cc = this.config.cc?.[groupKey];
    if (cc === undefined) return false;
    // Sweep CC 0 -> 127 -> 64 so Wolfmix immediately detects the controller
    this.sendCC(cc, 0, true);
    setTimeout(() => this.sendCC(cc, 1, true), 60);
    setTimeout(() => this.sendCC(cc, 0.5, true), 140);
    return true;
  }

  onShowFrame(frame) {
    if (!this.config.enabled || !this.output) return;
    this.setBpm(frame.bpm);

    // 1. Auto-Preset switching by musical phase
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

    // 2. Live Group Dimmers (CC)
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

export class DmxUniverseEngine {
  constructor() {
    this.universe = new Uint8Array(512);
    this.locateId = null;
    this.locateUntil = 0;
  }

  locateFixture(id, durationMs = 2000) {
    this.locateId = id;
    this.locateUntil = performance.now() + durationMs;
  }

  compute(frame, patchList) {
    this.universe.fill(0);
    if (!frame || !Array.isArray(patchList)) return this.universe;

    const now = performance.now();
    const locating = this.locateId && now < this.locateUntil ? this.locateId : null;
    const cA = frame.cA || [1, 0, 0.5];
    const cB = frame.cB || [0, 0.8, 1];
    const cAcc = frame.cAcc || [1, 1, 1];
    const g = frame.groups || { master: 1, heads: 0.5, wash: 0.5, bars: 0.5, strobe: 0, pan: 0.5, tilt: 0.5 };
    const heads = Array.isArray(frame.headChannels) ? frame.headChannels : [];
    let mhCursor = 0;

    for (let idx = 0; idx < patchList.length; idx++) {
      const fx = patchList[idx];
      const base = Math.max(0, Math.min(511, (Number(fx.addr) || 1) - 1));
      const isLoc = locating === fx.id;

      let col = fx.role === 'B' ? cB : fx.role === 'W' ? [1, 1, 1] : fx.role === 'Acc' ? cAcc : cA;
      let dim = fx.group === 'wash' ? g.wash
        : fx.group === 'bars' ? g.bars
        : fx.group === 'strobe' ? g.strobe
        : g.heads;

      const isStrobing = !isLoc && frame.strobeVal > 0.08 && fx.type !== 'halogen_blinder' && fx.type !== 'halogen_blinder_2' && fx.type !== 'fog';
      const strobeWhite = isStrobing && frame.strobeVal > 0.35;

      if (isLoc) {
        col = [1, 1, 1];
        dim = 1.0;
      } else if (isStrobing) {
        // Pure crisp white flash on all LED fixtures (Moving Heads, KLS, PARs, Bars) during strobe!
        col = [1, 1, 1];
        dim = strobeWhite ? frame.master : 0;
      }

      const r = clampByte(col[0] * 255);
      const gr = clampByte(col[1] * 255);
      const b = clampByte(col[2] * 255);
      const w = isStrobing
        ? (strobeWhite ? clampByte(frame.master * 255) : 0)
        : clampByte(Math.min(col[0], col[1], col[2]) * 255 + (frame.blinder * 180));
      const d = clampByte(dim * 255);
      const st = frame.strobeVal > 0.15 ? clampByte(120 + frame.strobeVal * 135) : 0;

      const set = (offset, val) => {
        if (base + offset < 512) this.universe[base + offset] = clampByte(val);
      };

      switch (fx.type) {
        case 'kls_bar_15ch_a':
        case 'kls_bar_15ch_b': {
          // 4-spot animated KLS chase (spots 1..4) — snaps to pure white on strobe!
          const chaseStep = Math.floor(frame.tb * 2) % 4;
          const spotCols = [0, 1, 2, 3].map((s) => {
            if (isLoc || isStrobing) {
              const v = (isLoc || strobeWhite) ? 255 : 0;
              return [v, v, v];
            }
            const c = (s === 0 || s === 3) ? cA : cB;
            const pulse = (frame.dropT < 6 ? 1.0 : (s === chaseStep || s === (3 - chaseStep) ? 1.0 : 0.35 + 0.45 * frame.beatPulse));
            return [
              clampByte(c[0] * pulse * 255),
              clampByte(c[1] * pulse * 255),
              clampByte(c[2] * pulse * 255),
            ];
          });
          if (fx.type === 'kls_bar_15ch_a') {
            set(0, 0);                  // Internal Program OFF (DMX manual)
            set(1, isLoc ? 255 : (isStrobing ? (strobeWhite ? clampByte(frame.master * 255) : 0) : d));
            set(2, 0);                  // Software-timed crisp white strobe via RGB+Dim
            for (let s = 0; s < 4; s++) {
              set(3 + s * 3, spotCols[s][0]);
              set(4 + s * 3, spotCols[s][1]);
              set(5 + s * 3, spotCols[s][2]);
            }
          } else {
            for (let s = 0; s < 4; s++) {
              set(s * 3,     spotCols[s][0]);
              set(s * 3 + 1, spotCols[s][1]);
              set(s * 3 + 2, spotCols[s][2]);
            }
            set(12, 0);
            set(13, 0);
            set(14, isLoc ? 255 : (isStrobing ? (strobeWhite ? clampByte(frame.master * 255) : 0) : d));
          }
          break;
        }

        case 'rgb_3ch':
          set(0, col[0] * dim * 255);
          set(1, col[1] * dim * 255);
          set(2, col[2] * dim * 255);
          break;

        case 'rgb_par':
          set(0, r);
          set(1, gr);
          set(2, b);
          set(3, d);
          break;

        case 'rgbw_par':
          set(0, d);
          set(1, r);
          set(2, gr);
          set(3, b);
          set(4, w);
          break;

        case 'moving_head': {
          const hc = heads.length ? heads[mhCursor % heads.length] : null;
          mhCursor++;
          const mirror = !hc && fx.role === 'B';
          const pan = isLoc ? 0.5 : (hc ? hc.pan : (mirror ? (1 - g.pan) : g.pan));
          const tilt = isLoc ? 0.5 : (hc ? hc.tilt : g.tilt);
          const hCol = (isLoc || isStrobing) ? col : (hc ? hc.col : col);
          const hDim = (isLoc || isStrobing) ? d : clampByte((hc ? hc.dim : dim) * 255);
          set(0, pan * 255);
          set(1, tilt * 255);
          set(2, hDim);
          set(3, isLoc ? 0 : st);
          set(4, clampByte(hCol[0] * 255));
          set(5, clampByte(hCol[1] * 255));
          set(6, clampByte(hCol[2] * 255));
          set(7, w);
          break;
        }

        case 'moving_head_11': {
          const hc = heads.length ? heads[mhCursor % heads.length] : null;
          mhCursor++;
          const mirror = !hc && fx.role === 'B';
          const pan = isLoc ? 0.5 : (hc ? hc.pan : (mirror ? (1 - g.pan) : g.pan));
          const tilt = isLoc ? 0.5 : (hc ? hc.tilt : g.tilt);
          const hCol = (isLoc || isStrobing) ? col : (hc ? hc.col : col);
          const hDim = (isLoc || isStrobing) ? d : clampByte((hc ? hc.dim : dim) * 255);
          const pan16 = Math.round(pan * 65535);
          const tilt16 = Math.round(tilt * 65535);
          set(0, (pan16 >> 8) & 255);
          set(1, pan16 & 255);
          set(2, (tilt16 >> 8) & 255);
          set(3, tilt16 & 255);
          set(4, 20); // fast smooth motor speed
          set(5, hDim);
          set(6, isLoc ? 0 : st);
          set(7, clampByte(hCol[0] * 255));
          set(8, clampByte(hCol[1] * 255));
          set(9, clampByte(hCol[2] * 255));
          set(10, w);
          break;
        }

        case 'strobe':
          set(0, isLoc ? 255 : clampByte(Math.max(frame.strobeVal, frame.blinder) * frame.master * 255));
          set(1, isLoc ? 0 : st);
          set(2, 0);
          break;

        case 'led_bar':
          set(0, d);
          set(1, isLoc ? 0 : st);
          set(2, r);
          set(3, gr);
          set(4, b);
          set(5, clampByte(frame.beatPulse * 200));
          break;

        case 'halogen_blinder':
        case 'halogen_blinder_2': {
          // True tungsten filament curve:
          // - 6% pre-heat (DMX 15) while show is active so lamps fire instantly & last longer
          // - 85% max cap (DMX 216) to protect bulbs & venue 16A breakers
          // - Smooth build-up swell + full drop hit + warm 4-beat accent (never harsh LED strobe!)
          const preheat = frame.black > 0.8 ? 0 : 15;
          const buildGlow = frame.build > 0.25 ? (frame.build - 0.25) * 0.85 : 0;
          const dropGlow = frame.blinder;
          const warmAccent = (frame.L > 0.72 && (frame.beatNo % 4 === 0)) ? frame.beatPulse * 0.45 : 0;
          const rawLvl = isLoc ? 0.85 : Math.max(dropGlow, buildGlow, warmAccent) * frame.master;
          const dmxMain = Math.max(preheat, clampByte(Math.min(0.85, rawLvl) * 255));
          if (fx.type === 'halogen_blinder') {
            set(0, dmxMain);
          } else {
            // Alternate left/right subtly on beats, both full on Drop/Build-Up
            const split = (dropGlow > 0.3 || buildGlow > 0.3 || isLoc) ? 1 : ((frame.beatNo % 2 === 0) ? 1 : 0.25);
            const splitR = (dropGlow > 0.3 || buildGlow > 0.3 || isLoc) ? 1 : ((frame.beatNo % 2 === 1) ? 1 : 0.25);
            set(0, Math.max(preheat, clampByte(dmxMain * split)));
            set(1, Math.max(preheat, clampByte(dmxMain * splitR)));
          }
          break;
        }

        case 'blinder':
          set(0, isLoc ? 255 : clampByte(frame.blinder * frame.master * 255));
          set(1, isLoc ? 0 : st);
          break;

        case 'laser':
          set(0, (isLoc || frame.L > 0.42 || frame.build > 0.3) ? 200 : 0);
          set(1, clampByte(((frame.look % 16) * 16)));
          set(2, clampByte(g.pan * 255));
          set(3, clampByte(g.tilt * 255));
          set(4, clampByte((frame.song % 7) * 35));
          break;

        case 'fog':
          set(0, (isLoc || frame.co2 > 0.35 || frame.dropT < 1.2) ? 255 : 0);
          break;

        default:
          set(0, d);
          break;
      }
    }
    return this.universe;
  }

  toBase64() {
    let bin = '';
    for (let i = 0; i < 512; i++) bin += String.fromCharCode(this.universe[i]);
    return btoa(bin);
  }
}
