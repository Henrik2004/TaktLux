/**
 * TAKTLUX — Background-Safe 40 Hz Engine Ticker Worker
 * Web Workers are NOT throttled by Chromium when the Dashboard tab is occluded
 * behind DJ software (Rekordbox, Serato, VirtualDJ, Traktor), keeping DMX, MIDI,
 * OS2L, and /backdrop visuals rock-solid on single-laptop setups.
 */

'use strict';

let timer = null;
let intervalMs = 25; // 40 Hz

self.onmessage = (e) => {
  const msg = e.data || {};
  if (msg.cmd === 'start') {
    intervalMs = Math.max(16, Math.min(50, Number(msg.intervalMs) || 25));
    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      self.postMessage({ type: 'tick', now: Date.now() });
    }, intervalMs);
  } else if (msg.cmd === 'stop') {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }
};
