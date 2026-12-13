// ==UserScript==
// @name         Public PDF Link & Embed Detector (Inline + Batch ZIP)
// @namespace    https://local.netmonkey/userscripts
// @version      1.1.0
// @description  Adds an inline download button beside every public PDF link/embed and a floating selector panel to download chosen PDFs together as a single .zip file.
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      *
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self) return;

  function resolvePdfUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('mailto:')) return '';

    try {
      const abs = new URL(trimmed, location.href).href;
      if (/docs\.google\.com\/(gview|viewer)/i.test(abs) || /viewer\.html/i.test(abs)) {
        const u = new URL(abs);
        const inner = u.searchParams.get('url') || u.searchParams.get('file');
        if (inner && /\.pdf(\?|$|#)/i.test(inner)) {
          return new URL(inner, location.href).href;
        }
      }
      if (/\.pdf(\?|$|#)/i.test(abs)) return abs;
    } catch (e) {}
    return '';
  }

  function safeFileName(rawName, url, idx) {
    let base = (rawName || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!base || base === 'Embedded PDF') {
      try {
        base = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
      } catch (e) {}
    }
    base = (base || ('document_' + (idx + 1))).replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 80);
    if (!/\.pdf$/i.test(base)) base += '.pdf';
    return base;
  }

  function fetchBytes(url) {
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET',
          url: url,
          responseType: 'arraybuffer',
          timeout: 30000,
          onload: res => {
            if (res.status >= 200 && res.status < 300 && res.response) {
              resolve(new Uint8Array(res.response));
            } else {
              reject(new Error('HTTP ' + res.status));
            }
          },
          onerror: () => reject(new Error('Network error')),
          ontimeout: () => reject(new Error('Timeout'))
        });
      });
    }
    return fetch(url).then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(b => new Uint8Array(b));
  }

  // Minimal zero-dependency STORE (method 0) ZIP archive builder
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZip(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    files.forEach(file => {
      const nameBytes = enc.encode(file.name);
      const data = file.data;
      const crc = crc32(data);

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(8, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);

      localParts.push(lh, data);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(10, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      centralParts.push(ch);
      offset += lh.length + data.length;
    });

    const centralSize = centralParts.reduce((s, a) => s + a.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
  }

  function injectInlineBadge(el, url, name) {
    if (!el || !el.parentNode || el.dataset.nmPdfMarked === '1') return;
    if (el.closest('#nm-pdf-detector')) return;
    el.dataset.nmPdfMarked = '1';

    const badge = document.createElement('a');
    badge.href = url;
    badge.target = '_blank';
    badge.rel = 'noopener noreferrer';
    badge.download = name;
    badge.textContent = 'PDF';
    badge.title = 'Direct PDF: ' + url;
    badge.style.cssText = 'display:inline-block;margin-left:6px;padding:2px 7px;background:#0f766e;color:#ffffff;border:1px solid #5eead4;border-radius:999px;font-size:11px;font-weight:700;text-decoration:none;vertical-align:middle;line-height:1.3;';

    if (el.nextSibling) el.parentNode.insertBefore(badge, el.nextSibling);
    else el.parentNode.appendChild(badge);
  }

  function scanPagePdfs() {
    const found = new Map();

    function add(url, label, el) {
      const clean = resolvePdfUrl(url);
      if (!clean) return;
      const name = safeFileName(label, clean, found.size);
      if (el) injectInlineBadge(el, clean, name);
      if (!found.has(clean)) {
        found.set(clean, { url: clean, name });
      }
    }

    document.querySelectorAll('a[href], a[data-href], [data-pdf], [data-src]').forEach(el => {
      add(el.getAttribute('href') || el.getAttribute('data-href') || el.getAttribute('data-pdf') || el.getAttribute('data-src'), el.textContent, el);
    });

    document.querySelectorAll('iframe[src], embed[src], object[data]').forEach(el => {
      add(el.getAttribute('src') || el.getAttribute('data'), el.getAttribute('title') || 'Embedded PDF', el);
    });

    if (window.performance && performance.getEntriesByType) {
      performance.getEntriesByType('resource').forEach(r => {
        if (/\.pdf(\?|$)/i.test(r.name)) add(r.name, '', null);
      });
    }

    return Array.from(found.values());
  }

  function renderPanel(items, forceOpen) {
    if (!document.body) return;
    const old = document.getElementById('nm-pdf-detector');
    if (old) old.remove();
    if (!items.length && !forceOpen) return;

    const wrap = document.createElement('div');
    wrap.id = 'nm-pdf-detector';
    wrap.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;';

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.textContent = 'PDFs (' + items.length + ')';
    pill.style.cssText = 'background:#0f766e;color:#fff;border:1px solid #5eead4;border-radius:999px;padding:8px 14px;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,0.25);';

    const panel = document.createElement('div');
    panel.style.cssText = 'width:360px;max-height:420px;display:flex;flex-direction:column;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:12px;padding:12px;box-shadow:0 12px 32px rgba(0,0,0,0.25);';
    panel.style.display = forceOpen ? 'flex' : 'none';
    if (forceOpen) pill.style.display = 'none';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:6px;';
    const title = document.createElement('strong');
    title.textContent = 'Detected PDFs (' + items.length + ')';
    title.style.cssText = 'font-size:13px;flex:1;';
    const selToggle = document.createElement('button');
    selToggle.type = 'button';
    selToggle.textContent = 'All / None';
    selToggle.style.cssText = 'background:#f1f5f9;border:1px solid #cbd5e1;border-radius:6px;padding:2px 7px;font-size:11px;cursor:pointer;font-weight:600;';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'X';
    closeBtn.style.cssText = 'background:#f1f5f9;border:1px solid #cbd5e1;border-radius:6px;padding:2px 7px;font-size:12px;cursor:pointer;';
    head.appendChild(title);
    if (items.length) head.appendChild(selToggle);
    head.appendChild(closeBtn);
    panel.appendChild(head);

    const listBox = document.createElement('div');
    listBox.style.cssText = 'overflow:auto;max-height:260px;margin-bottom:8px;';
    const checkboxes = [];

    if (!items.length) {
      const empty = document.createElement('div');
      empty.textContent = 'No public PDF links or embeds found on this page.';
      empty.style.cssText = 'font-size:12px;color:#64748b;';
      listBox.appendChild(empty);
    } else {
      items.forEach(item => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;margin:5px 0;padding:6px 8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:7px;';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = true;
        cb.style.cssText = 'cursor:pointer;flex:0 0 auto;';
        checkboxes.push({ cb, item });

        const link = document.createElement('a');
        link.href = item.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.download = item.name;
        link.textContent = item.name;
        link.style.cssText = 'flex:1;font-size:12px;font-weight:600;color:#0f766e;text-decoration:none;word-break:break-word;';

        const openBtn = document.createElement('a');
        openBtn.href = item.url;
        openBtn.target = '_blank';
        openBtn.rel = 'noopener noreferrer';
        openBtn.download = item.name;
        openBtn.textContent = 'Save';
        openBtn.style.cssText = 'font-size:11px;font-weight:700;padding:4px 8px;background:#0f766e;color:#fff;border-radius:5px;text-decoration:none;';

        row.appendChild(cb);
        row.appendChild(link);
        row.appendChild(openBtn);
        listBox.appendChild(row);
      });
    }
    panel.appendChild(listBox);

    if (items.length) {
      const zipBtn = document.createElement('button');
      zipBtn.type = 'button';
      zipBtn.textContent = 'Download Selected as ZIP (' + items.length + ')';
      zipBtn.style.cssText = 'width:100%;padding:8px 12px;border:none;border-radius:8px;background:#0f766e;color:#fff;font-size:12px;font-weight:700;cursor:pointer;';

      const updateZipLabel = () => {
        const count = checkboxes.filter(x => x.cb.checked).length;
        zipBtn.textContent = 'Download Selected as ZIP (' + count + ')';
        zipBtn.disabled = count === 0;
        zipBtn.style.opacity = count === 0 ? '0.5' : '1';
      };

      checkboxes.forEach(x => x.cb.addEventListener('change', updateZipLabel));
      selToggle.onclick = () => {
        const allChecked = checkboxes.every(x => x.cb.checked);
        checkboxes.forEach(x => { x.cb.checked = !allChecked; });
        updateZipLabel();
      };

      zipBtn.onclick = async () => {
        const picked = checkboxes.filter(x => x.cb.checked).map(x => x.item);
        if (!picked.length) return;
        zipBtn.disabled = true;
        const files = [];
        const usedNames = new Set();
        let failed = 0;

        for (let i = 0; i < picked.length; i++) {
          zipBtn.textContent = 'Fetching ' + (i + 1) + ' / ' + picked.length + '...';
          try {
            const bytes = await fetchBytes(picked[i].url);
            let fname = picked[i].name;
            let n = 2;
            while (usedNames.has(fname.toLowerCase())) {
              fname = picked[i].name.replace(/\.pdf$/i, '_' + (n++) + '.pdf');
            }
            usedNames.add(fname.toLowerCase());
            files.push({ name: fname, data: bytes });
          } catch (e) {
            failed++;
          }
        }

        if (files.length) {
          zipBtn.textContent = 'Building ZIP...';
          const blob = buildZip(files);
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'pdfs-' + (location.hostname || 'page') + '.zip';
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            URL.revokeObjectURL(a.href);
            a.remove();
          }, 5000);
        }

        zipBtn.disabled = false;
        zipBtn.textContent = failed
          ? ('Done (' + files.length + ' zipped, ' + failed + ' failed)')
          : ('Zipped ' + files.length + ' PDF(s)!');
        setTimeout(updateZipLabel, 2500);
      };

      panel.appendChild(zipBtn);
    }

    wrap.appendChild(pill);
    wrap.appendChild(panel);
    document.body.appendChild(wrap);

    pill.onclick = () => { panel.style.display = 'flex'; pill.style.display = 'none'; };
    closeBtn.onclick = () => { panel.style.display = 'none'; pill.style.display = 'inline-block'; };
  }

  function runScan(forceOpen) {
    renderPanel(scanPagePdfs(), forceOpen);
  }

  runScan(false);
  setTimeout(() => { if (!document.getElementById('nm-pdf-detector')) runScan(false); }, 1800);

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Scan Page for Embedded PDFs', () => runScan(true));
  }
})();
