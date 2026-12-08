/**
 * TAKTLUX — High-FPS Festival Stage Visual Renderer
 * Renders:
 *  - Atmospheric venue, volumetric haze, perspective floor & reflections
 *  - Audio-reactive LED Wall (8 generative modes) + DJ Logo overlay
 *  - Steel Truss Rig, DJ Booth, Crowd silhouettes, optional DJ Webcam
 *  - All 14 fixture types with additive volumetric beams, lasers, strobes,
 *    blinders, LED bars, sunstrips, 5x5 pixel matrix, mirror ball, CO2, flames & sparks
 *  - Interactive fixture editing overlay (when editMode = true)
 */

'use strict';

import { ih } from './show-engine.js';

export const BACKDROP_PATTERNS = [
  'Tunnel-Ringe',
  '16-Band Equalizer',
  'Rotierende Diamanten',
  'Cyber-Horizont & Synth-Sonne',
  'Starburst Audio-Strahlen',
  'Plasma-Wellen',
  'LED-Matrix Kacheln',
  'Vertikale Laser-Vorhänge',
  'Vortex-Spirale',
  'Kaleidoskop-Polygon-Tunnel',
  'Bass-Schockwellen',
  'Techno-Strobe-Balken',
];

const HORIZON = 0.70;
const PI = Math.PI;
const D2R = PI / 180;

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function frac(v) { return v - Math.floor(v); }
function rgbStr(c, a = 1) {
  const r = clamp(Math.round(c[0] * 255), 0, 255);
  const g = clamp(Math.round(c[1] * 255), 0, 255);
  const b = clamp(Math.round(c[2] * 255), 0, 255);
  return `rgba(${r},${g},${b},${clamp(a, 0, 1).toFixed(3)})`;
}

export class StageRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.logoImg = null;
    this.logoLoaded = false;
    this.camVideo = null;
    this.camEnabled = false;
    this.camSilhouette = false;
    this.editMode = false;
    this.selectedIdx = -1;
    this.hoverIdx = -1;
    this.showGrid = true;
    this.showSymmetry = true;
    this.setupLight = true;
    this.collisionIds = new Set();
    this.channelCounts = new Map();
    this.dropPreview = null;
    this.sparks = [];
    this.hazeSeed = Math.random() * 100;
  }

  getAimHandleNorm(f) {
    const W = this.canvas.width || 1280;
    const H = this.canvas.height || 720;
    const S = H / 1080;
    const distPx = 54 * S;
    const rad = (f.a || 0) * D2R;
    return {
      x: f.x + (Math.cos(rad) * distPx) / W,
      y: f.y + (Math.sin(rad) * distPx) / H,
    };
  }

  setLogo(url) {
    if (!url) {
      this.logoImg = null;
      this.logoLoaded = false;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.logoImg = img;
      this.logoLoaded = true;
    };
    img.onerror = () => {
      this.logoImg = null;
      this.logoLoaded = false;
    };
    img.src = url;
  }

  async toggleWebcam(enable, silhouette = false) {
    this.camSilhouette = silhouette;
    if (!enable) {
      if (this.camVideo && this.camVideo.srcObject) {
        this.camVideo.srcObject.getTracks().forEach(t => t.stop());
      }
      this.camVideo = null;
      this.camEnabled = false;
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: false });
    const v = document.createElement('video');
    v.srcObject = stream;
    v.muted = true;
    v.playsInline = true;
    await v.play();
    this.camVideo = v;
    this.camEnabled = true;
  }

  resize(width, height) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  render(frame, fixtures) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    if (!W || !H || !frame) return;

    const S = H / 1080;
    const cfg = frame.settings || {};
    const master = frame.master ?? 1;
    const cA = frame.cA || [1, 0, 0.55];
    const cB = frame.cB || [0, 0.78, 1];
    const horizonY = H * HORIZON;

    // 1. Dark stage atmosphere + subtle colored haze wash
    ctx.globalCompositeOperation = 'source-over';
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    const amb = 0.08 + 0.16 * frame.L * master;
    bgGrad.addColorStop(0, rgbStr([cA[0] * amb * 0.45, cA[1] * amb * 0.45, cA[2] * amb * 0.45], 1));
    bgGrad.addColorStop(HORIZON, rgbStr([cB[0] * amb * 0.35 + 0.02, cB[1] * amb * 0.35 + 0.02, cB[2] * amb * 0.35 + 0.03], 1));
    bgGrad.addColorStop(1, '#040508');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Atmospheric volumetric haze clouds
    const hazeAmt = (cfg.haze ?? 0.65) * master;
    if (hazeAmt > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const cx = W * (0.25 + 0.25 * i + 0.07 * Math.sin(frame.time * (0.18 + i * 0.07) + i));
        const cy = H * (0.36 + 0.09 * Math.cos(frame.time * 0.14 + i * 2));
        const r = H * (0.42 + 0.08 * frame.bass);
        const col = i % 2 === 0 ? cA : cB;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, rgbStr(col, 0.11 * hazeAmt * (0.35 + 0.65 * frame.L)));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, horizonY + H * 0.1);
      }
      ctx.restore();
    }

    // 2. Center LED Video Wall (audio-reactive generative visuals + DJ Logo)
    if (cfg.ledwall !== false) {
      this._drawLedWall(ctx, W * 0.20, H * 0.175, W * 0.60, H * 0.51, frame, cA, cB, master, false);
    }

    // 3. Stage Floor + Reflections
    this._drawFloor(ctx, W, H, horizonY, frame, cA, cB, master, cfg.reflect ?? 0.6);

    // 4. Steel Truss Structure
    if (cfg.truss !== false) {
      this._drawTruss(ctx, W, H, S, cA, frame.L * master);
    }

    // 5. Back-layer Volumetric Beams, Lasers, Washes, Pyro
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this._drawBeams(ctx, W, H, S, frame, fixtures, 1.0, hazeAmt, cfg.bloom ?? 0.9);
    ctx.restore();

    // 6. Optional DJ Webcam + DJ Booth
    if (this.camEnabled && this.camVideo && this.camVideo.readyState >= 2) {
      this._drawDjCam(ctx, W, H, frame, cA, master);
    }
    if (cfg.booth !== false) {
      this._drawBooth(ctx, W, H, S, frame, cA, cB, master);
    }

    // 7. Foreground Beams (beams over DJ)
    const beamsOver = cfg.beamsOver ?? 0.55;
    if (beamsOver > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      this._drawBeams(ctx, W, H, S, frame, fixtures, beamsOver * 0.42, hazeAmt * 0.7, (cfg.bloom ?? 0.9) * 0.7);
      ctx.restore();
    }

    // 8. Fixture Bodies, Lenses, LED Bars, Sunstrips, 5x5 Matrices, Strobes & Blinders
    this._drawFixtureBodies(ctx, W, H, S, frame, fixtures, cA, master);

    // 9. Crowd Silhouettes
    if (cfg.crowd !== false) {
      this._drawCrowd(ctx, W, H, S, frame, cA, master);
    }

    // 10. Global Strobe / Blinder Exposure Flash (suppressed in Editor Setup-Light mode)
    const flashAlpha = (this.editMode && this.setupLight)
      ? 0
      : clamp(frame.strobeVal * 0.18 + frame.blinder * 0.24 + (frame.dropT < 0.14 ? 0.22 : 0), 0, 0.42) * master;
    if (flashAlpha > 0.005) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const warmMix = frame.blinder > frame.strobeVal;
      ctx.fillStyle = warmMix
        ? `rgba(255, 200, 125, ${flashAlpha.toFixed(3)})`
        : `rgba(215, 235, 255, ${flashAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // 11. Interactive Edit Mode Markers
    if (this.editMode) {
      if (this.setupLight) {
        ctx.save();
        ctx.fillStyle = 'rgba(10, 11, 14, 0.42)';
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      this._drawEditOverlay(ctx, W, H, S, fixtures);
    }
  }

  /**
   * Renders ONLY the LED-Wall / Stage Backdrop visual in pure 100% fullscreen
   * (designed for the real Beamer / LED Wall behind the DJ booth).
   */
  renderBackdropOnly(frame) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    if (!W || !H || !frame) return;

    const master = frame.master ?? 1;
    const cA = frame.cA || [1, 0, 0.55];
    const cB = frame.cB || [0, 0.78, 1];

    this._drawLedWall(ctx, 0, 0, W, H, frame, cA, cB, master, true);

    // Subtle global strobe / blinder / drop flash on the beamer
    const flashAlpha = clamp(frame.strobeVal * 0.26 + frame.blinder * 0.28 + (frame.dropT < 0.16 ? 0.28 : 0), 0, 0.55) * master;
    if (flashAlpha > 0.005) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const warmMix = frame.blinder > frame.strobeVal;
      ctx.fillStyle = warmMix
        ? `rgba(255, 210, 140, ${flashAlpha.toFixed(3)})`
        : `rgba(220, 240, 255, ${flashAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // Respect Blackout cleanly
    if (frame.black > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = `rgba(0,0,0,${clamp(frame.black, 0, 1).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  _drawLedWall(ctx, x0, y0, ww, wh, frame, cA, cB, master, fullscreenMode = false) {
    const cx = x0 + ww * 0.5, cy = y0 + wh * 0.5;
    const scaleRef = wh / 1080;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, ww, wh);
    ctx.clip();

    // Wall dark LED base + radial bass glow
    ctx.fillStyle = '#03040a';
    ctx.fillRect(x0, y0, ww, wh);

    const cfgPat = frame.settings?.backdropPattern;
    const pat = (typeof cfgPat === 'number' && cfgPat >= 0 && cfgPat < BACKDROP_PATTERNS.length)
      ? cfgPat
      : Math.floor(ih(frame.look, 647) * BACKDROP_PATTERNS.length);
    const energy = (0.35 + 0.65 * frame.L) * master;
    const t = frame.time;
    const tb = frame.tb;

    // Subtle colored backdrop glow so dark areas still feel alive
    const bgGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(ww, wh) * 0.68);
    bgGlow.addColorStop(0, rgbStr(cA, (0.14 + 0.16 * frame.bass) * energy));
    bgGlow.addColorStop(0.55, rgbStr(cB, (0.06 + 0.08 * frame.mid) * energy));
    bgGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(x0, y0, ww, wh);

    ctx.globalCompositeOperation = 'lighter';

    if (pat === 0) {
      // 0: Tunnel concentric rings pulsing to bass
      for (let i = 0; i < 12; i++) {
        const p = frac(i / 12 - tb * 0.22);
        const r = p * ww * 0.66;
        const alpha = (1 - p) * energy * (0.42 + 0.58 * frame.beatPulse);
        ctx.strokeStyle = rgbStr(i % 2 === 0 ? cA : cB, alpha);
        ctx.lineWidth = Math.max(2, (1 - p) * 14 * scaleRef);
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * 0.64, 0, 0, PI * 2);
        ctx.stroke();
      }
    } else if (pat === 1) {
      // 1: 16-band mirror spectrum equalizer wall
      const bands = frame.bands || [];
      const bw = ww / 16;
      for (let i = 0; i < 16; i++) {
        const v = clamp((bands[i] || 0) * energy * 1.15, 0.04, 1);
        const bh = v * wh * 0.88;
        const bx = x0 + i * bw;
        const grad = ctx.createLinearGradient(0, cy - bh * 0.5, 0, cy + bh * 0.5);
        grad.addColorStop(0, rgbStr(cB, 0.9 * energy));
        grad.addColorStop(0.5, rgbStr(cA, 1.0 * energy));
        grad.addColorStop(1, rgbStr(cB, 0.9 * energy));
        ctx.fillStyle = grad;
        ctx.fillRect(bx + 3, cy - bh * 0.5, bw - 6, bh);
      }
    } else if (pat === 2) {
      // 2: Rotating geometric diamonds
      for (let i = 0; i < 9; i++) {
        const p = frac(i / 9 + tb * 0.16);
        const sz = p * Math.max(ww, wh) * 0.95;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * 0.35 + i * 0.25 * (i % 2 ? 1 : -1));
        ctx.strokeStyle = rgbStr(i % 2 ? cA : cB, (1 - p) * energy * 0.95);
        ctx.lineWidth = Math.max(2, 8 * scaleRef);
        ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz);
        ctx.restore();
      }
    } else if (pat === 3) {
      // 3: Cyber horizon perspective grid + synth sun
      const hLine = y0 + wh * 0.48;
      ctx.strokeStyle = rgbStr(cB, 0.58 * energy);
      ctx.lineWidth = Math.max(1.5, 2.5 * scaleRef);
      for (let i = -9; i <= 9; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * ww * 0.03, hLine);
        ctx.lineTo(cx + i * ww * 0.17, y0 + wh);
        ctx.stroke();
      }
      for (let j = 0; j < 9; j++) {
        const p = Math.pow(frac(j / 9 + tb * 0.25), 2);
        const yy = hLine + p * (y0 + wh - hLine);
        ctx.strokeStyle = rgbStr(cA, (0.25 + 0.75 * p) * energy);
        ctx.beginPath();
        ctx.moveTo(x0, yy);
        ctx.lineTo(x0 + ww, yy);
        ctx.stroke();
      }
      const sr = wh * (0.24 + 0.07 * frame.bass);
      const sg = ctx.createRadialGradient(cx, hLine, 0, cx, hLine, sr);
      sg.addColorStop(0, rgbStr(cA, 0.98 * energy));
      sg.addColorStop(0.6, rgbStr(cB, 0.45 * energy));
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(cx, hLine, sr, PI, 0);
      ctx.fill();
    } else if (pat === 4) {
      // 4: Starburst radial rays
      const rays = 28;
      for (let i = 0; i < rays; i++) {
        const ang = (i / rays) * PI * 2 + t * 0.4;
        const bVal = frame.bands ? frame.bands[i % 16] : frame.bass;
        const len = Math.max(ww, wh) * (0.20 + 0.45 * bVal);
        ctx.strokeStyle = rgbStr(i % 2 ? cA : cB, (0.32 + 0.68 * bVal) * energy);
        ctx.lineWidth = Math.max(2, 7 * scaleRef);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
        ctx.stroke();
      }
    } else if (pat === 5) {
      // 5: Sweeping plasma wave ribbons
      for (let w = 0; w < 6; w++) {
        ctx.beginPath();
        ctx.strokeStyle = rgbStr(w % 2 ? cA : cB, 0.78 * energy);
        ctx.lineWidth = Math.max(2, 7 * scaleRef);
        for (let sx = 0; sx <= 48; sx++) {
          const u = sx / 48;
          const x = x0 + u * ww;
          const y = cy + Math.sin(u * 8 + t * (2 + w * 0.5) + w) * wh * (0.14 + 0.28 * frame.bass) * Math.sin(u * PI);
          if (sx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (pat === 6) {
      // 6: Audio-reactive LED Matrix Tiles
      const cols = 14, rows = 8;
      const cw = ww / cols, ch = wh / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const dist = Math.hypot((c - cols / 2 + 0.5) / cols, (r - rows / 2 + 0.5) / rows);
          const pulse = Math.sin(dist * 12 - tb * PI) * 0.5 + 0.5;
          const bv = frame.bands ? frame.bands[(c + r) % 16] : 0.5;
          const v = pulse * bv * energy;
          if (v > 0.1) {
            ctx.fillStyle = rgbStr((c + r) % 2 ? cA : cB, v * 0.9);
            ctx.fillRect(x0 + c * cw + 3, y0 + r * ch + 3, cw - 6, ch - 6);
          }
        }
      }
    } else if (pat === 7) {
      // 7: Vertical laser curtains
      for (let i = 0; i < 16; i++) {
        const x = x0 + (i + 0.5) * (ww / 16);
        const bv = frame.bands ? frame.bands[i] : 0.5;
        const g = ctx.createLinearGradient(0, y0, 0, y0 + wh);
        g.addColorStop(0, rgbStr(i % 2 ? cA : cB, bv * energy));
        g.addColorStop(0.5, rgbStr(i % 2 ? cB : cA, bv * energy * 0.55));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - ww * 0.022, y0, ww * 0.044, wh);
      }
    } else if (pat === 8) {
      // 8: Vortex Spiral Galaxy
      const arms = 6;
      const steps = 26;
      for (let arm = 0; arm < arms; arm++) {
        const baseA = (arm / arms) * PI * 2 + t * 0.65;
        ctx.beginPath();
        for (let s = 1; s <= steps; s++) {
          const u = s / steps;
          const rad = u * Math.max(ww, wh) * 0.58 * (0.85 + 0.22 * frame.bass);
          const ang = baseA + u * 4.2 + Math.sin(tb * 0.5) * 0.6;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad * 0.72;
          if (s === 1) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = rgbStr(arm % 2 ? cA : cB, (0.45 + 0.55 * frame.L) * energy);
        ctx.lineWidth = Math.max(2, (5 + 6 * frame.beatPulse) * scaleRef);
        ctx.stroke();
      }
    } else if (pat === 9) {
      // 9: Kaleidoscope Polygon Tunnel (Hexagons / Octagons)
      const sides = (frame.look % 2 === 0) ? 6 : 8;
      for (let i = 0; i < 11; i++) {
        const p = frac(i / 11 + tb * 0.20);
        const r = Math.pow(p, 1.45) * Math.max(ww, wh) * 0.72;
        const rot = t * 0.3 * (i % 2 ? 1 : -1) + p * 1.1;
        ctx.beginPath();
        for (let s = 0; s <= sides; s++) {
          const a = rot + (s / sides) * PI * 2;
          const px = cx + Math.cos(a) * r;
          const py = cy + Math.sin(a) * r;
          if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = rgbStr(i % 2 ? cA : cB, (1 - p * 0.85) * energy);
        ctx.lineWidth = Math.max(2, (3 + 10 * (1 - p) * (0.5 + 0.5 * frame.beatPulse)) * scaleRef);
        ctx.stroke();
      }
    } else if (pat === 10) {
      // 10: Bass Shockwave Ripples
      for (let i = 0; i < 8; i++) {
        const p = frac(i / 8 + tb * 0.32);
        const r = p * Math.max(ww, wh) * 0.65;
        const g = ctx.createRadialGradient(cx, cy, Math.max(1, r - 35 * scaleRef), cx, cy, r + 15 * scaleRef);
        const a = (1 - p) * energy * (0.55 + 0.45 * frame.bass);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.65, rgbStr(i % 2 ? cA : cB, a));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 15 * scaleRef, 0, PI * 2);
        ctx.fill();
      }
    } else {
      // 11: Techno Geometric Strobe Bars
      const count = 12;
      const barH = wh / count;
      for (let i = 0; i < count; i++) {
        const bv = frame.bands ? frame.bands[i % 16] : 0.5;
        const active = ((Math.floor(tb * 2) + i) % 3 === 0) || bv > 0.62;
        if (!active) continue;
        const wBar = ww * clamp(0.25 + bv * 0.78, 0.2, 1.0);
        ctx.fillStyle = rgbStr(i % 2 ? cA : cB, (0.35 + 0.65 * bv) * energy);
        ctx.fillRect(cx - wBar * 0.5, y0 + i * barH + 3, wBar, barH - 6);
      }
    }

    // Subtle LED scanlines (lighter in fullscreen beamer mode)
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = fullscreenMode ? 'rgba(0,0,0,0.10)' : 'rgba(0,0,0,0.22)';
    const step = Math.max(4, Math.round(wh / 160));
    for (let y = y0; y < y0 + wh; y += step * 2) {
      ctx.fillRect(x0, y, ww, 1);
    }

    // DJ Logo overlay centered on LED wall
    if (this.logoLoaded && this.logoImg) {
      const scale = 1.0 + 0.09 * frame.beatPulse + (frame.dropT < 0.4 ? 0.14 : 0);
      const maxW = ww * 0.58 * scale;
      const maxH = wh * 0.62 * scale;
      const ar = this.logoImg.width / Math.max(1, this.logoImg.height);
      let lw = maxW, lh = lw / ar;
      if (lh > maxH) { lh = maxH; lw = lh * ar; }
      ctx.save();
      if (/\.jpe?g(\?|$)/i.test(this.logoImg.src)) {
        // Melt dark JPEG logo backgrounds cleanly into the LED wall
        ctx.globalCompositeOperation = 'screen';
      }
      ctx.globalAlpha = clamp(0.78 + 0.22 * frame.beatPulse, 0, 1) * master;
      ctx.shadowColor = rgbStr(cA, 0.95);
      ctx.shadowBlur = 28 * scaleRef;
      ctx.drawImage(this.logoImg, cx - lw * 0.5, cy - lh * 0.5, lw, lh);
      ctx.restore();
    }

    // Frame border only on the virtual stage LED wall (not on fullscreen beamer)
    if (!fullscreenMode) {
      ctx.strokeStyle = rgbStr(cA, 0.35 * master);
      ctx.lineWidth = Math.max(1.5, 2.5 * scaleRef);
      ctx.strokeRect(x0, y0, ww, wh);
    }
    ctx.restore();
  }

  _drawFloor(ctx, W, H, horizonY, frame, cA, cB, master, reflect) {
    const fg = ctx.createLinearGradient(0, horizonY, 0, H);
    fg.addColorStop(0, '#0a0c14');
    fg.addColorStop(0.25, '#07080e');
    fg.addColorStop(1, '#020205');
    ctx.fillStyle = fg;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    if (reflect > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rGrad = ctx.createRadialGradient(W * 0.5, horizonY + (H - horizonY) * 0.22, 10, W * 0.5, horizonY + (H - horizonY) * 0.28, W * 0.48);
      const refAlpha = reflect * (0.14 + 0.26 * frame.L + 0.12 * frame.beatPulse) * master;
      rGrad.addColorStop(0, rgbStr(cA, refAlpha));
      rGrad.addColorStop(0.55, rgbStr(cB, refAlpha * 0.45));
      rGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);
      ctx.restore();
    }

    // Horizon specular line
    ctx.fillStyle = rgbStr(cA, (0.22 + 0.35 * frame.L) * master);
    ctx.fillRect(0, horizonY, W, Math.max(1, H * 0.002));
  }

  _drawTruss(ctx, W, H, S, cA, spill) {
    ctx.save();
    const drawBar = (x, y, w, h, vertical) => {
      ctx.fillStyle = '#0d0f15';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = `rgba(${Math.round(55 + cA[0] * 90 * spill)},${Math.round(60 + cA[1] * 90 * spill)},${Math.round(72 + cA[2] * 90 * spill)},0.65)`;
      ctx.lineWidth = Math.max(1, 2 * S);
      ctx.strokeRect(x, y, w, h);
      ctx.beginPath();
      if (!vertical) {
        const step = h * 1.4;
        for (let px = x; px < x + w - step; px += step) {
          ctx.moveTo(px, y);
          ctx.lineTo(px + step * 0.5, y + h);
          ctx.lineTo(px + step, y);
        }
      } else {
        const step = w * 1.4;
        for (let py = y; py < y + h - step; py += step) {
          ctx.moveTo(x, py);
          ctx.lineTo(x + w, py + step * 0.5);
          ctx.lineTo(x, py + step);
        }
      }
      ctx.stroke();
    };
    drawBar(0, H * 0.042, W, H * 0.036, false);
    drawBar(0, H * 0.112, W, H * 0.036, false);
    drawBar(W * 0.044, H * 0.148, H * 0.036, H * 0.585, true);
    drawBar(W * 0.956 - H * 0.036, H * 0.148, H * 0.036, H * 0.585, true);
    ctx.restore();
  }

  _drawBeams(ctx, W, H, S, frame, fixtures, scaleAlpha, haze, bloom) {
    const states = frame.states || [];
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      const st = states[i];
      if (!st || st.inten <= 0.01) continue;

      const x = f.x * W;
      const y = f.y * H;
      const inten = st.inten * scaleAlpha;
      const col = st.col;

      if (f.t === 0 || f.t === 9) {
        // Moving Head Beam (0) or Gobo Spot (9) — 3D tilt affects perspective foreshortening,
        // vertical pitch & cone width so Circle / Figure-8 / Tilt-Wave read clearly in 2D!
        const isSpot = f.t === 9;
        const tiltNorm = clamp(st.tilt ?? 0.5, 0.05, 0.95);
        const len = H * (isSpot ? 0.52 + 0.55 * (1 - tiltNorm) : 0.45 + 0.72 * (1 - tiltNorm * 0.78));
        const spread = (isSpot ? 0.13 : 0.042) + 0.065 * tiltNorm;
        const dx = Math.cos(st.ang), dy = Math.sin(st.ang);
        const px = -dy, py = dx;
        const w0 = (isSpot ? 12 : 8) * S * (0.85 + 0.45 * tiltNorm);
        const w1 = w0 + len * spread;
        const ex = x + dx * len, ey = y + dy * len;

        const g = ctx.createLinearGradient(x, y, ex, ey);
        const baseA = clamp(inten * (0.28 + 0.42 * haze) * (isSpot ? 0.72 : 1.0), 0, 0.85);
        g.addColorStop(0, rgbStr([Math.min(1, col[0] + 0.35), Math.min(1, col[1] + 0.35), Math.min(1, col[2] + 0.35)], baseA));
        g.addColorStop(0.25, rgbStr(col, baseA * 0.75));
        g.addColorStop(1, 'rgba(0,0,0,0)');

        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x - px * w0, y - py * w0);
        ctx.lineTo(x + px * w0, y + py * w0);
        ctx.lineTo(ex + px * w1, ey + py * w1);
        ctx.lineTo(ex - px * w1, ey - py * w1);
        ctx.closePath();
        ctx.fill();

        // Projected light pool at the beam tip (shows 3D Circle / Figure-8 / Wave path clearly!)
        const poolR = w1 * (0.65 + 0.35 * tiltNorm);
        const pg = ctx.createRadialGradient(ex, ey, 0, ex, ey, poolR);
        pg.addColorStop(0, rgbStr(col, baseA * (0.35 + 0.45 * tiltNorm)));
        pg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(ex, ey, poolR, 0, PI * 2);
        ctx.fill();

        // Bright core ray
        if (!isSpot) {
          ctx.strokeStyle = rgbStr([1, 1, 1], baseA * 0.45);
          ctx.lineWidth = Math.max(1, 3.2 * S);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + dx * len * 0.65, y + dy * len * 0.65);
          ctx.stroke();
        } else {
          // Gobo multi-ray breakup
          for (let r = -2; r <= 2; r++) {
            const a2 = st.ang + r * 0.032 + Math.sin(frame.time * 1.4) * 0.01;
            ctx.strokeStyle = rgbStr(col, baseA * 0.38);
            ctx.lineWidth = Math.max(1, 4 * S);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.cos(a2) * len * 0.85, y + Math.sin(a2) * len * 0.85);
            ctx.stroke();
          }
        }
      } else if (f.t === 1) {
        // Wash / Multi-Spot Bar wide soft glow cone(s)
        if (st.segmentsVirtual && Array.isArray(st.segments) && st.segments.length > 1) {
          const segN = st.segments.length;
          const barW = 72 * S;
          const rad = H * 0.28;
          for (let s = 0; s < segN; s++) {
            const sSt = st.segments[s];
            const sInt = clamp(sSt?.inten ?? 0, 0, 1.2);
            if (sInt <= 0.02) continue;
            const sCol = sSt?.col || col;
            const ox = ((s / (segN - 1)) - 0.5) * barW;
            const cx = x + ox + Math.cos(st.ang) * H * 0.20;
            const cy = y + Math.sin(st.ang) * H * 0.20;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
            g.addColorStop(0, rgbStr(sCol, sInt * 0.26 * bloom));
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(cx, cy, rad, 0, PI * 2);
            ctx.fill();
          }
        } else {
          const rad = H * 0.42;
          const cx = x + Math.cos(st.ang) * H * 0.24;
          const cy = y + Math.sin(st.ang) * H * 0.24;
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          g.addColorStop(0, rgbStr(col, inten * 0.28 * bloom));
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, PI * 2);
          ctx.fill();
        }
      } else if (f.t === 8) {
        // LED PAR directional color wash cone
        const rad = H * 0.24;
        const cx = x + Math.cos(st.ang) * H * 0.14;
        const cy = y + Math.sin(st.ang) * H * 0.14;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, rgbStr(col, inten * 0.26 * bloom));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, PI * 2);
        ctx.fill();
      } else if (f.t === 3) {
        // Multi-ray scanning Laser fan
        const rays = 9;
        const fanAngle = 0.55 + 0.35 * Math.sin(frame.tb * 0.5 + i);
        const len = H * 1.15;
        ctx.lineWidth = Math.max(1.2, 2.2 * S);
        for (let r = 0; r < rays; r++) {
          const fracR = (r / (rays - 1)) - 0.5;
          const a2 = st.ang + fracR * fanAngle;
          const ex = x + Math.cos(a2) * len;
          const ey = y + Math.sin(a2) * len;
          const g = ctx.createLinearGradient(x, y, ex, ey);
          g.addColorStop(0, rgbStr([1, 1, 1], inten * 0.8));
          g.addColorStop(0.15, rgbStr(col, inten * 0.68));
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.strokeStyle = g;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
      } else if (f.t === 6 && inten > 0.05) {
        // CO2 Cryo Jet Plume
        const jetH = H * 0.44 * inten;
        const wTop = 85 * S * inten;
        const g = ctx.createLinearGradient(x, y, x, y - jetH);
        g.addColorStop(0, `rgba(220,242,255,${(0.75 * inten).toFixed(3)})`);
        g.addColorStop(0.5, `rgba(180,225,255,${(0.35 * inten).toFixed(3)})`);
        g.addColorStop(1, 'rgba(180,225,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x - 10 * S, y);
        ctx.lineTo(x + 10 * S, y);
        ctx.lineTo(x + wTop, y - jetH);
        ctx.lineTo(x - wTop, y - jetH);
        ctx.closePath();
        ctx.fill();
      } else if (f.t === 7 && inten > 0.05) {
        // Flame Jet
        const fH = H * 0.34 * inten * (0.85 + 0.15 * Math.sin(frame.time * 28 + i));
        const g = ctx.createRadialGradient(x, y - fH * 0.35, 6 * S, x, y - fH * 0.4, fH * 0.72);
        g.addColorStop(0, `rgba(255,245,190,${(0.95 * inten).toFixed(3)})`);
        g.addColorStop(0.35, `rgba(255,130,25,${(0.75 * inten).toFixed(3)})`);
        g.addColorStop(0.75, `rgba(220,30,5,${(0.30 * inten).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, y - fH * 0.45, 42 * S * inten, fH * 0.58, 0, 0, PI * 2);
        ctx.fill();
      } else if (f.t === 10 && inten > 0.05) {
        // Cold Spark Fountain
        for (let k = 0; k < 14; k++) {
          const p = frac(frame.time * 2.2 + k * 0.17 + i * 0.31);
          const sx = x + (ih(i * 100 + k, Math.floor(frame.time * 8)) - 0.5) * 75 * S * p;
          const sy = y - p * H * 0.32 * inten;
          ctx.fillStyle = `rgba(255,220,120,${((1 - p) * inten).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(1.5, 3.2 * S * (1 - p)), 0, PI * 2);
          ctx.fill();
        }
      } else if (f.t === 11 && inten > 0.05) {
        // Mirror Ball rotating sparkles across stage
        for (let d = 0; d < 28; d++) {
          const a = d * 2.399 + frame.time * 0.55;
          const dist = (0.12 + 0.42 * ih(d, 77)) * W;
          const sx = x + Math.cos(a) * dist;
          const sy = y + Math.sin(a) * dist * 0.52;
          const tw = 0.4 + 0.6 * Math.sin(frame.time * 5 + d * 1.7);
          ctx.fillStyle = `rgba(255,255,255,${(inten * tw * 0.75).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(1.5, 3.5 * S), 0, PI * 2);
          ctx.fill();
        }
      }
    }
  }

  _drawDjCam(ctx, W, H, frame, cA, master) {
    const camW = W * 0.24;
    const ar = this.camVideo.videoWidth / Math.max(1, this.camVideo.videoHeight);
    const camH = camW / ar;
    const x = W * 0.5 - camW * 0.5;
    const y = H * 0.78 - camH;

    ctx.save();
    // Rounded vignette mask
    ctx.beginPath();
    ctx.roundRect(x, y, camW, camH, 16);
    ctx.clip();

    if (this.camSilhouette) {
      ctx.filter = 'brightness(0.18) contrast(2.2)';
    }
    ctx.drawImage(this.camVideo, x, y, camW, camH);
    ctx.filter = 'none';

    // Stage light spill on DJ
    ctx.globalCompositeOperation = 'lighter';
    const sg = ctx.createLinearGradient(x, y, x, y + camH);
    sg.addColorStop(0, rgbStr(cA, (0.25 + 0.25 * frame.beatPulse) * master));
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(x, y, camW, camH);
    ctx.restore();
  }

  _drawBooth(ctx, W, H, S, frame, cA, cB, master) {
    const bw = W * 0.30, bh = H * 0.12;
    const bx = W * 0.5 - bw * 0.5, by = H * 0.71;

    ctx.save();
    ctx.fillStyle = '#0a0b10';
    ctx.fillRect(bx, by, bw, bh);

    // Front LED strip on DJ booth
    const stripH = Math.max(3, 6 * S);
    const g = ctx.createLinearGradient(bx, by, bx + bw, by);
    g.addColorStop(0, rgbStr(cA, (0.5 + 0.5 * frame.beatPulse) * master));
    g.addColorStop(0.5, rgbStr(cB, (0.6 + 0.4 * frame.bass) * master));
    g.addColorStop(1, rgbStr(cA, (0.5 + 0.5 * frame.beatPulse) * master));
    ctx.fillStyle = g;
    ctx.fillRect(bx + 4, by + 6 * S, bw - 8, stripH);

    // Mini DJ deck / mixer silhouette glow
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(bx + bw * 0.14, by - 10 * S, bw * 0.72, 10 * S);
    ctx.strokeStyle = rgbStr(cA, 0.35 * master);
    ctx.lineWidth = Math.max(1, 2 * S);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.restore();
  }

  _drawFixtureBodies(ctx, W, H, S, frame, fixtures, cA, master) {
    const states = frame.states || [];
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      const st = states[i] || { ang: f.a * D2R, tilt: 0.5, inten: 0, col: cA };
      const x = f.x * W, y = f.y * H;

      ctx.save();
      if (f.t === 4 || f.t === 12) {
        // 8-segment LED Bar or Sunstrip
        const isSun = f.t === 12;
        const rot = (f.a - 90) * D2R;
        const barLen = 84 * S;
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.fillStyle = '#12151e';
        ctx.fillRect(-barLen * 0.5, -6 * S, barLen, 12 * S);
        ctx.globalCompositeOperation = 'lighter';
        for (let j = 0; j < 8; j++) {
          const lx = -barLen * 0.44 + (j / 7) * barLen * 0.88;
          let ledCol = st.col;
          let v;
          if (!isSun && Array.isArray(st.segments) && st.segments.length > 0) {
            const sIdx = Math.min(st.segments.length - 1, Math.floor((j / 8) * st.segments.length));
            const sSt = st.segments[sIdx];
            ledCol = sSt?.col || st.col;
            v = sSt?.inten ?? st.inten;
          } else {
            const wave = isSun
              ? (frame.blinder > 0.25 ? 1.0 : 0.25 + 0.75 * Math.abs(Math.sin(frame.tb * 1.5 + j * 0.55)))
              : ((Math.floor(frame.tb * 4) + j) % 4 === 0 ? 1 : 0.22 + 0.5 * frame.bass);
            v = st.inten * wave;
          }
          ctx.fillStyle = rgbStr(ledCol, clamp(v, 0, 1));
          ctx.beginPath();
          ctx.arc(lx, 0, (isSun ? 5.2 : 4.0) * S, 0, PI * 2);
          ctx.fill();
        }
        // Warm blinder halo when halogen sunstrip flares on Blinder / Drop
        if (isSun && frame.blinder > 0.15) {
          const gr = 120 * S * frame.blinder;
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, gr);
          g.addColorStop(0, `rgba(255,235,180,${clamp(frame.blinder * 0.85, 0, 0.9).toFixed(3)})`);
          g.addColorStop(0.4, `rgba(255,175,75,${clamp(frame.blinder * 0.45, 0, 0.6).toFixed(3)})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, gr, 0, PI * 2);
          ctx.fill();
        }
      } else if (f.t === 13) {
        // 5x5 Pixel Matrix
        const sz = 42 * S;
        ctx.fillStyle = '#10131c';
        ctx.fillRect(x - sz * 0.5, y - sz * 0.5, sz, sz);
        ctx.globalCompositeOperation = 'lighter';
        const step = sz / 5;
        for (let r = 0; r < 5; r++) {
          for (let c = 0; c < 5; c++) {
            const on = ih(frame.look + Math.floor(frame.tb * 2), r * 5 + c + i * 31) > 0.45;
            const v = (on ? 1.0 : 0.14) * st.inten;
            ctx.fillStyle = rgbStr(st.col, clamp(v, 0, 1));
            ctx.fillRect(x - sz * 0.5 + c * step + 1.5, y - sz * 0.5 + r * step + 1.5, step - 3, step - 3);
          }
        }
      } else if (f.t === 11) {
        // Mirror ball
        const r = 18 * S;
        const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 2, x, y, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.5, rgbStr(cA, 0.7 + 0.3 * st.inten));
        g.addColorStop(1, '#252a38');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, PI * 2);
        ctx.fill();
      } else if (f.t === 1 && st.segmentsVirtual && Array.isArray(st.segments) && st.segments.length > 1) {
        // Standalone multi-segment spot bar: render bar housing + individual glowing spots
        const segN = st.segments.length;
        const barW = 72 * S;
        ctx.fillStyle = '#141824';
        ctx.fillRect(x - barW * 0.58, y - 5 * S, barW * 1.16, 10 * S);
        for (let s = 0; s < segN; s++) {
          const sx = x + ((s / (segN - 1)) - 0.5) * barW;
          const sSt = st.segments[s];
          const sInt = clamp(sSt?.inten ?? 0, 0, 1.2);
          const sCol = sSt?.col || st.col;
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = '#191e2c';
          ctx.beginPath();
          ctx.arc(sx, y, 6.2 * S, 0, PI * 2);
          ctx.fill();
          if (sInt > 0.04) {
            ctx.globalCompositeOperation = 'lighter';
            const glowR = 26 * S * (0.55 + 0.65 * sInt);
            const g = ctx.createRadialGradient(sx, y, 0, sx, y, glowR);
            g.addColorStop(0, `rgba(255,255,255,${clamp(sInt, 0, 1).toFixed(3)})`);
            g.addColorStop(0.28, rgbStr(sCol, clamp(sInt * 0.9, 0, 1)));
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(sx, y, glowR, 0, PI * 2);
            ctx.fill();
          }
        }
      } else {
        // Housing + bright glowing lens + anamorphic flare for strobes/blinders/heads
        ctx.fillStyle = '#151822';
        ctx.beginPath();
        ctx.arc(x, y, 8 * S, 0, PI * 2);
        ctx.fill();

        if (st.inten > 0.04) {
          ctx.globalCompositeOperation = 'lighter';
          const isFlash = f.t === 2 || f.t === 5;
          const glowR = (isFlash ? 95 : f.t === 8 ? 38 : 28) * S * (0.6 + 0.7 * st.inten);
          const g = ctx.createRadialGradient(x, y, 0, x, y, glowR);
          g.addColorStop(0, `rgba(255,255,255,${clamp(st.inten, 0, 1).toFixed(3)})`);
          g.addColorStop(0.25, rgbStr(st.col, clamp(st.inten * 0.85, 0, 1)));
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, glowR, 0, PI * 2);
          ctx.fill();

          // Horizontal anamorphic streak for strobes & blinders
          if (isFlash && st.inten > 0.25) {
            const sw = W * 0.22 * st.inten;
            const sg = ctx.createLinearGradient(x - sw, y, x + sw, y);
            sg.addColorStop(0, 'rgba(0,0,0,0)');
            sg.addColorStop(0.5, rgbStr(st.col, st.inten * 0.65));
            sg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = sg;
            ctx.fillRect(x - sw, y - 4 * S, sw * 2, 8 * S);
          }
        }
      }
      ctx.restore();
    }
  }

  _drawCrowd(ctx, W, H, S, frame, cA, master) {
    ctx.save();
    const bounce = frame.beatPulse * frame.L * 10 * S;
    const count = 32;
    const rim = rgbStr(cA, (0.35 + 0.55 * frame.L) * master);

    for (let layer = 0; layer < 2; layer++) {
      const baseY = layer === 0 ? H * 0.91 : H * 0.965;
      const rBase = (layer === 0 ? 18 : 26) * S;
      ctx.fillStyle = layer === 0 ? '#06070b' : '#030407';
      ctx.strokeStyle = rim;
      ctx.lineWidth = Math.max(1, (layer === 0 ? 1.5 : 2.2) * S);

      for (let i = 0; i < count; i++) {
        const px = (i + (layer * 0.5)) * (W / (count - 1));
        const rnd = ih(i + layer * 100, 42);
        const by = baseY - bounce * (0.4 + 0.8 * rnd) - Math.sin(frame.tb * PI + i) * 3 * S * frame.L;
        ctx.beginPath();
        ctx.arc(px, by - rBase * 1.15, rBase * 0.56, 0, PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(px, by + rBase * 0.35, rBase * 1.15, rBase * 1.05, 0, PI, 0);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawEditOverlay(ctx, W, H, S, fixtures) {
    ctx.save();

    // 1. Optional Grid & Truss/Floor Snap Guides
    if (this.showGrid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      for (let gx = 0.1; gx < 0.99; gx += 0.1) {
        ctx.beginPath();
        ctx.moveTo(gx * W, 0);
        ctx.lineTo(gx * W, H);
        ctx.stroke();
      }
      for (let gy = 0.1; gy < 0.99; gy += 0.1) {
        ctx.beginPath();
        ctx.moveTo(0, gy * H);
        ctx.lineTo(W, gy * H);
        ctx.stroke();
      }
      // Subtle amber dashed snap guides for common truss & floor heights
      ctx.save();
      ctx.setLineDash([6 * S, 6 * S]);
      ctx.strokeStyle = 'rgba(229, 160, 13, 0.22)';
      for (const gy of [0.07, 0.14, 0.66, 0.745]) {
        ctx.beginPath();
        ctx.moveTo(0, gy * H);
        ctx.lineTo(W, gy * H);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Optional Center Symmetry Axis (50%)
    if (this.showSymmetry) {
      ctx.save();
      ctx.setLineDash([8 * S, 6 * S]);
      ctx.strokeStyle = 'rgba(229, 160, 13, 0.48)';
      ctx.lineWidth = Math.max(1.2, 1.5 * S);
      ctx.beginPath();
      ctx.moveTo(W * 0.5, 0);
      ctx.lineTo(W * 0.5, H);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Drag-from-Explorer Drop Preview Reticle
    if (this.dropPreview) {
      const dx = this.dropPreview.x * W;
      const dy = this.dropPreview.y * H;
      ctx.save();
      ctx.strokeStyle = '#e5a00d';
      ctx.fillStyle = 'rgba(229, 160, 13, 0.18)';
      ctx.lineWidth = 2 * S;
      ctx.beginPath();
      ctx.arc(dx, dy, 20 * S, 0, PI * 2);
      ctx.fill();
      ctx.stroke();
      if (this.dropPreview.label) {
        this._drawEditBadge(ctx, dx, dy - 30 * S, `+ ${this.dropPreview.label}`, '#e5a00d', W, H, S);
      }
      ctx.restore();
    }

    // 4. Fixtures: clean rings, centered DMX number, aim handle + label ONLY on selected/hovered
    const numFont = Math.max(11, Math.round(13 * S));
    const badgeFont = Math.max(13, Math.round(16 * S));

    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      const x = f.x * W, y = f.y * H;
      const sel = i === this.selectedIdx;
      const hov = i === this.hoverIdx && !sel;
      const col = this.collisionIds.has(f.id);
      const dmxOn = f.dmxEnabled !== false;

      const strokeCol = sel
        ? '#e5a00d'
        : col
          ? '#e5484d'
          : hov
            ? '#f1f2f5'
            : dmxOn
              ? 'rgba(241, 242, 245, 0.72)'
              : 'rgba(160, 166, 180, 0.42)';

      // Aim vector line (subtle for unselected, prominent for selected)
      const a = (f.a || 0) * D2R;
      const aimLen = (sel ? 54 : 26) * S;
      const hx = x + Math.cos(a) * aimLen;
      const hy = y + Math.sin(a) * aimLen;

      ctx.save();
      ctx.strokeStyle = sel ? '#e5a00d' : 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = (sel ? 2.8 : 1.4) * S;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(hx, hy);
      ctx.stroke();

      // Fixture ring
      if (!dmxOn && !sel) ctx.setLineDash([4 * S, 3 * S]);
      ctx.strokeStyle = strokeCol;
      ctx.fillStyle = sel
        ? 'rgba(229, 160, 13, 0.28)'
        : col
          ? 'rgba(229, 72, 77, 0.28)'
          : 'rgba(14, 15, 20, 0.82)';
      ctx.lineWidth = (sel ? 3 : hov || col ? 2.2 : 1.6) * S;
      ctx.beginPath();
      ctx.arc(x, y, (sel ? 19 : 14) * S, 0, PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      // Clean centered DMX start number inside circle (never overlaps!)
      ctx.font = `700 ${numFont}px ui-monospace, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = sel ? '#fde68a' : col ? '#fecaca' : dmxOn ? '#f1f2f5' : '#9ca3af';
      ctx.fillText(dmxOn ? String(f.addr || 1) : '·', x, y + 0.5);

      // Draggable Aim-Handle Knob on selected fixture
      if (sel) {
        ctx.fillStyle = '#e5a00d';
        ctx.strokeStyle = '#0a0b0d';
        ctx.lineWidth = 2.2 * S;
        ctx.beginPath();
        ctx.arc(hx, hy, 9 * S, 0, PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw high-contrast label pill ONLY for hovered or selected fixture (zero overlap!)
    ctx.font = `600 ${badgeFont}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'left';
    for (const idx of [this.hoverIdx, this.selectedIdx]) {
      if (idx < 0 || idx >= fixtures.length) continue;
      if (idx === this.hoverIdx && idx === this.selectedIdx) continue;
      const f = fixtures[idx];
      const sel = idx === this.selectedIdx;
      const col = this.collisionIds.has(f.id);
      const x = f.x * W, y = f.y * H;
      const chLen = this.channelCounts.get(f.id) || 1;
      const endAddr = Math.min(512, (Number(f.addr) || 1) + chLen - 1);
      const addrTag = f.dmxEnabled !== false
        ? (chLen > 1 ? `DMX ${f.addr}–${endAddr}` : `DMX ${f.addr}`)
        : 'Visual';
      const label = `${f.name || `Fixture ${idx + 1}`}  •  ${addrTag}`;
      const badgeY = y < H * 0.16 ? y + 36 * S : y - 34 * S;
      this._drawEditBadge(ctx, x, badgeY, label, sel ? '#e5a00d' : col ? '#e5484d' : null, W, H, S);
    }

    ctx.restore();
  }

  _drawEditBadge(ctx, cx, cy, text, accentBorder, W, H, S) {
    const padX = 11 * S;
    const h = 28 * S;
    const tw = ctx.measureText(text).width;
    const bw = tw + padX * 2;
    const bx = clamp(cx - bw * 0.5, 8 * S, W - bw - 8 * S);
    const by = clamp(cy - h * 0.5, 8 * S, H - h - 8 * S);

    ctx.save();
    ctx.fillStyle = 'rgba(12, 13, 17, 0.94)';
    ctx.strokeStyle = accentBorder || 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = (accentBorder ? 2 : 1.2) * S;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, bw, h, 7 * S);
    else ctx.rect(bx, by, bw, h);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accentBorder === '#e5484d' ? '#fecaca' : accentBorder ? '#fde68a' : '#f1f2f5';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + padX, by + h * 0.5 + 0.5);
    ctx.restore();
  }
}
