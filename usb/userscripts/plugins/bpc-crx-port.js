// ==UserScript==
// @name         BPC CRX Port (NetMonkey ES5 Edition)
// @namespace    netmonkey.bpc
// @version      4.5.1-nm
// @description  ES5 port of Bypass Paywalls Clean v4.5.1.0 CRX rules (cookie/meter strip, amp-access unhide, JSON-LD restore, and Googlebot GM_xmlhttpRequest re-fetch).
// @match        *://*/*
// @exclude      *://192.168.1.1/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// ==/UserScript==
(function() {
  if (window.top !== window.self) return;
  if (location.hostname === '192.168.1.1' && location.pathname !== '/test.html') return;

  var host = (location.hostname || '').toLowerCase();
  var RULES = [
    { re: /(^|\.)thehindu\.com$|(^|\.)thgim\.com$/, bot: true, stripCookies: true },
    { re: /(^|\.)indianexpress\.com$/, bot: true, stripCookies: true },
    { re: /(^|\.)livemint\.com$/, bot: false, stripCookies: true },
    { re: /(^|\.)business-standard\.com$/, bot: true, stripCookies: true },
    { re: /(^|\.)economictimes\.indiatimes\.com$|(^|\.)indiatoday\.in$/, bot: true, stripCookies: true },
    { re: /(^|\.)hindustantimes\.com$|(^|\.)financialexpress\.com$/, bot: true, stripCookies: true },
    { re: /(^|\.)livelaw\.in$|(^|\.)barandbench\.com$/, bot: true, stripCookies: true },
    { re: /(^|\.)caravanmagazine\.in$|(^|\.)newslaundry\.com$/, bot: true, stripCookies: false },
    { re: /(^|\.)economist\.com$/, bot: true, stripCookies: false },
    { re: /(^|\.)ft\.com$|(^|\.)bloomberg\.com$/, bot: true, stripCookies: false },
    { re: /(^|\.)nytimes\.com$|(^|\.)washingtonpost\.com$/, bot: true, stripCookies: true },
    { re: /(^|\.)medium\.com$/, bot: false, stripCookies: true }
  ];

  var matchedRule = null;
  for (var r = 0; r < RULES.length; r++) {
    if (RULES[r].re.test(host)) { matchedRule = RULES[r]; break; }
  }

  // Always run lightweight CSS unhide on BPC-matched sites or test.html
  if (matchedRule || location.pathname === '/test.html') {
    var st = document.createElement('style');
    st.id = 'nm-bpc-crx-css';
    st.textContent = 'html, body { overflow: visible !important; position: static !important; height: auto !important; } ' +
      '.zephr-modal, .tp-modal, .tp-backdrop, .regwall, .paywall-overlay, [class*="zephr-wall"], [id*="piano-"] { display: none !important; } ' +
      '[amp-access][amp-access-hide] { display: block !important; visibility: visible !important; opacity: 1 !important; }';
    (document.head || document.documentElement).appendChild(st);
  }

  if (matchedRule && matchedRule.stripCookies) {
    try {
      var cookies = (document.cookie || '').split(';');
      for (var c = 0; c < cookies.length; c++) {
        var eq = cookies[c].indexOf('=');
        var cname = (eq > -1 ? cookies[c].slice(0, eq) : cookies[c]).replace(/^\s+|\s+$/g, '');
        if (/meter|count|piano|tp_|zephr|paywall|sub|free|article/i.test(cname)) {
          document.cookie = cname + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
        }
      }
    } catch (e) {}
  }

  function unhideDom() {
    var hiddenAmp = document.querySelectorAll('[amp-access-hide]');
    for (var i = 0; i < hiddenAmp.length; i++) {
      hiddenAmp[i].removeAttribute('amp-access-hide');
      hiddenAmp[i].style.setProperty('display', 'block', 'important');
    }
    var walls = document.querySelectorAll('.zephr-modal, .tp-modal, .tp-backdrop, .regwall, .paywall-overlay');
    for (var j = 0; j < walls.length; j++) {
      walls[j].style.setProperty('display', 'none', 'important');
    }
  }
  unhideDom();
  if (window.JM && window.JM.observe && (matchedRule || location.pathname === '/test.html')) {
    window.JM.observe(document.documentElement, { childList: true, subtree: true }, unhideDom);
  }

  function extractFromHtml(html) {
    var doc = null;
    try { doc = new DOMParser().parseFromString(html, 'text/html'); } catch (e) { return ''; }
    if (!doc) return '';
    var scripts = doc.querySelectorAll('script[type="application/ld+json"]');
    for (var i = 0; i < scripts.length; i++) {
      try {
        var d = JSON.parse(scripts[i].textContent || '');
        var arr = d && d.length ? d : (d && d['@graph'] ? d['@graph'] : [d]);
        for (var k = 0; k < arr.length; k++) {
          if (arr[k] && typeof arr[k].articleBody === 'string' && arr[k].articleBody.length > 400) {
            return arr[k].articleBody;
          }
        }
      } catch (e) {}
    }
    var art = doc.querySelector('article, .articlebodycontent, .story-details, #content-body, main');
    return art ? (art.innerText || '') : '';
  }

  function fetchViaBot(btn) {
    var gmXhr = (typeof GM !== 'undefined' && GM.xmlHttpRequest) ? GM.xmlHttpRequest : (typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null);
    if (!gmXhr) {
      location.href = 'http://192.168.1.1:8090/cgi-bin/read?url=' + encodeURIComponent(location.href) + '&mode=bot';
      return;
    }
    if (btn) btn.textContent = 'Fetching (Bot)...';
    gmXhr({
      method: 'GET',
      url: location.href,
      anonymous: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
        'Referer': 'https://www.google.com/'
      },
      onload: function(res) {
        var text = (res && res.responseText) ? extractFromHtml(res.responseText) : '';
        if (text && text.length > 350 && !document.getElementById('nm-bpc-crx-body')) {
          var box = document.createElement('div');
          box.id = 'nm-bpc-crx-body';
          box.style.cssText = 'margin:16px auto;max-width:72ch;padding:18px;background:#fff;color:#0f172a;border:2px solid #0284c7;border-radius:10px;line-height:1.7;font-size:1.05rem;';
          var h = document.createElement('h3');
          h.textContent = 'Unlocked via BPC CRX (Googlebot)';
          h.style.marginTop = '0';
          box.appendChild(h);
          var paras = text.split(/\n+/);
          for (var p = 0; p < paras.length; p++) {
            var t = paras[p].replace(/\s+/g, ' ').trim();
            if (t) {
              var pe = document.createElement('p');
              pe.textContent = t;
              box.appendChild(pe);
            }
          }
          var target = document.querySelector('article, main') || document.body;
          if (target) target.insertBefore(box, target.firstChild);
          if (btn) btn.textContent = 'BPC: Unlocked';
        } else {
          location.href = 'http://192.168.1.1:8090/cgi-bin/read?url=' + encodeURIComponent(location.href) + '&mode=bot';
        }
      },
      onerror: function() {
        location.href = 'http://192.168.1.1:8090/cgi-bin/read?url=' + encodeURIComponent(location.href) + '&mode=bot';
      }
    });
  }

  function attachBpcBtn() {
    var hostEl = document.getElementById('jm-host');
    var root = (hostEl && hostEl.shadowRoot) ? hostEl.shadowRoot : hostEl;
    var bar = root ? root.querySelector('.jm-bar') : null;
    if (bar && !bar.querySelector('#nm-bpc-crx-btn')) {
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'nm-bpc-crx-btn';
      b.className = 'jm-btn';
      b.textContent = '\uD83D\uDD13 BPC CRX Unlock';
      b.onclick = function() { fetchViaBot(b); };
      bar.appendChild(b);
    }
  }
  attachBpcBtn();
  setTimeout(attachBpcBtn, 500);
})();
