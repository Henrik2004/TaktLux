// @ts-check
/**
 * TAKTLUX — Browser Audio Capture & Real-Time 16-Band FFT Analyzer
 * Isolated from ShowEngine so ShowEngine runs 100% DOM-free in Node.js and Web Workers.
 */

const NB = 16;

function clamp(v, a, b) {
  return v < a ? a : (v > b ? b : v);
}

export class BrowserAudioCapture {
  constructor() {
    /** @type {MediaStream | null} */
    this.mediaStream = null;
    /** @type {MediaStream | null} */
    this._rawDisplayStream = null;
    /** @type {AudioContext | null} */
    this.audioCtx = null;
    /** @type {AnalyserNode | null} */
    this.analyser = null;
    /** @type {MediaStreamAudioSourceNode | null} */
    this.sourceNode = null;
    /** @type {Float32Array | null} */
    this.freqData = null;
    /** @type {Float32Array | null} */
    this.timeData = null;
    /** @type {'demo' | 'mic' | 'system'} */
    this.mode = 'demo';
    /** @type {((mode: 'demo' | 'mic' | 'system') => void) | null} */
    this.onModeChanged = null;
  }

  /** @param {string} [deviceId] */
  async startMicAudio(deviceId = '') {
    this.stop();
    const AudioCtx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    const preCtx = AudioCtx ? new AudioCtx({ latencyHint: 'interactive' }) : null;
    try {
      const constraints = {
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      await this._attachStream(stream, 'mic', preCtx);
    } catch (err) {
      if (preCtx) {
        try { preCtx.close(); } catch (_) {}
      }
      throw err;
    }
  }

  async startSystemAudio() {
    this.stop();
    const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
    const isFirefox = /firefox/i.test(ua);
    const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
    const AudioCtx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    const preCtx = AudioCtx ? new AudioCtx({ latencyHint: 'interactive' }) : null;

    /** @type {any} */
    const primaryOpts = isFirefox
      ? { video: true, audio: true }
      : {
          video: { width: 160, height: 90, frameRate: 5 },
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          systemAudio: 'include',
          windowAudio: 'window',
          selfBrowserSurface: 'exclude',
          surfaceSwitching: 'include',
        };

    /** @type {MediaStream} */
    let stream;
    try {
      try {
        stream = await navigator.mediaDevices.getDisplayMedia(primaryOpts);
      } catch (/** @type {any} */ err) {
        if (err && (err.name === 'OverconstrainedError' || err.name === 'TypeError')) {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        } else {
          throw err;
        }
      }

      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) {
        stream.getTracks().forEach(t => t.stop());
        if (isFirefox) {
          throw new Error('Firefox unterstützt aktuell kein System-/App-Audio über Bildschirmfreigabe. Nutze Chrome/Edge oder wähle „Audio-Eingang / Line-In“ (z. B. Stereo Mix / VB-Cable).');
        }
        if (isSafari) {
          throw new Error('Safari unterstützt kein System-Audio über Bildschirmfreigabe. Nutze Chrome/Edge oder wähle „Audio-Eingang / Line-In“ (z. B. BlackHole).');
        }
        throw new Error('Kein System-Audio freigegeben! Bitte im Teilen-Dialog „Systemaudio teilen“ oder „Tab-/App-Audio teilen“ anhaken.');
      }

      if (isFirefox) {
        stream.getVideoTracks().forEach(t => { t.enabled = false; });
        this._rawDisplayStream = stream;
      } else {
        stream.getVideoTracks().forEach(t => t.stop());
      }

      const audioOnly = new MediaStream(audioTracks);
      await this._attachStream(audioOnly, 'system', preCtx);
    } catch (err) {
      if (preCtx && this.audioCtx !== preCtx) {
        try { preCtx.close(); } catch (_) {}
      }
      throw err;
    }
  }

  /**
   * @param {MediaStream} stream
   * @param {'mic' | 'system'} mode
   * @param {AudioContext | null} existingCtx
   */
  async _attachStream(stream, mode, existingCtx = null) {
    this.mediaStream = stream;
    const AudioCtx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    this.audioCtx = existingCtx || new AudioCtx({ latencyHint: 'interactive' });
    if (this.audioCtx.state === 'suspended') {
      try { await this.audioCtx.resume(); } catch (_) {}
    }
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.15;
    this.sourceNode = this.audioCtx.createMediaStreamSource(stream);
    this.sourceNode.connect(this.analyser);
    this.freqData = new Float32Array(this.analyser.frequencyBinCount);
    this.timeData = new Float32Array(this.analyser.fftSize);
    this.mode = mode;
    if (typeof this.onModeChanged === 'function') this.onModeChanged(mode);
    stream.getAudioTracks()[0]?.addEventListener('ended', () => {
      if (this.mode === mode) {
        this.stop();
        if (typeof this.onModeChanged === 'function') this.onModeChanged('demo');
      }
    });
  }

  stop() {
    if (this._rawDisplayStream) {
      this._rawDisplayStream.getTracks().forEach(t => t.stop());
      this._rawDisplayStream = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
    if (this.sourceNode) {
      try { this.sourceNode.disconnect(); } catch (_) {}
      this.sourceNode = null;
    }
    if (this.audioCtx) {
      try { this.audioCtx.close(); } catch (_) {}
      this.audioCtx = null;
    }
    this.analyser = null;
    this.mode = 'demo';
  }

  /**
   * Samples current WebAudio FFT + RMS into a plain JSON-serializable object
   * that can feed either a local ShowEngine or the Node.js ServerEngineHost.
   */
  sampleRawFft() {
    if (!this.analyser || !this.freqData || !this.timeData || !this.audioCtx) return null;
    this.analyser.getFloatFrequencyData(/** @type {any} */ (this.freqData));
    this.analyser.getFloatTimeDomainData(/** @type {any} */ (this.timeData));

    const sr = this.audioCtx.sampleRate || 48000;
    const binHz = sr / this.analyser.fftSize;
    const maxBin = this.freqData.length - 1;

    let sumSq = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const s = this.timeData[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / this.timeData.length);

    const bands = new Array(NB).fill(0);
    const fLo = 30;
    const fHi = 14000;
    const ratio = Math.pow(fHi / fLo, 1 / NB);
    let weightedSum = 0;
    let totalW = 0;

    for (let b = 0; b < NB; b++) {
      const lo = Math.max(1, Math.floor((fLo * Math.pow(ratio, b)) / binHz));
      const hi = Math.min(maxBin, Math.max(lo, Math.ceil((fLo * Math.pow(ratio, b + 1)) / binHz)));
      let peakDb = -100;
      for (let k = lo; k <= hi; k++) {
        if (this.freqData[k] > peakDb) peakDb = this.freqData[k];
      }
      const norm = clamp((peakDb + 72) / 56, 0, 1);
      bands[b] = norm;
      weightedSum += norm * b;
      totalW += norm;
    }

    const bassLin = (bands[0] + bands[1] + bands[2]) / 3;
    const centroid = totalW > 0.001 ? weightedSum / totalW : 0;

    return { bands, rms, bassLin, centroid };
  }
}
