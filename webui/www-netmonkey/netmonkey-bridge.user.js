// ==UserScript==
// @name         NetMonkey HTTPS Bridge
// @namespace    http://192.168.1.1:8090/
// @version      1.0.3
// @description  Runs your active NetMonkey router plugins on HTTPS websites (managed from http://192.168.1.1:8090).
// @match        *://*/*
// @exclude      *://192.168.1.1/*
// @run-at       document-idle
// @grant        unsafeWindow
// @grant        GM_addElement
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_openInTab
// @grant        GM_setClipboard
// @connect      *
// ==/UserScript==
(function() {
  'use strict';
  if (window.top !== window.self) return;
  if (location.protocol !== 'https:') return;

  GM_xmlhttpRequest({
    method: 'GET',
    url: 'http://192.168.1.1:8090/netmonkey-bundle.js?t=' + Math.floor(Date.now() / 30000),
    timeout: 10000,
    onload: function(res) {
      if (res.status !== 200 || !res.responseText) {
        console.warn('[NetMonkey Bridge] HTTP', res.status);
        return;
      }
      try {
        (new Function(res.responseText))();
        console.log('[NetMonkey Bridge] Executed bundle (' + res.responseText.length + ' bytes)');
      } catch (e) {
        console.warn('[NetMonkey Bridge] Sandbox exec failed, trying GM_addElement:', e);
        try {
          if (typeof GM_addElement === 'function') {
            GM_addElement('script', { textContent: '(function(){' + res.responseText + '})();' });
          }
        } catch (e2) {
          console.error('[NetMonkey Bridge] Fallback failed:', e2);
        }
      }
    },
    onerror: function(err) {
      console.error('[NetMonkey Bridge] Fetch error:', err);
    }
  });
})();
