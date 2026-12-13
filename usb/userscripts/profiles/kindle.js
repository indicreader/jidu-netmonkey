/* Device Profile: Kindle 10th Gen (192.168.1.30) - High-Contrast E-Ink Mode (ES5) */
(function() {
  var ua = (navigator.userAgent || "").toLowerCase();
  if (ua.indexOf("kindle") === -1 && ua.indexOf("silk") === -1 && window.__jm_profile !== "kindle") return;

  var style = document.createElement("style");
  style.textContent = "* { animation: none !important; transition: none !important; background-color: #ffffff !important; color: #000000 !important; } video, iframe { display: none !important; } body { font-size: 19px !important; line-height: 1.65 !important; }";
  (document.head || document.documentElement).appendChild(style);

  var leftZone = document.createElement("div");
  leftZone.style.cssText = "position:fixed;left:0;top:15%;width:14%;height:70%;z-index:2147483640;";
  leftZone.onclick = function() { window.scrollBy(0, -Math.floor(window.innerHeight * 0.85)); };

  var rightZone = document.createElement("div");
  rightZone.style.cssText = "position:fixed;right:0;top:15%;width:14%;height:70%;z-index:2147483640;";
  rightZone.onclick = function() { window.scrollBy(0, Math.floor(window.innerHeight * 0.85)); };

  (document.body || document.documentElement).appendChild(leftZone);
  (document.body || document.documentElement).appendChild(rightZone);
})();
