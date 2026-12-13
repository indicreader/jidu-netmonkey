/* Plugin: pdf-finder-downloader.js (ES5 Safe, Port of Greasy Fork #489200) */
(function() {
  if (window.top !== window.self) return;
  var EXCL_KEY = "nm_pdf_excluded";
  var SAVE_URL = "http://192.168.1.1:8090/cgi-bin/save.sh";
  var host = (window.location && window.location.hostname) || "";

  function getExcluded() {
    try {
      var raw = localStorage.getItem(EXCL_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  }

  function isExcluded() {
    var list = getExcluded();
    for (var i = 0; i < list.length; i++) {
      if (list[i] === host) return true;
    }
    return false;
  }

  if (isExcluded()) return;

  function resolvePdfUrl(el) {
    var tag = (el.tagName || "").toUpperCase();
    var raw = "";
    if (tag === "A") {
      raw = el.href || el.getAttribute("href") || "";
      if (/\.pdf($|[?#])/i.test(raw)) return raw;
    } else if (tag === "IFRAME") {
      raw = el.src || el.getAttribute("src") || el.getAttribute("data-source") || "";
      var m = raw.match(/[?&]file=([^&]+\.pdf[^&]*)/i);
      if (m && m[1]) {
        try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
      }
      if (/\.pdf($|[?#])/i.test(raw)) return raw;
    }
    return "";
  }

  function saveToUsb(pdfUrl, label, btn) {
    var orig = btn ? btn.textContent : "";
    if (btn) btn.textContent = "⏳";
    var pin = (window.JM && window.JM.getPin) ? window.JM.getPin() : (localStorage.getItem("nm_lan_pin") || "");
    var xhr = new XMLHttpRequest();
    xhr.open("POST", SAVE_URL, true);
    xhr.setRequestHeader("Content-Type", "application/json");
    if (pin) xhr.setRequestHeader("Authorization", "Bearer " + pin);
    xhr.onreadystatechange = function() {
      if (xhr.readyState === 4 && btn) {
        btn.textContent = (xhr.status === 200) ? "✅ USB" : "❌ Err";
        setTimeout(function() { btn.textContent = orig; }, 2200);
      }
    };
    xhr.send(JSON.stringify({ url: pdfUrl, title: label || document.title || "document" }));
  }

  function muteSite() {
    var list = getExcluded();
    list.push(host);
    try { localStorage.setItem(EXCL_KEY, JSON.stringify(list)); } catch (e) {}
    var pills = document.querySelectorAll(".nm-pdf-pill, #nm-pdf-bar");
    for (var i = 0; i < pills.length; i++) {
      if (pills[i].parentNode) pills[i].parentNode.removeChild(pills[i]);
    }
  }

  function mkBtn(txt, title, bg, fg, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = txt;
    b.title = title;
    b.style.cssText = "border:1px solid #cbd5e1;border-radius:4px;padding:1px 5px;margin-left:3px;font-size:11px;line-height:1.3;cursor:pointer;background:" + bg + ";color:" + fg + ";font-family:sans-serif;vertical-align:middle;";
    b.onclick = function(ev) { ev.preventDefault(); ev.stopPropagation(); fn(b); };
    return b;
  }

  var foundUrls = [], seenUrls = {};

  function updateBar() {
    var existing = document.getElementById("nm-pdf-bar");
    if (foundUrls.length <= 2) {
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      return;
    }
    if (!existing && document.body) {
      existing = document.createElement("div");
      existing.id = "nm-pdf-bar";
      existing.style.cssText = "position:fixed;top:10px;right:10px;z-index:2147483640;background:#fff;border:1px solid #94a3b8;border-radius:8px;padding:5px 8px;box-shadow:0 2px 8px rgba(0,0,0,0.15);font-family:sans-serif;font-size:12px;";
      document.body.appendChild(existing);
    }
    if (!existing) return;
    existing.innerHTML = "";
    existing.appendChild(mkBtn("⬇️ Download All (" + foundUrls.length + ")", "Open all PDFs", "#0284c7", "#fff", function() {
      for (var i = 0; i < foundUrls.length; i++) window.open(foundUrls[i], "_blank");
    }));
    existing.appendChild(mkBtn("💾 Save All to USB", "Save all PDFs to router USB", "#0f766e", "#fff", function(b) {
      b.textContent = "⏳ Saving...";
      for (var i = 0; i < foundUrls.length; i++) saveToUsb(foundUrls[i], "pdf_" + (i + 1), null);
      setTimeout(function() { b.textContent = "✅ Queued (" + foundUrls.length + ")"; }, 800);
    }));
  }

  function scan() {
    if (isExcluded()) return;
    var nodes = Array.prototype.slice.call(document.querySelectorAll("a, iframe"));
    var pdfNodes = nodes.filter(function(el) {
      return !el.getAttribute("data-nm-pdf") && !!resolvePdfUrl(el);
    });
    for (var i = 0; i < pdfNodes.length; i++) {
      (function(el) {
        var pdfUrl = resolvePdfUrl(el);
        el.setAttribute("data-nm-pdf", "1");
        if (!seenUrls[pdfUrl]) { seenUrls[pdfUrl] = true; foundUrls.push(pdfUrl); }
        var pill = document.createElement("span");
        pill.className = "nm-pdf-pill";
        pill.style.cssText = "display:inline-block;margin-left:4px;vertical-align:middle;";
        var label = (el.innerText || el.textContent || "").trim().slice(0, 40) || "document";
        pill.appendChild(mkBtn("⬇️", "Open / Download PDF", "#f8fafc", "#0f172a", function() { window.open(pdfUrl, "_blank"); }));
        pill.appendChild(mkBtn("💾 USB", "Save PDF to Router USB", "#ecfdf5", "#065f46", function(b) { saveToUsb(pdfUrl, label, b); }));
        pill.appendChild(mkBtn("-", "Mute PDF Finder on this site", "#fef2f2", "#991b1b", muteSite));
        if (el.parentNode) el.parentNode.insertBefore(pill, el.nextSibling);
      })(pdfNodes[i]);
    }
    updateBar();
  }

  setTimeout(scan, 50);
  if (window.JM && typeof window.JM.observe === "function" && document.body) {
    var deb = null;
    window.JM.observe(document.body, { childList: true, subtree: true }, function() {
      if (deb) clearTimeout(deb);
      deb = setTimeout(scan, 250);
    });
  }
})();
