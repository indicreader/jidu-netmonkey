// ==UserScript==
// @name         NetMonkey + Violentmonkey Session Token Injector
// @namespace    https://local.netmonkey/userscripts
// @version      1.0.0
// @description  Dual-compliant session token injector (localStorage, sessionStorage, cookies) for Violentmonkey and NetMonkey router injection.
// @match        *://*/*
// @exclude      *://192.168.1.1/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_cookie
// @grant        GM_xmlhttpRequest
// @connect      192.168.1.1
// ==/UserScript==
(function () {
  'use strict';
  if (window.top !== window.self) return;
  if (location.hostname === '192.168.1.1' && location.pathname !== '/test.html') return;

  var isVM = (typeof GM_info !== 'undefined' && GM_info.scriptHandler !== 'NetMonkey');
  var host = (location.hostname || '').toLowerCase();

  // Hard guard: block Google & allied services (Blogger, YouTube, Gmail, etc.), banking, payment, auth, and gov domains
  var SENSITIVE_HOST_RX = /(^|\.)(google\.[a-z.]+|googleapis\.com|googleusercontent\.com|gstatic\.com|googlevideo\.com|ggpht\.com|youtube\.com|youtu\.be|gmail\.com|googlemail\.com|blogger\.com|blogspot\.[a-z.]+|withgoogle\.com|firebaseapp\.com|web\.app|android\.com|g\.co|goo\.gl|paypal\.com|stripe\.com|razorpay\.com|paytm\.com|phonepe\.com|icicibank\.com|hdfcbank\.com|sbi\.co\.in|onlinesbi\.sbi|axisbank\.com|kotak\.com|chase\.com|bankofamerica\.com|wellsfargo\.com|citibank\.com|hsbc\.com|americanexpress\.com|login\.microsoftonline\.com|login\.live\.com|appleid\.apple\.com|icloud\.com|facebook\.com|instagram\.com|amazon\.[a-z.]+|uidai\.gov\.in|incometax\.gov\.in)$|(\.|^)(bank|banking|netbanking|payments?|checkout|wallet|upi|gov|gov\.in|edu|mil)(\.|$)/i;
  if (SENSITIVE_HOST_RX.test(host)) return;

  var OAUTH_KEY_RX = /^(SID|HSID|SSID|APISID|SAPISID|__Secure-[13]PSID.*|__Secure-[13]PAPISID.*|NID|OSID|LSID|G_AUTHUSER_\d*|g_state|g_csrf_token|oauth_token|id_token|access_token|refresh_token|sso_token|fb_token|fbsr_\d+|msal\.|firebase:authUser:|cognito\.|auth0\.|okta\.)/i;
  var OAUTH_VAL_RX = /accounts\.google\.com|googleapis\.com|"providerId"\s*:\s*"(google|facebook|apple|microsoft|github)\.com"|"iss"\s*:\s*"https?:\/\/(accounts\.google\.com|login\.microsoftonline\.com|appleid\.apple\.com)/i;

  function collectPairs(entry) {
    var pairs = [];
    if (!entry || typeof entry !== 'object') return pairs;
    if (entry.localStorage && typeof entry.localStorage === 'object') {
      Object.keys(entry.localStorage).forEach(function (k) {
        pairs.push({ key: k, val: String(entry.localStorage[k] || '') });
      });
    }
    if (entry.sessionStorage && typeof entry.sessionStorage === 'object') {
      Object.keys(entry.sessionStorage).forEach(function (k) {
        pairs.push({ key: k, val: String(entry.sessionStorage[k] || '') });
      });
    }
    if (typeof entry.cookies === 'string') {
      entry.cookies.split(';').forEach(function (part) {
        var p = part.replace(/^\s+|\s+$/g, '');
        var eq = p.indexOf('=');
        if (eq > 0) pairs.push({ key: p.slice(0, eq), val: p.slice(eq + 1) });
      });
    } else if (entry.cookies && typeof entry.cookies === 'object') {
      Object.keys(entry.cookies).forEach(function (k) {
        pairs.push({ key: k, val: String(entry.cookies[k] || '') });
      });
    }
    return pairs;
  }

  function validateEntry(dom, entry, vault) {
    if (SENSITIVE_HOST_RX.test(dom)) {
      return 'Blocked domain (Google/allied services like Blogger, banking, payment, or gov).';
    }
    var pairs = collectPairs(entry);
    var otherVals = {};
    if (vault && typeof vault === 'object') {
      Object.keys(vault).forEach(function (otherDom) {
        if (otherDom.toLowerCase() === dom.toLowerCase()) return;
        collectPairs(vault[otherDom]).forEach(function (op) {
          if (op.val.length >= 16) otherVals[op.val] = otherDom;
        });
      });
    }
    for (var i = 0; i < pairs.length; i++) {
      var p = pairs[i];
      if (OAUTH_KEY_RX.test(p.key) || OAUTH_VAL_RX.test(p.val)) {
        return 'OAuth / Google / SSO token detected (' + p.key + ').';
      }
      if (p.val.length >= 16 && otherVals[p.val]) {
        return 'Identical token reused from "' + otherVals[p.val] + '" (likely shared SSO/account).';
      }
    }
    return null;
  }

  function warnRejected(dom, reason) {
    var msg = 'SECURITY WARNING: Rejected token for "' + dom + '" — ' + reason +
      '\n\nIf you used "Sign in with Google/OAuth" or reused credentials from your main account, please change your password or revoke OAuth access immediately.';
    try { console.warn('[NetMonkey TokenInjector] ' + msg); } catch (e) {}
    return msg;
  }

  function loadVault() {
    if (isVM && typeof GM_getValue === 'function') {
      try {
        var v = GM_getValue('nm_token_vault', {});
        return (v && typeof v === 'object') ? v : {};
      } catch (e) { return {}; }
    }
    return {};
  }

  function findEntry(vault) {
    var keys = Object.keys(vault || {});
    for (var i = 0; i < keys.length; i++) {
      var dom = keys[i].toLowerCase().replace(/^\.+/, '');
      if (!dom) continue;
      if (host === dom || (host.length > dom.length && host.slice(-(dom.length + 1)) === '.' + dom)) {
        var ent = vault[keys[i]];
        if (ent && ent.enabled !== false) return { domain: keys[i], data: ent };
      }
    }
    return null;
  }

  function recordTrackedKeys(lsKeys, ssKeys, cNames) {
    try {
      localStorage.setItem('__nm_tok_keys_' + host, JSON.stringify({ ls: lsKeys, ss: ssKeys, ck: cNames }));
    } catch (e) {}
  }

  function wipeInjectedTokens() {
    try {
      var raw = localStorage.getItem('__nm_tok_keys_' + host);
      if (!raw) return;
      var tracked = JSON.parse(raw);
      (tracked.ls || []).forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
      (tracked.ss || []).forEach(function (k) { try { sessionStorage.removeItem(k); } catch (e) {} });
      (tracked.ck || []).forEach(function (name) {
        try { document.cookie = name + '=; path=/; Max-Age=0; SameSite=Lax'; } catch (e) {}
        if (isVM && typeof GM_cookie !== 'undefined' && typeof GM_cookie.delete === 'function') {
          try { GM_cookie.delete({ url: location.origin, name: name }); } catch (e) {}
        }
      });
      localStorage.removeItem('__nm_tok_keys_' + host);
    } catch (e) {}
  }

  function getStoredPin() {
    if (isVM && typeof GM_getValue === 'function') {
      try {
        var gp = GM_getValue('nm_lan_pin', '');
        if (gp) return String(gp).trim();
      } catch (e) {}
    }
    try { return (localStorage.getItem('nm_lan_pin') || '').trim(); } catch (e) { return ''; }
  }

  function probeRouterMode(cb) {
    var url = 'http://192.168.1.1:8090/cgi-bin/api.sh?action=token_device_mode';
    var pin = getStoredPin();
    if (!pin) { cb(false, 'lan-only'); return; }
    if (isVM && typeof GM_xmlhttpRequest === 'function') {
      try {
        GM_xmlhttpRequest({
          method: 'GET',
          url: url,
          headers: { 'Authorization': 'Bearer ' + pin },
          timeout: 1200,
          onload: function (res) {
            try {
              var d = JSON.parse(res.responseText || '{}');
              if (res.status === 200 && d.ok) { cb(true, d.mode || 'lan-only'); return; }
            } catch (e) {}
            cb(false, 'lan-only');
          },
          onerror: function () { cb(false, 'lan-only'); },
          ontimeout: function () { cb(false, 'lan-only'); }
        });
        return;
      } catch (e) {}
    }
    if (typeof fetch === 'function') {
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var t = ctrl ? setTimeout(function () { ctrl.abort(); }, 1000) : null;
      var opts = { headers: { 'Authorization': 'Bearer ' + pin } };
      if (ctrl) opts.signal = ctrl.signal;
      fetch(url, opts)
        .then(function (r) { return r.json(); })
        .then(function (d) { if (t) clearTimeout(t); cb(!!(d && d.ok), (d && d.mode) || 'lan-only'); })
        .catch(function () { if (t) clearTimeout(t); cb(false, 'lan-only'); });
      return;
    }
    cb(false, 'lan-only');
  }

  function applyTokens(entry, isPersistent) {
    if (!entry || !entry.data) return false;
    var d = entry.data;
    var changed = false;
    var tLs = [], tSs = [], tCk = [];

    if (d.localStorage && typeof d.localStorage === 'object') {
      var lsKeys = Object.keys(d.localStorage);
      for (var i = 0; i < lsKeys.length; i++) {
        var k = lsKeys[i];
        var val = String(d.localStorage[k]);
        tLs.push(k);
        try {
          if (localStorage.getItem(k) !== val) {
            localStorage.setItem(k, val);
            changed = true;
          }
        } catch (e) {}
      }
    }

    if (d.sessionStorage && typeof d.sessionStorage === 'object') {
      var ssKeys = Object.keys(d.sessionStorage);
      for (var j = 0; j < ssKeys.length; j++) {
        var sk = ssKeys[j];
        var sval = String(d.sessionStorage[sk]);
        tSs.push(sk);
        try {
          if (sessionStorage.getItem(sk) !== sval) {
            sessionStorage.setItem(sk, sval);
            changed = true;
          }
        } catch (e) {}
      }
    }

    if (d.cookies) {
      var cookiePairs = [];
      if (typeof d.cookies === 'string') {
        var rawParts = d.cookies.split(';');
        for (var p = 0; p < rawParts.length; p++) {
          var part = rawParts[p].replace(/^\s+|\s+$/g, '');
          var eq = part.indexOf('=');
          if (eq > 0) cookiePairs.push({ name: part.slice(0, eq), value: part.slice(eq + 1) });
        }
      } else if (typeof d.cookies === 'object') {
        var cKeys = Object.keys(d.cookies);
        for (var q = 0; q < cKeys.length; q++) {
          cookiePairs.push({ name: cKeys[q], value: String(d.cookies[cKeys[q]]) });
        }
      }

      var ttlAttr = isPersistent ? '; Max-Age=2592000' : '; Max-Age=900';
      for (var c = 0; c < cookiePairs.length; c++) {
        var cp = cookiePairs[c];
        tCk.push(cp.name);
        if (isVM && typeof GM_cookie !== 'undefined' && typeof GM_cookie.set === 'function') {
          try {
            var ckOpts = { url: location.origin, name: cp.name, value: cp.value, path: '/' };
            if (!isPersistent) ckOpts.expirationDate = Math.floor(Date.now() / 1000) + 900;
            GM_cookie.set(ckOpts);
          } catch (e) {}
        }
        try {
          if (document.cookie.indexOf(cp.name + '=' + cp.value) === -1 || !isPersistent) {
            document.cookie = cp.name + '=' + cp.value + '; path=/' + ttlAttr + '; SameSite=Lax';
            changed = true;
          }
        } catch (e) {}
      }
    }
    if (!isPersistent) recordTrackedKeys(tLs, tSs, tCk);
    return changed;
  }

  var vault = loadVault();
  var matched = findEntry(vault);
  if (matched) {
    var rejReason = validateEntry(matched.domain, matched.data, vault);
    if (rejReason) {
      var warnMsg = warnRejected(matched.domain, rejReason);
      try {
        var warnKey = '__nm_tok_warn_' + host;
        if (!sessionStorage.getItem(warnKey)) {
          sessionStorage.setItem(warnKey, '1');
          alert(warnMsg);
        }
      } catch (e) {}
    } else if (isVM) {
      var localMode = (typeof GM_getValue === 'function') ? GM_getValue('nm_device_mode', 'lan-only') : 'lan-only';
      if (localMode === 'persistent') {
        applyTokens(matched, true);
      } else {
        probeRouterMode(function (onLan, routerMode) {
          if (!onLan) { wipeInjectedTokens(); return; }
          applyTokens(matched, routerMode === 'persistent');
        });
      }
    } else {
      var didChange = applyTokens(matched, false);
      probeRouterMode(function (onLan, routerMode) {
        if (onLan && routerMode === 'persistent') applyTokens(matched, true);
      });
      var guardKey = '__nm_tok_applied_' + host;
      if (didChange) {
        try {
          if (!sessionStorage.getItem(guardKey)) {
            sessionStorage.setItem(guardKey, '1');
            location.reload();
            return;
          }
        } catch (e) {}
      }
    }
  }

  // Violentmonkey menu commands for Export / Import Vault
  if (isVM && typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Export Current Session (Cookies + localStorage)', function () {
      var lsObj = {};
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k) lsObj[k] = localStorage.getItem(k);
        }
      } catch (e) {}
      var entry = {
        enabled: true,
        cookies: document.cookie || '',
        localStorage: lsObj,
        sessionStorage: {}
      };
      var expErr = validateEntry(host, entry, loadVault());
      if (expErr) {
        alert(warnRejected(host, expErr));
        return;
      }
      var payload = {};
      payload[host] = entry;
      var jsonStr = JSON.stringify(payload, null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(jsonStr).then(function () {
          alert('Exported session for ' + host + ' to clipboard!');
        }, function () {
          window.prompt('Copy session JSON for ' + host + ':', jsonStr);
        });
      } else {
        window.prompt('Copy session JSON for ' + host + ':', jsonStr);
      }
    });

    GM_registerMenuCommand('Import / Manage Token Vault (JSON)', function () {
      var cur = JSON.stringify(loadVault(), null, 2);
      var next = window.prompt('Paste nm_token_vault JSON (or edit current):', cur);
      if (next === null) return;
      try {
        var parsed = JSON.parse(next);
        if (parsed && typeof parsed === 'object') {
          var doms = Object.keys(parsed);
          for (var i = 0; i < doms.length; i++) {
            var err = validateEntry(doms[i], parsed[doms[i]], parsed);
            if (err) {
              alert(warnRejected(doms[i], err));
              return;
            }
          }
          GM_setValue('nm_token_vault', parsed);
          alert('Saved token vault (' + doms.length + ' domains). Reload page to apply.');
        }
      } catch (e) {
        alert('Invalid JSON: ' + e);
      }
    });

    GM_registerMenuCommand('Device Mode: Toggle Own/Family vs LAN-Only', function () {
      var cur = (typeof GM_getValue === 'function') ? GM_getValue('nm_device_mode', 'lan-only') : 'lan-only';
      var next = (cur === 'persistent') ? 'lan-only' : 'persistent';
      if (typeof GM_setValue === 'function') GM_setValue('nm_device_mode', next);
      alert('Device Mode set to: ' + (next === 'persistent' ? 'Own/Family (Keep Tokens Off-LAN)' : 'Guest / LAN-Only (15m TTL + Auto-Wipe Off-LAN)') + '. Reload page to apply.');
    });
  }
})();
