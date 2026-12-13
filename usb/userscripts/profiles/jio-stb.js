/* Device Profile: Jio STB (192.168.1.40) - TV D-Pad & Overscan Mode (ES5) */
(function() {
  var ua = (navigator.userAgent || "").toLowerCase();
  if (ua.indexOf("android") === -1 && ua.indexOf("aft") === -1 && window.__jm_profile !== "jio-stb") return;
  if (window.innerWidth < 960) return;

  var style = document.createElement("style");
  style.textContent = "a, button, input, select { min-height: 44px !important; font-size: 1.15em !important; } a:focus, button:focus, input:focus { outline: 4px solid #f59e0b !important; outline-offset: 3px !important; } video { width: 100% !important; max-height: 88vh !important; }";
  (document.head || document.documentElement).appendChild(style);
})();
