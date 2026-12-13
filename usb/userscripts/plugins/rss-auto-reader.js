/* Plugin: rss-auto-reader.js (ES5 Safe, Vivaldi-Style RSS Auto-Detector & In-Place Reader) */
(function() {
  if (window.top !== window.self) return;
  var API_URL = "http://192.168.1.1:8090/cgi-bin/api.sh?action=rss_fetch&url=";
  var AUTO_KEY = "nm_rss_autoreload";

  function discoverFeeds() {
    var sel = 'link[rel="alternate"][type*="rss"], link[rel="alternate"][type*="atom"], link[type="application/rss+xml"], link[type="application/atom+xml"]';
    var nodes = document.querySelectorAll(sel);
    var list = [], seen = {};
    function pushFeed(raw, title) {
      if (!raw) return;
      var abs = raw;
      try { abs = new URL(raw, location.href).href; } catch (e) {}
      if (!/^https?:\/\//i.test(abs) || seen[abs]) return;
      seen[abs] = true;
      list.push({ url: abs, title: title || abs, isComments: /\/comments\/feed\/?/i.test(abs) });
    }
    for (var i = 0; i < nodes.length; i++) {
      pushFeed(nodes[i].getAttribute("href"), nodes[i].getAttribute("title"));
    }
    if (!list.length) {
      var links = document.querySelectorAll('a[href*="feeder"], a[href*="/feed"], a[href*="/rss"], a[href$=".rss"], a[href$=".xml"], a[href*="atom.xml"]');
      for (var j = 0; j < links.length; j++) {
        pushFeed(links[j].getAttribute("href"), (links[j].textContent || "").trim());
      }
    }
    list.sort(function(a, b) { return (a.isComments ? 1 : 0) - (b.isComments ? 1 : 0); });
    return list;
  }

  if (location.hostname === "192.168.1.1" && location.pathname !== "/test.html") return;
  var feeds = discoverFeeds();

  function esc(s) {
    return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }

  function renderReader(feedUrl, data) {
    var items = (data && data.items) ? data.items : [];
    var selectHtml = "";
    if (feeds.length > 1) {
      selectHtml = '<select id="nm-rss-sel" style="padding:4px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;color:#111;max-width:260px;">';
      for (var i = 0; i < feeds.length; i++) {
        var selAttr = (feeds[i].url === feedUrl) ? " selected" : "";
        selectHtml += '<option value="' + esc(feeds[i].url) + '"' + selAttr + ">" + esc(feeds[i].title) + "</option>";
      }
      selectHtml += "</select>";
    }
    var cards = "";
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      var bodyHtml = esc(it.body || "").replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br>");
      cards += '<article style="border-bottom:1px solid #e2e8f0;padding:18px 0;">' +
        '<h2 style="margin:0 0 6px;font-size:1.25rem;line-height:1.35;"><a href="' + esc(it.link || "#") + '" target="_blank" rel="noopener" style="color:#0f172a;text-decoration:none;">' + esc(it.title) + "</a></h2>" +
        (it.pubDate ? '<div style="font-size:0.82rem;color:#64748b;margin-bottom:10px;">' + esc(it.pubDate) + "</div>" : "") +
        '<div style="font-size:1rem;line-height:1.65;color:#111111;"><p>' + (bodyHtml || "No summary provided.") + "</p></div>" +
        (it.link ? '<a href="' + esc(it.link) + '" target="_blank" rel="noopener" style="font-size:0.85rem;color:#0284c7;">Read original &rarr;</a>' : "") +
        "</article>";
    }
    if (!cards) cards = "<p>No articles found in this feed.</p>";

    document.documentElement.style.background = "#ffffff";
    document.body.style.cssText = "margin:0;padding:20px 16px;background:#ffffff;color:#111111;font-family:Georgia,serif;";
    document.body.innerHTML =
      '<div style="max-width:68ch;margin:0 auto;">' +
      '<header style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;border-bottom:2px solid #111;padding-bottom:12px;margin-bottom:16px;font-family:system-ui,sans-serif;">' +
      '<div><div style="font-size:0.75rem;text-transform:uppercase;color:#64748b;font-weight:700;">RSS Reader</div>' +
      '<h1 style="margin:2px 0 0;font-size:1.35rem;color:#111;">' + esc(data.feedTitle || "Feed") + "</h1></div>" +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">' + selectHtml +
      '<button id="nm-rss-orig" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;color:#111;cursor:pointer;font-weight:600;">&#8617; Original Page</button>' +
      "</div></header>" + cards + "</div>";

    var origBtn = document.getElementById("nm-rss-orig");
    if (origBtn) origBtn.onclick = function() { location.reload(); };
    var selEl = document.getElementById("nm-rss-sel");
    if (selEl) selEl.onchange = function() { loadFeed(this.value); };
  }

  function loadFeed(feedUrl, pillBtn) {
    if (pillBtn) pillBtn.textContent = "\u23F3 Loading RSS...";
    var pin = (window.JM && window.JM.getPin) ? window.JM.getPin() : (localStorage.getItem("nm_lan_pin") || "");
    var xhr = new XMLHttpRequest();
    xhr.open("GET", API_URL + encodeURIComponent(feedUrl), true);
    if (pin) xhr.setRequestHeader("Authorization", "Bearer " + pin);
    xhr.onreadystatechange = function() {
      if (xhr.readyState !== 4) return;
      if (xhr.status === 200) {
        try {
          var d = JSON.parse(xhr.responseText);
          if (d && d.ok) { renderReader(feedUrl, d); return; }
        } catch (e) {}
      }
      if (pillBtn) pillBtn.textContent = "\uD83D\uDCF0 RSS View (Err)";
    };
    xhr.send();
  }

  function attachControls() {
    feeds = discoverFeeds();
    var host = document.getElementById("jm-host");
    var root = (host && host.shadowRoot) ? host.shadowRoot : host;
    var bar = root ? root.querySelector(".jm-bar") : null;
    if (!bar) return false;
    if (root.querySelector("#nm-rss-wrap")) return true;

    var wrap = document.createElement("span");
    wrap.id = "nm-rss-wrap";
    wrap.style.cssText = "display:flex;flex-direction:column;gap:4px;width:100%;";

    var copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "jm-btn";
    copyBtn.textContent = feeds.length ? "\uD83D\uDD17 Copy RSS" : "\uD83D\uDD0D Find RSS";
    copyBtn.onclick = function() {
      feeds = discoverFeeds();
      var u = feeds.length ? feeds[0].url : (location.origin + "/feed");
      if (feeds.length && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(u).then(function() {
          copyBtn.textContent = "Copied!";
          setTimeout(function() { copyBtn.textContent = "\uD83D\uDD17 Copy RSS"; }, 1500);
        }, function() { window.prompt("RSS Feed URL:", u); });
      } else {
        window.prompt(feeds.length ? "RSS Feed URL:" : "No <link rel=alternate> feed found. Try common feed URL:", u);
      }
    };

    if (feeds.length) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jm-btn";
      btn.textContent = "\uD83D\uDCF0 RSS View";
      btn.onclick = function() { loadFeed(feeds[0].url, btn); };

      var lbl = document.createElement("label");
      lbl.style.cssText = "display:inline-flex;align-items:center;gap:4px;font-size:11px;color:#334155;cursor:pointer;padding:2px 4px;";
      var chk = document.createElement("input");
      chk.type = "checkbox";
      try { chk.checked = localStorage.getItem(AUTO_KEY) === "1"; } catch (e) {}
      chk.onchange = function() { try { localStorage.setItem(AUTO_KEY, chk.checked ? "1" : "0"); } catch (e) {} };
      lbl.appendChild(chk);
      lbl.appendChild(document.createTextNode("Auto RSS"));

      wrap.appendChild(btn);
      wrap.appendChild(copyBtn);
      wrap.appendChild(lbl);
    } else {
      wrap.appendChild(copyBtn);
    }
    bar.appendChild(wrap);
    return true;
  }

  if (!attachControls()) {
    setTimeout(attachControls, 300);
    setTimeout(attachControls, 900);
  }
  try {
    if (feeds.length && localStorage.getItem(AUTO_KEY) === "1") loadFeed(feeds[0].url, null);
  } catch (e) {}
})();
