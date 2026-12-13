/* Plugin: paywall-surgery.js - BPC-style News & Document Unlocker (ES5 Safe) */
(function() {
  var style = document.createElement("style");
  style.textContent = "html, body { overflow: auto !important; position: static !important; height: auto !important; } " +
    ".tp-modal, .tp-backdrop, [id*='piano-'], [id*='div-gpt-ad'], [class*='ad-slot'], [class*='sticky-ad'], " +
    "[class*='dfp-ad'], [class*='paywall'], [class*='subscription'], [class*='meter-'], " +
    "iframe[src*='doubleclick'], iframe[src*='googlesyndication'] { display: none !important; }";
  (document.head || document.documentElement).appendChild(style);

  var restored = false;

  function clearMeterStorage() {
    try {
      if (!window.localStorage) return;
      var re = /meter|articleCount|paywall|piano|tp_/i;
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && re.test(k)) localStorage.removeItem(k);
      }
    } catch (e) {}
  }

  function restoreJsonLdBody() {
    if (restored) return;
    var scripts = document.querySelectorAll("script[type='application/ld+json']");
    var bestBody = "";
    for (var i = 0; i < scripts.length; i++) {
      try {
        var data = JSON.parse(scripts[i].textContent || "");
        var list = (data && data.length) ? data : ((data && data["@graph"]) ? data["@graph"] : [data]);
        for (var j = 0; j < list.length; j++) {
          var item = list[j];
          if (item && typeof item.articleBody === "string" && item.articleBody.length > bestBody.length) {
            bestBody = item.articleBody;
          }
        }
      } catch (e) {}
    }
    if (bestBody.length <= 800) return;

    var container = document.querySelector("article, .articlebodycontent, .story-details, #content-body");
    var visibleLen = container ? (container.innerText || "").length : 0;
    if (container && bestBody.length > visibleLen) {
      restored = true;
      var wrap = document.createElement("div");
      wrap.id = "jm-bpc-restored";
      wrap.style.cssText = "margin-top:16px;padding:14px;background:#ffffff;color:#0f172a;border-top:2px solid #0284c7;line-height:1.7;font-size:1.05em;";
      var paras = bestBody.split(/\n+/);
      for (var p = 0; p < paras.length; p++) {
        var txt = paras[p].replace(/\s+/g, " ").trim();
        if (txt.length > 0) {
          var pEl = document.createElement("p");
          pEl.textContent = txt;
          pEl.style.margin = "0 0 1em 0";
          wrap.appendChild(pEl);
        }
      }
      container.appendChild(wrap);
    }
  }

  function cleanup() {
    var killSel = ".tp-modal, .tp-backdrop, [id*='piano-'], [id*='div-gpt-ad'], [class*='ad-slot'], [class*='sticky-ad'], [class*='dfp-ad'], [class*='paywall'], [class*='subscription'], [class*='meter-'], iframe[src*='doubleclick'], iframe[src*='googlesyndication']";
    var killers = document.querySelectorAll(killSel);
    for (var k = 0; k < killers.length; k++) {
      if (killers[k].id !== "jm-host") killers[k].style.setProperty("display", "none", "important");
    }

    var nodes = document.querySelectorAll("div, section, aside");
    var limit = Math.min(nodes.length, 250);
    for (var i = 0; i < limit; i++) {
      var el = nodes[i];
      if (!el || el.id === "jm-host") continue;
      var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (!cs) continue;
      var flt = cs.filter || cs.webkitFilter || "";
      var bdf = cs.backdropFilter || cs.webkitBackdropFilter || "";
      if (flt.indexOf("blur") !== -1) el.style.setProperty("filter", "none", "important");
      if (bdf.indexOf("blur") !== -1) el.style.setProperty("backdrop-filter", "none", "important");
      var zi = parseInt(cs.zIndex, 10);
      if (!isNaN(zi) && zi > 999 && (cs.position === "fixed" || cs.position === "sticky")) {
        var txt = (el.innerText || "").toLowerCase();
        if (txt.indexOf("subscribe") !== -1 || txt.indexOf("sign in") !== -1 || txt.indexOf("phone") !== -1 || txt.indexOf("paywall") !== -1) {
          el.style.setProperty("display", "none", "important");
        }
      }
    }
    restoreJsonLdBody();
  }

  function scanHiddenDocs() {
    var found = {};
    var docs = [];
    function checkStr(s) {
      if (typeof s !== "string") return;
      var m = s.match(/https?:\/\/[^\s"'<>\\]+\.(?:pdf|doc|docx)(?:\?[^\s"'<>\\]*)?/gi);
      if (!m) return;
      for (var i = 0; i < m.length; i++) {
        if (!found[m[i]]) { found[m[i]] = true; docs.push(m[i]); }
      }
    }
    function walkObj(obj, depth) {
      if (!obj || depth > 5 || docs.length >= 25) return;
      if (typeof obj === "string") { checkStr(obj); return; }
      if (typeof obj === "object") {
        for (var k in obj) {
          if (Object.prototype.hasOwnProperty.call(obj, k)) walkObj(obj[k], depth + 1);
        }
      }
    }
    walkObj(window.__NEXT_DATA__, 0);
    walkObj(window.__INITIAL_STATE__, 0);

    var dataEls = document.querySelectorAll("[data-url],[data-href],[data-src],[data-file],[data-pdf]");
    for (var j = 0; j < dataEls.length; j++) {
      var attrs = dataEls[j].attributes;
      for (var a = 0; a < attrs.length; a++) {
        if (attrs[a].name.indexOf("data-") === 0) checkStr(attrs[a].value);
      }
    }

    if (docs.length > 0 && !document.getElementById("jm-paywall-docs")) {
      var box = document.createElement("div");
      box.id = "jm-paywall-docs";
      box.style.cssText = "position:fixed;left:12px;bottom:14px;z-index:2147483645;background:#fff;color:#0f172a;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font-family:system-ui,sans-serif;font-size:12px;max-width:280px;box-shadow:0 4px 12px rgba(0,0,0,0.12);";
      var h = "<strong>Unlocked Docs (" + docs.length + ")</strong><br>";
      for (var d = 0; d < docs.length; d++) {
        h += '<a href="' + docs[d] + '" target="_blank" style="display:block;color:#0284c7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px;">' + docs[d].split("/").pop() + '</a>';
      }
      box.innerHTML = h;
      (document.body || document.documentElement).appendChild(box);
    }
  }

  clearMeterStorage();
  cleanup();
  scanHiddenDocs();
  if (window.JM && window.JM.observe) {
    window.JM.observe(document.documentElement, { childList: true, subtree: true }, cleanup);
  }

  function attachBotUnlock() {
    var host = document.getElementById("jm-host");
    var root = (host && host.shadowRoot) ? host.shadowRoot : host;
    var bar = root ? root.querySelector(".jm-bar") : null;
    if (bar && !bar.querySelector("#jm-unlock-btn")) {
      var b = document.createElement("button");
      b.id = "jm-unlock-btn";
      b.className = "jm-btn";
      b.textContent = "\uD83D\uDD13 Unlock (Bot)";
      b.onclick = function() {
        location.href = "http://192.168.1.1:8090/cgi-bin/read?url=" + encodeURIComponent(location.href) + "&mode=bot";
      };
      bar.appendChild(b);
    }
  }
  attachBotUnlock();
  setTimeout(attachBotUnlock, 500);
})();
