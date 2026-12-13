/* Plugin: web-to-epub-bridge.js (ES5 Safe, Store-mode ZIP EPUB builder) */
(function() {
  var crcTable = null;
  function getCrcTable() {
    if (crcTable) return crcTable;
    crcTable = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[n] = c >>> 0;
    }
    return crcTable;
  }
  function crc32(bytes) {
    var t = getCrcTable(), crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = t[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function strBytes(s) {
    var utf8 = unescape(encodeURIComponent(s));
    var arr = new Uint8Array(utf8.length);
    for (var i = 0; i < utf8.length; i++) arr[i] = utf8.charCodeAt(i);
    return arr;
  }
  function u16(n) { return [n & 0xff, (n >>> 8) & 0xff]; }
  function u32(n) { return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]; }
  function buildStoreZip(entries) {
    var localParts = [], centralParts = [], offset = 0;
    for (var i = 0; i < entries.length; i++) {
      var nameB = strBytes(entries[i].name);
      var dataB = strBytes(entries[i].content);
      var crc = crc32(dataB);
      var lh = [0x50,0x4b,0x03,0x04, 20,0, 0,0, 0,0, 0,0, 0,0]
        .concat(u32(crc), u32(dataB.length), u32(dataB.length), u16(nameB.length), [0,0]);
      localParts.push(new Uint8Array(lh), nameB, dataB);

      var ch = [0x50,0x4b,0x01,0x02, 20,0, 20,0, 0,0, 0,0, 0,0, 0,0]
        .concat(u32(crc), u32(dataB.length), u32(dataB.length), u16(nameB.length), [0,0, 0,0, 0,0, 0,0, 0,0,0,0], u32(offset));
      centralParts.push(new Uint8Array(ch), nameB);
      offset += lh.length + nameB.length + dataB.length;
    }
    var cdSize = 0;
    for (var j = 0; j < centralParts.length; j++) cdSize += centralParts[j].length;
    var eocd = [0x50,0x4b,0x05,0x06, 0,0, 0,0]
      .concat(u16(entries.length), u16(entries.length), u32(cdSize), u32(offset), [0,0]);
    var total = offset + cdSize + eocd.length;
    var out = new Uint8Array(total), pos = 0;
    var all = localParts.concat(centralParts, [new Uint8Array(eocd)]);
    for (var p = 0; p < all.length; p++) { out.set(all[p], pos); pos += all[p].length; }
    return out;
  }
  function bytesToB64(bytes) {
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function escXml(s) {
    return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }

  function saveEpub() {
    var title = document.title || window.location.hostname || "Article";
    var scope = document.querySelector("article") || document.querySelector("main") || document.body;
    var ps = scope ? scope.querySelectorAll("h1,h2,h3,p,blockquote,li") : [];
    var bodyHtml = "";
    for (var i = 0; i < ps.length; i++) {
      var t = (ps[i].innerText || "").replace(/\s+/g, " ").trim();
      if (t.length > 0) bodyHtml += "<p>" + escXml(t) + "</p>\n";
    }
    if (!bodyHtml) bodyHtml = "<p>No article text extracted.</p>";

    var xhtml = '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>' + escXml(title) + '</title></head>' +
      '<body><h1>' + escXml(title) + '</h1>\n' + bodyHtml + '</body></html>';
    var opf = '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + escXml(title) + '</dc:title><dc:language>en</dc:language><dc:identifier id="uid">urn:uuid:' + Date.now() + '</dc:identifier></metadata>' +
      '<manifest><item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml"/></manifest>' +
      '<spine><itemref idref="c1"/></spine></package>';
    var container = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';

    var zipBytes = buildStoreZip([
      { name: "mimetype", content: "application/epub+zip" },
      { name: "META-INF/container.xml", content: container },
      { name: "OEBPS/content.opf", content: opf },
      { name: "OEBPS/chapter1.xhtml", content: xhtml }
    ]);

    var pin = (window.JM && window.JM.getPin) ? window.JM.getPin() : (localStorage.getItem("nm_lan_pin") || "");
    var xhr = new XMLHttpRequest();
    xhr.open("POST", "http://192.168.1.1:8090/cgi-bin/save.sh", true);
    xhr.setRequestHeader("Content-Type", "application/json");
    if (pin) xhr.setRequestHeader("Authorization", "Bearer " + pin);
    xhr.onreadystatechange = function() {
      if (xhr.readyState === 4) {
        alert(xhr.status === 200 ? "Saved EPUB to /mnt/sda1/share/books/" : "EPUB save failed (HTTP " + xhr.status + ")");
      }
    };
    xhr.send(JSON.stringify({ title: title, epub_b64: bytesToB64(zipBytes) }));
  }

  function attachBtn() {
    var host = document.getElementById("jm-host");
    var bar = (host && host.shadowRoot) ? host.shadowRoot.querySelector(".jm-bar") : null;
    if (bar && !bar.querySelector("#jm-epub-btn")) {
      var b = document.createElement("button");
      b.id = "jm-epub-btn";
      b.className = "jm-btn";
      b.textContent = "Save EPUB";
      b.onclick = saveEpub;
      bar.appendChild(b);
    }
  }
  attachBtn();
  setTimeout(attachBtn, 400);
})();
