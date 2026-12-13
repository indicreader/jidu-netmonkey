// ==UserScript==
// @name         DomainShield - Fake Website & Typosquat Detector
// @namespace    https://local.netmonkey/userscripts
// @version      1.0.0
// @description  Dual-compliant Tampermonkey + NetMonkey ES5 phishing, typosquat, homograph, and newly-registered domain detector.
// @match        *://*/*
// @exclude      *://192.168.1.1/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @connect      rdap.org
// ==/UserScript==

(function () {
  'use strict';
  if (window.top !== window.self) return;

  var PROTECTED = [
    'google.com', 'gmail.com', 'youtube.com', 'apple.com', 'icloud.com', 'microsoft.com', 'live.com',
    'amazon.in', 'amazon.com', 'flipkart.com', 'instagram.com', 'facebook.com', 'whatsapp.com',
    'github.com', 'netflix.com', 'irctc.co.in', 'uidai.gov.in', 'incometax.gov.in',
    'onlinesbi.sbi', 'sbi.co.in', 'hdfcbank.com', 'icicibank.com', 'axisbank.com', 'kotak.com',
    'bankofbaroda.in', 'pnbindia.in', 'canarabank.com', 'unionbankofindia.co.in', 'indusind.com',
    'yesbank.in', 'idfcfirstbank.com', 'federalbank.co.in', 'rblbank.com', 'hsbc.co.in', 'sc.com', 'citibank.co.in',
    'bharatbillpay.com', 'bbps.org.in', 'billdesk.com', 'ccavenue.com', 'cashfree.com', 'easebuzz.in',
    'payu.in', 'instamojo.com', 'juspay.in', 'stripe.com', 'paypal.com', 'razorpay.com', 'paytm.com',
    'phonepe.com', 'npci.org.in', 'cred.club', 'mobikwik.com', 'freecharge.in', 'zerodha.com', 'groww.in'
  ];
  var RISKY_TLDS = /\.(tk|ml|ga|cf|gq|top|xyz|click|loan|buzz|cfd|sbs|icu)$/i;

  function rootOf(h) {
    var p = String(h || '').toLowerCase().replace(/^www\./, '').split('.');
    if (p.length <= 2) return p.join('.');
    if (p[p.length - 1].length === 2 && /^(co|com|org|net|gov|edu|ac)$/i.test(p[p.length - 2]) && p.length >= 3) {
      return p.slice(-3).join('.');
    }
    return p.slice(-2).join('.');
  }

  function editDist(a, b) {
    var dp = [], i, j;
    for (i = 0; i <= a.length; i++) dp[i] = [i];
    for (j = 1; j <= b.length; j++) dp[0][j] = j;
    for (i = 1; i <= a.length; i++) {
      for (j = 1; j <= b.length; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        var m = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1);
        dp[i][j] = Math.min(m, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[a.length][b.length];
  }

  var host = (location.hostname || '').toLowerCase();
  var root = rootOf(host);
  if (!host || /^(localhost|127\.0\.0\.1|192\.168\.|10\.)/.test(host)) return;
  for (var pIdx = 0; pIdx < PROTECTED.length; pIdx++) {
    if (PROTECTED[pIdx] === root) return;
  }

  var warnings = [];
  var rootLabel = root.split('.')[0];
  var suggested = null;

  if (/xn--/i.test(host) || /[^\x00-\x7F]/.test(host)) {
    warnings.push('IDN/Punycode lookalike characters detected in domain.');
  }

  for (var i = 0; i < PROTECTED.length; i++) {
    var leg = PROTECTED[i];
    var legLabel = leg.split('.')[0];
    var d = editDist(rootLabel, legLabel);
    if (d > 0 && d <= 2 && legLabel.length >= 4) {
      suggested = leg;
      warnings.push('Domain spelling is ' + d + ' character(s) away from official "' + leg + '".');
      break;
    }
    if (host.indexOf(legLabel) !== -1 && root !== leg) {
      suggested = leg;
      warnings.push('Brand name "' + legLabel + '" appears in URL/subdomain, but real root is "' + root + '".');
      break;
    }
  }

  var hasPwd = !!document.querySelector('input[type="password"]');
  if (RISKY_TLDS.test(root) && hasPwd) {
    warnings.push('High-risk TLD asking for a password.');
  }
  if (location.protocol !== 'https:' && hasPwd) {
    warnings.push('Insecure HTTP page requesting a password.');
  }

  var forms = document.querySelectorAll('form[action]');
  for (var fIdx = 0; fIdx < forms.length; fIdx++) {
    try {
      var f = forms[fIdx];
      var act = f.getAttribute('action') || '';
      if (act && /^https?:\/\//i.test(act)) {
        var m = act.match(/^https?:\/\/([^\/:]+)/i);
        if (m && rootOf(m[1]) !== root && f.querySelector('input[type="password"]')) {
          warnings.push('Login form submits credentials to external domain "' + m[1].toLowerCase() + '".');
        }
      }
    } catch (e) {}
  }

  function showWarning(list, ageInfo) {
    if (!list.length || !document.body || document.getElementById('ds-warn-banner')) return;
    var box = document.createElement('div');
    box.id = 'ds-warn-banner';
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(127,29,29,0.96);color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px;';

    var card = document.createElement('div');
    card.style.cssText = 'max-width:560px;background:#1e293b;border:2px solid #f87171;border-radius:14px;padding:22px;box-shadow:0 20px 50px rgba(0,0,0,0.5);';

    var h = document.createElement('h2');
    h.textContent = 'WARNING: POSSIBLE FAKE / PHISHING WEBSITE';
    h.style.cssText = 'margin:0 0 10px;color:#fca5a5;font-size:18px;';

    var p = document.createElement('p');
    var ageTxt = (ageInfo && ageInfo.ageDays !== null) ? (' (Registered ' + ageInfo.ageDays + ' days ago on ' + ageInfo.createdAt + ')') : '';
    p.textContent = 'Current domain: ' + host + ageTxt;
    p.style.cssText = 'margin:0 0 12px;font-size:13px;color:#e2e8f0;';

    var ul = document.createElement('ul');
    ul.style.cssText = 'margin:0 0 16px;padding-left:18px;font-size:13px;line-height:1.5;';
    for (var w = 0; w < list.length; w++) {
      var li = document.createElement('li');
      li.textContent = list[w];
      ul.appendChild(li);
    }

    var row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;';
    if (suggested) {
      var go = document.createElement('a');
      go.href = 'https://' + suggested;
      go.textContent = 'Go to Official ' + suggested;
      go.style.cssText = 'padding:9px 14px;background:#16a34a;color:#fff;border-radius:8px;text-decoration:none;font-weight:700;font-size:13px;';
      row.appendChild(go);
    }

    var dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = 'I Understand the Risk, Dismiss';
    dismiss.style.cssText = 'padding:9px 14px;background:#334155;color:#e2e8f0;border:1px solid #64748b;border-radius:8px;cursor:pointer;font-size:12px;';
    dismiss.onclick = function () { box.parentNode.removeChild(box); };
    row.appendChild(dismiss);

    card.appendChild(h);
    card.appendChild(p);
    card.appendChild(ul);
    card.appendChild(row);
    box.appendChild(card);
    document.body.appendChild(box);
  }

  function finishWithAge(ageInfo) {
    if (ageInfo && ageInfo.ageDays !== null && ageInfo.ageDays < 30 && (suggested || RISKY_TLDS.test(root))) {
      warnings.push('Newly registered domain (' + ageInfo.ageDays + ' days old) with suspicious brand/TLD signal.');
    }
    if (warnings.length) showWarning(warnings, ageInfo);
  }

  if (typeof GM_xmlhttpRequest === 'function' && (suggested || RISKY_TLDS.test(root) || hasPwd)) {
    try {
      GM_xmlhttpRequest({
        method: 'GET',
        url: 'https://rdap.org/domain/' + encodeURIComponent(root),
        timeout: 4000,
        onload: function (res) {
          var ageInfo = { ageDays: null, createdAt: null };
          try {
            if (res.status === 200 && res.responseText) {
              var data = JSON.parse(res.responseText);
              var evs = data.events || [];
              for (var e = 0; e < evs.length; e++) {
                if (evs[e] && evs[e].eventAction === 'registration' && evs[e].eventDate) {
                  var ts = Date.parse(evs[e].eventDate);
                  if (!isNaN(ts)) {
                    ageInfo.createdAt = evs[e].eventDate.slice(0, 10);
                    ageInfo.ageDays = Math.floor((Date.now() - ts) / 86400000);
                  }
                  break;
                }
              }
            }
          } catch (err) {}
          finishWithAge(ageInfo);
        },
        onerror: function () { finishWithAge(null); },
        ontimeout: function () { finishWithAge(null); }
      });
      return;
    } catch (e) {}
  }

  finishWithAge(null);
})();
