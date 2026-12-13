/* Plugin: legal-acts-finder.js (ES5 Safe, Shadow DOM, Port of Greasy Fork #490080) */
(function() {
  if (window.top !== window.self) return;
  var API_LOOKUP = "http://192.168.1.1:8090/cgi-bin/api.sh?action=legal_lookup&q=";

  function lsGet(k, d) { try { var v = localStorage.getItem("nm_la_" + k); return v !== null ? v : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem("nm_la_" + k, String(v)); } catch (e) {} }

  function detectJur(txt) {
    var h = (location.hostname || "").toLowerCase();
    if (/\.(in|gov\.in|nic\.in)$/.test(h) || /\b(BNS|BNSS|BSA|IPC|CrPC|Supreme Court of India|eCourts)\b/.test(txt)) return "IN";
    if (/\.gov\.uk$|\blegislation\.gov\.uk\b/.test(h)) return "UK";
    if (/\.gov$|\bU\.S\.C\.|\bUSC\b/.test(h + " " + txt)) return "US";
    return "INT";
  }

  function extractCitations() {
    var scope = document.querySelector("main, article, #content, .content") || document.body;
    var raw = scope ? (scope.innerText || scope.textContent || "") : "";
    if (raw.length > 80000) raw = raw.slice(0, 80000);
    var jur = detectJur(raw);
    var acts = [], secs = [], cases = [], seen = {};
    function pushUniq(arr, val) {
      var k = val.replace(/\s+/g, " ").trim();
      if (k.length < 3 || k.length > 90 || seen[k]) return;
      seen[k] = true;
      arr.push(k);
    }
    var m, rxAct = /\b(?:[A-Z][A-Za-z&.\s]{2,45}\s+(?:Act|Code|Rules|Regulations),?\s+(?:19|20)\d{2}|BNS|BNSS|BSA|IPC|CrPC|CPC|IEA|POCSO|UAPA|NDPS|PMLA|RERA|IBC|FEMA|RTI Act|IT Act)\b/g;
    while ((m = rxAct.exec(raw)) && acts.length < 40) pushUniq(acts, m[0]);
    var rxSec = /\b(?:Section|Sec\.|Article|Art\.|Rule)\s+\d+[A-Za-z0-9()/-]{0,12}(?:\s+of\s+(?:BNS|BNSS|BSA|IPC|CrPC|CPC|IEA|Constitution))?/g;
    while ((m = rxSec.exec(raw)) && secs.length < 40) pushUniq(secs, m[0]);
    var rxCase = /\b[A-Z][A-Za-z.&'\s]{2,32}\s+(?:v\.|vs\.?)\s+[A-Z][A-Za-z.&'\s]{2,32}(?:\s*\((?:Supreme Court of India|High Court|eCourts|[12]\d{3})\))?/g;
    while ((m = rxCase.exec(raw)) && cases.length < 30) pushUniq(cases, m[0]);
    return { jur: jur, acts: acts, secs: secs, cases: cases };
  }

  function esc(s) { return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
  function openTab(u) { window.open(u, "_blank", "noopener"); }

  function render() {
    if (!document.body || document.getElementById("nm-la-host")) return;
    var data = extractCitations();
    var total = data.acts.length + data.secs.length + data.cases.length;
    if (!total) return;

    var host = document.createElement("div");
    host.id = "nm-la-host";
    host.style.cssText = "position:fixed;top:25%;right:0;z-index:2147483641;";
    var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;

    var isOpen = lsGet("open", "0") === "1";
    root.innerHTML =
      "<style>" +
      "@media print{#wrap{display:none!important}}" +
      "#wrap{font-family:system-ui,sans-serif;font-size:12px;color:#0f172a;display:flex;align-items:flex-start}" +
      "#tab{background:#fff;border:1px solid #cbd5e1;border-right:none;border-radius:8px 0 0 8px;padding:8px 6px;cursor:pointer;box-shadow:-2px 2px 6px rgba(0,0,0,.12);font-weight:700;color:#0369a1}" +
      "#panel{width:290px;max-height:70vh;overflow:auto;background:#f8fafc;border:1px solid #cbd5e1;border-right:none;border-radius:8px 0 0 8px;padding:10px;box-shadow:-3px 3px 12px rgba(0,0,0,.15);display:" + (isOpen ? "block" : "none") + "}" +
      ".hd{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e2e8f0;padding-bottom:6px;margin-bottom:6px;font-weight:700}" +
      ".grp{margin:6px 0 3px;font-size:11px;text-transform:uppercase;color:#475569;font-weight:700}" +
      ".row{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:5px 7px;margin-bottom:4px}" +
      ".lbl{font-weight:600;margin-bottom:3px;word-break:break-word}" +
      ".lks a,.lks button{font-size:11px;margin-right:6px;color:#0284c7;text-decoration:none;background:none;border:none;padding:0;cursor:pointer}" +
      "</style>" +
      '<div id="wrap"><button id="tab" title="Legal Acts Finder (Alt+Shift+L)">' + (isOpen ? "›" : "‹") + " " + total + '</button><div id="panel"></div></div>';

    var panel = root.getElementById ? root.getElementById("panel") : root.querySelector("#panel");
    var tab = root.getElementById ? root.getElementById("tab") : root.querySelector("#tab");
    function toggle() {
      isOpen = !isOpen;
      panel.style.display = isOpen ? "block" : "none";
      tab.textContent = (isOpen ? "› " : "‹ ") + total;
      lsSet("open", isOpen ? "1" : "0");
    }
    tab.onclick = toggle;
    document.addEventListener("keydown", function(e) {
      if (e.altKey && e.shiftKey && (e.key === "L" || e.key === "l")) { e.preventDefault(); toggle(); }
    });

    function buildRows(title, items) {
      if (!items.length) return "";
      var h = '<div class="grp">' + title + " (" + items.length + ")</div>";
      for (var i = 0; i < items.length; i++) {
        var q = encodeURIComponent(items[i]);
        h += '<div class="row"><div class="lbl">' + esc(items[i]) + '</div><div class="lks">' +
          '<a href="https://www.indiacode.nic.in/handle/123456789/1362/simple-search?query=' + q + '" target="_blank" rel="noopener">IndiaCode</a>' +
          '<a href="https://www.google.com/search?q=site:sci.gov.in+OR+site:ecourts.gov.in+' + q + '" target="_blank" rel="noopener">SCI/eCourts</a>' +
          '<a href="https://www.google.com/search?q=site:indiacode.nic.in+OR+site:gov.in+filetype:pdf+' + q + '" target="_blank" rel="noopener">Gov PDF</a>' +
          '<button type="button" data-q="' + esc(items[i]) + '">Router</button>' +
          "</div></div>";
      }
      return h;
    }

    panel.innerHTML = '<div class="hd"><span>Legal Acts (' + esc(data.jur) + ')</span><span style="font-size:11px;color:#64748b;">Alt+Shift+L</span></div>' +
      buildRows("Acts & Codes", data.acts) + buildRows("Sections & Articles", data.secs) + buildRows("Case Citations", data.cases);

    var rBtns = panel.querySelectorAll("button[data-q]");
    for (var j = 0; j < rBtns.length; j++) {
      rBtns[j].onclick = function() {
        var q = this.getAttribute("data-q") || "";
        var pin = (window.JM && window.JM.getPin) ? window.JM.getPin() : (localStorage.getItem("nm_lan_pin") || "");
        var xhr = new XMLHttpRequest();
        xhr.open("GET", API_LOOKUP + encodeURIComponent(q), true);
        if (pin) xhr.setRequestHeader("Authorization", "Bearer " + pin);
        xhr.onreadystatechange = function() {
          if (xhr.readyState === 4 && xhr.status === 200) {
            try { var r = JSON.parse(xhr.responseText); if (r && r.indiacode) openTab(r.indiacode); } catch (e) {}
          }
        };
        xhr.send();
      };
    }
    document.body.appendChild(host);
  }

  setTimeout(render, 120);
  if (window.JM && typeof window.JM.observe === "function" && document.body) {
    var deb = null;
    window.JM.observe(document.body, { childList: true, subtree: true }, function() {
      if (document.getElementById("nm-la-host")) return;
      if (deb) clearTimeout(deb);
      deb = setTimeout(render, 400);
    });
  }
})();
