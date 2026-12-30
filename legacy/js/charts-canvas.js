/* ============================================================
   SVG Dashboard Charts, Neubrutalism Canvas PNG Exporters,
   and Smart Local Text Parser (zero cloud dependency)
   ============================================================ */
(function (global) {
  'use strict';

  var C = global.IHCore;

  /* ---------- SVG Donut Chart ---------- */
  function renderDonutSvg(segments) {
    var total = segments.reduce(function (s, x) { return s + (x.value || 0); }, 0);
    if (total <= 0) {
      return '<div class="empty-box" style="padding:16px">ยังไม่มีข้อมูล</div>';
    }
    var r = 64, cx = 86, cy = 86, stroke = 28;
    var circ = 2 * Math.PI * r;
    var offset = 0;
    var circles = segments.filter(function (s) { return s.value > 0; }).map(function (seg) {
      var frac = seg.value / total;
      var dash = Math.max(0, frac * circ);
      var el = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + seg.color +
        '" stroke-width="' + stroke + '" stroke-dasharray="' + dash.toFixed(2) + ' ' + circ.toFixed(2) +
        '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"/>';
      offset += dash;
      return el;
    }).join('');

    var legend = segments.map(function (seg) {
      var pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
      return '<div class="legend-row">' +
        '<span><span class="legend-swatch" style="background:' + seg.color + '"></span>' + C.escHtml(seg.label) + '</span>' +
        '<span>' + C.fmtMoney(seg.value, 0) + ' บ. (' + pct + '%)</span>' +
      '</div>';
    }).join('');

    return '<div class="chart-box">' +
      '<svg viewBox="0 0 172 172" width="168" height="168" aria-label="สัดส่วนเบี้ยตามประเภท">' +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#111" stroke-width="' + (stroke + 6) + '"/>' +
      circles +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r - stroke / 2 - 2) + '" fill="#FFFDF5" stroke="#111" stroke-width="3"/>' +
      '<text x="' + cx + '" y="' + (cy - 4) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#4A4A4A">เบี้ยรวม</text>' +
      '<text x="' + cx + '" y="' + (cy + 14) + '" text-anchor="middle" font-size="13.5" font-weight="800" fill="#111">' + C.fmtMoney(total, 0) + '</text>' +
      '</svg>' +
      '<div class="legend-list">' + legend + '</div>' +
    '</div>';
  }

  /* ---------- SVG Monthly Bar Chart ---------- */
  function renderMonthlyBarSvg(items, barColor) {
    if (!items || !items.length) {
      return '<div class="empty-box" style="padding:16px">ยังไม่มีข้อมูลรายเดือน</div>';
    }
    var maxVal = items.reduce(function (m, x) { return Math.max(m, x.value || 0); }, 0) || 1;
    var colW = 46, gap = 8, padL = 10, padR = 10, padT = 22, padB = 34, chartH = 120;
    var width = Math.max(320, padL + padR + items.length * (colW + gap));
    var height = padT + chartH + padB;
    var bars = items.map(function (it, i) {
      var bh = Math.max(3, Math.round(((it.value || 0) / maxVal) * chartH));
      var x = padL + i * (colW + gap);
      var y = padT + (chartH - bh);
      var valText = it.value > 0 ? (it.value >= 1000 ? (it.value / 1000).toFixed(1) + 'k' : String(Math.round(it.value))) : '';
      return '<rect x="' + (x + 3) + '" y="' + (y + 3) + '" width="' + colW + '" height="' + bh + '" fill="#111"/>' +
        '<rect x="' + x + '" y="' + y + '" width="' + colW + '" height="' + bh + '" fill="' + (barColor || '#2DE1FC') + '" stroke="#111" stroke-width="2.5"/>' +
        (valText ? '<text x="' + (x + colW / 2) + '" y="' + (y - 6) + '" text-anchor="middle" font-size="10.5" font-weight="800" fill="#111">' + valText + '</text>' : '') +
        '<text x="' + (x + colW / 2) + '" y="' + (padT + chartH + 17) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#111">' + C.escHtml(it.label) + '</text>';
    }).join('');

    return '<div style="overflow-x:auto;padding-bottom:4px">' +
      '<svg viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '" style="display:block;min-width:100%">' +
      '<line x1="0" y1="' + (padT + chartH) + '" x2="' + width + '" y2="' + (padT + chartH) + '" stroke="#111" stroke-width="3"/>' +
      bars +
      '</svg></div>';
  }

  /* ---------- Canvas Helpers (Neubrutalism PNG Style) ---------- */
  function drawNeoBox(ctx, x, y, w, h, fill, shadowOffset, lineWidth) {
    var so = shadowOffset === undefined ? 5 : shadowOffset;
    var lw = lineWidth === undefined ? 3 : lineWidth;
    if (so > 0) {
      ctx.fillStyle = '#111111';
      ctx.fillRect(x + so, y + so, w, h);
    }
    ctx.fillStyle = fill || '#FFFFFF';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = lw;
    ctx.strokeRect(x, y, w, h);
  }

  function wrapText(ctx, text, x, y, maxW, lineH) {
    var str = String(text || '');
    var words = str.split(/\s+/);
    var line = '';
    var curY = y;
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, curY);
        line = words[i];
        curY += lineH;
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, x, curY);
      curY += lineH;
    }
    return curY;
  }

  /* ---------- Export Quotation as Neubrutalism PNG ---------- */
  function drawQuotationCanvas(draft, plans, settings) {
    var activePlans = (plans || []).filter(function (p) { return p && (p.co || C.num(p.prem) > 0); });
    var count = Math.max(1, activePlans.length);
    var W = 1080;
    var rows = [
      { key: 'cover', label: 'ชั้นประกัน' },
      { key: 'repair', label: 'ประเภทซ่อม' },
      { key: 'sumInsured', label: 'ทุนประกัน', fmt: 'money0' },
      { key: 'deductible', label: 'ค่าเสียหายส่วนแรก', fmt: 'money0' },
      { key: 'tpBody', label: 'บุคคลภายนอก (บาดเจ็บ)' },
      { key: 'tpProp', label: 'ทรัพย์สินบุคคลภายนอก' },
      { key: 'pa', label: 'อุบัติเหตุส่วนบุคคล (PA)' },
      { key: 'med', label: 'ค่ารักษาพยาบาล' },
      { key: 'bail', label: 'ประกันตัวผู้ขับขี่' },
      { key: 'prem', label: 'เบี้ยประกันภัย', fmt: 'money2' },
      { key: 'prb', label: 'เบี้ย พ.ร.บ.', fmt: 'money2' },
      { key: 'total', label: 'รวมทั้งสิ้น (บาท)', fmt: 'total' }
    ];
    var H = 310 + rows.length * 48 + 200;
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    var font = '"IBM Plex Sans Thai", "Noto Sans Thai", "Sarabun", system-ui, sans-serif';

    // Background dot canvas
    ctx.fillStyle = '#FFFDF5';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(17,17,17,0.08)';
    for (var gx = 20; gx < W; gx += 24) {
      for (var gy = 20; gy < H; gy += 24) {
        ctx.fillRect(gx, gy, 2, 2);
      }
    }

    // Header banner
    drawNeoBox(ctx, 36, 30, W - 72, 128, '#FFE14D', 6, 4);
    ctx.fillStyle = '#111';
    ctx.fillRect(60, 52, 200, 30);
    ctx.fillStyle = '#FFE14D';
    ctx.font = '800 15px ' + font;
    ctx.fillText('ใบเสนอราคา / QUOTATION', 74, 72);

    ctx.fillStyle = '#111';
    ctx.font = '800 34px ' + font;
    ctx.fillText('ตอบโจทย์ประกันภัย (INSURE-HUB)', 60, 118);

    ctx.font = '700 18px ' + font;
    ctx.textAlign = 'right';
    ctx.fillText('เสนอวันที่: ' + C.fmtDateTh(C.todayIso()), W - 62, 82);
    ctx.fillText('ใช้ได้ถึง: ' + C.fmtDateTh(draft.validUntil), W - 62, 112);
    ctx.textAlign = 'left';

    // Customer & Vehicle bar
    drawNeoBox(ctx, 36, 178, W - 72, 74, '#2DE1FC', 5, 3);
    ctx.fillStyle = '#111';
    ctx.font = '800 20px ' + font;
    ctx.fillText('ลูกค้า: ' + (draft.custName || '-'), 58, 210);
    ctx.font = '700 17px ' + font;
    ctx.fillText('รถ/รายละเอียด: ' + (draft.vehicle || '-'), 58, 238);

    // Table
    var tableX = 36, tableY = 276, tableW = W - 72;
    var labelW = 280;
    var colW = (tableW - labelW) / count;

    drawNeoBox(ctx, tableX, tableY, tableW, 52, '#111111', 5, 3);
    ctx.fillStyle = '#FFE14D';
    ctx.font = '800 18px ' + font;
    ctx.fillText('รายการความคุ้มครอง', tableX + 18, tableY + 33);

    activePlans.forEach(function (pl, i) {
      var cx = tableX + labelW + i * colW;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, tableY);
      ctx.lineTo(cx, tableY + 52);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 19px ' + font;
      ctx.textAlign = 'center';
      ctx.fillText((pl.co || 'แผน ' + (i + 1)), cx + colW / 2, tableY + 33);
    });
    ctx.textAlign = 'left';

    var rowY = tableY + 52;
    // Find lowest total for highlight
    var totals = activePlans.map(function (pl) { return C.num(pl.prem) + C.num(pl.prb); });
    var minTotal = totals.length ? Math.min.apply(null, totals.filter(function (v) { return v > 0; })) : 0;

    rows.forEach(function (r, rIdx) {
      var isTotal = r.fmt === 'total';
      var bg = isTotal ? '#3CE39B' : (rIdx % 2 === 0 ? '#FFFFFF' : '#FFF6CC');
      drawNeoBox(ctx, tableX, rowY, tableW, 48, bg, 0, 2.5);

      ctx.fillStyle = '#111';
      ctx.font = (isTotal ? '800' : '700') + ' 17px ' + font;
      ctx.fillText(r.label, tableX + 16, rowY + 30);

      activePlans.forEach(function (pl, i) {
        var cx = tableX + labelW + i * colW;
        var raw = isTotal ? (C.num(pl.prem) + C.num(pl.prb)) : pl[r.key];
        var txt = '-';
        if (r.fmt === 'money0') txt = C.num(raw) > 0 ? C.fmtMoney(raw, 0) : '-';
        else if (r.fmt === 'money2' || r.fmt === 'total') txt = C.num(raw) > 0 ? C.fmtMoney(raw, 2) : '-';
        else txt = raw ? String(raw) : '-';

        if (isTotal && minTotal > 0 && raw === minTotal) {
          ctx.fillStyle = '#FFE14D';
          ctx.fillRect(cx + 2, rowY + 2, colW - 4, 44);
        }
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, rowY);
        ctx.lineTo(cx, rowY + 48);
        ctx.stroke();

        ctx.fillStyle = '#111';
        ctx.font = (isTotal ? '800 19px ' : '700 16px ') + font;
        ctx.textAlign = 'center';
        ctx.fillText(txt, cx + colW / 2, rowY + 30);
      });
      ctx.textAlign = 'left';
      rowY += 48;
    });

    // Notes + Agent footer
    var footY = rowY + 26;
    if (draft.notes) {
      drawNeoBox(ctx, 36, footY, W - 72, 66, '#FFFFFF', 4, 3);
      ctx.fillStyle = '#111';
      ctx.font = '800 15px ' + font;
      ctx.fillText('หมายเหตุ:', 54, footY + 24);
      ctx.font = '600 15px ' + font;
      wrapText(ctx, draft.notes, 54, footY + 48, W - 110, 20);
      footY += 82;
    }

    drawNeoBox(ctx, 36, footY, W - 72, 84, '#111111', 5, 3);
    ctx.fillStyle = '#FFE14D';
    ctx.font = '800 20px ' + font;
    ctx.fillText('ผู้เสนอราคา: ' + (draft.agentName || settings.execName), 58, footY + 34);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 17px ' + font;
    ctx.fillText('เลขใบอนุญาต: ' + (settings.licenseNo || '-') + '  |  โทร: ' + (draft.agentPhone || settings.phone || '-'), 58, footY + 62);

    return canvas;
  }

  /* ---------- Export Billing Statement as Neubrutalism PNG ---------- */
  function drawBillingCanvas(bill, settings) {
    var items = bill.items || [];
    var W = 960;
    var H = 430 + Math.max(1, items.length) * 58 + 210;
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    var font = '"IBM Plex Sans Thai", "Noto Sans Thai", "Sarabun", system-ui, sans-serif';

    ctx.fillStyle = '#FFFDF5';
    ctx.fillRect(0, 0, W, H);

    // Header
    drawNeoBox(ctx, 36, 30, W - 72, 122, '#FF9F43', 6, 4);
    ctx.fillStyle = '#111';
    ctx.fillRect(60, 50, 210, 28);
    ctx.fillStyle = '#FFE14D';
    ctx.font = '800 14px ' + font;
    ctx.fillText('ใบวางบิล / BILLING NOTE', 74, 70);

    ctx.fillStyle = '#111';
    ctx.font = '800 32px ' + font;
    ctx.fillText('ตอบโจทย์ประกันภัย', 60, 118);

    ctx.textAlign = 'right';
    ctx.font = '800 20px ' + font;
    ctx.fillText('เลขที่: ' + bill.billNo, W - 60, 82);
    ctx.font = '700 17px ' + font;
    ctx.fillText('วันที่: ' + C.fmtDateTh(bill.date), W - 60, 114);
    ctx.textAlign = 'left';

    // Customer box
    drawNeoBox(ctx, 36, 174, W - 72, 82, '#FFFFFF', 5, 3);
    ctx.fillStyle = '#111';
    ctx.font = '800 20px ' + font;
    ctx.fillText('เรียน: ' + (bill.customerName || '-'), 58, 208);
    ctx.font = '600 16px ' + font;
    ctx.fillText('โทร: ' + (bill.customerPhone || '-') + '   |   ครบกำหนดชำระ: ' + C.fmtDateTh(bill.dueDate), 58, 236);

    // Items table header
    var tx = 36, ty = 278, tw = W - 72;
    drawNeoBox(ctx, tx, ty, tw, 48, '#111111', 5, 3);
    ctx.fillStyle = '#FFE14D';
    ctx.font = '800 17px ' + font;
    ctx.fillText('#', tx + 18, ty + 31);
    ctx.fillText('รายการกรมธรรม์', tx + 58, ty + 31);
    ctx.textAlign = 'right';
    ctx.fillText('ยอดค้าง', tx + tw - 270, ty + 31);
    ctx.fillText('ส่วนลด', tx + tw - 150, ty + 31);
    ctx.fillText('คงเหลือสุทธิ', tx + tw - 18, ty + 31);
    ctx.textAlign = 'left';

    var ry = ty + 48;
    items.forEach(function (it, idx) {
      drawNeoBox(ctx, tx, ry, tw, 58, idx % 2 === 0 ? '#FFFFFF' : '#FFF6CC', 0, 2.5);
      ctx.fillStyle = '#111';
      ctx.font = '800 16px ' + font;
      ctx.fillText(String(idx + 1), tx + 18, ry + 26);

      // PRB hides policy number (matches handoff specification!)
      var title = it.type === 'พ.ร.บ.'
        ? ('พ.ร.บ. ' + it.coName)
        : (it.type + ' ' + it.coName + (it.pno ? ' (' + it.pno + ')' : ''));
      var sub = [it.plate ? 'ทะเบียน ' + it.plate : '', it.ed ? 'คุ้มครองถึง ' + C.fmtDateTh(it.ed) : ''].filter(Boolean).join(' • ');

      ctx.font = '800 16px ' + font;
      ctx.fillText(title, tx + 58, ry + 25);
      ctx.fillStyle = '#4A4A4A';
      ctx.font = '600 13.5px ' + font;
      ctx.fillText(sub || '-', tx + 58, ry + 46);

      ctx.fillStyle = '#111';
      ctx.textAlign = 'right';
      ctx.font = '700 16px ' + font;
      ctx.fillText(C.fmtMoney(it.amount, 2), tx + tw - 270, ry + 34);
      ctx.fillText(it.discount > 0 ? '-' + C.fmtMoney(it.discount, 2) : '-', tx + tw - 150, ry + 34);
      ctx.font = '800 17px ' + font;
      ctx.fillText(C.fmtMoney(it.net, 2), tx + tw - 18, ry + 34);
      ctx.textAlign = 'left';
      ry += 58;
    });

    // Totals Box
    ry += 22;
    drawNeoBox(ctx, W - 436, ry, 400, 148, '#3CE39B', 5, 3);
    ctx.fillStyle = '#111';
    ctx.font = '700 17px ' + font;
    ctx.fillText('รวมก่อนหักส่วนลดท้ายบิล:', W - 416, ry + 34);
    ctx.textAlign = 'right';
    ctx.fillText(C.fmtMoney(bill.subtotal, 2) + ' บ.', W - 56, ry + 34);

    ctx.textAlign = 'left';
    ctx.fillText('ส่วนลดท้ายบิล:', W - 416, ry + 64);
    ctx.textAlign = 'right';
    ctx.fillText('-' + C.fmtMoney(bill.extraDiscAmt, 2) + ' บ.', W - 56, ry + 64);

    ctx.strokeStyle = '#111';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(W - 416, ry + 82);
    ctx.lineTo(W - 56, ry + 82);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = '800 21px ' + font;
    ctx.fillText('ยอดสุทธิที่ต้องชำระ', W - 416, ry + 118);
    ctx.textAlign = 'right';
    ctx.font = '800 25px ' + font;
    ctx.fillText(C.fmtMoney(bill.grandTotal, 2) + ' บ.', W - 56, ry + 119);
    ctx.textAlign = 'left';

    // Payee box (left side)
    drawNeoBox(ctx, 36, ry, 464, 148, '#2DE1FC', 5, 3);
    ctx.fillStyle = '#111';
    ctx.font = '800 18px ' + font;
    ctx.fillText('ข้อมูลการชำระเงิน', 56, ry + 32);
    ctx.font = '700 16px ' + font;
    ctx.fillText('ธนาคาร: ' + (bill.payeeBank || settings.payeeBank), 56, ry + 64);
    ctx.fillText('เลขที่บัญชี: ' + (bill.payeeAcc || settings.payeeAcc), 56, ry + 92);
    ctx.fillText('ชื่อบัญชี: ' + (bill.payeeName || settings.payeeName), 56, ry + 120);

    // Footer
    var fy = ry + 174;
    drawNeoBox(ctx, 36, fy, W - 72, 66, '#111111', 4, 3);
    ctx.fillStyle = '#FFE14D';
    ctx.font = '800 16px ' + font;
    ctx.fillText(settings.execName + '  |  เลขใบอนุญาต: ' + (settings.licenseNo || '-'), 56, fy + 28);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 15px ' + font;
    ctx.fillText('โทร: ' + (settings.phone || '-') + (bill.note ? '  •  หมายเหตุ: ' + bill.note : ''), 56, fy + 52);

    return canvas;
  }

  /* ---------- Smart Local Text Parser (for pasted OCR/LINE policy text) ---------- */
  function parsePolicyText(raw) {
    var text = String(raw || '');
    var out = {};

    // Company detection
    if (/เทเวศ|deves/i.test(text)) out.co = 'เทเวศ';
    else if (/กรุงเทพ|bki/i.test(text)) out.co = 'กรุงเทพ';
    else if (/กรุงไทย|ktaxa|krungthai/i.test(text)) out.co = 'กรุงไทย';
    else if (/ทิพยะ|dhipaya/i.test(text)) out.co = 'ทิพยะ';
    else if (/ergo|เออร์โก/i.test(text)) out.co = 'ERGO';

    // Type / Cover
    if (/พ\.?ร\.?บ\.?/.test(text)) { out.type = 'พ.ร.บ.'; out.cover = 'พ.ร.บ.'; }
    else if (/อัคคีภัย|fire/i.test(text)) { out.type = 'อัคคีภัย'; out.cover = 'อัคคีภัยที่อยู่อาศัย/ร้านค้า'; }
    else if (/ป\.?\s*1|ชั้น\s*1/.test(text)) { out.type = 'ประกันรถยนต์'; out.cover = 'ป.1'; }
    else if (/ป\.?\s*2\+|2\s*พลัส|2\+/.test(text)) { out.type = 'ประกันรถยนต์'; out.cover = 'ป.2+'; }
    else if (/ป\.?\s*3\+|3\s*พลัส|3\+/.test(text)) { out.type = 'ประกันรถยนต์'; out.cover = 'ป.3+'; }
    else if (/ป\.?\s*3|ชั้น\s*3/.test(text)) { out.type = 'ประกันรถยนต์'; out.cover = 'ป.3'; }

    if (/ซ่อมห้าง/.test(text)) { out.repair = 'ซ่อมห้าง'; out.rtype = 'ซ่อมห้าง'; }
    else if (/ซ่อมอู่/.test(text)) { out.repair = 'ซ่อมอู่'; out.rtype = 'ซ่อมอู่'; }

    // Policy number
    var mPno = text.match(/(?:เลขที่กรมธรรม์|เลขกรมธรรม์|policy\s*no\.?)\s*[:：]?\s*([A-Za-z0-9\-\/]{5,30})/i);
    if (mPno) out.pno = mPno[1].trim();

    // Phone
    var mPhone = text.match(/(0[689]\d[\-\s]?\d{3}[\-\s]?\d{4}|02[\-\s]?\d{3}[\-\s]?\d{4})/);
    if (mPhone) out.phone = mPhone[1].replace(/\s+/g, '-');

    // Plate
    var mPlate = text.match(/(?:ทะเบียน)\s*[:：]?\s*([0-9]?[ก-ฮ]{1,3}\s*\d{1,4}(?:\s*[ก-ฮa-zA-Z\.]+)?)/);
    if (mPlate) out.plate = mPlate[1].trim();

    // Name
    var mName = text.match(/(?:ผู้เอาประกัน|ชื่อลูกค้า|ชื่อ)\s*[:：]?\s*([^\n\r]+)/);
    if (mName) out.name = mName[1].trim().slice(0, 80);

    // Dates (DD/MM/YYYY or YYYY-MM-DD, converts BE -> CE)
    function toCeIso(s) {
      var m = s.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
      if (m) {
        var d = m[1].padStart(2, '0');
        var mo = m[2].padStart(2, '0');
        var y = Number(m[3]);
        if (y > 2400) y -= 543;
        return y + '-' + mo + '-' + d;
      }
      var m2 = s.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
      if (m2) {
        var y2 = Number(m2[1]);
        if (y2 > 2400) y2 -= 543;
        return y2 + '-' + m2[2].padStart(2, '0') + '-' + m2[3].padStart(2, '0');
      }
      return '';
    }
    var mDates = text.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}|\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2})/g);
    if (mDates && mDates.length >= 1) out.sd = toCeIso(mDates[0]);
    if (mDates && mDates.length >= 2) out.ed = toCeIso(mDates[1]);

    // Net / Stamp / VAT / Total
    function matchAmt(rx) {
      var m = text.match(rx);
      return m ? C.num(m[1]) : 0;
    }
    var net = matchAmt(/(?:เบี้ยสุทธิ|เบี้ยประกันสุทธิ)\s*[:：]?\s*([\d,]+\.?\d*)/);
    var stamp = matchAmt(/(?:อากรแสตมป์|อากร)\s*[:：]?\s*([\d,]+\.?\d*)/);
    var vat = matchAmt(/(?:ภาษีมูลค่าเพิ่ม|ภาษี|VAT)\s*[:：]?\s*([\d,]+\.?\d*)/i);
    var prem = matchAmt(/(?:เบี้ยรวม|รวมเป็นเงิน|รวมทั้งสิ้น)\s*[:：]?\s*([\d,]+\.?\d*)/);
    var disc = matchAmt(/(?:ส่วนลด)\s*[:：]?\s*([\d,]+\.?\d*)/);
    if (net > 0) out.net = net;
    if (stamp > 0) out.stamp = Math.round(stamp);
    if (vat > 0) out.vat = vat;
    if (prem > 0) out.prem = prem;
    if (disc > 0) out.disc = disc;

    // Sum insured
    var mAsset = text.match(/(?:ทุนประกัน|ทุนซ่อมตัวรถ|ทุนซ่อม)\s*[:：]?\s*([\d,]+)/);
    if (mAsset) out.asset = 'ทุนซ่อม ' + mAsset[1] + ' บาท';

    return out;
  }

  global.IHVisuals = {
    renderDonutSvg: renderDonutSvg,
    renderMonthlyBarSvg: renderMonthlyBarSvg,
    drawQuotationCanvas: drawQuotationCanvas,
    drawBillingCanvas: drawBillingCanvas,
    parsePolicyText: parsePolicyText
  };
})(window);
