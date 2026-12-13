// ==UserScript==
// @name         Bypass All Shortlinks (NetMonkey ES5 Edition)
// @description  Lightweight ES5-safe shortlink & direct-download bypasser translated for NetMonkey
// @match        *://*/*
// @exclude      *://192.168.1.1/*
// ==/UserScript==
(function() {
  if (window.top !== window.self) return;
  if (location.hostname === '192.168.1.1') return;

  var host = (location.hostname || '').toLowerCase();
  var href = location.href || '';

  function getParam(name, src) {
    var q = src || location.search || '';
    var i = q.indexOf('?');
    if (i !== -1) q = q.slice(i + 1);
    var parts = q.split('&');
    for (var j = 0; j < parts.length; j++) {
      var eq = parts[j].indexOf('=');
      if (eq === -1) continue;
      if (parts[j].slice(0, eq) === name) {
        try { return decodeURIComponent(parts[j].slice(eq + 1).replace(/\+/g, ' ')); }
        catch (e) { return parts[j].slice(eq + 1); }
      }
    }
    return null;
  }

  function b64n(str, times) {
    var s = String(str || '');
    for (var i = 0; i < (times || 1); i++) {
      try { s = atob(s); } catch (e) { return ''; }
    }
    return s;
  }

  function rot13(str) {
    return String(str || '').replace(/[a-zA-Z]/g, function(c) {
      var base = c <= 'Z' ? 65 : 97;
      return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
    });
  }

  function go(target) {
    if (!target || target === href) return;
    if (/^https?:\/\//i.test(target)) {
      location.replace(target);
    }
  }

  function clickReady(sel, delayMs) {
    setTimeout(function() {
      var el = document.querySelector(sel);
      if (el && !el.disabled) {
        try { el.removeAttribute('target'); el.click(); } catch (e) {}
        return;
      }
      if (window.JM && window.JM.observe && document.body) {
        var obs = window.JM.observe(document.body, { childList: true, subtree: true }, function() {
          var btn = document.querySelector(sel);
          if (btn && !btn.disabled) {
            if (obs) obs.disconnect();
            try { btn.removeAttribute('target'); btn.click(); } catch (e) {}
          }
        });
        setTimeout(function() { if (obs) obs.disconnect(); }, 25000);
      }
    }, delayMs || 0);
  }

  function redirectEl(sel, delayMs) {
    setTimeout(function() {
      var el = document.querySelector(sel);
      if (el && el.href && /^https?:\/\//i.test(el.href)) { go(el.href); return; }
      if (window.JM && window.JM.observe && document.body) {
        var obs = window.JM.observe(document.body, { childList: true, subtree: true }, function() {
          var a = document.querySelector(sel);
          if (a && a.href && /^https?:\/\//i.test(a.href) && a.href.indexOf('javascript:') !== 0) {
            if (obs) obs.disconnect();
            go(a.href);
          }
        });
        setTimeout(function() { if (obs) obs.disconnect(); }, 25000);
      }
    }, delayMs || 0);
  }

  // 1. Instant URL parameter / Base64 / ROT13 bypasses (zero DOM wait)
  var p;
  if (/gocmod\.com$/.test(host)) { p = getParam('urls'); if (p) return go(p); }
  if (/api\.gplinks\.com$|thepragatishilclasses\.com$|financenuz\.com$/.test(host)) { p = getParam('url'); if (p) return go(p); }
  if (/rfaucet\.com$/.test(host)) { p = getParam('linkAlias'); if (p) return go(p); }
  if (/maloma3arbi\.blogspot\.com$/.test(host)) { p = getParam('link'); if (p) return go(p); }
  if (/coinilium\.net$/.test(host)) { p = getParam('id'); if (p) return go(b64n(p, 1)); }
  if (/blog\.klublog\.com$|(kongutoday|proappapk|hipsonyc)\.com$/.test(host)) { p = getParam('safe'); if (p) return go(b64n(p, 1)); }
  if (/t\.me$/.test(host)) { p = getParam('url'); if (p) return go(p); }
  if (/vk\.com$/.test(host) && href.indexOf('/away.php') !== -1) { p = getParam('to'); if (p) return go(p); }
  if (/(ouo\.io|ouo\.press)$/.test(host)) { p = getParam('s'); if (p) return go(/^https?:\/\//i.test(p) ? p : 'https://' + p); }
  if (/sfl\.gl$|kisalt\.digital$/.test(host)) { p = getParam('u'); if (p) return go(b64n(p, 1)); }
  if (/adtival\.network$/.test(host)) { p = getParam('shortid'); if (p) return go(b64n(p, 1)); }
  if (/sharetext\.me$|comohoy\.com$/.test(host)) { p = getParam('url') || getParam('url1'); if (p) return go(b64n(p, 1)); }
  if (/apkw\.ru$/.test(host) && href.indexOf('/away') !== -1) { return go(b64n(href.split('/').pop(), 1)); }
  if (/4fnet\.org$/.test(host) && href.indexOf('/goto') !== -1) { return go(b64n(href.split('/').pop(), 1)); }
  if (/programasvirtualespc\.net$/.test(host) && href.indexOf('out/') !== -1) { return go(b64n(href.split('?')[1], 1)); }
  if (/yitarx\.com$/.test(host) && href.indexOf('enlace/') !== -1 && href.indexOf('#!') !== -1) { return go(b64n(href.split('#!')[1], 3)); }
  if (/www\.google\.com$/.test(host) && location.pathname === '/url') { p = getParam('q') || getParam('url'); if (p) return go(p); }
  if (/linkvertise\.com$/.test(host)) { p = getParam('r'); if (p) return go(b64n(p, 1)); }
  if (/go\.paylinks\.cloud$/.test(host) && /^\/([a-zA-Z0-9]{10,12})$/.test(location.pathname)) { return go('https://paylinks.cloud' + location.pathname); }
  if (/modsfire\.com$/.test(host) && location.pathname.length > 1 && location.pathname.indexOf('/d/') !== 0) { return go('https://modsfire.com/d/' + location.pathname.slice(1).split('/')[0]); }
  if (/multiup\.io$/.test(host) && href.indexOf('/download/') !== -1) { return go(href.replace('download/', 'en/mirror/')); }
  if (/social-unlock\.com$/.test(host) && location.pathname.length > 1 && location.pathname.indexOf('/redirect/') !== 0) { return go('https://social-unlock.com/redirect/' + location.pathname.slice(1).split('/')[0]); }
  if (/drive\.google\.com$/.test(host) && href.indexOf('/file/d/') !== -1) {
    var dg = href.split('/file/d/')[1].split('/')[0];
    if (dg) return go('https://drive.usercontent.google.com/download?id=' + dg + '&export=download');
  }

  // Multi-layer Base64 / ROT13 shortlinks
  if (/(mundopolo\.net|myfirstdollar\.net|adsense\.tupaste\.top|acorta2\.com|web\.admoneyclick\.net|acortaphd\.live|onlypc\.net|link\.manudatos\.com)$/.test(host) && href.indexOf('#!') !== -1) {
    try { return go(decodeURIComponent(b64n(href.split('#!')[1], 3))); } catch (e) {}
  }
  if (/(mayas\.travel|eldiario24hrs\.com|comomedir\.com|aplicacionpara\.org|constanteonline\.com)/.test(host)) {
    if (href.indexOf('/api') !== -1 && href.indexOf('&url=') !== -1) return go(decodeURIComponent(href.split('&url=')[1].split('&')[0]));
    if (href.indexOf('/#') !== -1) {
      var decM = b64n(href.split('/#')[1], 3);
      if (decM && decM.indexOf('&url=') !== -1) return go(decM.split('&url=')[1].split('&')[0]);
    }
  }
  if (/safez\.es$/.test(host) && href.indexOf('o.php?l=') !== -1) {
    try { return go(decodeURIComponent(b64n(href.split('o.php?l=')[1].split('|')[0], 3))); } catch (e) {}
  }
  if (/acorte\.xyz$/.test(host) && href.indexOf('&target=') !== -1) { return go(b64n(href.split('&target=')[1], 1)); }
  if (/(desbloquea|drivelinks)\.me|(acortame-esto|recorta-enlace|enlace-protegido|super-enlace)\.com|short-info\.link/.test(host) && href.indexOf('/s.php?i=') !== -1) {
    return go(rot13(b64n(href.split('/s.php?i=')[1], 5)));
  }
  if (/(adclicker\.(io|info)|(discoveryultrasecure|yourihollier)\.com)/.test(host) && href.indexOf('/url/#') !== -1) {
    var decA = decodeURIComponent(b64n(href.split('/url/#')[1], 3));
    if (decA.indexOf('&amp;url=') !== -1) decA = decA.split('&amp;')[1];
    p = getParam('url', '?' + decA);
    if (p) return go(p);
  }
  if (/dw-anime\.net$/.test(host) || /sphinxanime\.com$/.test(host)) { p = getParam('anonym'); if (p) return go(b64n(p, 1)); }
  if (/sexyforums\.com$|forum\.(sexyegirls|sorrymother)\.to$/.test(host)) { p = getParam('to'); if (p) return go(b64n(p, 1).replace('amp;', '')); }
  if (/1v\.to$/.test(host) && href.indexOf('/t/') !== -1) { return go(b64n(b64n(href.split('/t/')[1], 1).replace('+P', ''), 4)); }

  // 2. API-based XHR bypasses
  if (/rekonise\.com$/.test(host)) {
    var xr1 = new XMLHttpRequest();
    xr1.onload = function() { try { go(JSON.parse(xr1.responseText).url); } catch (e) {} };
    xr1.open('GET', 'https://api.rekonise.com/social-unlocks' + location.pathname, true);
    xr1.send();
    return;
  }
  if (/socialwolvez\.com$/.test(host)) {
    var xr2 = new XMLHttpRequest();
    xr2.onload = function() { try { go(JSON.parse(xr2.responseText).link.url); } catch (e) {} };
    xr2.open('GET', 'https://us-central1-social-infra-prod.cloudfunctions.net/linksService/link/guid/' + location.pathname.substr(7), true);
    xr2.send();
    return;
  }

  // 3. Deferred DOM button / link bypasses (after DOM ready)
  function onReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }

  onReady(function() {
    if (/the2\.link$/.test(host)) return clickReady('#get-link-btn', 3000);
    if (/keeplinks\.org$/.test(host)) return clickReady('#btnchange', 2000);
    if (/forex-22\.com$/.test(host)) return clickReady('#continuebutton', 3000);
    if (/1shortlink\.com$/.test(host)) return clickReady('#redirect-link', 3000);
    if (/(1ink|cuturl)\.cc$/.test(host)) return clickReady('#countingbtn', 1000);
    if (/fc-lc\.xyz$|thotpacks\.xyz$/.test(host)) return clickReady('#invisibleCaptchaShortlink', 3000);
    if (/ouo\.(io|press)$/.test(host)) return clickReady('button#btn-main', 4000);
    if (/acortalink\.me$/.test(host)) return clickReady('a.button#contador, #contador', 500);
    if (/shrinkme\.(us|site|cc|vip|dev|ink)$/.test(host)) return clickReady('#invisibleCaptchaShortlink', 1000);
    if (/cpmlink\.net$/.test(host)) return redirectEl('a#btn-main', 500);
    if (/noodlemagazine\.com$/.test(host)) return redirectEl('a#downloadLink', 500);
    if (/lanza\.me$/.test(host)) return redirectEl('a#botonGo', 500);
    if (/lolinez\.com$/.test(host)) return redirectEl('p#url a', 500);
    if (/surl\.(li|gd)$/.test(host)) return redirectEl('#redirect-button', 500);
    if (/adfoc\.us$/.test(host)) return redirectEl('.skip, #skip', 500);
    if (/linkspy\.cc$/.test(host)) return redirectEl('.skipButton', 500);
    if (/mediafire\.com$/.test(host) && href.indexOf('file/') !== -1) return redirectEl('.download_link .input', 500);
    if (/(dekhe\.click|indianshortner\.com|lnbz\.la|oii\.la|falpus\.com|4ace\.online|tii\.la|oko\.sh|tpi\.li|shrinke\.me|clk\.(wiki|kim)|atglinks\.com|linx\.cc|exeo\.app|exego\.app|try2link\.com|oei\.la|iir\.la|tvi\.la|linkjust\.com)$/.test(host)) {
      return redirectEl('a.get-link:not(.disabled)', 1000);
    }
  });
})();
