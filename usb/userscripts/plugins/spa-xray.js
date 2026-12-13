/* Plugin: spa-xray.js (ES5 Safe) */
(function() {
  var endpoints = [];
  var routes = [];
  var seenEp = {};

  function addEp(u) {
    if (!u || seenEp[u]) return;
    seenEp[u] = true;
    endpoints.push(u);
  }

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function(input) {
      var u = (typeof input === "string") ? input : (input && input.url ? input.url : "");
      if (u.indexOf(".json") !== -1 || u.indexOf("/api/") !== -1) addEp(u);
      return origFetch.apply(this, arguments);
    };
  }

  if (window.XMLHttpRequest && XMLHttpRequest.prototype.open) {
    var origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function(method, url) {
      if (url && (url.indexOf(".json") !== -1 || url.indexOf("/api/") !== -1)) addEp(String(url));
      return origOpen.apply(this, arguments);
    };
  }

  function scanManifests() {
    if (window.__NEXT_DATA__ && window.__NEXT_DATA__.page) routes.push(window.__NEXT_DATA__.page);
    var scripts = document.querySelectorAll("script[src]");
    for (var i = 0; i < scripts.length; i++) {
      var src = scripts[i].getAttribute("src") || "";
      if (src.indexOf("_buildManifest.js") !== -1) addEp(src);
    }
  }
  scanManifests();

  function attachBtn() {
    var host = document.getElementById("jm-host");
    var root = (host && host.shadowRoot) ? host.shadowRoot : host;
    var bar = root ? root.querySelector(".jm-bar") : null;
    var panel = root ? root.querySelector(".jm-panel") : null;
    if (bar && panel && !bar.querySelector("#jm-xray-btn")) {
      var b = document.createElement("button");
      b.id = "jm-xray-btn";
      b.className = "jm-btn";
      b.textContent = "X-Ray";
      b.onclick = function() {
        panel.style.display = "block";
        var h = "<strong>SPA X-Ray (" + endpoints.length + " APIs, " + routes.length + " routes)</strong><div style='margin-top:6px;'>";
        var all = routes.concat(endpoints);
        for (var i = 0; i < all.length; i++) {
          h += '<div class="jm-row"><a href="' + all[i] + '" target="_blank" style="color:#0284c7;word-break:break-all;">' + all[i] + '</a></div>';
        }
        h += "</div>";
        panel.innerHTML = h;
      };
      bar.appendChild(b);
    }
  }
  attachBtn();
  setTimeout(attachBtn, 400);
})();
