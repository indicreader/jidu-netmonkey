/* JIDU6811 Network Monkey - Core Civic/Legal Scanner (ES5 Safe) */
(function() {
  if (window.top !== window.self) return;

  window.JM = window.JM || {};
  window.JM.tripped = window.JM.tripped || [];
  window.JM.apiBase = "http://192.168.1.1:8090/cgi-bin";
  window.JM.getPin = function() {
    var p = "";
    try { p = (localStorage.getItem("nm_lan_pin") || "").trim(); } catch (e) {}
    if (!p) {
      p = (window.prompt("Enter NetMonkey Router PIN:") || "").trim();
      if (p) { try { localStorage.setItem("nm_lan_pin", p); } catch (e) {} }
    }
    return p;
  };

  function isGovPortal() {
    var h = (window.location.hostname || "").toLowerCase();
    return h.slice(-7) === ".gov.in" || h.slice(-7) === ".nic.in";
  }

  function applyGovMinimalist() {
    if (!isGovPortal()) return;
    var style = document.createElement("style");
    style.textContent = "marquee, .carousel, .slider, .hero-slider, .minister-banner, .social-embed, .twitter-timeline, iframe[src*='facebook'], iframe[src*='twitter'] { display:none !important; }";
    (document.head || document.documentElement).appendChild(style);
  }

  function extractPdfs() {
    var seen = {};
    var out = [];
    function addUrl(u, label) {
      if (!u) return;
      try { u = new URL(u, window.location.href).href; } catch (e) {}
      if (u.toLowerCase().indexOf(".pdf") === -1) return;
      if (!seen[u]) {
        seen[u] = true;
        out.push({ url: u, label: (label || u.split("/").pop() || "Document.pdf").replace(/\s+/g, " ").trim() });
      }
    }

    function scanRoot(root) {
      if (!root || !root.querySelectorAll) return;
      var links = root.querySelectorAll("a[href], iframe[src], embed[src], object[data]");
      for (var i = 0; i < links.length; i++) {
        var el = links[i];
        addUrl(el.getAttribute("href") || el.getAttribute("src") || el.getAttribute("data"), el.textContent);
        if (el.shadowRoot) scanRoot(el.shadowRoot);
      }
      var all = root.querySelectorAll("*");
      for (var j = 0; j < all.length; j++) {
        if (all[j].shadowRoot) scanRoot(all[j].shadowRoot);
      }
    }

    scanRoot(document);

    var nextEl = document.getElementById("__NEXT_DATA__");
    var rawSources = [nextEl ? nextEl.textContent : "", document.documentElement ? document.documentElement.innerHTML : ""];
    var pdfRe = /https?:\/\/[^\s"'<>\\]+\.pdf(?:\?[^\s"'<>\\]*)?/gi;
    for (var s = 0; s < rawSources.length; s++) {
      var m;
      while ((m = pdfRe.exec(rawSources[s])) !== null) {
        addUrl(m[0], m[0].split("/").pop());
      }
    }
    return out;
  }

  function extractLegalTerms() {
    var text = (document.body && document.body.innerText) ? document.body.innerText : "";
    var patterns = [
      /\bArticle\s+(?:[1-9]\d{0,2}[A-Z]?)\b/g,
      /\b(?:Section|Sec\.?)\s+\d+[A-Z]?\s+(?:of\s+)?(?:IPC|BNS|CrPC|BNSS)\b/gi,
      /\b(?:IPC|BNS|CrPC|BNSS)\s+(?:Section|Sec\.?)\s+\d+[A-Z]?\b/gi,
      /\b(?:First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|Twelfth)\s+Schedule\b/gi,
      /\b\d+(?:st|nd|rd|th)\s+Amendment\b/gi
    ];
    var seen = {};
    var list = [];
    for (var p = 0; p < patterns.length; p++) {
      var re = patterns[p];
      var m;
      while ((m = re.exec(text)) !== null) {
        var term = m[0].replace(/\s+/g, " ").trim();
        if (!seen[term]) {
          seen[term] = true;
          list.push(term);
        }
        if (list.length >= 60) return list;
      }
    }
    return list;
  }

  function cleanTextMode() {
    var kill = document.querySelectorAll("nav, header, footer, aside, .sidebar, .nav, .navbar, .menu, .ads, .advertisement");
    for (var i = 0; i < kill.length; i++) {
      kill[i].style.display = "none";
    }
  }

  function resetSafetyValve() {
    try {
      for (var i = sessionStorage.length - 1; i >= 0; i--) {
        var k = sessionStorage.key(i);
        if (k && k.indexOf("__jm_tripped_") === 0) sessionStorage.removeItem(k);
      }
    } catch (e) {}
    window.location.reload();
  }

  function saveToUsb(url, title) {
    var xhr = new XMLHttpRequest();
    xhr.open("POST", window.JM.apiBase + "/save.sh", true);
    xhr.setRequestHeader("Content-Type", "application/json");
    var pin = window.JM.getPin ? window.JM.getPin() : "";
    if (pin) xhr.setRequestHeader("Authorization", "Bearer " + pin);
    xhr.onreadystatechange = function() {
      if (xhr.readyState === 4) {
        alert(xhr.status === 200 ? "Saved to USB (/mnt/sda1/share/books/)" : "Save failed (HTTP " + xhr.status + ")");
      }
    };
    xhr.send(JSON.stringify({ url: url, title: title || document.title }));
  }

  function mountToolbar() {
    if (document.getElementById("jm-host")) return;
    var host = document.createElement("div");
    host.id = "jm-host";
    host.style.cssText = "position:fixed;top:14px;left:14px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;";

    var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
    var css = "" +
      ".jm-wrap{display:flex;flex-direction:column;align-items:flex-start;}" +
      ".jm-toggle{background:#0f172a;color:#ffffff;border:1px solid #334155;border-radius:999px;padding:7px 14px;cursor:pointer;font-size:12px;font-weight:700;box-shadow:0 4px 14px rgba(15,23,42,0.22);}" +
      ".jm-toggle:hover{background:#1e293b;}" +
      ".jm-bar{background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:10px;padding:8px;display:none;flex-direction:column;gap:5px;align-items:stretch;min-width:195px;max-height:60vh;overflow-y:auto;margin-top:8px;box-shadow:0 6px 20px rgba(15,23,42,0.18);font-size:13px;}" +
      ".jm-bar.open{display:flex;}" +
      ".jm-btn{background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;border-radius:6px;padding:6px 10px;cursor:pointer;font-size:12px;font-weight:600;text-align:left;width:100%;}" +
      ".jm-btn:hover{background:#e2e8f0;}" +
      ".jm-panel{position:fixed;top:58px;left:220px;width:340px;max-width:90vw;max-height:55vh;overflow:auto;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:10px;padding:12px;box-shadow:0 8px 24px rgba(15,23,42,0.2);display:none;font-size:13px;}" +
      "@media (max-width:640px){.jm-panel{left:14px;top:62px;}}" +
      ".jm-pill{display:inline-block;margin:3px;padding:4px 8px;background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;border-radius:999px;text-decoration:none;font-size:12px;}" +
      ".jm-row{padding:6px 0;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;gap:6px;align-items:center;}";

    var styleEl = document.createElement("style");
    styleEl.textContent = css;

    var wrap = document.createElement("div");
    wrap.className = "jm-wrap";

    var panel = document.createElement("div");
    panel.className = "jm-panel";

    var bar = document.createElement("div");
    bar.className = "jm-bar";
    bar.innerHTML =
      '<button class="jm-btn" id="jm-pdf">&#128196; PDFs</button>' +
      '<button class="jm-btn" id="jm-law">&#9878; Legal Terms</button>' +
      '<button class="jm-btn" id="jm-clean">&#10024; Clean Text</button>' +
      '<button class="jm-btn" id="jm-valve">&#9888; Safety Valve (<span id="jm-tc">0</span>)</button>';

    var toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "jm-toggle";
    toggleBtn.id = "jm-toggle";
    toggleBtn.innerHTML = "&#9881; Options &#9662;";
    toggleBtn.onclick = function() {
      var isOpen = bar.classList.toggle("open");
      toggleBtn.innerHTML = isOpen ? "&#9881; Options &#9652;" : "&#9881; Options &#9662;";
      if (!isOpen) panel.style.display = "none";
    };

    wrap.appendChild(toggleBtn);
    wrap.appendChild(bar);
    root.appendChild(styleEl);
    root.appendChild(panel);
    root.appendChild(wrap);
    (document.documentElement || document.body).appendChild(host);

    function updateTripped() {
      var tc = root.querySelector ? root.querySelector("#jm-tc") : document.getElementById("jm-tc");
      if (tc) tc.textContent = String(window.JM.tripped.length);
    }
    updateTripped();
    document.addEventListener("jm:plugin-tripped", updateTripped);

    function q(id) { return root.querySelector ? root.querySelector("#" + id) : document.getElementById(id); }

    q("jm-pdf").onclick = function() {
      var pdfs = extractPdfs();
      panel.style.display = "block";
      if (!pdfs.length) { panel.innerHTML = "<strong>No PDFs detected on this page.</strong>"; return; }
      var html = '<div style="display:flex;justify-content:space-between;margin-bottom:8px;"><strong>PDFs (' + pdfs.length + ')</strong><button class="jm-btn" id="jm-copy-pdfs">Copy All URLs</button></div>';
      for (var i = 0; i < pdfs.length; i++) {
        html += '<div class="jm-row"><a href="' + pdfs[i].url + '" target="_blank" style="color:#0284c7;word-break:break-all;">' + pdfs[i].label + '</a><button class="jm-btn jm-save-pdf" data-u="' + pdfs[i].url + '">Save USB</button></div>';
      }
      panel.innerHTML = html;
      var cpBtn = q("jm-copy-pdfs");
      if (cpBtn) cpBtn.onclick = function() {
        var urls = [];
        for (var k = 0; k < pdfs.length; k++) urls.push(pdfs[k].url);
        if (navigator.clipboard) navigator.clipboard.writeText(urls.join("\n"));
      };
      var svBtns = panel.querySelectorAll(".jm-save-pdf");
      for (var b = 0; b < svBtns.length; b++) {
        svBtns[b].onclick = function() { saveToUsb(this.getAttribute("data-u"), document.title); };
      }
    };

    q("jm-law").onclick = function() {
      var terms = extractLegalTerms();
      panel.style.display = "block";
      if (!terms.length) { panel.innerHTML = "<strong>No Indian legal citations detected.</strong>"; return; }
      var html = "<strong>Legal Terms (" + terms.length + ")</strong><div style='margin-top:6px;'>";
      for (var i = 0; i < terms.length; i++) {
        var qStr = encodeURIComponent(terms[i]);
        html += '<a class="jm-pill" target="_blank" href="https://indiankanoon.org/search/?formInput=' + qStr + '">' + terms[i] + '</a>';
      }
      html += "</div>";
      panel.innerHTML = html;
    };

    q("jm-clean").onclick = function() { cleanTextMode(); };
    q("jm-valve").onclick = function() {
      panel.style.display = "block";
      var list = window.JM.tripped.length ? window.JM.tripped.join(", ") : "None";
      panel.innerHTML = "<strong>Tripped Plugins:</strong> " + list + "<br><br><button class='jm-btn' id='jm-rst'>Reset Safety Valve</button>";
      var rst = q("jm-rst");
      if (rst) rst.onclick = resetSafetyValve;
    };
  }

  applyGovMinimalist();
  if (document.documentElement) {
    mountToolbar();
  } else if (typeof MutationObserver !== "undefined") {
    var obs = new MutationObserver(function() {
      if (document.documentElement) { obs.disconnect(); mountToolbar(); }
    });
    obs.observe(document, { childList: true });
  }
})();
