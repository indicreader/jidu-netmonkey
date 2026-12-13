// ==UserScript==
// @name         Turbo Speed + Login Nag Shield
// @namespace    https://local.netmonkey/userscripts
// @version      1.2.0
// @description  Combines zero-visual-impact page speed (hover preconnect/prefetch + lazy media) with login/signup nag & scroll-lock removal (ES5, NetMonkey + Violentmonkey compliant).
// @match        *://*/*
// @exclude      *://192.168.1.1/*
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// ==/UserScript==
(function () {
  'use strict';
  if (window.top !== window.self) return;
  if (location.hostname === '192.168.1.1' && location.pathname !== '/test.html') return;

  // =========================================================================
  // PART 1: Turbo Page Speed (Preconnect / Hover Prefetch / Below-Fold Lazy)
  // =========================================================================
  var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  var saveData = conn && (conn.saveData || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g');
  var preconnected = {};
  var prefetched = {};
  var hostCount = 0;
  var hoverTimer = null;

  function addHint(rel, href, cross) {
    var head = document.head || document.documentElement;
    if (!head) return;
    var link = document.createElement('link');
    link.rel = rel;
    link.href = href;
    if (cross) link.crossOrigin = 'anonymous';
    head.appendChild(link);
  }

  function preconnectOrigin(origin) {
    if (!origin || preconnected[origin] || hostCount >= 24) return;
    preconnected[origin] = true;
    hostCount++;
    addHint('dns-prefetch', origin, false);
    addHint('preconnect', origin, true);
  }

  function isSafePrefetch(a) {
    if (saveData || !a || !a.href) return false;
    var u = a.href;
    if (u.indexOf('http') !== 0 || u === location.href || prefetched[u]) return false;
    if (a.origin !== location.origin) return false;
    if (/[#?]/.test(u) && u.split('#')[0] === location.href.split('#')[0]) return false;
    if (/logout|signout|sign-out|delete|remove|checkout|cart|download|\.(pdf|zip|rar|7z|exe|apk|mp4|mkv)(\?|$)/i.test(u)) return false;
    return true;
  }

  function findAnchor(el) {
    while (el && el.nodeType === 1) {
      if (el.tagName === 'A' && el.href) return el;
      el = el.parentElement;
    }
    return null;
  }

  function onPointerHint(e) {
    var a = findAnchor(e.target);
    if (!a) return;
    if (a.origin && a.origin !== location.origin) {
      preconnectOrigin(a.origin);
      return;
    }
    if (!isSafePrefetch(a)) return;
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = setTimeout(function () {
      if (!prefetched[a.href]) {
        prefetched[a.href] = true;
        addHint('prefetch', a.href, false);
      }
    }, 65);
  }

  function optimizeMedia() {
    var vh = window.innerHeight || 800;
    var imgs = document.querySelectorAll('img');
    var imgLimit = Math.min(imgs.length, 150);
    for (var i = 0; i < imgLimit; i++) {
      var img = imgs[i];
      if (!img.getAttribute('decoding')) img.setAttribute('decoding', 'async');
      if (!img.getAttribute('loading')) {
        try {
          if (img.getBoundingClientRect().top > vh * 1.5) img.setAttribute('loading', 'lazy');
        } catch (e) {}
      }
    }
    var frames = document.querySelectorAll('iframe');
    var frameLimit = Math.min(frames.length, 30);
    for (var j = 0; j < frameLimit; j++) {
      var fr = frames[j];
      if (!fr.getAttribute('loading')) {
        try {
          if (fr.getBoundingClientRect().top > vh * 1.5) fr.setAttribute('loading', 'lazy');
        } catch (e) {}
      }
    }
  }

  document.addEventListener('mouseover', onPointerHint, { passive: true });
  document.addEventListener('touchstart', onPointerHint, { passive: true });
  document.addEventListener('mouseout', function () {
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
  }, { passive: true });

  // =========================================================================
  // PART 2: Universal Login Nag & Scroll-Lock Remover
  // =========================================================================
  var LOGIN_PATH_RE = /\/(login|signin|sign-in|signup|register|auth|oauth|sso)\b/i;
  var skipNag = LOGIN_PATH_RE.test(location.pathname || '');
  var enabled = true;
  var hiddenCount = 0;
  var NAG_PATTERNS = [
    /\bsign\s*in\b/i,
    /\blog\s*in\b/i,
    /\bsign\s*up\b/i,
    /\bcreate\s+(an?\s+)?account\b/i,
    /\bcontinue\s+with\s+(google|apple|facebook|email)\b/i,
    /\bjoin\s+now\b/i,
    /\bregister\s+to\s+continue\b/i
  ];

  function hasAuthInput(el) {
    var inputs = el.querySelectorAll('input');
    var lim = Math.min(inputs.length, 20);
    for (var i = 0; i < lim; i++) {
      var t = (inputs[i].getAttribute('type') || '').toLowerCase();
      var n = (inputs[i].getAttribute('name') || '').toLowerCase();
      if (t === 'password' || t === 'email' || n.indexOf('email') !== -1 || n.indexOf('user') !== -1) {
        return true;
      }
    }
    return false;
  }

  var STICKY_NAG_RE = /qr[-_]?code|scan\s*(to|the)?\s*qr|download\s*(the\s*)?app|get\s*(the\s*)?app|open\s*in\s*app|whatsapp\s*channel|join\s*telegram|izooto|onesignal|app[-_]?nudge|smartbanner/i;

  function isStickyWidgetNag(el, style, rect) {
    var pos = style.position;
    if (pos !== 'fixed' && pos !== 'sticky') return false;
    if (rect.width < 80 || rect.height < 80 || rect.width > 560 || rect.height > 560) return false;
    var sig = (el.id || '') + ' ' + (el.className || '');
    var imgs = el.querySelectorAll ? el.querySelectorAll('img, svg') : [];
    for (var k = 0; k < imgs.length && k < 4; k++) {
      sig += ' ' + (imgs[k].getAttribute('src') || '') + ' ' + (imgs[k].getAttribute('alt') || '') + ' ' + (imgs[k].className || '');
    }
    var txt = (el.innerText || '').slice(0, 240);
    return STICKY_NAG_RE.test(sig + ' ' + txt);
  }

  function isOverlayCandidate(el) {
    if (!el || el.nodeType !== 1 || el.getAttribute('data-nag-bypassed') === '1') return false;
    if (el.id === 'nm-nag-pill' || el.id === 'jm-host') return false;

    if (el.id === 'credential_picker_container' ||
        (el.tagName === 'IFRAME' && /accounts\.google\.com\/gsi/i.test(el.src || ''))) {
      return true;
    }

    var style = window.getComputedStyle ? window.getComputedStyle(el) : null;
    if (!style || style.display === 'none' || style.visibility === 'hidden') return false;

    var pos = style.position;
    var zIndex = parseInt(style.zIndex, 10) || 0;
    var isDialog = el.tagName === 'DIALOG' ||
      el.getAttribute('role') === 'dialog' ||
      el.getAttribute('aria-modal') === 'true';

    if (!isDialog && !(pos === 'fixed' || pos === 'sticky' || zIndex >= 50)) return false;

    var rect = el.getBoundingClientRect();
    if (isStickyWidgetNag(el, style, rect)) return true;
    if (rect.width < 180 || rect.height < 100) return false;

    var text = (el.innerText || '').replace(/^\s+|\s+$/g, '');
    if (text.length > 1500) return false;

    if (hasAuthInput(el)) return true;

    var matchCount = 0;
    for (var p = 0; p < NAG_PATTERNS.length; p++) {
      if (NAG_PATTERNS[p].test(text)) matchCount++;
    }
    return matchCount >= 2;
  }

  function hideBackdrops() {
    var candidates = document.querySelectorAll('div, section, aside');
    var lim = Math.min(candidates.length, 150);
    var vw = (window.innerWidth || 800) * 0.85;
    var vh = (window.innerHeight || 600) * 0.85;
    for (var i = 0; i < lim; i++) {
      var el = candidates[i];
      if (!el || el.getAttribute('data-nag-bypassed') === '1' || el.id === 'nm-nag-pill' || el.id === 'jm-host') continue;
      var st = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (!st || st.position !== 'fixed') continue;
      var r = el.getBoundingClientRect();
      if (r.width >= vw && r.height >= vh && ((el.innerText || '').replace(/^\s+|\s+$/g, '').length < 80)) {
        el.setAttribute('data-nag-hidden', '1');
        el.style.setProperty('display', 'none', 'important');
      }
    }
  }

  function unlockScroll() {
    var roots = [document.documentElement, document.body];
    for (var i = 0; i < roots.length; i++) {
      var root = roots[i];
      if (!root) continue;
      var st = window.getComputedStyle ? window.getComputedStyle(root) : null;
      if (!st) continue;
      if (st.overflow === 'hidden' || st.overflowY === 'hidden') {
        root.style.setProperty('overflow', 'auto', 'important');
        root.style.setProperty('overflow-y', 'auto', 'important');
      }
      if (st.position === 'fixed') {
        root.style.setProperty('position', 'static', 'important');
      }
    }
  }

  function getBtn() {
    var host = document.getElementById('jm-host');
    var root = (host && host.shadowRoot) ? host.shadowRoot : host;
    return (root && root.querySelector('#nm-nag-opt')) || document.getElementById('nm-nag-pill');
  }

  function updateUI() {
    var btn = getBtn();
    if (!btn) return;
    if (btn.id === 'nm-nag-pill') {
      btn.style.display = (hiddenCount > 0 || !enabled) ? 'block' : 'none';
    }
    btn.textContent = enabled ? ('\uD83D\uDEAB Nag Blocker (' + hiddenCount + ')') : '\uD83D\uDEAB Nag Blocker: OFF';
  }

  function scanAndClean() {
    if (skipNag || !enabled || !document.body) return;
    var sel = 'dialog, [role="dialog"], [aria-modal="true"], #credential_picker_container, iframe[src*="accounts.google.com/gsi"], [class*="login"], [class*="signin"], [class*="modal"], [id*="login"], [id*="modal"], [class*="qr"], [id*="qr"], [class*="app"], [id*="app"], [class*="nudge"], [class*="popup"], [class*="banner"], [class*="whatsapp"], [class*="telegram"], [id*="onesignal"], [class*="izooto"], aside';
    var nodes = document.querySelectorAll(sel);
    var lim = Math.min(nodes.length, 120);
    var hidAny = false;

    for (var i = 0; i < lim; i++) {
      var el = nodes[i];
      if (!el || el.getAttribute('data-nag-hidden') === '1') continue;
      if (isOverlayCandidate(el)) {
        var box = el;
        while (box.parentElement && box.parentElement !== document.body &&
               window.getComputedStyle(box.parentElement).position === 'fixed' &&
               ((box.parentElement.innerText || '').length < 1500)) {
          box = box.parentElement;
        }
        box.setAttribute('data-nag-hidden', '1');
        box.style.setProperty('display', 'none', 'important');
        hidAny = true;
        hiddenCount++;
      }
    }
    if (hidAny) {
      hideBackdrops();
      unlockScroll();
      updateUI();
    }
  }

  function restoreHidden() {
    enabled = false;
    var els = document.querySelectorAll('[data-nag-hidden="1"]');
    for (var i = 0; i < els.length; i++) {
      els[i].style.removeProperty('display');
      els[i].removeAttribute('data-nag-hidden');
      els[i].setAttribute('data-nag-bypassed', '1');
    }
    hiddenCount = 0;
    updateUI();
  }

  function toggleNag() {
    if (enabled) {
      restoreHidden();
    } else {
      enabled = true;
      var bypassed = document.querySelectorAll('[data-nag-bypassed="1"]');
      for (var i = 0; i < bypassed.length; i++) {
        bypassed[i].removeAttribute('data-nag-bypassed');
      }
      scanAndClean();
      updateUI();
    }
  }

  function mountControl() {
    if (skipNag) return true;
    var host = document.getElementById('jm-host');
    var root = (host && host.shadowRoot) ? host.shadowRoot : host;
    var bar = root ? root.querySelector('.jm-bar') : null;
    if (bar) {
      if (root.querySelector('#nm-nag-opt')) return true;
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'nm-nag-opt';
      b.className = 'jm-btn';
      b.onclick = toggleNag;
      bar.appendChild(b);
      updateUI();
      return true;
    }
    if (!document.body || document.getElementById('nm-nag-pill')) return false;
    var pill = document.createElement('button');
    pill.id = 'nm-nag-pill';
    pill.type = 'button';
    pill.style.cssText = 'position:fixed;bottom:12px;left:12px;z-index:2147483647;padding:5px 10px;font-size:11px;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;border-radius:999px;box-shadow:0 2px 6px rgba(0,0,0,0.12);cursor:pointer;opacity:0.85;display:none;';
    pill.title = 'Click to restore hidden login modal (Alt+L)';
    pill.onclick = toggleNag;
    document.body.appendChild(pill);
    updateUI();
    return false;
  }

  setTimeout(function () {
    optimizeMedia();
    if (skipNag) return;
    if (!mountControl()) setTimeout(mountControl, 500);
    scanAndClean();
    if (document.body) {
      if (window.JM && window.JM.observe) {
        window.JM.observe(document.body, { childList: true, subtree: true }, scanAndClean);
      } else if (typeof MutationObserver !== 'undefined') {
        var timer = null;
        new MutationObserver(function () {
          if (!enabled) return;
          clearTimeout(timer);
          timer = setTimeout(scanAndClean, 250);
        }).observe(document.body, { childList: true, subtree: true });
      }
    }
  }, 80);

  if (!skipNag) {
    window.addEventListener('keydown', function (e) {
      if (e.altKey && e.key && e.key.toLowerCase() === 'l') toggleNag();
    });
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Toggle Login Nag Blocker', toggleNag);
    }
  }
})();
