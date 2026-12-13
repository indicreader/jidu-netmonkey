// ==UserScript==
// @name         Book Metadata Mapper & EPUB/PDF Finder
// @namespace    https://local.netmonkey/userscripts
// @version      1.2.0
// @description  Extracts book title, author, and ISBN from ecommerce/book pages and opens quick searches for open-access EPUB/PDF, library, and user-configured sources.
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

(function () {
  'use strict';

  if (window.top !== window.self) return;

  function cleanText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function extractFromJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const sc of scripts) {
      try {
        const raw = JSON.parse(sc.textContent || '{}');
        const items = Array.isArray(raw) ? raw : (raw['@graph'] || [raw]);
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const t = String(item['@type'] || '').toLowerCase();
          if (t.includes('book') || item.isbn) {
            let author = '';
            if (typeof item.author === 'string') author = item.author;
            else if (Array.isArray(item.author) && item.author[0]) author = item.author[0].name || item.author[0];
            else if (item.author && item.author.name) author = item.author.name;
            return {
              title: cleanText(item.name || ''),
              author: cleanText(author),
              isbn: cleanText(Array.isArray(item.isbn) ? item.isbn[0] : (item.isbn || '')).replace(/[^0-9Xx]/g, '')
            };
          }
        }
      } catch (e) {}
    }
    return null;
  }

  function extractIsbnFromPage() {
    const text = (document.body && document.body.innerText) ? document.body.innerText.slice(0, 60000) : '';
    const m13 = text.match(/ISBN(?:-13)?\s*[:#\s]*?(97[89][-\s]?\d{1,5}[-\s]?\d{1,7}[-\s]?\d{1,7}[-\s]?\d)/i);
    if (m13) return m13[1].replace(/[-\s]/g, '');
    const m10 = text.match(/ISBN(?:-10)?\s*[:#\s]*?(\d{9}[\dXx])/i);
    if (m10) return m10[1];
    return '';
  }

  function findTitleElement() {
    return (
      document.querySelector('#productTitle') ||
      document.querySelector('#ebooksProductTitle') ||
      document.querySelector('h1[data-testid="bookTitle"]') ||
      document.querySelector('h1[itemprop="name"]') ||
      document.querySelector('span.VU-ZEz') ||
      document.querySelector('span.B_NuCI') ||
      document.querySelector('h1')
    );
  }

  function detectBook() {
    const titleEl = findTitleElement();
    const ld = extractFromJsonLd();
    if (ld && (ld.title || ld.isbn)) {
      if (!ld.isbn) ld.isbn = extractIsbnFromPage();
      ld.titleEl = titleEl;
      return ld;
    }

    const host = location.hostname.toLowerCase();
    const isBookishSite = /(amazon\.|flipkart\.|barnesandnoble\.|bookshop\.|goodreads\.|waterstones\.|indigo\.|kobo\.|books\.google|bookswagon\.|sapnaonline\.|crossword\.)/i.test(host);
    const isbn = extractIsbnFromPage();
    if (!isBookishSite && !isbn) return null;

    let title = '';
    if (titleEl) title = cleanText(titleEl.textContent);

    if (!title) {
      const og = document.querySelector('meta[property="og:title"]');
      if (og) title = cleanText(og.getAttribute('content'));
    }

    let author = '';
    const authEl =
      document.querySelector('#bylineInfo .author a') ||
      document.querySelector('[data-testid="name"]') ||
      document.querySelector('[itemprop="author"] [itemprop="name"]') ||
      document.querySelector('[itemprop="author"]');
    if (authEl) author = cleanText(authEl.textContent);

    if (!title) return null;
    title = title.replace(/\s*\((Paperback|Hardcover|Kindle Edition|Board book|Audio CD)\)\s*$/i, '').trim();
    return { title, author, isbn, titleEl };
  }

  function getCustomSources() {
    if (typeof GM_getValue === 'function') {
      try {
        const list = GM_getValue('nm_custom_book_sources', []);
        return Array.isArray(list) ? list : [];
      } catch (e) {}
    }
    return [];
  }

  function saveCustomSources(list) {
    if (typeof GM_setValue === 'function') {
      GM_setValue('nm_custom_book_sources', list);
    }
  }

  function fillTemplate(tpl, book) {
    const q = encodeURIComponent([book.title, book.author].filter(Boolean).join(' '));
    return String(tpl || '')
      .replace(/\{title\}/gi, encodeURIComponent(book.title || ''))
      .replace(/\{author\}/gi, encodeURIComponent(book.author || ''))
      .replace(/\{isbn\}/gi, encodeURIComponent(book.isbn || ''))
      .replace(/\{query\}/gi, q);
  }

  function buildLinks(book) {
    const q = encodeURIComponent([book.title, book.author].filter(Boolean).join(' '));
    const qTitle = encodeURIComponent(book.title);
    const isbn = encodeURIComponent(book.isbn || '');

    const links = [
      {
        label: 'Open Library / Internet Archive',
        url: isbn ? `https://openlibrary.org/isbn/${isbn}` : `https://openlibrary.org/search?q=${q}`
      },
      {
        label: 'Project Gutenberg (Public Domain)',
        url: `https://www.gutenberg.org/ebooks/search/?query=${qTitle}`
      },
      {
        label: 'Standard Ebooks (EPUB)',
        url: `https://standardebooks.org/ebooks?query=${qTitle}`
      },
      {
        label: 'DOAB (Open Access PDF/EPUB)',
        url: `https://directory.doabooks.org/discover?query=${qTitle}`
      },
      {
        label: 'WorldCat (Local Libraries)',
        url: isbn ? `https://search.worldcat.org/search?q=bn:${isbn}` : `https://search.worldcat.org/search?q=${q}`
      },
      {
        label: 'Google Web PDF Search',
        url: `https://www.google.com/search?q=${encodeURIComponent(`"${book.title}" ${book.author ? `"${book.author}" ` : ''}filetype:pdf`)}`
      },
      {
        label: 'Google Web EPUB Search',
        url: `https://www.google.com/search?q=${encodeURIComponent(`"${book.title}" ${book.author ? `"${book.author}" ` : ''}filetype:epub`)}`
      }
    ];

    getCustomSources().forEach((src, idx) => {
      if (src && src.label && src.template) {
        links.push({ label: src.label, url: fillTemplate(src.template, book), customIdx: idx });
      }
    });

    return links;
  }

  function renderWidget(book, forceOpen) {
    if (!document.body) return;
    const oldPill = document.getElementById('nm-bf-inline-wrap');
    if (oldPill) oldPill.remove();
    const old = document.getElementById('nm-book-finder');
    if (old) old.remove();

    const wrap = document.createElement('div');
    wrap.id = 'nm-book-finder';
    wrap.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;';

    const pill = document.createElement('button');
    pill.id = 'nm-bf-pill';
    pill.type = 'button';
    pill.textContent = 'Find EPUB / PDF';
    pill.style.cssText = 'background:#1d4ed8;color:#fff;border:1px solid #93c5fd;border-radius:999px;padding:4px 12px;font-size:12px;font-weight:700;cursor:pointer;vertical-align:middle;margin-left:8px;box-shadow:0 2px 8px rgba(0,0,0,0.2);';

    const panel = document.createElement('div');
    panel.id = 'nm-bf-panel';
    panel.style.cssText = 'width:320px;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:12px;padding:14px;box-shadow:0 12px 32px rgba(0,0,0,0.25);';
    panel.style.display = forceOpen ? 'block' : 'none';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;';
    const hTitle = document.createElement('span');
    hTitle.textContent = 'Book Mapper';
    hTitle.style.cssText = 'font-size:13px;font-weight:700;';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'X';
    closeBtn.style.cssText = 'background:#f1f5f9;border:1px solid #cbd5e1;border-radius:6px;padding:2px 7px;font-size:12px;cursor:pointer;color:#334155;';
    head.appendChild(hTitle);
    head.appendChild(closeBtn);

    const meta = document.createElement('div');
    meta.style.cssText = 'font-size:12px;color:#475569;margin-bottom:10px;line-height:1.4;';
    const mTitle = document.createElement('strong');
    mTitle.textContent = book.title;
    mTitle.style.cssText = 'color:#0f172a;display:block;font-size:13px;margin-bottom:2px;';
    meta.appendChild(mTitle);
    if (book.author) {
      const mAuth = document.createElement('div');
      mAuth.textContent = 'Author: ' + book.author;
      meta.appendChild(mAuth);
    }
    const mIsbn = document.createElement('div');
    mIsbn.textContent = book.isbn ? ('ISBN: ' + book.isbn) : 'ISBN: not detected';
    meta.appendChild(mIsbn);

    const linksBox = document.createElement('div');
    function renderLinks() {
      while (linksBox.firstChild) linksBox.removeChild(linksBox.firstChild);
      buildLinks(book).forEach(l => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:5px 0;';
        const a = document.createElement('a');
        a.href = l.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = l.label;
        a.style.cssText = 'flex:1;display:block;padding:7px 10px;border-radius:7px;background:#f8fafc;border:1px solid #e2e8f0;color:#1d4ed8;text-decoration:none;font-size:12px;font-weight:600;';
        row.appendChild(a);
        if (typeof l.customIdx === 'number') {
          const del = document.createElement('button');
          del.type = 'button';
          del.textContent = 'X';
          del.title = 'Remove custom source';
          del.style.cssText = 'background:#fee2e2;color:#b91c1c;border:1px solid #fecaca;border-radius:6px;padding:6px 8px;font-size:11px;font-weight:700;cursor:pointer;';
          del.onclick = () => {
            const cur = getCustomSources();
            cur.splice(l.customIdx, 1);
            saveCustomSources(cur);
            renderLinks();
          };
          row.appendChild(del);
        }
        linksBox.appendChild(row);
      });
    }
    renderLinks();

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.textContent = '+ Add Custom Source';
    addBtn.style.cssText = 'width:100%;margin-top:8px;padding:7px 10px;border-radius:7px;border:1px dashed #94a3b8;background:#f1f5f9;color:#0f172a;font-size:12px;font-weight:600;cursor:pointer;';
    addBtn.onclick = () => {
      const label = (window.prompt('Source name (e.g. Local Calibre / University Library):') || '').trim();
      if (!label) return;
      const tpl = (window.prompt('URL template using {query}, {title}, {author}, or {isbn}:\nExample: https://example.org/search?q={query}', 'https://example.org/search?q={query}') || '').trim();
      if (!tpl || !/^https?:\/\//i.test(tpl)) {
        window.alert('Please enter a valid http:// or https:// URL template.');
        return;
      }
      const cur = getCustomSources();
      cur.push({ label, template: tpl });
      saveCustomSources(cur);
      renderLinks();
    };

    panel.appendChild(head);
    panel.appendChild(meta);
    panel.appendChild(linksBox);
    panel.appendChild(addBtn);
    wrap.appendChild(panel);
    document.body.appendChild(wrap);

    if (book.titleEl && book.titleEl.parentNode) {
      const inlineWrap = document.createElement('span');
      inlineWrap.id = 'nm-bf-inline-wrap';
      inlineWrap.appendChild(pill);
      if (book.titleEl.nextSibling) {
        book.titleEl.parentNode.insertBefore(inlineWrap, book.titleEl.nextSibling);
      } else {
        book.titleEl.parentNode.appendChild(inlineWrap);
      }
    } else {
      wrap.appendChild(pill);
    }

    pill.onclick = () => {
      panel.style.display = (panel.style.display === 'none') ? 'block' : 'none';
    };
    closeBtn.onclick = () => { panel.style.display = 'none'; };
  }

  let lastUrl = location.href;
  function tryMount(forceOpen) {
    const detected = detectBook();
    if (detected) {
      renderWidget(detected, !!forceOpen);
      return true;
    }
    return false;
  }

  tryMount(false);
  setTimeout(() => { if (!document.getElementById('nm-book-finder')) tryMount(false); }, 1500);
  setTimeout(() => { if (!document.getElementById('nm-book-finder')) tryMount(false); }, 3500);

  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      const old = document.getElementById('nm-book-finder');
      if (old) old.remove();
      setTimeout(() => tryMount(false), 1000);
    }
  }, 1500);

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Map Current Page as Book (EPUB/PDF Finder)', () => {
      const book = detectBook() || {
        title: cleanText(document.title.split('|')[0].split(':')[0]),
        author: '',
        isbn: extractIsbnFromPage()
      };
      renderWidget(book, true);
    });
  }
})();
