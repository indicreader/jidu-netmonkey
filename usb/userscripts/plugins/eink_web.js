// ==UserScript==
// @name         E-Ink Compliant Web Mode
// @namespace    netmonkey.eink
// @version      1.4
// @description  High-contrast, zero-animation E-Ink layout inside NetMonkey Options menu
// @match        *://*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  if (window.top !== window.self) return;

  var STORAGE_KEY = 'nm_eink_enabled';
  var enabled = false;
  try { enabled = localStorage.getItem(STORAGE_KEY) === 'true'; } catch (e) {}

  var STYLE_ID = 'nm-eink-compliant-css';
  var EINK_CSS = '' +
    'html.nm-eink-active, html.nm-eink-active *, html.nm-eink-active *::before, html.nm-eink-active *::after {' +
    '  animation: none !important; animation-duration: 0s !important; transition: none !important; transition-duration: 0s !important;' +
    '  scroll-behavior: auto !important; text-shadow: none !important; box-shadow: none !important; backdrop-filter: none !important;' +
    '}' +
    'html.nm-eink-active, html.nm-eink-active body {' +
    '  background-color: #ffffff !important; background-image: none !important; color: #000000 !important;' +
    '  font-family: Georgia, "Noto Serif", "Liberation Serif", serif !important; line-height: 1.65 !important; -webkit-font-smoothing: none !important;' +
    '}' +
    'html.nm-eink-active div:not(#jm-host), html.nm-eink-active section, html.nm-eink-active article, html.nm-eink-active main,' +
    'html.nm-eink-active aside, html.nm-eink-active header, html.nm-eink-active footer, html.nm-eink-active nav,' +
    'html.nm-eink-active ul, html.nm-eink-active ol, html.nm-eink-active li, html.nm-eink-active table,' +
    'html.nm-eink-active tr, html.nm-eink-active td, html.nm-eink-active th, html.nm-eink-active pre,' +
    'html.nm-eink-active code, html.nm-eink-active blockquote {' +
    '  background-color: transparent !important; background-image: none !important; color: #000000 !important; border-color: #000000 !important;' +
    '}' +
    'html.nm-eink-active h1, html.nm-eink-active h2, html.nm-eink-active h3, html.nm-eink-active h4,' +
    'html.nm-eink-active h5, html.nm-eink-active h6, html.nm-eink-active p, html.nm-eink-active li,' +
    'html.nm-eink-active td, html.nm-eink-active span, html.nm-eink-active strong, html.nm-eink-active em, html.nm-eink-active label {' +
    '  color: #000000 !important;' +
    '}' +
    'html.nm-eink-active a, html.nm-eink-active a * {' +
    '  color: #000000 !important; text-decoration: underline !important; text-decoration-thickness: 1.5px !important; text-underline-offset: 2px !important;' +
    '}' +
    'html.nm-eink-active button, html.nm-eink-active input, html.nm-eink-active select, html.nm-eink-active textarea, html.nm-eink-active [role="button"] {' +
    '  background-color: #ffffff !important; color: #000000 !important; border: 1.5px solid #000000 !important; border-radius: 2px !important;' +
    '}' +
    'html.nm-eink-active img, html.nm-eink-active video, html.nm-eink-active canvas, html.nm-eink-active svg {' +
    '  filter: grayscale(100%) contrast(120%) !important; opacity: 1 !important;' +
    '}' +
    'html.nm-eink-active header, html.nm-eink-active nav, html.nm-eink-active *[style*="position: sticky"], html.nm-eink-active *[style*="position:sticky"] {' +
    '  position: static !important;' +
    '}';

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = EINK_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  function getToggleBtn() {
    var host = document.getElementById('jm-host');
    var root = (host && host.shadowRoot) ? host.shadowRoot : host;
    return root ? root.querySelector('#nm-eink-toggle') : null;
  }

  function applyState() {
    injectStyle();
    document.documentElement.classList.toggle('nm-eink-active', enabled);
    var toggleBtn = getToggleBtn();
    if (toggleBtn) {
      toggleBtn.textContent = enabled ? 'E-Ink Mode: ON' : 'E-Ink Mode: OFF';
      toggleBtn.style.background = enabled ? '#0f172a' : '';
      toggleBtn.style.color = enabled ? '#ffffff' : '';
    }
  }

  function mountInOptions() {
    var host = document.getElementById('jm-host');
    var root = (host && host.shadowRoot) ? host.shadowRoot : host;
    var bar = root ? root.querySelector('.jm-bar') : null;
    if (!bar) return false;
    if (root.querySelector('#nm-eink-wrap')) return true;

    var wrap = document.createElement('div');
    wrap.id = 'nm-eink-wrap';
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;width:100%;';

    var toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.id = 'nm-eink-toggle';
    toggleBtn.className = 'jm-btn';
    toggleBtn.onclick = function() {
      enabled = !enabled;
      try { localStorage.setItem(STORAGE_KEY, String(enabled)); } catch (e) {}
      applyState();
    };

    var pgRow = document.createElement('div');
    pgRow.style.cssText = 'display:flex;gap:4px;width:100%;';

    var prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'jm-btn';
    prevBtn.textContent = '\u25B2 PgUp';
    prevBtn.style.flex = '1';
    prevBtn.onclick = function() { window.scrollBy(0, -Math.floor(window.innerHeight * 0.88)); };

    var nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'jm-btn';
    nextBtn.textContent = '\u25BC PgDn';
    nextBtn.style.flex = '1';
    nextBtn.onclick = function() { window.scrollBy(0, Math.floor(window.innerHeight * 0.88)); };

    pgRow.appendChild(prevBtn);
    pgRow.appendChild(nextBtn);
    wrap.appendChild(toggleBtn);
    wrap.appendChild(pgRow);
    bar.appendChild(wrap);
    applyState();
    return true;
  }

  applyState();
  if (!mountInOptions()) {
    setTimeout(mountInOptions, 300);
    setTimeout(mountInOptions, 900);
  }

  window.addEventListener('keydown', function(e) {
    if (e.altKey && e.key && e.key.toLowerCase() === 'e') {
      enabled = !enabled;
      try { localStorage.setItem(STORAGE_KEY, String(enabled)); } catch (err) {}
      applyState();
    }
  });
})();
