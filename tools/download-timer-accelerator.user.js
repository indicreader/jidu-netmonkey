// ==UserScript==
// @name         Download Countdown Timer Accelerator (Opt-In Per Site)
// @namespace    https://local.netmonkey/userscripts
// @version      1.0.0
// @description  Off by default. When enabled per site via the Tampermonkey menu, speeds up client-side download countdown timers while leaving CAPTCHAs, logins, paywalls, and server-enforced waits untouched.
// @match        *://*/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self) return;

  const host = (location.hostname || '').toLowerCase().replace(/^www\./, '');
  if (!host || /^(localhost|127\.0\.0\.1|192\.168\.|10\.)/.test(host)) return;

  const STORE_KEY = 'dt_enabled_hosts_v1';

  function getEnabledMap() {
    try {
      const v = (typeof GM_getValue === 'function') ? GM_getValue(STORE_KEY, {}) : {};
      return (v && typeof v === 'object') ? v : {};
    } catch (e) {
      return {};
    }
  }

  function isHostEnabled() {
    return !!getEnabledMap()[host];
  }

  function toggleHostEnabled() {
    const map = getEnabledMap();
    const next = !map[host];
    if (next) map[host] = true;
    else delete map[host];
    if (typeof GM_setValue === 'function') GM_setValue(STORE_KEY, map);
    location.reload();
  }

  if (typeof GM_registerMenuCommand === 'function') {
    const enabledNow = isHostEnabled();
    GM_registerMenuCommand(
      enabledNow ? `Disable Timer Skip on ${host}` : `Enable Timer Skip on ${host}`,
      toggleHostEnabled
    );
  }

  // Strictly off by default unless explicitly enabled for this hostname
  if (!isHostEnabled()) return;

  const origSetTimeout = window.setTimeout.bind(window);
  const origSetInterval = window.setInterval.bind(window);
  let active = true;
  let skippedCount = 0;
  let noticeShown = false;

  const DOWNLOAD_HINT_RX = /(download|get\s*link|continue|proceed|generate|ready|countdown|timer|seconds?|wait)/i;
  const SERVER_WAIT_RX = /(too\s*fast|cooldown|please\s*wait\s*\d+|seconds?\s*remaining|try\s*again\s*in|rate\s*limit|invalid\s*token)/i;
  const AUTH_PATH_RX = /\/(login|signin|sign-in|signup|register|auth|oauth|sso|checkout|subscribe)\b/i;

  if (AUTH_PATH_RX.test(location.pathname || '')) {
    console.info('[TimerSkip] Auth/checkout path detected; leaving page untouched.');
    return;
  }

  function hasBlockedGate() {
    if (!document.documentElement) return false;
    if (document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]')) {
      return 'CAPTCHA detected';
    }
    if (document.querySelector('input[type="password"]')) {
      return 'Login form detected';
    }
    if (document.querySelector('[class*="paywall" i], [id*="paywall" i]')) {
      return 'Paywall detected';
    }
    return false;
  }

  function showNotice(text, isServerWait) {
    if (noticeShown && !isServerWait) return;
    const mount = () => {
      if (!document.body) return;
      let pill = document.getElementById('nm-timer-skip-notice');
      if (!pill) {
        pill = document.createElement('div');
        pill.id = 'nm-timer-skip-notice';
        pill.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483647;padding:7px 12px;border-radius:999px;font-family:system-ui,sans-serif;font-size:12px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,0.22);cursor:pointer;';
        pill.onclick = () => pill.remove();
        document.body.appendChild(pill);
      }
      pill.style.background = isServerWait ? '#fef3c7' : '#065f46';
      pill.style.color = isServerWait ? '#92400e' : '#ffffff';
      pill.style.border = isServerWait ? '1px solid #f59e0b' : '1px solid #34d399';
      pill.textContent = text;
      noticeShown = true;
      if (!isServerWait) {
        origSetTimeout(() => { if (pill && pill.parentNode) pill.remove(); }, 5000);
      }
    };
    if (document.body) mount();
    else document.addEventListener('DOMContentLoaded', mount, { once: true });
  }

  function abortForServerWait(reason) {
    if (!active) return;
    active = false;
    window.setTimeout = origSetTimeout;
    window.setInterval = origSetInterval;
    console.warn('[TimerSkip] Server-enforced wait detected (' + reason + ') — leaving timer intact.');
    showNotice('Server wait enforced — left intact', true);
  }

  function shouldAccelerate(fn, delay) {
    if (!active) return false;
    const ms = Number(delay) || 0;
    if (ms < 500 || ms > 120000) return false;
    const gate = hasBlockedGate();
    if (gate) {
      active = false;
      console.info('[TimerSkip] Aborted (' + gate + ').');
      return false;
    }
    const fnStr = (typeof fn === 'function') ? fn.toString() : String(fn || '');
    const pageHasDownloadContext = !!document.querySelector(
      'a[download], [id*="download" i], [class*="download" i], [id*="countdown" i], [class*="countdown" i], [id*="timer" i], [class*="timer" i], [data-countdown]'
    );
    return DOWNLOAD_HINT_RX.test(fnStr) || pageHasDownloadContext;
  }

  window.setTimeout = function (fn, delay, ...args) {
    if (shouldAccelerate(fn, delay)) {
      skippedCount++;
      showNotice('Timer skipped', false);
      return origSetTimeout(fn, 20, ...args);
    }
    return origSetTimeout(fn, delay, ...args);
  };

  window.setInterval = function (fn, delay, ...args) {
    if (shouldAccelerate(fn, delay)) {
      let ticks = 0;
      const wrapped = function (...cbArgs) {
        ticks++;
        if (!active || ticks > 90) {
          clearInterval(id);
          return;
        }
        if (typeof fn === 'function') fn.apply(this, cbArgs);
      };
      skippedCount++;
      showNotice('Timer skipped', false);
      const id = origSetInterval(wrapped, 25, ...args);
      return id;
    }
    return origSetInterval(fn, delay, ...args);
  };

  // Monitor fetch & XHR responses to detect server-enforced cooldowns
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (...fArgs) {
      return origFetch(...fArgs).then(res => {
        if (active && (res.status === 429 || res.status === 403)) {
          abortForServerWait('HTTP ' + res.status);
          return res;
        }
        try {
          res.clone().text().then(txt => {
            if (active && txt && txt.length < 4000 && SERVER_WAIT_RX.test(txt)) {
              abortForServerWait('response cooldown message');
            }
          }).catch(() => {});
        } catch (e) {}
        return res;
      });
    };
  }

  const origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (...xArgs) {
    this.addEventListener('load', () => {
      if (!active) return;
      if (this.status === 429 || this.status === 403) {
        abortForServerWait('XHR HTTP ' + this.status);
      } else if (typeof this.responseText === 'string' && this.responseText.length < 4000 && SERVER_WAIT_RX.test(this.responseText)) {
        abortForServerWait('XHR cooldown message');
      }
    });
    return origXhrOpen.apply(this, xArgs);
  };
})();
