/* Plugin: device-handoff.js (ES5 Safe) */
(function() {
  var apiBase = "http://192.168.1.1:8090/cgi-bin/api.sh";

  function teleportNow() {
    var docH = Math.max(document.documentElement.scrollHeight || 1, document.body ? document.body.scrollHeight : 1);
    var ratio = Math.min(1, Math.max(0, (window.pageYOffset || document.documentElement.scrollTop || 0) / docH));
    var snippet = ((document.body && document.body.innerText) ? document.body.innerText : "").replace(/\s+/g, " ").trim().slice(0, 140);
    var pin = (window.JM && window.JM.getPin) ? window.JM.getPin() : (localStorage.getItem("nm_lan_pin") || "");
    var xhr = new XMLHttpRequest();
    xhr.open("POST", apiBase + "?action=handoff_save", true);
    xhr.setRequestHeader("Content-Type", "application/json");
    if (pin) xhr.setRequestHeader("Authorization", "Bearer " + pin);
    xhr.onreadystatechange = function() {
      if (xhr.readyState === 4) {
        alert(xhr.status === 200 ? "Teleported! Open another LAN device to resume." : "Teleport failed");
      }
    };
    xhr.send(JSON.stringify({ url: window.location.href, scrollRatio: ratio, snippet: snippet, ts: Date.now() }));
  }

  function checkHandoff() {
    var pin = "";
    try { pin = (localStorage.getItem("nm_lan_pin") || "").trim(); } catch (e) {}
    if (!pin) return;
    var xhr = new XMLHttpRequest();
    xhr.open("GET", apiBase + "?action=handoff_load", true);
    xhr.setRequestHeader("Authorization", "Bearer " + pin);
    xhr.onreadystatechange = function() {
      if (xhr.readyState === 4 && xhr.status === 200) {
        try {
          var d = JSON.parse(xhr.responseText);
          if (!d || !d.handoff || !d.handoff.url) return;
          if (d.handoff.url === window.location.href && window.location.search.indexOf("__jm_resume=1") !== -1) {
            var docH = Math.max(document.documentElement.scrollHeight || 1, document.body ? document.body.scrollHeight : 1);
            window.scrollTo(0, Math.floor(docH * (d.handoff.scrollRatio || 0)));
          }
        } catch (e) {}
      }
    };
    xhr.send();
  }

  function attachBtn() {
    var host = document.getElementById("jm-host");
    var bar = (host && host.shadowRoot) ? host.shadowRoot.querySelector(".jm-bar") : null;
    if (bar && !bar.querySelector("#jm-teleport-btn")) {
      var b = document.createElement("button");
      b.id = "jm-teleport-btn";
      b.className = "jm-btn";
      b.textContent = "Teleport";
      b.onclick = teleportNow;
      bar.appendChild(b);
    }
  }
  attachBtn();
  setTimeout(attachBtn, 400);
  checkHandoff();
})();
