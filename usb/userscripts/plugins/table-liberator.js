/* Plugin: table-liberator.js (ES5 Safe) */
(function() {
  function tableToMatrix(tbl) {
    var matrix = [];
    var rows = tbl.rows;
    for (var r = 0; r < rows.length; r++) {
      if (!matrix[r]) matrix[r] = [];
      var colIdx = 0;
      var cells = rows[r].cells;
      for (var c = 0; c < cells.length; c++) {
        while (matrix[r][colIdx] !== undefined) colIdx++;
        var cell = cells[c];
        var rs = parseInt(cell.getAttribute("rowspan") || "1", 10) || 1;
        var cs = parseInt(cell.getAttribute("colspan") || "1", 10) || 1;
        var val = (cell.innerText || cell.textContent || "").replace(/\s+/g, " ").trim();
        for (var dr = 0; dr < rs; dr++) {
          if (!matrix[r + dr]) matrix[r + dr] = [];
          for (var dc = 0; dc < cs; dc++) {
            matrix[r + dr][colIdx + dc] = (dr === 0 && dc === 0) ? val : "";
          }
        }
        colIdx += cs;
      }
    }
    return matrix;
  }

  function matrixToCsv(matrix) {
    var lines = [];
    for (var r = 0; r < matrix.length; r++) {
      var row = [];
      for (var c = 0; c < matrix[r].length; c++) {
        var v = String(matrix[r][c] || "").replace(/"/g, '""');
        row.push('"' + v + '"');
      }
      lines.push(row.join(","));
    }
    return lines.join("\r\n");
  }

  var tables = document.querySelectorAll("table");
  for (var i = 0; i < tables.length; i++) {
    (function(tbl, idx) {
      if (!tbl.rows || tbl.rows.length <= 5) return;
      if (tbl.getAttribute("data-jm-csv")) return;
      tbl.setAttribute("data-jm-csv", "1");
      if (window.getComputedStyle && window.getComputedStyle(tbl).position === "static") {
        tbl.style.position = "relative";
      }
      var btn = document.createElement("button");
      btn.textContent = "[CSV]";
      btn.style.cssText = "position:absolute;top:4px;right:4px;z-index:9999;background:#0284c7;color:#fff;border:none;border-radius:4px;padding:2px 6px;font-size:11px;cursor:pointer;font-family:monospace;";
      btn.onclick = function(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var csv = matrixToCsv(tableToMatrix(tbl));
        var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "table_" + (idx + 1) + ".csv";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      };
      tbl.appendChild(btn);
    })(tables[i], i);
  }
})();
