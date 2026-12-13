// ==UserScript==
// @name         BPC Custom Rule Generator (Any Domain)
// @namespace    https://local.netmonkey/userscripts
// @version      1.0.0
// @description  Inspects the current webpage and generates a Bypass Paywalls Clean (BPC) custom sites JSON rule for any domain.
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @grant        GM_addStyle
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self) return;

  const KNOWN_PAYWALL_VENDORS = [
    { rx: /tinypass\.com/i, regex: '\\.tinypass\\.com' },
    { rx: /piano\.io\/xbuilder\/experience\/execute/i, regex: '\\.piano\\.io\\/xbuilder\\/experience\\/execute' },
    { rx: /piano\.io/i, regex: '\\.piano\\.io' },
    { rx: /poool\.fr/i, regex: '\\.poool\\.fr' },
    { rx: /pelcro\.com/i, regex: 'js\\.pelcro\\.com' },
    { rx: /qiota\.com/i, regex: '\\.qiota\\.com' },
    { rx: /zephr/i, regex: '\\/zephr\\/' },
    { rx: /evolok/i, regex: 'evolok' },
    { rx: /axate\.io/i, regex: '\\.axate\\.io' },
    { rx: /blueconic\.net/i, regex: '\\.blueconic\\.net' },
    { rx: /steadyhq\.com/i, regex: '\\/steadyhq\\.com' },
    { rx: /flip-pay\.com/i, regex: '\\.flip-pay\\.com' },
    { rx: /darwin\.cx/i, regex: '\\.darwin\\.cx' },
    { rx: /omeda\.com/i, regex: '\\.omeda\\.com' },
    { rx: /(paywall|metering|wall-ui)[^/]*\.js/i, regex: null }
  ];

  const PAYWALL_SELECTORS = [
    '[data-testid*="paywall" i]',
    '[id*="paywall" i]',
    '[class*="paywall" i]',
    '[id*="regwall" i]',
    '[class*="regwall" i]',
    '[class*="tp-modal" i]',
    '[class*="tp-backdrop" i]',
    '[class*="piano" i]',
    '[class*="poool" i]',
    '[class*="pelcro" i]',
    '[class*="qiota" i]',
    '[class*="subscription-prompt" i]',
    '[class*="content-gate" i]',
    '[class*="ContentGate" i]',
    '[class*="gated" i]',
    '[class*="locked" i]',
    '[class*="blur" i]'
  ];

  const ARTICLE_SELECTORS = [
    'article[id]',
    'article',
    'main article',
    'div[class*="article-body" i]',
    'div[class*="article__body" i]',
    'div[class*="entry-content" i]',
    'div[class*="story-body" i]',
    'div[class*="post-content" i]',
    'section[class*="article-body" i]',
    'main'
  ];

  function getRootDomain(hostname) {
    const h = (hostname || '').toLowerCase().replace(/^www\./, '');
    const parts = h.split('.');
    if (parts.length <= 2) return h;
    const sld = parts[parts.length - 2];
    const tld = parts[parts.length - 1];
    if (tld.length === 2 && /^(co|com|org|net|gov|edu|ac)$/i.test(sld) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return parts.slice(-2).join('.');
  }

  function toTitleKey(domain) {
    return domain ? domain.charAt(0).toUpperCase() + domain.slice(1) : 'Example.com';
  }

  function buildShortSelector(el) {
    if (!el || !el.tagName) return '';
    const tag = el.tagName.toLowerCase();
    if (el.id && /^[a-zA-Z0-9_-]+$/.test(el.id)) {
      return `${tag}#${el.id}`;
    }
    const testId = el.getAttribute('data-testid');
    if (testId) {
      return `${tag}[data-testid='${testId}']`;
    }
    if (el.classList && el.classList.length) {
      const interesting = Array.from(el.classList).find(c =>
        /(paywall|regwall|wall|gate|lock|blur|article|story|entry|content|post|piano|poool)/i.test(c)
      ) || el.classList[0];
      if (interesting && /^[a-zA-Z0-9_-]+$/.test(interesting)) {
        return `${tag}.${interesting}`;
      }
    }
    return tag;
  }

  function detectPaywallSelectors() {
    const found = [];
    for (const sel of PAYWALL_SELECTORS) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (el.id === 'bpc-gen-modal') continue;
          const s = buildShortSelector(el);
          if (s && !found.includes(s)) found.push(s);
          if (found.length >= 3) return found;
        }
      } catch (e) {}
    }
    return found;
  }

  function detectArticleSelector() {
    for (const sel of ARTICLE_SELECTORS) {
      try {
        const el = document.querySelector(sel);
        if (el && (el.innerText || '').trim().length > 120) {
          return buildShortSelector(el) || sel;
        }
      } catch (e) {}
    }
    return 'article';
  }

  function detectBlockRegex(domain) {
    const urls = new Set();
    document.querySelectorAll('script[src]').forEach(s => urls.add(s.src));
    if (window.performance && performance.getEntriesByType) {
      performance.getEntriesByType('resource').forEach(r => {
        if (r.initiatorType === 'script' || /\.js(\?|$)/i.test(r.name)) urls.add(r.name);
      });
    }

    const matches = [];
    for (const u of urls) {
      for (const v of KNOWN_PAYWALL_VENDORS) {
        if (v.rx.test(u)) {
          if (v.regex) {
            if (!matches.includes(v.regex)) matches.push(v.regex);
          } else {
            try {
              const parsed = new URL(u);
              const escHost = parsed.hostname.replace(/\./g, '\\.');
              const file = parsed.pathname.split('/').pop().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              if (file) {
                const customRx = `${escHost}\\/.+\\/${file}`;
                if (!matches.includes(customRx)) matches.push(customRx);
              }
            } catch (e) {}
          }
        }
      }
    }
    if (!matches.length) return '';
    return matches.length === 1 ? matches[0] : `(${matches.join('|')})`;
  }

  function detectLdJsonBody() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const sc of scripts) {
      try {
        const data = JSON.parse(sc.textContent || '{}');
        const items = Array.isArray(data) ? data : (data['@graph'] || [data]);
        for (const item of items) {
          if (item && typeof item.articleBody === 'string' && item.articleBody.trim().length > 300) {
            return true;
          }
        }
      } catch (e) {}
    }
    return false;
  }

  function detectNextDataBody() {
    const nextEl = document.getElementById('__NEXT_DATA__');
    if (!nextEl) return false;
    const txt = nextEl.textContent || '';
    return txt.length > 500 && /"(body|content|articleBody|paragraphs)"\s*:/.test(txt);
  }

  function detectCsCode(paywallSels) {
    const rules = [];
    const hideList = [];
    const blurList = [];

    for (const sel of paywallSels) {
      if (/blur/i.test(sel)) {
        blurList.push(sel);
      } else {
        hideList.push(sel);
      }
    }

    document.querySelectorAll('[style*="blur" i]').forEach(el => {
      const s = buildShortSelector(el);
      if (s && !blurList.includes(s)) blurList.push(s);
    });

    if (blurList.length) {
      rules.push({ cond: blurList.slice(0, 3).join(','), rm_attrib: 'class|style' });
    }
    if (hideList.length) {
      rules.push({ hide_elem: hideList.slice(0, 4).join(',') });
    }

    const htmlStyle = getComputedStyle(document.documentElement);
    const bodyStyle = document.body ? getComputedStyle(document.body) : null;
    if (htmlStyle.overflow === 'hidden' || (bodyStyle && bodyStyle.overflow === 'hidden')) {
      rules.push({ cond: 'html,body', set_attrib: 'style|overflow: visible !important' });
    }

    return rules.length ? JSON.stringify(rules) : '';
  }

  function generateRuleObject(opts) {
    const domain = getRootDomain(location.hostname);
    const key = toTitleKey(domain);
    const paywallSels = detectPaywallSelectors();
    const articleSel = detectArticleSelector();
    const paywallSel = paywallSels[0] || 'div[class*="paywall"]';

    const entry = {
      allow_cookies: 1,
      domain: domain
    };

    const blockRegex = detectBlockRegex(domain);
    if (blockRegex) entry.block_regex = blockRegex;

    const csCode = detectCsCode(paywallSels);
    if (csCode) entry.cs_code = csCode;

    if (opts.cs_block) entry.cs_block = 1;
    if (opts.remove_cookies) {
      delete entry.allow_cookies;
      entry.remove_cookies = 1;
    }
    if (opts.cs_clear_lclstrg) entry.cs_clear_lclstrg = 1;
    if (opts.useragent) entry.useragent = 'googlebot';

    if (detectLdJsonBody()) {
      entry.ld_json = `${paywallSel}|${articleSel}`;
    } else if (detectNextDataBody()) {
      entry.ld_json_next = `${paywallSel}|${articleSel}`;
    } else if (opts.add_ext_link) {
      entry.add_ext_link = `${paywallSel}|${articleSel}`;
      entry.add_ext_link_type = 'google_search_tool';
    }

    // Sort keys alphabetically to match BPC sites_updated.json style
    const sorted = {};
    Object.keys(entry).sort().forEach(k => { sorted[k] = entry[k]; });
    return { key, entry: sorted };
  }

  function showGeneratorModal() {
    const existing = document.getElementById('bpc-gen-modal');
    if (existing) existing.remove();

    GM_addStyle(`
      #bpc-gen-modal {
        position: fixed; inset: 0; z-index: 2147483647;
        background: rgba(15, 23, 42, 0.55);
        display: flex; align-items: center; justify-content: center;
        font-family: system-ui, -apple-system, sans-serif;
      }
      #bpc-gen-card {
        background: #ffffff; color: #0f172a; width: min(680px, 94vw);
        border-radius: 12px; padding: 18px; box-shadow: 0 20px 45px rgba(0,0,0,0.28);
        border: 1px solid #cbd5e1;
      }
      #bpc-gen-card h3 { margin: 0 0 8px; font-size: 16px; }
      #bpc-gen-opts { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 10px; font-size: 13px; }
      #bpc-gen-opts label { display: flex; align-items: center; gap: 5px; cursor: pointer; }
      #bpc-gen-out {
        width: 100%; height: 260px; font-family: ui-monospace, Consolas, monospace;
        font-size: 12px; padding: 10px; border: 1px solid #cbd5e1; border-radius: 8px;
        background: #f8fafc; color: #0f172a; box-sizing: border-box;
      }
      #bpc-gen-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; justify-content: flex-end; }
      #bpc-gen-actions button {
        padding: 7px 13px; border-radius: 7px; border: 1px solid #cbd5e1;
        background: #f1f5f9; color: #0f172a; font-size: 13px; cursor: pointer; font-weight: 600;
      }
      #bpc-gen-actions button.primary { background: #2563eb; color: #fff; border-color: #2563eb; }
    `);

    const modal = document.createElement('div');
    modal.id = 'bpc-gen-modal';
    modal.innerHTML = `
      <div id="bpc-gen-card">
        <h3>BPC Custom Site Rule Generator</h3>
        <div id="bpc-gen-opts">
          <label><input type="checkbox" id="bpc-opt-ua"> useragent: googlebot</label>
          <label><input type="checkbox" id="bpc-opt-rmc"> remove_cookies</label>
          <label><input type="checkbox" id="bpc-opt-csb"> cs_block</label>
          <label><input type="checkbox" id="bpc-opt-ls"> cs_clear_lclstrg</label>
          <label><input type="checkbox" id="bpc-opt-ext" checked> add_ext_link fallback</label>
        </div>
        <textarea id="bpc-gen-out" spellcheck="false"></textarea>
        <div id="bpc-gen-actions">
          <button id="bpc-copy-entry">Copy Entry (for sites_updated.json)</button>
          <button id="bpc-copy-full" class="primary">Copy Full JSON</button>
          <button id="bpc-close">Close</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const out = document.getElementById('bpc-gen-out');
    function refresh() {
      const opts = {
        useragent: document.getElementById('bpc-opt-ua').checked,
        remove_cookies: document.getElementById('bpc-opt-rmc').checked,
        cs_block: document.getElementById('bpc-opt-csb').checked,
        cs_clear_lclstrg: document.getElementById('bpc-opt-ls').checked,
        add_ext_link: document.getElementById('bpc-opt-ext').checked
      };
      const res = generateRuleObject(opts);
      const wrapped = {};
      wrapped[res.key] = res.entry;
      out.value = JSON.stringify(wrapped, null, 2);
    }

    modal.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.addEventListener('change', refresh));
    refresh();

    function copyText(txt, btn) {
      if (typeof GM_setClipboard === 'function') {
        GM_setClipboard(txt, 'text');
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(txt);
      }
      const orig = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = orig; }, 1200);
    }

    document.getElementById('bpc-copy-full').onclick = function () {
      copyText(out.value, this);
    };
    document.getElementById('bpc-copy-entry').onclick = function () {
      const trimmed = out.value.replace(/^\{\s*\n/, '').replace(/\n\}\s*$/, '');
      copyText(trimmed, this);
    };
    document.getElementById('bpc-close').onclick = () => modal.remove();
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  }

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Generate BPC Custom Rule (JSON)', showGeneratorModal);
  }

  window.addEventListener('keydown', e => {
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'b') {
      showGeneratorModal();
    }
  });
})();
