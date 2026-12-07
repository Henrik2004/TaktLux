// @ts-check
/**
 * TAKTLUX — Shared UI Helpers (HTML Escaping, Dynamic Toast, Clipboard, Dialog Light-Dismiss, Wake Lock, Auth PIN Modal)
 */

/** @param {unknown} s */
export function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** @param {number[]} c */
export function rgb01ToHex(c) {
  const h = (/** @type {number} */ v) =>
    Math.max(0, Math.min(255, Math.round((v || 0) * 255))).toString(16).padStart(2, '0');
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

/** @param {HTMLElement | null} toastEl */
export function createToastController(toastEl) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let toastTimer;
  let toastRemainingMs = 2800;

  /**
   * @param {string} msg
   * @param {number | null} [durationMs]
   */
  function showToast(msg, durationMs = null) {
    if (!toastEl) return;
    const text = String(msg ?? '');
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    const autoMs = Math.max(2800, Math.min(9000, 1600 + text.length * 48));
    toastRemainingMs = Number.isFinite(durationMs) && durationMs !== null ? durationMs : autoMs;
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), toastRemainingMs);
  }

  if (toastEl) {
    toastEl.addEventListener('pointerenter', () => clearTimeout(toastTimer));
    toastEl.addEventListener('pointerleave', () => {
      if (toastEl.classList.contains('show')) {
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), Math.min(toastRemainingMs, 2500));
      }
    });
    toastEl.addEventListener('click', () => {
      clearTimeout(toastTimer);
      toastEl.classList.remove('show');
    });
  }

  return showToast;
}

/** @param {string} text */
export async function copyTextReliable(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

/** @param {HTMLDialogElement[]} dialogs */
export function initDialogLightDismiss(dialogs) {
  for (const dlg of dialogs) {
    if (dlg) dlg.addEventListener('close', () => { dlg.returnValue = ''; });
  }
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (/** @type {PointerEvent} */ e, /** @type {HTMLDialogElement} */ d) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((node) => {
      const dlg = /** @type {HTMLDialogElement} */ (node);
      let pressedOutside = false;
      dlg.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dlg); });
      dlg.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e, dlg)) dlg.close(); });
    });
  }
}

/**
 * @param {HTMLElement | null} wakeLockBtn
 * @param {(key: string, vars?: Record<string, unknown> | null) => string} t
 * @param {(msg: string, ms?: number | null) => void} showToast
 */
export function initWakeLock(wakeLockBtn, t, showToast) {
  /** @type {any} */
  let wakeLockSentinel = null;
  let wakeLockWanted = false;

  function updateWakeLockUI() {
    if (!wakeLockBtn) return;
    const active = Boolean(wakeLockSentinel && !wakeLockSentinel.released);
    wakeLockBtn.setAttribute('aria-pressed', String(active));
    wakeLockBtn.classList.toggle('btn-active', active);
  }

  async function acquireWakeLock(silent = false) {
    const nav = /** @type {any} */ (navigator);
    if (!('wakeLock' in nav) || !nav.wakeLock?.request) {
      wakeLockWanted = false;
      updateWakeLockUI();
      if (!silent) showToast(t('wake.unsupported'));
      return false;
    }
    try {
      wakeLockSentinel = await nav.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
        updateWakeLockUI();
      });
      updateWakeLockUI();
      if (!silent) showToast(t('wake.on'));
      return true;
    } catch (_) {
      wakeLockSentinel = null;
      wakeLockWanted = false;
      updateWakeLockUI();
      if (!silent) showToast(t('wake.unsupported'));
      return false;
    }
  }

  wakeLockBtn?.addEventListener('click', async () => {
    if (wakeLockWanted || (wakeLockSentinel && !wakeLockSentinel.released)) {
      wakeLockWanted = false;
      try { await wakeLockSentinel?.release(); } catch (_) {}
      wakeLockSentinel = null;
      updateWakeLockUI();
      showToast(t('wake.off'));
    } else {
      wakeLockWanted = true;
      await acquireWakeLock(false);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (wakeLockWanted && document.visibilityState === 'visible' && (!wakeLockSentinel || wakeLockSentinel.released)) {
      void acquireWakeLock(true);
    }
  });
}

/**
 * @param {{
 *   dialog: HTMLDialogElement;
 *   form: HTMLFormElement;
 *   input: HTMLInputElement;
 *   errorEl: HTMLElement;
 *   t: (key: string, vars?: Record<string, unknown> | null) => string;
 * }} opts
 */
export function createAuthController({ dialog, form, input, errorEl, t }) {
  let authUnlocked = true;
  /** @type {Promise<boolean> | null} */
  let authWaitPromise = null;

  dialog.addEventListener('cancel', (e) => {
    if (!authUnlocked) e.preventDefault();
  });

  async function fetchAuthStatus() {
    const res = await fetch('/api/auth/status', { cache: 'no-store' });
    if (!res.ok) return { authenticated: true, authRequired: false };
    return res.json();
  }

  function promptForAuthPin() {
    if (authWaitPromise) return authWaitPromise;
    authUnlocked = false;
    errorEl.textContent = '';
    input.value = '';
    if (!dialog.open) dialog.showModal();
    requestAnimationFrame(() => input.focus());

    authWaitPromise = new Promise((resolve) => {
      const onSubmit = async (/** @type {SubmitEvent} */ e) => {
        e.preventDefault();
        const raw = String(input.value || '').trim();
        if (!raw) return;
        const digitsOnly = raw.replace(/\s+/g, '');
        const body = /^\d{6}$/.test(digitsOnly) ? { pin: digitsOnly } : { token: raw };
        errorEl.textContent = '';
        try {
          const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (res.ok) {
            authUnlocked = true;
            form.removeEventListener('submit', onSubmit);
            authWaitPromise = null;
            input.value = '';
            if (dialog.open) dialog.close();
            resolve(true);
            return;
          }
          errorEl.textContent = res.status === 429 ? t('auth.rate_limited') : t('auth.invalid');
          input.select();
        } catch (_) {
          errorEl.textContent = t('auth.invalid');
        }
      };
      form.addEventListener('submit', onSubmit);
    });
    return authWaitPromise;
  }

  async function ensureAuthenticated() {
    try {
      const st = await fetchAuthStatus();
      if (st.authRequired && !st.authenticated) {
        await promptForAuthPin();
      } else {
        authUnlocked = true;
      }
    } catch (_) {}
  }

  return { fetchAuthStatus, promptForAuthPin, ensureAuthenticated };
}
