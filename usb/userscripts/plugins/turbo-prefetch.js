// ==UserScript==
// @name         Turbo Page Speed (Zero-Visual-Impact)
// @namespace    netmonkey.speed
// @version      1.0.0
// @description  Speeds up page loads via hover preconnect/prefetch and below-the-fold lazy decoding without altering layout or styling.
// @match        *://*/*
// @exclude      *://192.168.1.1/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==
(function() {
  if (window.top !== window.self) return;
  if (location.hostname === '192.168.1.1') return;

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
    hoverTimer = setTimeout(function() {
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
  document.addEventListener('mouseout', function() {
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
  }, { passive: true });

  setTimeout(optimizeMedia, 100);
})();
