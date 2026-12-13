/* Device Profile: Mobile / Xiaomi Phone (192.168.1.20) - Clean Viewport Mode (ES5) */
(function() {
  var ua = (navigator.userAgent || "").toLowerCase();
  if (ua.indexOf("mobile") === -1 && ua.indexOf("android") === -1 && window.__jm_profile !== "mobile") return;

  var style = document.createElement("style");
  style.textContent = "[class*='cookie'], [id*='cookie'], [class*='app-banner'], [class*='smartbanner'], .sticky-footer-ad { display: none !important; } #jm-host { bottom: 6px !important; right: 6px !important; left: 6px !important; }";
  (document.head || document.documentElement).appendChild(style);
})();
