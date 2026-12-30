/* ============================================================
   ตอบโจทย์ประกันภัย (INSURE-HUB) — Main Application UI
   Full Local Edition incorporating Handoff Spec + Phase 0 & 1
   ============================================================ */
(function () {
  'use strict';

  var C = window.IHCore;
  var V = window.IHVisuals;

  /* ---------- App State ---------- */
  var state = {
    tab: 'home',
    dashYear: 'all',
    viewMode: 'grouped', // grouped | single | customer | expMonth | startMonth
    search: '',
    fType: '',
    fCo: '',
    fAgent: '',
    fPay: '',     // '' | unpaid | partial | paid | open (unpaid+partial)
    fShip: '',
    fSoon: false,
    compareFilterDiff: false,
    presentMode: false,
    compareDraft: null,
    billDraft: null,
    pendingFormFiles: {}
  };

  function getDefaultCompareDraft() {
    var saved = C.readJson(C.KEYS.DRAFT_QUOTE, null);
    if (saved && Array.isArray(saved.plans) && saved.plans.length) return saved;
    var s = C.loadSettings();
    return {
      custName: '',
      vehicle: '',
      validUntil: C.addDaysIso(C.todayIso(), 15),
      agentName: s.execName,
      agentPhone: s.phone,
      notes: 'เบี้ยประกันรวมภาษีและอากรแล้ว เงื่อนไขเป็นไปตามที่บริษัทกำหนด',
      plans: [
        { co: 'เทเวศ', cover: 'ป.1', repair: 'ซ่อมห้าง', sumInsured: 750000, deductible: 0, tpBody: '1,000,000/คน', tpProp: '2,500,000', pa: '100,000', med: '100,000', bail: '200,000', prem: 18400, prb: 645.21 },
        { co: 'กรุงเทพ', cover: 'ป.1', repair: 'ซ่อมห้าง', sumInsured: 750000, deductible: 0, tpBody: '1,000,000/คน', tpProp: '5,000,000', pa: '100,000', med: '100,000', bail: '300,000', prem: 19650, prb: 645.21 },
        { co: 'กรุงไทย', cover: 'ป.1', repair: 'ซ่อมอู่', sumInsured: 720000, deductible: 0, tpBody: '500,000/คน', tpProp: '1,000,000', pa: '100,000', med: '100,000', bail: '200,000', prem: 14900, prb: 645.21 }
      ]
    };
  }

  function getDefaultBillDraft() {
    var saved = C.readJson(C.KEYS.DRAFT_BILL, null);
    if (saved && typeof saved === 'object') return saved;
    var s = C.loadSettings();
    return {
      customerKey: '',
      date: C.todayIso(),
      dueDate: C.addDaysIso(C.todayIso(), 7),
      extraDiscType: 'baht', // baht | pct
      extraDiscVal: 0,
      roundMode: 'none', // none | round | floor
      payeeName: s.payeeName,
      payeeBank: s.payeeBank,
      payeeAcc: s.payeeAcc,
      note: 'กรุณาส่งสลิปการโอนเพื่อยืนยันการชำระเงิน',
      itemDiscounts: {},
      selectedIds: []
    };
  }

  /* ---------- Utilities ---------- */
  function $(id) { return document.getElementById(id); }

  function toast(msg, type) {
    var wrap = $('toastWrap');
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 3200);
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast(okMsg || 'คัดลอกข้อความแล้ว', 'ok');
      }).catch(function () { fallbackCopy(text, okMsg); });
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(okMsg || 'คัดลอกข้อความแล้ว', 'ok'); }
    catch (e) { toast('คัดลอกอัตโนมัติไม่สำเร็จ', 'err'); }
    document.body.removeChild(ta);
  }

  function getActivePolicies() {
    return C.loadActivePolicies();
  }

  function getSoonList(policies) {
    var alertDays = Number(C.loadSettings().alertDays) || 45;
    return policies.filter(function (p) {
      if (p.next) return false; // ต่ออายุแล้วไม่นับว่าใกล้หมดอายุ
      var d = C.daysUntil(p.ed);
      return d !== null && d >= -30 && d <= alertDays;
    }).sort(function (a, b) { return (a.ed || '').localeCompare(b.ed || ''); });
  }

  /* ---------- Modal System (no alert/confirm/prompt) ---------- */
  function openModal(opts) {
    var root = $('modalRoot');
    var boxCls = 'modal-box' + (opts.wide ? ' wide' : (opts.narrow ? ' narrow' : ''));
    root.innerHTML =
      '<div class="modal-backdrop" id="activeModalBackdrop">' +
        '<div class="' + boxCls + '" role="dialog" aria-modal="true">' +
          '<div class="modal-head">' +
            '<h2>' + C.escHtml(opts.title || '') + '</h2>' +
            '<button class="btn btn-sm btn-dark" type="button" id="modalCloseBtn">✕ ปิด</button>' +
          '</div>' +
          '<div class="modal-body" id="modalBody">' + (opts.bodyHtml || '') + '</div>' +
          (opts.footHtml ? '<div class="modal-foot" id="modalFoot">' + opts.footHtml + '</div>' : '') +
        '</div>' +
      '</div>';

    var close = function () {
      root.innerHTML = '';
      if (typeof opts.onClose === 'function') opts.onClose();
    };
    $('modalCloseBtn').addEventListener('click', close);
    $('activeModalBackdrop').addEventListener('click', function (ev) {
      if (ev.target === ev.currentTarget && opts.closeOnBackdrop !== false) close();
    });
    if (typeof opts.onReady === 'function') opts.onReady(close);
    return close;
  }

  function confirmDialog(title, message, okLabel, okClass, onConfirm) {
    openModal({
      title: title || 'ยืนยันการทำรายการ',
      narrow: true,
      bodyHtml: '<div style="font-size:14.5px;font-weight:600;line-height:1.6">' + message + '</div>',
      footHtml:
        '<button class="btn" type="button" id="cfmCancel">ยกเลิก</button>' +
        '<button class="btn ' + (okClass || 'btn-coral') + '" type="button" id="cfmOk">' + C.escHtml(okLabel || 'ยืนยัน') + '</button>',
      onReady: function (close) {
        $('cfmCancel').addEventListener('click', close);
        $('cfmOk').addEventListener('click', function () {
          close();
          if (typeof onConfirm === 'function') onConfirm();
        });
      }
    });
  }

  function viewImageLightbox(src, caption) {
    openModal({
      title: caption || 'ดูเอกสารแนบ',
      wide: true,
      bodyHtml: src && src.indexOf('data:application/pdf') === 0
        ? '<iframe src="' + src + '" style="width:100%;height:70vh;border:3px solid #111"></iframe>'
        : '<img class="lightbox-img" src="' + src + '" alt="' + C.escHtml(caption || 'preview') + '" />'
    });
  }

  /* ---------- Header & Sync Badge ---------- */
  function updateHeader() {
    var s = C.loadSettings();
    $('hdrExecInfo').textContent = s.execName + (s.licenseNo ? ' • ' + s.licenseNo : '');
    var st = C.getSyncStatus();
    var badge = $('btnSyncBadge');
    var txt = $('syncBadgeText');
    badge.className = 'sync-badge ' + (st.hasRecentError ? 'err' : (st.dirty > 0 ? 'dirty' : 'ok'));
    if (st.hasRecentError) txt.textContent = 'มีข้อผิดพลาด';
    else if (st.dirty > 0) txt.textContent = 'รอซิงค์ (' + st.dirty + ')';
    else txt.textContent = 'Local OK (' + C.loadActivePolicies().length + ')';

    var soon = getSoonList(getActivePolicies());
    var dot = $('navAlertDot');
    if (soon.length > 0) {
      dot.textContent = soon.length;
      dot.classList.remove('hide');
    } else {
      dot.classList.add('hide');
    }
  }

  /* ---------- Navigation ---------- */
  function switchTab(tab) {
    state.tab = tab;
    ['home', 'policies', 'compare', 'billing', 'settings'].forEach(function (t) {
      var el = $('view-' + t);
      if (t === tab) el.classList.remove('hide');
      else el.classList.add('hide');
    });
    document.querySelectorAll('.nav-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });
    renderActiveTab();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderActiveTab() {
    updateHeader();
    if (state.tab === 'home') renderHome();
    else if (state.tab === 'policies') renderPolicies();
    else if (state.tab === 'compare') renderCompare();
    else if (state.tab === 'billing') renderBilling();
    else if (state.tab === 'settings') renderSettings();
  }

  /* ============================================================
     TAB 1: HOME (Hero + Alerts + Dashboard)
     ============================================================ */
  function renderHome() {
    var s = C.loadSettings();
    var all = getActivePolicies();
    var soonAll = getSoonList(all);
    var alertDays = Number(s.alertDays) || 45;

    // Year selector options
    var yearSet = {};
    all.forEach(function (p) { yearSet[C.policyYearLabel(p.sd || p.ed)] = true; });
    var years = Object.keys(yearSet).sort().reverse();

    var filtered = all.filter(function (p) {
      if (state.dashYear === 'all') return true;
      return C.policyYearLabel(p.sd || p.ed) === state.dashYear;
    });

    var totPrem = 0, totDisc = 0, totComm = 0, totPayCo = 0, totUnpaid = 0, unpaidCount = 0;
    var byType = { 'ประกันรถยนต์': 0, 'พ.ร.บ.': 0, 'อัคคีภัย': 0 };
    var byCo = {}, byAgent = {}, byMonth = {};

    filtered.forEach(function (p) {
      var ps = C.calcPaymentSummary(p);
      var commAmt = C.calcPayCompany(p.prem, p.net, p.comm).commAmt;
      totPrem += p.prem;
      totDisc += p.disc;
      totComm += commAmt;
      totPayCo += p.payco;
      if (ps.status !== 'paid') { totUnpaid += ps.remaining; unpaidCount++; }
      byType[p.type] = (byType[p.type] || 0) + p.prem;
      var co = C.getCoName(p);
      byCo[co] = (byCo[co] || 0) + p.prem;
      var ag = p.agent || 'ไม่ระบุ';
      byAgent[ag] = (byAgent[ag] || 0) + p.prem;
      if (p.sd && p.sd.length >= 7) {
        var ym = p.sd.slice(0, 7);
        byMonth[ym] = (byMonth[ym] || 0) + p.prem;
      }
    });

    var monthsArr = Object.keys(byMonth).sort().slice(-12).map(function (ym) {
      var mm = ym.slice(5, 7);
      var mNames = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
      return { label: mNames[Number(mm) - 1] || mm, value: C.round2(byMonth[ym]) };
    });

    var coRanks = Object.keys(byCo).map(function (k) { return { name: k, val: byCo[k] }; }).sort(function (a, b) { return b.val - a.val; });
    var agRanks = Object.keys(byAgent).map(function (k) { return { name: k, val: byAgent[k] }; }).sort(function (a, b) { return b.val - a.val; });
    var maxCo = coRanks[0] ? coRanks[0].val : 1;
    var maxAg = agRanks[0] ? agRanks[0].val : 1;

    var notShipped = filtered.filter(function (p) { return p.ship === 'ยังไม่ส่ง'; });
    var discItems = filtered.filter(function (p) { return p.disc > 0; }).sort(function (a, b) { return b.disc - a.disc; }).slice(0, 6);

    var html = '';

    // Hero Banner with 3 CTA Buttons
    html +=
      '<div class="hero">' +
        '<span class="hero-tag">INSURE-HUB • LOCAL EDITION</span>' +
        '<h1>ศูนย์บริหารงานประกันภัยครบวงจร</h1>' +
        '<p>จัดการกรมธรรม์รถยนต์ พ.ร.บ. และอัคคีภัย ติดตามชำระบางส่วน/ผ่อนงวด ต่ออายุเทียบเดิม-ใหม่ พร้อมออกใบเสนอราคาและใบวางบิล PNG ส่ง LINE ได้ทันที</p>' +
        '<div class="hero-ctas">' +
          '<button class="btn btn-lg btn-yellow" id="heroAddBtn" type="button">＋ เพิ่มกรมธรรม์</button>' +
          '<button class="btn btn-lg btn-cyan" id="heroCompareBtn" type="button">⚖️ เทียบเบี้ย / เสนอราคา</button>' +
          '<button class="btn btn-lg btn-mint" id="heroBillBtn" type="button">🧾 ออกใบวางบิล</button>' +
        '</div>' +
        '<div class="hero-meta">' +
          '<span>👤 ' + C.escHtml(s.execName) + '</span>' +
          '<span>📁 ทั้งหมด ' + all.length + ' ใบ</span>' +
          '<span>⚡ แจ้งเตือนต่ออายุล่วงหน้า ' + alertDays + ' วัน</span>' +
        '</div>' +
      '</div>';

    // Empty onboarding banner
    if (all.length === 0) {
      html +=
        '<div class="alert-banner info">' +
          '<span>👋 ยังไม่มีกรมธรรม์ในเครื่องนี้ — โหลด <strong>ข้อมูลตัวอย่างสมมติ 7 ใบ</strong> เพื่อทดลองทุกฟีเจอร์ได้ทันที</span>' +
          '<button class="btn btn-sm btn-yellow" id="btnLoadDemoHome" type="button">✨ โหลดข้อมูลตัวอย่าง</button>' +
        '</div>';
    }

    // Renewal alert banner
    if (soonAll.length > 0) {
      html +=
        '<div class="alert-banner warn">' +
          '<span>⏰ มีกรมธรรม์ใกล้หมดอายุภายใน ' + alertDays + ' วัน (หรือเลยไม่เกิน 30 วัน) จำนวน <strong>' + soonAll.length + ' ใบ</strong></span>' +
          '<button class="btn btn-sm btn-dark" id="btnJumpSoon" type="button">ดูรายการที่ต้องติดตาม →</button>' +
        '</div>';
    }

    // Dashboard filter header
    html +=
      '<div class="flex-between mb-12">' +
        '<h2 style="margin:0;font-size:19px;font-weight:800">📊 แดชบอร์ดสรุปยอด</h2>' +
        '<div class="flex-gap">' +
          '<label style="font-size:12.5px;font-weight:700">ปีกรมธรรม์:</label>' +
          '<select class="select input-sm" id="dashYearSel" style="width:auto;min-width:130px">' +
            '<option value="all"' + (state.dashYear === 'all' ? ' selected' : '') + '>ทุกปีทั้งหมด</option>' +
            years.map(function (y) { return '<option value="' + y + '"' + (state.dashYear === y ? ' selected' : '') + '>ปี ' + y + '</option>'; }).join('') +
          '</select>' +
        '</div>' +
      '</div>';

    // KPI Cards
    html +=
      '<div class="grid grid-4 mb-12">' +
        '<div class="kpi-card card-yellow"><div class="kpi-label">เบี้ยรวมทั้งหมด</div><div class="kpi-val">' + C.fmtMoney(totPrem, 0) + '</div><div class="kpi-sub">' + filtered.length + ' กรมธรรม์</div></div>' +
        '<div class="kpi-card card-mint"><div class="kpi-label">ค่าคอมมิชชั่นรวม</div><div class="kpi-val">' + C.fmtMoney(totComm, 0) + '</div><div class="kpi-sub">คำนวณจากเบี้ยสุทธิ</div></div>' +
        '<div class="kpi-card card-cyan"><div class="kpi-label">ยอดชำระบริษัท</div><div class="kpi-val">' + C.fmtMoney(totPayCo, 0) + '</div><div class="kpi-sub">เบี้ยรวม − ค่าคอม</div></div>' +
        '<div class="kpi-card card-coral"><div class="kpi-label">ค้างชำระ / บางส่วน</div><div class="kpi-val">' + C.fmtMoney(totUnpaid, 0) + '</div><div class="kpi-sub">' + unpaidCount + ' ใบ • ใกล้หมด ' + soonAll.length + ' ใบ</div></div>' +
      '</div>';

    // Extra KPI row
    html +=
      '<div class="grid grid-3 mb-12">' +
        '<div class="kpi-card"><div class="kpi-label">ส่วนลดเบี้ยรายคันรวม</div><div class="kpi-val">' + C.fmtMoney(totDisc, 0) + ' บ.</div><div class="kpi-sub">ลดให้แล้ว ' + discItems.length + ' รายการ</div></div>' +
        '<div class="kpi-card"><div class="kpi-label">ใกล้หมดอายุ (≤ ' + alertDays + ' วัน)</div><div class="kpi-val">' + soonAll.length + ' ใบ</div><div class="kpi-sub">ไม่นับใบที่ต่ออายุแล้ว</div></div>' +
        '<div class="kpi-card"><div class="kpi-label">เอกสารยังไม่จัดส่ง</div><div class="kpi-val">' + notShipped.length + ' ใบ</div><div class="kpi-sub">รอส่งกรมธรรม์ให้ลูกค้า</div></div>' +
      '</div>';

    // Charts row
    html +=
      '<div class="grid grid-2">' +
        '<div class="card"><div class="section-title"><span>สัดส่วนเบี้ยตามประเภท</span></div>' +
          V.renderDonutSvg([
            { label: 'ประกันรถยนต์', value: byType['ประกันรถยนต์'] || 0, color: '#2DE1FC' },
            { label: 'พ.ร.บ.', value: byType['พ.ร.บ.'] || 0, color: '#FFE14D' },
            { label: 'อัคคีภัย', value: byType['อัคคีภัย'] || 0, color: '#FF9F43' }
          ]) +
        '</div>' +
        '<div class="card"><div class="section-title"><span>กราฟเบี้ยรายเดือน</span><span class="sub">ตามวันเริ่มคุ้มครอง</span></div>' +
          V.renderMonthlyBarSvg(monthsArr, '#3CE39B') +
        '</div>' +
      '</div>';

    // Rankings row
    html +=
      '<div class="grid grid-2">' +
        '<div class="card"><div class="section-title"><span>🏢 อันดับบริษัทประกัน</span></div>' +
          (coRanks.length ? coRanks.map(function (r) {
            var pct = Math.round((r.val / maxCo) * 100);
            return '<div class="rank-row"><div class="rank-row-head"><span>' + C.escHtml(r.name) + '</span><span>' + C.fmtMoney(r.val, 0) + ' บ.</span></div>' +
              '<div class="prog-wrap"><div class="prog-bar cyan" style="width:' + pct + '%"></div></div></div>';
          }).join('') : '<div class="text-muted">ยังไม่มีข้อมูล</div>') +
        '</div>' +
        '<div class="card"><div class="section-title"><span>🧑‍💼 อันดับตัวแทน</span></div>' +
          (agRanks.length ? agRanks.map(function (r) {
            var pct = Math.round((r.val / maxAg) * 100);
            return '<div class="rank-row"><div class="rank-row-head"><span>' + C.escHtml(r.name) + '</span><span>' + C.fmtMoney(r.val, 0) + ' บ.</span></div>' +
              '<div class="prog-wrap"><div class="prog-bar violet" style="width:' + pct + '%"></div></div></div>';
          }).join('') : '<div class="text-muted">ยังไม่มีข้อมูล</div>') +
        '</div>' +
      '</div>';

    // Follow-up list
    html +=
      '<div class="card"><div class="section-title"><span>🔔 รายการต้องติดตามด่วน</span><span class="sub">ใกล้หมดอายุ / ค้างชำระ / ยังไม่ส่งเอกสาร</span></div>' +
        (soonAll.length === 0 && unpaidCount === 0 && notShipped.length === 0
          ? '<div class="empty-box" style="padding:14px">✅ ไม่มีรายการค้างติดตาม เรียบร้อยดีมาก!</div>'
          : (function () {
              var rows = [];
              soonAll.slice(0, 5).forEach(function (p) {
                var d = C.daysUntil(p.ed);
                var dTxt = d < 0 ? 'เกิน ' + Math.abs(d) + ' วัน' : 'อีก ' + d + ' วัน';
                rows.push('<div class="card-flat mb-8 flex-between">' +
                  '<div><strong>' + C.escHtml(p.name) + '</strong> <span class="badge b-soon">หมดอายุ ' + dTxt + '</span>' +
                  '<div class="text-muted" style="font-size:12.5px">' + C.escHtml(C.getCoName(p)) + ' • ' + C.escHtml(p.plate || p.type) + ' • หมด ' + C.fmtDateTh(p.ed) + '</div></div>' +
                  '<button class="btn btn-sm btn-yellow" data-renew-id="' + p.id + '" type="button">ต่ออายุ</button></div>');
              });
              filtered.filter(function (p) { return C.calcPaymentSummary(p).status !== 'paid'; }).slice(0, 4).forEach(function (p) {
                var ps = C.calcPaymentSummary(p);
                rows.push('<div class="card-flat mb-8 flex-between">' +
                  '<div><strong>' + C.escHtml(p.name) + '</strong> <span class="badge ' + (ps.status === 'partial' ? 'b-partial' : 'b-unpaid') + '">' +
                  (ps.status === 'partial' ? 'ชำระบางส่วน' : 'ค้างชำระ') + ' ' + C.fmtMoney(ps.remaining, 0) + ' บ.</span>' +
                  '<div class="text-muted" style="font-size:12.5px">' + C.escHtml(C.getCoName(p)) + ' • ' + C.escHtml(p.pno || p.type) + '</div></div>' +
                  '<button class="btn btn-sm btn-mint" data-pay-id="' + p.id + '" type="button">ชำระเงิน</button></div>');
              });
              return rows.join('');
            })()
        ) +
      '</div>';

    // Discount summary
    if (discItems.length) {
      html +=
        '<div class="card"><div class="section-title"><span>🏷️ สรุปส่วนลดเบี้ยรายคัน</span><span class="sub">รวม ' + C.fmtMoney(totDisc, 2) + ' บาท</span></div>' +
          '<div class="table-wrap"><table class="neo-table"><thead><tr><th>ลูกค้า</th><th>บริษัท/ทะเบียน</th><th class="text-right">ส่วนลด (บ.)</th></tr></thead><tbody>' +
          discItems.map(function (p) {
            return '<tr><td>' + C.escHtml(p.name) + '</td><td>' + C.escHtml(C.getCoName(p)) + ' ' + C.escHtml(p.plate || p.type) + '</td><td class="text-right fw-800">' + C.fmtMoney(p.disc, 2) + '</td></tr>';
          }).join('') +
          '</tbody></table></div></div>';
    }

    var el = $('view-home');
    el.innerHTML = html;

    $('heroAddBtn').addEventListener('click', function () { openPolicyForm(null); });
    $('heroCompareBtn').addEventListener('click', function () { switchTab('compare'); });
    $('heroBillBtn').addEventListener('click', function () { switchTab('billing'); });
    if ($('btnLoadDemoHome')) $('btnLoadDemoHome').addEventListener('click', loadDemoDataConfirm);
    if ($('btnJumpSoon')) $('btnJumpSoon').addEventListener('click', function () {
      state.fSoon = true;
      state.viewMode = 'single';
      switchTab('policies');
    });
    $('dashYearSel').addEventListener('change', function (e) {
      state.dashYear = e.target.value;
      renderHome();
    });
    el.querySelectorAll('[data-renew-id]').forEach(function (b) {
      b.addEventListener('click', function () { openRenewalModal(b.getAttribute('data-renew-id')); });
    });
    el.querySelectorAll('[data-pay-id]').forEach(function (b) {
      b.addEventListener('click', function () { openPaymentModal(b.getAttribute('data-pay-id')); });
    });
  }

  /* ============================================================
     TAB 2: POLICIES (Views, Filters, Grouped Cards, CRUD)
     ============================================================ */
  function renderPolicies() {
    var all = getActivePolicies();
    var alertDays = Number(C.loadSettings().alertDays) || 45;
    var agents = Array.from(new Set(all.map(function (p) { return p.agent; }).filter(Boolean)));
    var cos = Array.from(new Set(all.map(function (p) { return C.getCoName(p); }).filter(Boolean)));

    var q = state.search.trim().toLowerCase();
    var list = all.filter(function (p) {
      if (state.fType && p.type !== state.fType) return false;
      if (state.fCo && C.getCoName(p) !== state.fCo) return false;
      if (state.fAgent && p.agent !== state.fAgent) return false;
      if (state.fShip && p.ship !== state.fShip) return false;
      var ps = C.calcPaymentSummary(p);
      if (state.fPay === 'unpaid' && ps.status !== 'unpaid') return false;
      if (state.fPay === 'partial' && ps.status !== 'partial') return false;
      if (state.fPay === 'paid' && ps.status !== 'paid') return false;
      if (state.fPay === 'open' && ps.status === 'paid') return false;
      if (state.fSoon) {
        if (p.next) return false;
        var d = C.daysUntil(p.ed);
        if (d === null || d < -30 || d > alertDays) return false;
      }
      if (q) {
        var hay = [p.name, p.phone, p.plate, p.pno, C.getCoName(p), p.model, p.asset, p.notes, p.agent].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    }).sort(function (a, b) { return (b.u || 0) - (a.u || 0); });

    var html = '';
    html +=
      '<div class="flex-between mb-12">' +
        '<h2 style="margin:0;font-size:19px;font-weight:800">📁 รายการกรมธรรม์ (' + list.length + ')</h2>' +
        '<div class="flex-gap">' +
          '<button class="btn btn-sm btn-yellow" id="btnAddPolicy" type="button">＋ เพิ่มกรมธรรม์</button>' +
          '<button class="btn btn-sm btn-ghost" id="btnResetFilters" type="button">ล้างตัวกรอง</button>' +
        '</div>' +
      '</div>';

    // View mode tabs
    html +=
      '<div class="card" style="padding:12px">' +
        '<div class="chips mb-8">' +
          [
            { k: 'grouped', l: 'รวมคู่ประกัน+พ.ร.บ.' },
            { k: 'single', l: 'แยกทีละใบ' },
            { k: 'customer', l: 'ตามลูกค้า' },
            { k: 'expMonth', l: 'ตามเดือนหมดอายุ' },
            { k: 'startMonth', l: 'ตามเดือนเริ่มคุ้มครอง' }
          ].map(function (v) {
            return '<button class="chip-btn' + (state.viewMode === v.k ? ' active' : '') + '" data-vmode="' + v.k + '" type="button">' + v.l + '</button>';
          }).join('') +
        '</div>' +
        '<div class="form-row c3" style="margin-bottom:8px">' +
          '<input class="input input-sm" id="fSearch" placeholder="🔍 ค้นหาชื่อ / ทะเบียน / เลขกรมธรรม์ / โทร..." value="' + C.escHtml(state.search) + '" />' +
          '<select class="select input-sm" id="fType"><option value="">ทุกประเภท</option>' +
            C.TYPES.map(function (t) { return '<option value="' + t + '"' + (state.fType === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
          '</select>' +
          '<select class="select input-sm" id="fCo"><option value="">ทุกบริษัท</option>' +
            cos.map(function (c) { return '<option value="' + C.escHtml(c) + '"' + (state.fCo === c ? ' selected' : '') + '>' + C.escHtml(c) + '</option>'; }).join('') +
          '</select>' +
        '</div>' +
        '<div class="form-row c3" style="margin-bottom:8px">' +
          '<select class="select input-sm" id="fAgent"><option value="">ทุกตัวแทน</option>' +
            agents.map(function (a) { return '<option value="' + C.escHtml(a) + '"' + (state.fAgent === a ? ' selected' : '') + '>' + C.escHtml(a) + '</option>'; }).join('') +
          '</select>' +
          '<select class="select input-sm" id="fPay"><option value="">ทุกสถานะชำระ</option>' +
            '<option value="open"' + (state.fPay === 'open' ? ' selected' : '') + '>ยังไม่ครบ (ค้าง+บางส่วน)</option>' +
            '<option value="unpaid"' + (state.fPay === 'unpaid' ? ' selected' : '') + '>ค้างชำระ</option>' +
            '<option value="partial"' + (state.fPay === 'partial' ? ' selected' : '') + '>ชำระบางส่วน</option>' +
            '<option value="paid"' + (state.fPay === 'paid' ? ' selected' : '') + '>ชำระครบแล้ว</option>' +
          '</select>' +
          '<select class="select input-sm" id="fShip"><option value="">ทุกสถานะจัดส่ง</option>' +
            ['ยังไม่ส่ง', 'ส่งแล้ว', 'ได้รับแล้ว'].map(function (s) { return '<option value="' + s + '"' + (state.fShip === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
          '</select>' +
        '</div>' +
        '<label class="check-row"><input type="checkbox" id="fSoon"' + (state.fSoon ? ' checked' : '') + ' /> เฉพาะใกล้หมดอายุภายใน ' + alertDays + ' วัน (ไม่นับใบต่ออายุแล้ว)</label>' +
      '</div>';

    if (list.length === 0) {
      html += '<div class="empty-box"><div class="big-ico">📭</div>ไม่พบรายการกรมธรรม์ตามเงื่อนไขที่เลือก</div>';
    } else if (state.viewMode === 'grouped') {
      html += renderGroupedCards(list);
    } else if (state.viewMode === 'single') {
      html += list.map(function (p) { return renderPolicyCardHtml(p, null); }).join('');
    } else if (state.viewMode === 'customer') {
      var byCust = {};
      list.forEach(function (p) {
        var key = (p.name || 'ไม่ระบุชื่อ').trim();
        if (!byCust[key]) byCust[key] = [];
        byCust[key].push(p);
      });
      html += Object.keys(byCust).sort().map(function (cust) {
        var items = byCust[cust];
        var sum = items.reduce(function (s, x) { return s + x.prem; }, 0);
        return '<div class="card card-cream" style="padding:12px">' +
          '<div class="flex-between mb-8"><strong>👤 ' + C.escHtml(cust) + ' (' + items.length + ' ใบ)</strong><span class="badge b-paid">' + C.fmtMoney(sum, 2) + ' บ.</span></div>' +
          items.map(function (p) { return renderPolicyCardHtml(p, null); }).join('') +
        '</div>';
      }).join('');
    } else {
      var isExp = state.viewMode === 'expMonth';
      var buckets = {};
      list.forEach(function (p) {
        var d = isExp ? p.ed : p.sd;
        var key = d && d.length >= 7 ? d.slice(0, 7) : 'ไม่ระบุ';
        if (!buckets[key]) buckets[key] = [];
        buckets[key].push(p);
      });
      var mKeys = Object.keys(buckets).sort();
      var chartItems = mKeys.filter(function (k) { return k !== 'ไม่ระบุ'; }).map(function (k) {
        var sum = buckets[k].reduce(function (s, x) { return s + x.prem; }, 0);
        return { label: k.slice(5, 7) + '/' + String(Number(k.slice(0, 4)) + 543).slice(-2), value: C.round2(sum) };
      });
      html += '<div class="card"><div class="section-title"><span>กราฟเบี้ย' + (isExp ? 'ตามเดือนหมดอายุ' : 'ตามเดือนเริ่มคุ้มครอง') + '</span></div>' +
        V.renderMonthlyBarSvg(chartItems, isExp ? '#FF9F43' : '#2DE1FC') + '</div>';

      html += mKeys.map(function (k) {
        var items = buckets[k];
        var label = k === 'ไม่ระบุ' ? 'ไม่ระบุวันที่' : ('เดือน ' + k.slice(5, 7) + '/' + (Number(k.slice(0, 4)) + 543));
        var sum = items.reduce(function (s, x) { return s + x.prem; }, 0);
        return '<div class="card" style="padding:12px">' +
          '<div class="flex-between mb-8"><strong>📅 ' + label + ' (' + items.length + ' ใบ)</strong><span class="badge b-auto">' + C.fmtMoney(sum, 2) + ' บ.</span></div>' +
          items.map(function (p) { return renderPolicyCardHtml(p, null); }).join('') +
        '</div>';
      }).join('');
    }

    var el = $('view-policies');
    el.innerHTML = html;

    // Bind filters
    $('btnAddPolicy').addEventListener('click', function () { openPolicyForm(null); });
    $('btnResetFilters').addEventListener('click', function () {
      state.search = ''; state.fType = ''; state.fCo = ''; state.fAgent = ''; state.fPay = ''; state.fShip = ''; state.fSoon = false;
      renderPolicies();
    });
    el.querySelectorAll('[data-vmode]').forEach(function (b) {
      b.addEventListener('click', function () { state.viewMode = b.getAttribute('data-vmode'); renderPolicies(); });
    });
    $('fSearch').addEventListener('input', function (e) {
      state.search = e.target.value;
      var pos = e.target.selectionStart;
      renderPolicies();
      var inp = $('fSearch');
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (err) {} }
    });
    ['fType', 'fCo', 'fAgent', 'fPay', 'fShip'].forEach(function (id) {
      $(id).addEventListener('change', function (e) { state[id] = e.target.value; renderPolicies(); });
    });
    $('fSoon').addEventListener('change', function (e) { state.fSoon = e.target.checked; renderPolicies(); });

    bindPolicyCardActions(el);
  }

  function renderGroupedCards(list) {
    var byId = {};
    list.forEach(function (p) { byId[p.id] = p; });
    var consumed = {};
    var out = [];

    list.forEach(function (p) {
      if (consumed[p.id]) return;
      var paired = null;
      // Direct pair link
      if (p.pair && byId[p.pair] && !consumed[p.pair]) {
        paired = byId[p.pair];
      } else if (p.plate) {
        // Fallback: same customer name & plate with Auto + PRB
        paired = list.find(function (other) {
          return !consumed[other.id] && other.id !== p.id &&
            (other.name || '').trim() === (p.name || '').trim() &&
            (other.plate || '').trim() === (p.plate || '').trim() &&
            ((p.type === 'ประกันรถยนต์' && other.type === 'พ.ร.บ.') || (p.type === 'พ.ร.บ.' && other.type === 'ประกันรถยนต์'));
        }) || null;
      }

      if (paired) {
        consumed[p.id] = true;
        consumed[paired.id] = true;
        var main = p.type === 'พ.ร.บ.' ? paired : p;
        var prb = p.type === 'พ.ร.บ.' ? p : paired;
        out.push(renderPolicyCardHtml(main, prb));
      } else {
        consumed[p.id] = true;
        out.push(renderPolicyCardHtml(p, null));
      }
    });
    return out.join('');
  }

  function renderPolicyCardHtml(p, pairedPrb) {
    var alertDays = Number(C.loadSettings().alertDays) || 45;
    var ps = C.calcPaymentSummary(p);
    var prbPs = pairedPrb ? C.calcPaymentSummary(pairedPrb) : null;
    var daysLeft = C.daysUntil(p.ed);
    var isSoon = !p.next && daysLeft !== null && daysLeft >= -30 && daysLeft <= alertDays;
    var isExpired = !p.next && daysLeft !== null && daysLeft < 0;

    var typeCls = p.type === 'พ.ร.บ.' ? 'b-prb' : (p.type === 'อัคคีภัย' ? 'b-fire' : 'b-auto');
    var payBadge = ps.status === 'paid'
      ? '<span class="badge b-paid">✓ ชำระครบแล้ว</span>'
      : (ps.status === 'partial'
        ? '<span class="badge b-partial">◐ ชำระบางส่วน (' + ps.pct + '%)</span>'
        : '<span class="badge b-unpaid">! ค้างชำระ</span>');

    var docCount = p.docs ? Object.keys(p.docs).filter(function (k) { return !!p.docs[k]; }).length : 0;

    var html = '<article class="policy-card' + (p.next ? ' is-renewed' : '') + (isSoon ? ' is-soon' : '') + '">';
    html += '<div class="policy-top"><div>' +
      '<div class="flex-gap mb-8" style="gap:5px">' +
        '<span class="badge ' + typeCls + '">' + C.escHtml(p.type) + (p.cover && p.type === 'ประกันรถยนต์' ? ' ' + C.escHtml(p.cover) : '') + '</span>' +
        '<span class="badge">' + C.escHtml(C.getCoName(p)) + '</span>' +
        payBadge +
        (p.next ? '<span class="badge b-renewed">↻ ต่ออายุแล้ว</span>' : '') +
        (isExpired ? '<span class="badge b-expired">หมดอายุ ' + Math.abs(daysLeft) + ' วัน</span>' : (isSoon ? '<span class="badge b-soon">อีก ' + daysLeft + ' วัน</span>' : '')) +
        (p.ship === 'ได้รับแล้ว' ? '<span class="badge b-ship">📦 ได้รับแล้ว</span>' : (p.ship === 'ส่งแล้ว' ? '<span class="badge b-ship">🚚 ส่งแล้ว</span>' : '')) +
      '</div>' +
      '<div class="policy-name">' + C.escHtml(p.name || 'ไม่ระบุชื่อ') + '</div>' +
      '<div class="policy-sub">' +
        (p.plate ? '🚗 ' + C.escHtml(p.plate) + ' • ' : '') +
        (p.model ? C.escHtml(p.model) + ' • ' : '') +
        'เลขที่: <strong>' + C.escHtml(p.pno || '-') + '</strong>' +
      '</div>' +
    '</div>' +
    '<div class="policy-amt">' +
      '<div class="tiny">เบี้ยรวม' + (pairedPrb ? ' (รวม พ.ร.บ.)' : '') + '</div>' +
      '<div class="big">' + C.fmtMoney(p.prem + (pairedPrb ? pairedPrb.prem : 0), 2) + '</div>' +
      (ps.status !== 'paid' ? '<div class="tiny" style="color:#B00020">ค้าง ' + C.fmtMoney(ps.remaining, 2) + ' บ.</div>' : '') +
      (p.disc > 0 ? '<div class="tiny">ส่วนลด ' + C.fmtMoney(p.disc, 0) + ' บ.</div>' : '') +
    '</div></div>';

    // Partial progress bar
    if (ps.status === 'partial') {
      html += '<div style="font-size:12px;font-weight:700;display:flex;justify-content:space-between">' +
        '<span>ชำระแล้ว ' + C.fmtMoney(ps.paidAmt, 2) + ' / ' + C.fmtMoney(ps.netDue, 2) + ' บ. (' + p.pay + (p.pay === 'ผ่อนชำระ' ? ' ' + p.inst + ' งวด' : '') + ')</span>' +
        '<span>คงเหลือ ' + C.fmtMoney(ps.remaining, 2) + ' บ.</span></div>' +
        '<div class="prog-wrap"><div class="prog-bar orange" style="width:' + ps.pct + '%"></div></div>';
    }

    html += '<div class="policy-meta">' +
      '<div>คุ้มครอง: <strong>' + C.fmtDateTh(p.sd) + ' – ' + C.fmtDateTh(p.ed) + '</strong></div>' +
      '<div>ชำระบริษัท: <strong>' + C.fmtMoney(p.payco, 2) + ' บ.</strong> (คอม ' + p.comm + '%)</div>' +
      '<div>ตัวแทน: <strong>' + C.escHtml(p.agent || '-') + '</strong></div>' +
      '<div>วิธีชำระ: <strong>' + C.escHtml(p.pay) + (p.pay === 'ผ่อนชำระ' ? ' (' + p.inst + ' งวด)' : '') + '</strong></div>' +
      (p.shipNo ? '<div>พัสดุ: <strong>' + C.escHtml(p.shipVia) + ' ' + C.escHtml(p.shipNo) + '</strong></div>' : '') +
      (docCount > 0 ? '<div>เอกสารแนบ: <strong>' + docCount + ' ไฟล์</strong></div>' : '') +
    '</div>';

    if (p.notes) {
      html += '<div style="font-size:12.5px;background:#FFFBE6;border:2px solid #111;padding:6px 9px;margin:6px 0"><strong>📝 บันทึก:</strong> ' + C.escHtml(p.notes) + '</div>';
    }

    if (p.renew && p.renew.note) {
      html += '<div style="font-size:12px;background:#EDE7FF;border:2px solid #111;padding:6px 9px;margin:6px 0">' +
        '<strong>↻ ประวัติต่ออายุ (' + C.fmtDateTh(p.renew.date) + '):</strong> ' + C.escHtml(p.renew.note) +
      '</div>';
    }

    // Paired PRB compact box inside grouped card
    if (pairedPrb) {
      html += '<div class="policy-pair-box">' +
        '<div><span class="badge b-prb">พ.ร.บ. คู่กัน</span> <strong>' + C.escHtml(C.getCoName(pairedPrb)) + '</strong> • ' +
        C.fmtMoney(pairedPrb.prem, 2) + ' บ. • ' +
        (prbPs.status === 'paid' ? '<span style="color:#0a7a42;font-weight:800">✓ ชำระครบ</span>' : '<span style="color:#B00020;font-weight:800">ค้าง ' + C.fmtMoney(prbPs.remaining, 2) + '</span>') +
        '</div>' +
        '<div class="flex-gap">' +
          '<button class="btn btn-sm btn-mint" data-pay-id="' + pairedPrb.id + '" type="button">ชำระ พ.ร.บ.</button>' +
          '<button class="btn btn-sm" data-edit-id="' + pairedPrb.id + '" type="button">แก้ พ.ร.บ.</button>' +
        '</div>' +
      '</div>';
    }

    html += '<div class="policy-actions">' +
      '<button class="btn btn-sm btn-mint" data-pay-id="' + p.id + '" type="button">💰 ชำระเงิน</button>' +
      '<button class="btn btn-sm btn-cyan" data-edit-id="' + p.id + '" type="button">✏️ แก้ไข</button>' +
      '<button class="btn btn-sm btn-yellow" data-renew-id="' + p.id + '" type="button">↻ เทียบรายละเอียด + ต่ออายุ</button>' +
      (p.prev ? '<button class="btn btn-sm btn-violet" data-cancel-renew="' + p.id + '" type="button">ยกเลิกต่ออายุ</button>' : '') +
      '<button class="btn btn-sm btn-coral" data-del-id="' + p.id + '" type="button">🗑️ ลบ</button>' +
    '</div>';

    html += '</article>';
    return html;
  }

  function bindPolicyCardActions(container) {
    container.querySelectorAll('[data-pay-id]').forEach(function (b) {
      b.addEventListener('click', function () { openPaymentModal(b.getAttribute('data-pay-id')); });
    });
    container.querySelectorAll('[data-edit-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = C.loadAllPolicies().find(function (x) { return x.id === b.getAttribute('data-edit-id'); });
        if (p) openPolicyForm(p);
      });
    });
    container.querySelectorAll('[data-renew-id]').forEach(function (b) {
      b.addEventListener('click', function () { openRenewalModal(b.getAttribute('data-renew-id')); });
    });
    container.querySelectorAll('[data-cancel-renew]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-cancel-renew');
        confirmDialog('ยืนยันยกเลิกการต่ออายุ', 'ต้องการยกเลิกสายต่ออายุของใบนี้และคืนสถานะให้ใบเดิมใช่หรือไม่?', 'ยืนยันยกเลิก', 'btn-violet', function () {
          var res = C.cancelRenewal(id);
          if (res.ok) { toast('ยกเลิกการต่ออายุและคืนสถานะใบเดิมแล้ว', 'ok'); renderActiveTab(); }
          else toast(res.error || 'เกิดข้อผิดพลาด', 'err');
        });
      });
    });
    container.querySelectorAll('[data-del-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-del-id');
        var p = C.loadAllPolicies().find(function (x) { return x.id === id; });
        confirmDialog(
          'ย้ายกรมธรรม์ลงถังขยะ',
          'ต้องการย้ายกรมธรรม์ของ <strong>' + C.escHtml(p ? p.name : id) + '</strong> ลงถังขยะหรือไม่?<br/><span class="text-muted">สามารถกู้คืนได้จากเมนู ตั้งค่า → ถังขยะ</span>',
          'ย้ายลงถังขยะ',
          'btn-coral',
          function () {
            var res = C.softDeletePolicy(id);
            if (res.ok) { toast('ย้ายลงถังขยะเรียบร้อย (กู้คืนได้)', 'ok'); renderActiveTab(); }
            else toast(res.error || 'ลบไม่สำเร็จ', 'err');
          }
        );
      });
    });
  }

  /* ============================================================
     MODAL: POLICY FORM (Numbered Sections 1–9 + Notes + Smart Paste)
     ============================================================ */
  function openPolicyForm(existing) {
    var isEdit = !!(existing && existing.id);
    var s = C.loadSettings();
    var p = existing ? C.normalizePolicy(existing) : C.normalizePolicy({
      id: '',
      type: 'ประกันรถยนต์',
      co: 'เทเวศ',
      cover: 'ป.1',
      repair: 'ซ่อมอู่',
      rtype: 'ซ่อมอู่',
      sd: C.todayIso(),
      ed: C.addYearsIso(C.todayIso(), 1),
      comm: s.defaultComm || 15,
      agent: s.execName,
      pay: 'โอน',
      inst: 1,
      ship: 'ยังไม่ส่ง'
    });
    state.pendingFormFiles = {};

    var html = '';
    // Smart Paste helper (Local OCR / LINE text parser)
    html +=
      '<div class="card-flat mb-12" style="background:#D9F9FF">' +
        '<div class="flex-between mb-8"><strong>⚡ ช่วยกรอกอัตโนมัติ (วางข้อความจากใบแจ้ง/PDF/LINE)</strong>' +
        '<button class="btn btn-sm btn-yellow" id="pfParseBtn" type="button">ดึงข้อมูลเข้าฟอร์ม</button></div>' +
        '<textarea class="textarea" id="pfRawText" style="min-height:58px" placeholder="ตัวอย่าง: บริษัท เทเวศ ผู้เอาประกัน: สมชาย ใจดี ทะเบียน: 1กข 4521 ชั้น 1 ซ่อมห้าง คุ้มครอง 01/01/2569 ถึง 01/01/2570 เบี้ยสุทธิ 15,000 ..."></textarea>' +
      '</div>';

    // Renewal diff notice if editing a renewed policy
    if (isEdit && p.prev && p.renew && Array.isArray(p.renew.changes) && p.renew.changes.length) {
      html += '<div class="card-flat mb-12" style="background:#EDE7FF">' +
        '<strong>↻ สรุปการเปลี่ยนแปลงจากใบเดิม (' + C.fmtDateTh(p.renew.date) + ')</strong>' +
        '<div style="font-size:12.5px;margin-top:4px">' +
        p.renew.changes.map(function (c) {
          return '• <strong>' + C.escHtml(c.field) + ':</strong> ' + C.escHtml(c.oldVal) + ' → ' + C.escHtml(c.newVal);
        }).join('<br/>') +
        '</div></div>';
    }

    // Section 1: Customer
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">1</span>ข้อมูลลูกค้า</div>' +
        '<div class="form-row">' +
          '<div class="field"><label>ชื่อลูกค้า *</label><input class="input" id="pfName" value="' + C.escHtml(p.name) + '" placeholder="ชื่อ-นามสกุล หรือบริษัท" /></div>' +
          '<div class="field"><label>เบอร์โทร</label><input class="input" id="pfPhone" value="' + C.escHtml(p.phone) + '" placeholder="08x-xxx-xxxx" /></div>' +
        '</div>' +
        '<div class="form-row">' +
          '<div class="field"><label>ที่อยู่ส่งเอกสารทางไปรษณีย์</label><input class="input" id="pfMail" value="' + C.escHtml(p.mail) + '" /></div>' +
          '<div class="field"><label>ตัวแทนผู้ดูแล</label><input class="input" id="pfAgent" value="' + C.escHtml(p.agent) + '" /></div>' +
        '</div>' +
      '</div>';

    // Section 2: Type & Company
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">2</span>ประเภทและบริษัทประกัน</div>' +
        '<div class="form-row c3">' +
          '<div class="field"><label>ประเภท</label><select class="select" id="pfType">' +
            C.TYPES.map(function (t) { return '<option value="' + t + '"' + (p.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label>บริษัท</label><select class="select" id="pfCo">' +
            C.COMPANIES.map(function (c) { return '<option value="' + c + '"' + (p.co === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field' + (p.co === 'อื่นๆ' ? '' : ' hide') + '" id="pfOtherWrap"><label>ระบุชื่อบริษัท</label><input class="input" id="pfOther" value="' + C.escHtml(p.other) + '" /></div>' +
        '</div>' +
      '</div>';

    // Section 3: Vehicle / Property
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">3</span><span id="pfSec3Title">ข้อมูลรถหรือทรัพย์สิน</span></div>' +
        '<div class="form-row">' +
          '<div class="field" id="pfPlateWrap"><label>ทะเบียนรถ</label><input class="input" id="pfPlate" value="' + C.escHtml(p.plate) + '" placeholder="เช่น 1กข 4521 กทม" /></div>' +
          '<div class="field"><label id="pfModelLabel">ยี่ห้อ / รุ่น / ปี</label><input class="input" id="pfModel" value="' + C.escHtml(p.model) + '" /></div>' +
        '</div>' +
        '<div class="form-row c1"><div class="field"><label id="pfAssetLabel">ทุนซ่อมตัวรถ / รายละเอียดทรัพย์สิน</label><input class="input" id="pfAsset" value="' + C.escHtml(p.asset) + '" /></div></div>' +
      '</div>';

    // Section 4: Details
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">4</span>รายละเอียดกรมธรรม์</div>' +
        '<div class="form-row c3">' +
          '<div class="field"><label>เลขกรมธรรม์</label><input class="input" id="pfPno" value="' + C.escHtml(p.pno) + '" /></div>' +
          '<div class="field"><label>วันเริ่มคุ้มครอง</label><input class="input" type="date" id="pfSd" value="' + C.escHtml(p.sd) + '" /></div>' +
          '<div class="field"><label>วันหมดอายุ</label><input class="input" type="date" id="pfEd" value="' + C.escHtml(p.ed) + '" /></div>' +
        '</div>' +
        '<div class="form-row" id="pfAutoDetailRow">' +
          '<div class="field"><label>ชั้นประกัน</label><select class="select" id="pfCover">' +
            C.COVERS.map(function (c) { return '<option value="' + c + '"' + (p.cover === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label>ประเภทซ่อม</label><select class="select" id="pfRepair">' +
            ['ซ่อมอู่', 'ซ่อมห้าง', ''].map(function (r) { return '<option value="' + r + '"' + ((p.repair || p.rtype) === r ? ' selected' : '') + '>' + (r || '-') + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
      '</div>';

    // Section 5: Premium & Commission
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">5</span>เบี้ยประกันและค่าคอมมิชชั่น</div>' +
        '<div class="flex-gap mb-8">' +
          '<button class="btn btn-sm btn-yellow" id="pfCalcBtn" type="button">🧮 คำนวณอากร 0.4% (ปัดขึ้น) + VAT 7%</button>' +
        '</div>' +
        '<div class="form-row c3">' +
          '<div class="field"><label>เบี้ยสุทธิ (บาท)</label><input class="input" type="number" step="0.01" id="pfNet" value="' + (p.net || '') + '" /></div>' +
          '<div class="field"><label>อากรแสตมป์</label><input class="input" type="number" step="1" id="pfStamp" value="' + (p.stamp || '') + '" /></div>' +
          '<div class="field"><label>ภาษี VAT 7%</label><input class="input" type="number" step="0.01" id="pfVat" value="' + (p.vat || '') + '" /></div>' +
        '</div>' +
        '<div class="form-row c3">' +
          '<div class="field"><label>รวมเป็นเงิน (บาท)</label><input class="input" type="number" step="0.01" id="pfPrem" value="' + (p.prem || '') + '" /></div>' +
          '<div class="field"><label>ส่วนลดเบี้ยรายคัน</label><input class="input" type="number" step="0.01" id="pfDisc" value="' + (p.disc || '') + '" /></div>' +
          '<div class="field"><label>ค่าคอมมิชชั่น (0–20%)</label><input class="input" type="number" min="0" max="20" step="0.5" id="pfComm" value="' + p.comm + '" /></div>' +
        '</div>' +
        '<div class="card-flat card-cyan flex-between">' +
          '<strong>ชำระบริษัท (รวมเป็นเงิน − ค่าคอม)</strong>' +
          '<strong style="font-size:18px" id="pfPayCoText">' + C.fmtMoney(p.payco, 2) + ' บาท</strong>' +
        '</div>' +
      '</div>';

    // Section 6: Paired PRB (create mode only)
    if (!isEdit) {
      html +=
        '<div class="form-section" id="pfPairSec"><div class="form-section-head"><span class="step-num">6</span>พ.ร.บ. ที่ทำคู่กัน</div>' +
          '<label class="check-row mb-8"><input type="checkbox" id="pfAddPrb" /> สร้างรายการ พ.ร.บ. ผูกกับรถคันเดียวกันพร้อมกันเลย</label>' +
          '<div class="form-row c3 hide" id="pfPrbFields">' +
            '<div class="field"><label>เบี้ย พ.ร.บ. สุทธิ</label><input class="input" type="number" step="0.01" id="pfPrbNet" value="600" /></div>' +
            '<div class="field"><label>เบี้ย พ.ร.บ. รวม</label><input class="input" type="number" step="0.01" id="pfPrbPrem" value="645.21" /></div>' +
            '<div class="field"><label>เลขกรมธรรม์ พ.ร.บ.</label><input class="input" id="pfPrbPno" placeholder="เว้นว่างได้" /></div>' +
          '</div>' +
        '</div>';
    }

    // Section 7: Payment
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">7</span>การชำระเงิน</div>' +
        '<div class="form-row c3">' +
          '<div class="field"><label>วิธีชำระ</label><select class="select" id="pfPay">' +
            ['โอน', 'เงินสด', 'ตัดบัตรเครดิต', 'ผ่อนชำระ'].map(function (m) { return '<option value="' + m + '"' + (p.pay === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label>จำนวนงวด (กรณีผ่อน)</label><input class="input" type="number" min="1" max="24" id="pfInst" value="' + p.inst + '" /></div>' +
          '<div class="field"><label>วันที่ตัดบัตร (ถ้ามี)</label><input class="input" type="date" id="pfCcd" value="' + C.escHtml(p.ccd) + '" /></div>' +
        '</div>' +
        '<div class="text-muted" style="font-size:12.5px">💡 บันทึกการชำระเงินจริง ชำระบางส่วน แนบสลิป และยกเลิกงวดได้ที่ปุ่ม <strong>“💰 ชำระเงิน”</strong> บนการ์ดกรมธรรม์</div>' +
      '</div>';

    // Section 8: Shipping
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">8</span>สถานะการส่งเอกสาร</div>' +
        '<div class="form-row c3">' +
          '<div class="field"><label>สถานะจัดส่ง</label><select class="select" id="pfShip">' +
            ['ยังไม่ส่ง', 'ส่งแล้ว', 'ได้รับแล้ว'].map(function (st) { return '<option value="' + st + '"' + (p.ship === st ? ' selected' : '') + '>' + st + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label>ช่องทางส่ง</label><input class="input" id="pfShipVia" value="' + C.escHtml(p.shipVia) + '" placeholder="EMS / Kerry / Flash / มือ" /></div>' +
          '<div class="field"><label>วันที่ส่ง</label><input class="input" type="date" id="pfShipDate" value="' + C.escHtml(p.shipDate) + '" /></div>' +
        '</div>' +
        '<div class="form-row c1"><div class="field"><label>เลขพัสดุ</label><input class="input" id="pfShipNo" value="' + C.escHtml(p.shipNo) + '" /></div></div>' +
      '</div>';

    // Section 9: Attachments (5 slots stored in IndexedDB)
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">9</span>เอกสารแนบ (5 ช่อง — เก็บใน IndexedDB)</div>' +
        '<div class="doc-grid" id="pfDocGrid">' +
        C.DOC_SLOTS.map(function (sl) {
          var meta = p.docs && p.docs[sl.key];
          return '<div class="doc-slot" data-slot="' + sl.key + '">' +
            '<div class="doc-slot-title">' + sl.label + '</div>' +
            '<div id="docPrev-' + sl.key + '"><div class="doc-empty">' + (meta ? 'กำลังโหลด...' : 'ยังไม่มีไฟล์') + '</div></div>' +
            '<label class="btn btn-sm btn-cyan" style="text-align:center;cursor:pointer">📎 เลือกไฟล์<input type="file" accept="image/*,application/pdf" class="hide" data-doc-input="' + sl.key + '" /></label>' +
            (meta ? '<button class="btn btn-sm btn-coral" type="button" data-doc-del="' + sl.key + '">ลบไฟล์</button>' : '') +
          '</div>';
        }).join('') +
        '</div>' +
      '</div>';

    // General Notes (Phase 1)
    html +=
      '<div class="form-section"><div class="form-section-head"><span class="step-num">📝</span>บันทึกทั่วไปของกรมธรรม์</div>' +
        '<textarea class="textarea" id="pfNotes" placeholder="เช่น ลูกค้าขอนัดส่งใบเสนอราคาทุกเดือน, เงื่อนไขพิเศษ ฯลฯ">' + C.escHtml(p.notes) + '</textarea>' +
      '</div>';

    openModal({
      title: isEdit ? '✏️ แก้ไขกรมธรรม์ — ' + (p.name || p.pno) : '＋ เพิ่มกรมธรรม์ใหม่',
      wide: true,
      bodyHtml: html,
      footHtml:
        '<button class="btn" type="button" id="pfCancel">ยกเลิก</button>' +
        '<button class="btn btn-yellow" type="button" id="pfSave">💾 บันทึกกรมธรรม์</button>',
      onReady: function (close) {
        function syncTypeUI() {
          var t = $('pfType').value;
          if (t === 'อัคคีภัย') {
            $('pfSec3Title').textContent = 'ข้อมูลทรัพย์สิน / อาคาร';
            $('pfPlateWrap').classList.add('hide');
            $('pfModelLabel').textContent = 'ลักษณะอาคาร / ที่ตั้งทรัพย์สิน';
            $('pfAssetLabel').textContent = 'ทุนประกันอัคคีภัย';
            $('pfAutoDetailRow').classList.add('hide');
            if ($('pfPairSec')) $('pfPairSec').classList.add('hide');
          } else {
            $('pfSec3Title').textContent = 'ข้อมูลรถยนต์';
            $('pfPlateWrap').classList.remove('hide');
            $('pfModelLabel').textContent = 'ยี่ห้อ / รุ่น / ปี';
            $('pfAssetLabel').textContent = 'ทุนซ่อมตัวรถ';
            $('pfAutoDetailRow').classList.toggle('hide', t === 'พ.ร.บ.');
            if ($('pfPairSec')) $('pfPairSec').classList.toggle('hide', t !== 'ประกันรถยนต์');
          }
        }
        function updatePayCo() {
          var prem = C.num($('pfPrem').value);
          var net = C.num($('pfNet').value);
          var comm = C.num($('pfComm').value);
          var r = C.calcPayCompany(prem, net, comm);
          $('pfPayCoText').textContent = C.fmtMoney(r.payco, 2) + ' บาท (คอม ' + C.fmtMoney(r.commAmt, 2) + ' บ.)';
        }

        $('pfType').addEventListener('change', syncTypeUI);
        $('pfCo').addEventListener('change', function () {
          $('pfOtherWrap').classList.toggle('hide', $('pfCo').value !== 'อื่นๆ');
        });
        $('pfCalcBtn').addEventListener('click', function () {
          var r = C.calcStampAndVat($('pfNet').value);
          $('pfStamp').value = r.stamp;
          $('pfVat').value = r.vat;
          $('pfPrem').value = r.prem;
          updatePayCo();
          toast('คำนวณอากร 0.4% (ปัดขึ้น) และ VAT 7% แล้ว', 'ok');
        });
        ['pfPrem', 'pfNet', 'pfComm'].forEach(function (id) {
          $(id).addEventListener('input', updatePayCo);
        });
        if ($('pfAddPrb')) {
          $('pfAddPrb').addEventListener('change', function (e) {
            $('pfPrbFields').classList.toggle('hide', !e.target.checked);
          });
        }

        // Smart Paste Parser
        $('pfParseBtn').addEventListener('click', function () {
          var parsed = V.parsePolicyText($('pfRawText').value);
          var count = Object.keys(parsed).length;
          if (!count) { toast('ยังไม่พบข้อมูลที่ดึงได้ ลองตรวจสอบข้อความอีกครั้ง', 'warn'); return; }
          if (parsed.co) { $('pfCo').value = parsed.co; $('pfOtherWrap').classList.add('hide'); }
          if (parsed.type) { $('pfType').value = parsed.type; syncTypeUI(); }
          if (parsed.cover) $('pfCover').value = parsed.cover;
          if (parsed.repair) $('pfRepair').value = parsed.repair;
          if (parsed.pno) $('pfPno').value = parsed.pno;
          if (parsed.name) $('pfName').value = parsed.name;
          if (parsed.phone) $('pfPhone').value = parsed.phone;
          if (parsed.plate) $('pfPlate').value = parsed.plate;
          if (parsed.sd) $('pfSd').value = parsed.sd;
          if (parsed.ed) $('pfEd').value = parsed.ed;
          if (parsed.asset) $('pfAsset').value = parsed.asset;
          if (parsed.net) $('pfNet').value = parsed.net;
          if (parsed.stamp) $('pfStamp').value = parsed.stamp;
          if (parsed.vat) $('pfVat').value = parsed.vat;
          if (parsed.prem) $('pfPrem').value = parsed.prem;
          if (parsed.disc) $('pfDisc').value = parsed.disc;
          updatePayCo();
          toast('ดึงข้อมูลเข้าฟอร์มสำเร็จ ' + count + ' ช่อง (กรุณาตรวจสอบก่อนบันทึก)', 'ok');
        });

        // Load existing attachments from IndexedDB
        if (isEdit && p.docs) {
          C.DOC_SLOTS.forEach(function (sl) {
            if (!p.docs[sl.key]) return;
            C.getFile(p.id, sl.key).then(function (rec) {
              var box = $('docPrev-' + sl.key);
              if (!box) return;
              if (rec && rec.dataUrl) {
                if (rec.dataUrl.indexOf('data:image/') === 0) {
                  box.innerHTML = '<img class="doc-thumb" src="' + rec.dataUrl + '" alt="' + sl.label + '" />';
                  box.querySelector('img').addEventListener('click', function () { viewImageLightbox(rec.dataUrl, sl.label); });
                } else {
                  box.innerHTML = '<div class="doc-empty" style="cursor:pointer;background:#D9F9FF">📄 ' + C.escHtml(rec.name || 'PDF') + '<br/>(แตะเปิดดู)</div>';
                  box.firstChild.addEventListener('click', function () { viewImageLightbox(rec.dataUrl, sl.label); });
                }
              } else {
                box.innerHTML = '<div class="doc-empty">ไม่พบข้อมูลไฟล์ในเครื่อง</div>';
              }
            }).catch(function () {});
          });
        }

        // Upload new attachment
        document.querySelectorAll('[data-doc-input]').forEach(function (inp) {
          inp.addEventListener('change', function () {
            var slot = inp.getAttribute('data-doc-input');
            var file = inp.files && inp.files[0];
            if (!file) return;
            C.compressImageFile(file, 1280, 0.78).then(function (rec) {
              state.pendingFormFiles[slot] = rec;
              var box = $('docPrev-' + slot);
              if (rec.dataUrl.indexOf('data:image/') === 0) {
                box.innerHTML = '<img class="doc-thumb" src="' + rec.dataUrl + '" alt="new" />';
                box.querySelector('img').addEventListener('click', function () { viewImageLightbox(rec.dataUrl, slot); });
              } else {
                box.innerHTML = '<div class="doc-empty" style="background:#D9F9FF">📄 ' + C.escHtml(rec.name) + ' (พร้อมบันทึก)</div>';
              }
              toast('แนบไฟล์เรียบร้อย (จะถูกบันทึกเมื่อกดปุ่มบันทึกกรมธรรม์)', 'ok');
            }).catch(function (err) { toast('อ่านไฟล์ไม่สำเร็จ: ' + err.message, 'err'); });
          });
        });

        // Delete existing attachment
        document.querySelectorAll('[data-doc-del]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var slot = btn.getAttribute('data-doc-del');
            state.pendingFormFiles[slot] = { remove: true };
            $('docPrev-' + slot).innerHTML = '<div class="doc-empty">จะถูกลบเมื่อบันทึก</div>';
            btn.classList.add('hide');
          });
        });

        syncTypeUI();
        updatePayCo();

        $('pfCancel').addEventListener('click', close);
        $('pfSave').addEventListener('click', function () {
          var name = $('pfName').value.trim();
          if (!name) { toast('กรุณากรอกชื่อลูกค้า', 'warn'); $('pfName').focus(); return; }

          var net = C.round2(C.num($('pfNet').value));
          var stamp = Math.round(C.num($('pfStamp').value));
          var vat = C.round2(C.num($('pfVat').value));
          var prem = C.round2(C.num($('pfPrem').value) || (net + stamp + vat));
          var comm = Math.max(0, Math.min(20, C.num($('pfComm').value)));
          var payco = C.calcPayCompany(prem, net, comm).payco;

          var targetId = isEdit ? p.id : C.uid('pol');
          var docsMeta = Object.assign({}, p.docs);
          var fileOps = [];
          Object.keys(state.pendingFormFiles).forEach(function (slot) {
            var f = state.pendingFormFiles[slot];
            if (f.remove) {
              delete docsMeta[slot];
              fileOps.push(C.deleteFile(targetId, slot));
            } else {
              docsMeta[slot] = { name: f.name, size: f.size, type: f.type, ts: Date.now() };
              fileOps.push(C.putFile(targetId, slot, f));
            }
          });

          var patch = {
            id: targetId,
            name: name,
            phone: $('pfPhone').value.trim(),
            mail: $('pfMail').value.trim(),
            agent: $('pfAgent').value.trim(),
            type: $('pfType').value,
            co: $('pfCo').value,
            other: $('pfOther').value.trim(),
            plate: $('pfPlate').value.trim(),
            model: $('pfModel').value.trim(),
            asset: $('pfAsset').value.trim(),
            pno: $('pfPno').value.trim(),
            sd: $('pfSd').value,
            ed: $('pfEd').value,
            cover: $('pfCover').value,
            repair: $('pfRepair').value,
            rtype: $('pfRepair').value,
            net: net,
            stamp: stamp,
            vat: vat,
            prem: prem,
            disc: C.round2(C.num($('pfDisc').value)),
            comm: comm,
            payco: payco,
            pay: $('pfPay').value,
            inst: Math.max(1, Math.round(C.num($('pfInst').value) || 1)),
            ccd: $('pfCcd').value,
            ship: $('pfShip').value,
            shipVia: $('pfShipVia').value.trim(),
            shipDate: $('pfShipDate').value,
            shipNo: $('pfShipNo').value.trim(),
            notes: $('pfNotes').value.trim(),
            docs: docsMeta
          };

          // Paired PRB creation on new Auto policy
          var addPrb = !isEdit && $('pfAddPrb') && $('pfAddPrb').checked && patch.type === 'ประกันรถยนต์';
          var prbId = addPrb ? C.uid('prb') : '';
          if (addPrb) patch.pair = prbId;

          Promise.all(fileOps).then(function () {
            var res = C.upsertPolicy(patch);
            if (!res.ok) { toast(res.error || 'บันทึกไม่สำเร็จ', 'err'); return; }
            if (addPrb) {
              var prbNet = C.num($('pfPrbNet').value);
              var prbCalc = C.calcStampAndVat(prbNet);
              var prbPrem = C.round2(C.num($('pfPrbPrem').value) || prbCalc.prem);
              C.upsertPolicy({
                id: prbId,
                name: patch.name,
                phone: patch.phone,
                mail: patch.mail,
                agent: patch.agent,
                type: 'พ.ร.บ.',
                co: patch.co,
                other: patch.other,
                cover: 'พ.ร.บ.',
                plate: patch.plate,
                model: patch.model,
                pno: $('pfPrbPno').value.trim(),
                sd: patch.sd,
                ed: patch.ed,
                net: prbNet,
                stamp: prbCalc.stamp,
                vat: prbCalc.vat,
                prem: prbPrem,
                comm: 12,
                payco: C.calcPayCompany(prbPrem, prbNet, 12).payco,
                pay: patch.pay,
                ship: patch.ship,
                pair: targetId
              }, { label: 'สร้าง พ.ร.บ. คู่กับ ' + patch.name });
            }
            close();
            toast(isEdit ? 'บันทึกการแก้ไขเรียบร้อย ✓' : (addPrb ? 'เพิ่มประกันรถยนต์ + พ.ร.บ. คู่กันเรียบร้อย ✓' : 'เพิ่มกรมธรรม์ใหม่เรียบร้อย ✓'), 'ok');
            renderActiveTab();
          }).catch(function (err) {
            toast('บันทึกไฟล์แนบไม่สำเร็จ: ' + err.message, 'err');
          });
        });
      }
    });
  }

  /* ============================================================
     MODAL: PAYMENT (Partial Payments + Installments + Slip + Void)
     ============================================================ */
  function openPaymentModal(id) {
    var all = C.loadAllPolicies();
    var p = all.find(function (x) { return x.id === id; });
    if (!p) { toast('ไม่พบกรมธรรม์', 'err'); return; }
    var ps = C.calcPaymentSummary(p);
    var defaultAmt = ps.remaining > 0
      ? (p.pay === 'ผ่อนชำระ' && p.inst > 1 ? C.round2(Math.min(ps.remaining, ps.netDue / p.inst)) : ps.remaining)
      : 0;
    var pendingSlip = null;

    var histHtml = (p.payments || []).length === 0
      ? '<div class="empty-box" style="padding:12px">ยังไม่มีประวัติการชำระเงิน</div>'
      : p.payments.map(function (item, idx) {
          return '<div class="card-flat mb-8 flex-between" style="opacity:' + (item.voided ? '0.55' : '1') + ';background:' + (item.voided ? '#EAE6D9' : '#FFFFFF') + '">' +
            '<div>' +
              '<strong>' + (item.voided ? '<s>' : '') + C.fmtMoney(item.amt, 2) + ' บาท' + (item.voided ? '</s> (ยกเลิกแล้ว)' : '') + '</strong> ' +
              '<span class="badge">' + C.escHtml(item.method || p.pay) + '</span>' +
              '<div class="text-muted" style="font-size:12px">' + C.fmtDateTh(item.date) + (item.note ? ' • ' + C.escHtml(item.note) : '') + '</div>' +
            '</div>' +
            '<div class="flex-gap">' +
              (item.slipKey ? '<button class="btn btn-sm btn-cyan" data-view-slip="' + item.slipKey + '" type="button">ดูสลิป</button>' : '') +
              (!item.voided ? '<button class="btn btn-sm btn-coral" data-void-idx="' + idx + '" type="button">ยกเลิก</button>' : '') +
            '</div>' +
          '</div>';
        }).join('');

    var html =
      '<div class="card-flat card-cream mb-12">' +
        '<div class="flex-between"><div><strong>' + C.escHtml(p.name) + '</strong><div class="text-muted" style="font-size:12.5px">' + C.escHtml(C.getCoName(p)) + ' • ' + C.escHtml(p.pno || p.type) + '</div></div>' +
        '<span class="badge ' + (ps.status === 'paid' ? 'b-paid' : (ps.status === 'partial' ? 'b-partial' : 'b-unpaid')) + '">' +
          (ps.status === 'paid' ? '✓ ชำระครบแล้ว' : (ps.status === 'partial' ? '◐ ชำระบางส่วน' : '! ค้างชำระ')) +
        '</span></div>' +
        '<div class="grid grid-3 mt-8">' +
          '<div><div class="kpi-label">ยอดสุทธิ (หักส่วนลด)</div><div class="fw-800">' + C.fmtMoney(ps.netDue, 2) + ' บ.</div></div>' +
          '<div><div class="kpi-label">ชำระแล้ว</div><div class="fw-800" style="color:#0a7a42">' + C.fmtMoney(ps.paidAmt, 2) + ' บ.</div></div>' +
          '<div><div class="kpi-label">คงเหลือ</div><div class="fw-800" style="color:#B00020">' + C.fmtMoney(ps.remaining, 2) + ' บ.</div></div>' +
        '</div>' +
        '<div class="prog-wrap"><div class="prog-bar ' + (ps.status === 'paid' ? '' : 'orange') + '" style="width:' + ps.pct + '%"></div></div>' +
      '</div>';

    if (ps.remaining > 0) {
      html +=
        '<div class="form-section"><div class="form-section-head"><span class="step-num">＋</span>บันทึกรับชำระใหม่ (รองรับบางส่วน/รายงวด)</div>' +
          '<div class="form-row c3">' +
            '<div class="field"><label>จำนวนเงิน (บาท)</label><input class="input" type="number" step="0.01" id="pmAmt" value="' + defaultAmt + '" /></div>' +
            '<div class="field"><label>วันที่ชำระ</label><input class="input" type="date" id="pmDate" value="' + C.todayIso() + '" /></div>' +
            '<div class="field"><label>วิธีชำระ</label><select class="select" id="pmMethod">' +
              ['โอน', 'เงินสด', 'ตัดบัตรเครดิต', 'ผ่อนชำระ'].map(function (m) { return '<option value="' + m + '"' + (p.pay === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') +
            '</select></div>' +
          '</div>' +
          '<div class="form-row">' +
            '<div class="field"><label>หมายเหตุ / งวดที่</label><input class="input" id="pmNote" placeholder="' + (p.pay === 'ผ่อนชำระ' ? 'งวดที่ ' + (ps.activeCount + 1) + '/' + p.inst : 'เช่น โอนเต็ม / มัดจำ') + '" /></div>' +
            '<div class="field"><label>แนบสลิปการชำระ (ภาพ)</label><input class="input input-sm" type="file" accept="image/*" id="pmSlip" /></div>' +
          '</div>' +
          '<div class="flex-gap">' +
            '<button class="btn btn-mint" id="pmAddBtn" type="button">💾 บันทึกรายการชำระนี้</button>' +
            '<button class="btn btn-sm btn-yellow" id="pmFillFull" type="button">ใส่เต็มยอดคงเหลือ (' + C.fmtMoney(ps.remaining, 2) + ')</button>' +
          '</div>' +
        '</div>';
    }

    html += '<div class="form-section"><div class="form-section-head"><span class="step-num">📋</span>ประวัติการชำระเงิน</div>' + histHtml + '</div>';

    openModal({
      title: '💰 จัดการการชำระเงิน',
      bodyHtml: html,
      onReady: function () {
        if ($('pmFillFull')) {
          $('pmFillFull').addEventListener('click', function () { $('pmAmt').value = ps.remaining; });
        }
        if ($('pmSlip')) {
          $('pmSlip').addEventListener('change', function (e) {
            var f = e.target.files && e.target.files[0];
            if (!f) return;
            C.compressImageFile(f, 1080, 0.78).then(function (rec) {
              pendingSlip = rec;
              toast('เตรียมแนบสลิป ' + f.name + ' แล้ว', 'ok');
            });
          });
        }
        if ($('pmAddBtn')) {
          $('pmAddBtn').addEventListener('click', function () {
            var amt = C.round2(C.num($('pmAmt').value));
            if (amt <= 0) { toast('กรุณากรอกจำนวนเงินมากกว่า 0', 'warn'); return; }
            var payId = C.uid('pay');
            var saveRec = function (slipSlot) {
              var newList = (p.payments || []).slice();
              newList.push({
                id: payId,
                date: $('pmDate').value || C.todayIso(),
                amt: amt,
                method: $('pmMethod').value,
                note: $('pmNote').value.trim(),
                slipKey: slipSlot || '',
                voided: false
              });
              var patch = { payments: newList };
              if ($('pmMethod').value === 'ตัดบัตรเครดิต') { patch.ccd = $('pmDate').value; patch.cca = amt; }
              C.upsertPolicy(Object.assign({ id: p.id }, patch), { label: 'รับชำระ ' + C.fmtMoney(amt, 2) + ' บ. (' + p.name + ')' });
              toast('บันทึกการรับชำระ ' + C.fmtMoney(amt, 2) + ' บ. เรียบร้อย ✓', 'ok');
              renderActiveTab();
              openPaymentModal(p.id);
            };
            if (pendingSlip) {
              var slot = 'slip_' + payId;
              C.putFile(p.id, slot, pendingSlip).then(function () { saveRec(slot); }).catch(function (err) {
                toast('แนบสลิปไม่สำเร็จ: ' + err.message, 'err');
              });
            } else {
              saveRec('');
            }
          });
        }
        document.querySelectorAll('[data-view-slip]').forEach(function (b) {
          b.addEventListener('click', function () {
            var slot = b.getAttribute('data-view-slip');
            C.getFile(p.id, slot).then(function (rec) {
              if (rec && rec.dataUrl) viewImageLightbox(rec.dataUrl, 'สลิปการชำระเงิน');
              else toast('ไม่พบไฟล์สลิปในเครื่องนี้', 'warn');
            });
          });
        });
        document.querySelectorAll('[data-void-idx]').forEach(function (b) {
          b.addEventListener('click', function () {
            var idx = Number(b.getAttribute('data-void-idx'));
            var target = p.payments[idx];
            confirmDialog('ยืนยันยกเลิกรายการชำระ', 'ยกเลิกรายการรับชำระ <strong>' + C.fmtMoney(target.amt, 2) + ' บาท</strong> ใช่หรือไม่? ยอดคงเหลือจะถูกคำนวณใหม่ทันที', 'ยกเลิกรายการนี้', 'btn-coral', function () {
              var copy = (p.payments || []).map(function (x, i) {
                return i === idx ? Object.assign({}, x, { voided: true, voidedAt: Date.now() }) : Object.assign({}, x);
              });
              C.upsertPolicy({ id: p.id, payments: copy }, { label: 'ยกเลิกการชำระ ' + C.fmtMoney(target.amt, 2) + ' บ.' });
              toast('ยกเลิกรายการชำระและคำนวณยอดคงเหลือใหม่แล้ว', 'ok');
              renderActiveTab();
              openPaymentModal(p.id);
            });
          });
        });
      }
    });
  }

  /* ============================================================
     MODAL: RENEWAL DIFF PICKER + PAIRED PRB RENEWAL
     ============================================================ */
  function openRenewalModal(oldId) {
    var all = C.loadAllPolicies();
    var oldP = all.find(function (x) { return x.id === oldId; });
    if (!oldP) { toast('ไม่พบกรมธรรม์', 'err'); return; }
    if (oldP.next) { toast('กรมธรรม์ใบนี้ถูกต่ออายุไปแล้ว (สามารถยกเลิกต่ออายุได้ที่ใบใหม่)', 'warn'); return; }

    var pairedPrb = oldP.pair ? all.find(function (x) { return x.id === oldP.pair && !x.del && !x.next; }) : null;
    var nextSd = oldP.ed ? C.addDaysIso(oldP.ed, 1) : C.todayIso();
    var nextEd = C.addYearsIso(nextSd, 1);

    var fields = [
      { key: 'co', label: 'บริษัทประกัน', oldVal: C.getCoName(oldP), newVal: C.getCoName(oldP), type: 'select', opts: C.COMPANIES },
      { key: 'cover', label: 'ชั้นประกัน', oldVal: oldP.cover, newVal: oldP.cover, type: 'select', opts: C.COVERS },
      { key: 'repair', label: 'ประเภทซ่อม', oldVal: oldP.repair || oldP.rtype, newVal: oldP.repair || oldP.rtype, type: 'select', opts: ['ซ่อมอู่', 'ซ่อมห้าง', ''] },
      { key: 'asset', label: 'ทุนซ่อม / ทรัพย์สิน', oldVal: oldP.asset, newVal: oldP.asset, type: 'text' },
      { key: 'pno', label: 'เลขกรมธรรม์', oldVal: oldP.pno, newVal: '', type: 'text' },
      { key: 'net', label: 'เบี้ยสุทธิ (บาท)', oldVal: oldP.net, newVal: oldP.net, type: 'number' },
      { key: 'prem', label: 'เบี้ยรวม (บาท)', oldVal: oldP.prem, newVal: oldP.prem, type: 'number' },
      { key: 'disc', label: 'ส่วนลด (บาท)', oldVal: oldP.disc, newVal: 0, type: 'number' }
    ];
    var picks = {};
    fields.forEach(function (f) { picks[f.key] = (f.key === 'pno' || f.key === 'disc') ? 'new' : 'new'; });

    var html =
      '<div class="alert-banner info mb-12">' +
        '<span>กำลังต่ออายุจาก <strong>' + C.escHtml(oldP.name) + '</strong> (' + C.escHtml(oldP.plate || oldP.type) + ')<br/>' +
        'ช่วงคุ้มครองใหม่: <strong>' + C.fmtDateTh(nextSd) + ' – ' + C.fmtDateTh(nextEd) + '</strong></span>' +
        '<div class="flex-gap">' +
          '<button class="btn btn-sm" id="rnPickAllOld" type="button">ใช้เดิมทั้งหมด</button>' +
          '<button class="btn btn-sm btn-yellow" id="rnPickAllNew" type="button">ใช้ใหม่ทั้งหมด</button>' +
        '</div>' +
      '</div>';

    html += '<div class="form-row mb-12">' +
      '<div class="field"><label>วันเริ่มคุ้มครองใหม่</label><input class="input" type="date" id="rnSd" value="' + nextSd + '" /></div>' +
      '<div class="field"><label>วันหมดอายุใหม่</label><input class="input" type="date" id="rnEd" value="' + nextEd + '" /></div>' +
    '</div>';

    html += '<div class="card-flat card-yellow mb-12 flex-between" id="rnDeltaBar">' +
      '<strong>สรุปการเปลี่ยนแปลงเบี้ย:</strong><strong id="rnDeltaText">เท่าเดิม (0.0%)</strong>' +
    '</div>';

    fields.forEach(function (f) {
      var inputHtml = f.type === 'select'
        ? '<select class="select input-sm" id="rnNew-' + f.key + '">' + f.opts.map(function (o) { return '<option value="' + o + '"' + (String(f.newVal) === String(o) ? ' selected' : '') + '>' + (o || '-') + '</option>'; }).join('') + '</select>'
        : '<input class="input input-sm" type="' + f.type + '" step="0.01" id="rnNew-' + f.key + '" value="' + C.escHtml(f.newVal) + '" />';
      html +=
        '<div class="diff-item">' +
          '<div class="fw-800" style="font-size:13px">' + f.label + '</div>' +
          '<div class="diff-choices">' +
            '<div class="diff-opt" data-diff-key="' + f.key + '" data-side="old"><div class="tiny">ค่าเดิม</div><div><strong>' + C.escHtml(f.oldVal || '-') + '</strong></div></div>' +
            '<div class="diff-opt picked" data-diff-key="' + f.key + '" data-side="new"><div class="tiny">ค่าใหม่ (แก้ไขได้)</div><div class="mt-8">' + inputHtml + '</div></div>' +
          '</div>' +
        '</div>';
    });

    if (pairedPrb) {
      html += '<label class="check-row card-flat mb-12" style="background:#FFF9D6">' +
        '<input type="checkbox" id="rnIncludePrb" checked /> ต่ออายุ <strong>พ.ร.บ. คู่กัน</strong> (' + C.escHtml(C.getCoName(pairedPrb)) + ' • ' + C.fmtMoney(pairedPrb.prem, 2) + ' บ.) ในคลิกเดียว' +
      '</label>';
    }

    html += '<div class="field"><label>บันทึกการต่ออายุ</label><textarea class="textarea" id="rnNote" placeholder="เช่น ย้ายบริษัทเพื่อรับเบี้ยถูกลง / ลูกค้าขอเพิ่มทุนประกัน"></textarea></div>';

    openModal({
      title: '↻ เทียบรายละเอียด + ต่ออายุ',
      wide: true,
      bodyHtml: html,
      footHtml:
        '<button class="btn" type="button" id="rnCancel">ยกเลิก</button>' +
        '<button class="btn btn-mint" type="button" id="rnConfirm">✓ ยืนยันบันทึกการต่ออายุ</button>',
      onReady: function (close) {
        function refreshUI() {
          document.querySelectorAll('[data-diff-key]').forEach(function (el) {
            var k = el.getAttribute('data-diff-key');
            var side = el.getAttribute('data-side');
            el.classList.toggle('picked', picks[k] === side);
          });
          var newPrem = picks.prem === 'old' ? C.num(oldP.prem) : C.num($('rnNew-prem').value);
          var diff = C.round2(newPrem - oldP.prem);
          var pct = oldP.prem > 0 ? ((diff / oldP.prem) * 100).toFixed(1) : '0.0';
          var txt = diff === 0 ? 'เท่าเดิม (0.0%)' : ((diff > 0 ? 'เพิ่มขึ้น +' : 'ลดลง ') + C.fmtMoney(diff, 2) + ' บ. (' + (diff > 0 ? '+' : '') + pct + '%)');
          $('rnDeltaText').textContent = txt;
          $('rnDeltaBar').className = 'card-flat mb-12 flex-between ' + (diff < 0 ? 'card-mint' : (diff > 0 ? 'card-coral' : 'card-yellow'));
        }

        document.querySelectorAll('[data-diff-key]').forEach(function (el) {
          el.addEventListener('click', function (ev) {
            if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT') return;
            picks[el.getAttribute('data-diff-key')] = el.getAttribute('data-side');
            refreshUI();
          });
        });
        $('rnNew-prem').addEventListener('input', refreshUI);
        $('rnNew-net').addEventListener('input', function () {
          var calc = C.calcStampAndVat($('rnNew-net').value);
          $('rnNew-prem').value = calc.prem;
          refreshUI();
        });
        $('rnPickAllOld').addEventListener('click', function () { fields.forEach(function (f) { picks[f.key] = 'old'; }); refreshUI(); });
        $('rnPickAllNew').addEventListener('click', function () { fields.forEach(function (f) { picks[f.key] = 'new'; }); refreshUI(); });
        refreshUI();

        $('rnCancel').addEventListener('click', close);
        $('rnConfirm').addEventListener('click', function () {
          var changes = [];
          var newData = Object.assign({}, oldP, {
            id: C.uid('pol'),
            sd: $('rnSd').value,
            ed: $('rnEd').value,
            prev: oldP.id,
            next: '',
            pair: '',
            payments: [],
            paid: false,
            done: false,
            ship: 'ยังไม่ส่ง',
            shipVia: '',
            shipDate: '',
            shipNo: '',
            docs: {}
          });

          fields.forEach(function (f) {
            var chosen = picks[f.key] === 'old' ? f.oldVal : $('rnNew-' + f.key).value;
            if (f.type === 'number') chosen = C.round2(C.num(chosen));
            if (String(chosen) !== String(f.oldVal)) {
              changes.push({ field: f.label, oldVal: String(f.oldVal || '-'), newVal: String(chosen || '-') });
            }
            if (f.key === 'repair') { newData.repair = chosen; newData.rtype = chosen; }
            else newData[f.key] = chosen;
          });

          var calc = C.calcStampAndVat(newData.net);
          newData.stamp = calc.stamp;
          newData.vat = calc.vat;
          newData.payco = C.calcPayCompany(newData.prem, newData.net, newData.comm).payco;
          newData.renew = {
            date: C.todayIso(),
            note: $('rnNote').value.trim(),
            changes: changes
          };

          var includePrb = pairedPrb && $('rnIncludePrb') && $('rnIncludePrb').checked;
          var newPrbId = includePrb ? C.uid('prb') : '';
          if (includePrb) newData.pair = newPrbId;

          confirmDialog(
            'ยืนยันบันทึกการต่ออายุ',
            'สร้างใบต่ออายุใหม่สำหรับ <strong>' + C.escHtml(oldP.name) + '</strong><br/>เบี้ยใหม่: <strong>' + C.fmtMoney(newData.prem, 2) + ' บาท</strong>' +
            (includePrb ? '<br/>+ ต่ออายุ พ.ร.บ. คู่กันด้วย' : '') +
            '<br/><span class="text-muted">ใบเดิมจะถูกเปลี่ยนสถานะเป็น “ต่ออายุแล้ว” และไม่นับในแจ้งเตือนใกล้หมดอายุ</span>',
            'บันทึกการต่ออายุ',
            'btn-mint',
            function () {
              var allNow = C.loadAllPolicies();
              allNow = allNow.map(function (x) {
                return x.id === oldP.id ? C.safeMergePolicy(x, { next: newData.id }) : x;
              });
              allNow.unshift(C.safeMergePolicy(null, newData));

              if (includePrb) {
                var newPrb = C.safeMergePolicy(null, Object.assign({}, pairedPrb, {
                  id: newPrbId,
                  pno: '',
                  sd: newData.sd,
                  ed: newData.ed,
                  prev: pairedPrb.id,
                  next: '',
                  pair: newData.id,
                  payments: [],
                  paid: false,
                  done: false,
                  ship: 'ยังไม่ส่ง',
                  docs: {},
                  renew: { date: C.todayIso(), note: 'ต่ออายุคู่กับกรมธรรม์หลัก', changes: [] }
                }));
                allNow = allNow.map(function (x) {
                  return x.id === pairedPrb.id ? C.safeMergePolicy(x, { next: newPrbId }) : x;
                });
                allNow.unshift(newPrb);
              }

              C.saveAllPolicies(allNow, 'ต่ออายุกรมธรรม์ ' + oldP.name);
              close();
              toast(includePrb ? 'ต่ออายุกรมธรรม์ + พ.ร.บ. คู่กันสำเร็จ ✓' : 'บันทึกการต่ออายุสำเร็จ ✓', 'ok');
              renderActiveTab();
            }
          );
        });
      }
    });
  }

  /* ============================================================
     TAB 3: COMPARE & QUOTATION (Max 4 Plans + PRB + Neubrutalism PNG)
     ============================================================ */
  function renderCompare() {
    if (!state.compareDraft) state.compareDraft = getDefaultCompareDraft();
    var d = state.compareDraft;
    var plans = d.plans;

    function saveDraft() { C.writeJson(C.KEYS.DRAFT_QUOTE, d); }

    var rows = [
      { key: 'cover', label: 'ชั้นประกัน', type: 'text' },
      { key: 'repair', label: 'อู่/ห้าง', type: 'text' },
      { key: 'sumInsured', label: 'ทุนประกัน (บาท)', type: 'number', best: 'max' },
      { key: 'deductible', label: 'ส่วนแรก (บาท)', type: 'number', best: 'min' },
      { key: 'tpBody', label: 'บุคคลภายนอก (คน)', type: 'text' },
      { key: 'tpProp', label: 'ทรัพย์สินบุคคลภายนอก', type: 'text' },
      { key: 'pa', label: 'อุบัติเหตุส่วนบุคคล (PA)', type: 'text' },
      { key: 'med', label: 'ค่ารักษาพยาบาล', type: 'text' },
      { key: 'bail', label: 'ประกันตัวผู้ขับขี่', type: 'text' },
      { key: 'prem', label: 'เบี้ยประกันภัย (บาท)', type: 'number', best: 'min' },
      { key: 'prb', label: 'เบี้ย พ.ร.บ. (บาท)', type: 'number', best: 'min' }
    ];

    var html = '<div class="' + (state.presentMode ? 'customer-present' : '') + '">';
    html +=
      '<div class="flex-between mb-12">' +
        '<h2 style="margin:0;font-size:19px;font-weight:800">⚖️ เทียบเบี้ยและใบเสนอราคา</h2>' +
        '<div class="flex-gap">' +
          '<button class="btn btn-sm ' + (state.presentMode ? 'btn-violet' : '') + '" id="cmpPresentBtn" type="button">' + (state.presentMode ? '👁 โหมดนำเสนอลูกค้า: เปิด' : '👁 โหมดนำเสนอลูกค้า') + '</button>' +
          '<button class="btn btn-sm btn-yellow" id="cmpAddPlan" type="button"' + (plans.length >= 4 ? ' disabled' : '') + '>＋ เพิ่มแผน (' + plans.length + '/4)</button>' +
        '</div>' +
      '</div>';

    // Customer & quote meta
    html +=
      '<div class="card">' +
        '<div class="form-row c3">' +
          '<div class="field"><label>ชื่อลูกค้า</label><input class="input input-sm" id="qCust" value="' + C.escHtml(d.custName) + '" placeholder="คุณสมชาย ใจดี" /></div>' +
          '<div class="field"><label>รถ / รายละเอียด</label><input class="input input-sm" id="qVeh" value="' + C.escHtml(d.vehicle) + '" placeholder="Toyota Corolla Cross 2024" /></div>' +
          '<div class="field"><label>ใช้ได้ถึงวันที่</label><input class="input input-sm" type="date" id="qValid" value="' + C.escHtml(d.validUntil) + '" /></div>' +
        '</div>' +
        '<div class="form-row c3 hide-in-present">' +
          '<div class="field"><label>ชื่อผู้เสนอ</label><input class="input input-sm" id="qAgent" value="' + C.escHtml(d.agentName) + '" /></div>' +
          '<div class="field"><label>เบอร์โทรผู้เสนอ</label><input class="input input-sm" id="qPhone" value="' + C.escHtml(d.agentPhone) + '" /></div>' +
          '<div class="field"><label>หมายเหตุท้ายใบ</label><input class="input input-sm" id="qNotes" value="' + C.escHtml(d.notes) + '" /></div>' +
        '</div>' +
        '<div class="flex-between hide-in-present">' +
          '<label class="check-row"><input type="checkbox" id="cmpDiffOnly"' + (state.compareFilterDiff ? ' checked' : '') + ' /> แสดงเฉพาะแถวที่ค่าแตกต่างกัน</label>' +
          '<div class="flex-gap">' +
            '<button class="btn btn-sm btn-cyan" id="cmpCopyLine" type="button">💬 คัดลอกส่ง LINE</button>' +
            '<button class="btn btn-sm btn-mint" id="cmpExportPng" type="button">🖼️ ส่งออกใบเสนอราคา PNG</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    // Comparison table
    html += '<div class="table-wrap mb-12"><table class="neo-table"><thead><tr><th>รายการ</th>' +
      plans.map(function (pl, i) {
        return '<th>' +
          (state.presentMode
            ? C.escHtml(pl.co || 'แผน ' + (i + 1))
            : '<div class="flex-between" style="gap:4px"><input class="input input-sm" style="min-width:110px" data-plan-idx="' + i + '" data-plan-key="co" value="' + C.escHtml(pl.co) + '" placeholder="บริษัท" />' +
              (plans.length > 1 ? '<button class="btn btn-sm btn-coral" data-plan-del="' + i + '" type="button">✕</button>' : '') + '</div>') +
        '</th>';
      }).join('') +
      '</tr></thead><tbody>';

    rows.forEach(function (r) {
      var vals = plans.map(function (pl) { return String(pl[r.key] == null ? '' : pl[r.key]); });
      var allSame = vals.every(function (v) { return v === vals[0]; });
      if (state.compareFilterDiff && allSame) return;

      var bestVal = null;
      if (r.best) {
        var nums = plans.map(function (pl) { return C.num(pl[r.key]); }).filter(function (v) { return r.key === 'deductible' ? true : v > 0; });
        if (nums.length) bestVal = r.best === 'max' ? Math.max.apply(null, nums) : Math.min.apply(null, nums);
      }

      html += '<tr' + (!allSame ? ' class="diff-row"' : '') + '><th>' + r.label + '</th>' +
        plans.map(function (pl, i) {
          var v = pl[r.key];
          var isBest = r.best && bestVal !== null && C.num(v) === bestVal && (r.key === 'deductible' || C.num(v) > 0);
          var cell = state.presentMode
            ? (r.type === 'number' ? C.fmtMoney(v, r.key === 'sumInsured' || r.key === 'deductible' ? 0 : 2) : C.escHtml(v || '-'))
            : '<input class="input input-sm" type="' + r.type + '" step="0.01" data-plan-idx="' + i + '" data-plan-key="' + r.key + '" value="' + C.escHtml(v == null ? '' : v) + '" />';
          return '<td class="' + (isBest ? 'is-best' : '') + '">' + cell + (isBest ? ' <span class="badge b-paid" style="font-size:10px">ดีสุด</span>' : '') + '</td>';
        }).join('') +
      '</tr>';
    });

    // Total row (prem + prb)
    var totals = plans.map(function (pl) { return C.round2(C.num(pl.prem) + C.num(pl.prb)); });
    var minTotal = totals.length ? Math.min.apply(null, totals.filter(function (v) { return v > 0; })) : 0;
    html += '<tr style="background:#FFE14D"><th>รวมทั้งสิ้น (ประกัน + พ.ร.บ.)</th>' +
      totals.map(function (t) {
        return '<td class="' + (minTotal > 0 && t === minTotal ? 'is-best' : '') + ' fw-800" style="font-size:15px">' + C.fmtMoney(t, 2) + ' บ.</td>';
      }).join('') + '</tr>';

    html += '</tbody></table></div></div>';

    var el = $('view-compare');
    el.innerHTML = html;

    $('cmpPresentBtn').addEventListener('click', function () { state.presentMode = !state.presentMode; renderCompare(); });
    $('cmpAddPlan').addEventListener('click', function () {
      if (d.plans.length >= 4) return;
      d.plans.push({ co: 'ทิพยะ', cover: 'ป.1', repair: 'ซ่อมอู่', sumInsured: 720000, deductible: 0, tpBody: '500,000/คน', tpProp: '1,000,000', pa: '100,000', med: '100,000', bail: '200,000', prem: 15500, prb: 645.21 });
      saveDraft(); renderCompare();
    });
    if ($('cmpDiffOnly')) $('cmpDiffOnly').addEventListener('change', function (e) { state.compareFilterDiff = e.target.checked; renderCompare(); });

    ['qCust', 'qVeh', 'qValid', 'qAgent', 'qPhone', 'qNotes'].forEach(function (id) {
      var map = { qCust: 'custName', qVeh: 'vehicle', qValid: 'validUntil', qAgent: 'agentName', qPhone: 'agentPhone', qNotes: 'notes' };
      var inp = $(id);
      if (inp) inp.addEventListener('input', function (e) { d[map[id]] = e.target.value; saveDraft(); });
    });

    el.querySelectorAll('[data-plan-idx]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var i = Number(inp.getAttribute('data-plan-idx'));
        var k = inp.getAttribute('data-plan-key');
        d.plans[i][k] = inp.type === 'number' ? C.num(inp.value) : inp.value;
        saveDraft();
        renderCompare();
      });
    });
    el.querySelectorAll('[data-plan-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        d.plans.splice(Number(btn.getAttribute('data-plan-del')), 1);
        saveDraft(); renderCompare();
      });
    });

    if ($('cmpCopyLine')) $('cmpCopyLine').addEventListener('click', function () {
      var lines = [
        '📋 ใบเสนอราคาประกันภัย (ตอบโจทย์ประกันภัย)',
        d.custName ? 'เรียน คุณ' + d.custName : '',
        d.vehicle ? 'รถ/รายการ: ' + d.vehicle : '',
        'เสนอ ณ วันที่ ' + C.fmtDateTh(C.todayIso()) + ' (ใช้ได้ถึง ' + C.fmtDateTh(d.validUntil) + ')',
        '--------------------'
      ].filter(Boolean);
      d.plans.forEach(function (pl, i) {
        var tot = C.round2(C.num(pl.prem) + C.num(pl.prb));
        lines.push((i + 1) + ') ' + (pl.co || '-') + ' | ' + (pl.cover || '') + ' ' + (pl.repair || ''));
        lines.push('   ทุนประกัน: ' + C.fmtMoney(pl.sumInsured, 0) + ' บ. | เบี้ย: ' + C.fmtMoney(pl.prem, 2) + (C.num(pl.prb) > 0 ? ' + พ.ร.บ. ' + C.fmtMoney(pl.prb, 2) : ''));
        lines.push('   รวมทั้งสิ้น: ' + C.fmtMoney(tot, 2) + ' บาท');
      });
      if (d.notes) lines.push('หมายเหตุ: ' + d.notes);
      lines.push('ผู้เสนอ: ' + (d.agentName || '') + ' โทร ' + (d.agentPhone || ''));
      copyText(lines.join('\n'), 'คัดลอกข้อความใบเสนอราคาสำหรับ LINE แล้ว ✓');
    });

    if ($('cmpExportPng')) $('cmpExportPng').addEventListener('click', function () {
      var canvas = V.drawQuotationCanvas(d, d.plans, C.loadSettings());
      var dataUrl = canvas.toDataURL('image/png');
      openModal({
        title: '🖼️ ตัวอย่างใบเสนอราคา PNG (Neubrutalism)',
        wide: true,
        bodyHtml: '<div class="preview-canvas-wrap"><img src="' + dataUrl + '" alt="Quotation Preview" /></div>',
        footHtml: '<button class="btn btn-mint" id="dlQuotePng" type="button">⬇ ดาวน์โหลดรูป PNG</button>',
        onReady: function () {
          $('dlQuotePng').addEventListener('click', function () {
            canvas.toBlob(function (blob) {
              C.downloadBlob('quotation-' + C.todayIso() + '.png', blob, 'image/png');
              toast('ดาวน์โหลดรูปใบเสนอราคา PNG แล้ว ✓', 'ok');
            });
          });
        }
      });
    });
  }

  /* ============================================================
     TAB 4: BILLING (Unpaid Picker + Discounts + Rounding + History)
     ============================================================ */
  function renderBilling() {
    if (!state.billDraft) state.billDraft = getDefaultBillDraft();
    var bd = state.billDraft;
    var s = C.loadSettings();
    function saveBd() { C.writeJson(C.KEYS.DRAFT_BILL, bd); }

    var all = getActivePolicies();
    var openPols = all.filter(function (p) { return C.calcPaymentSummary(p).status !== 'paid'; });
    var customers = Array.from(new Set(openPols.map(function (p) { return p.name || 'ไม่ระบุชื่อ'; }))).sort();
    if (!bd.customerKey && customers.length) {
      bd.customerKey = customers[0];
      bd.selectedIds = openPols.filter(function (p) { return (p.name || 'ไม่ระบุชื่อ') === bd.customerKey; }).map(function (p) { return p.id; });
    }

    var custItems = openPols.filter(function (p) { return (p.name || 'ไม่ระบุชื่อ') === bd.customerKey; });
    var chosen = custItems.filter(function (p) { return bd.selectedIds.indexOf(p.id) >= 0; });
    var custPhone = custItems[0] ? custItems[0].phone : '';

    var itemsBuilt = chosen.map(function (p) {
      var ps = C.calcPaymentSummary(p);
      var itemDisc = Math.max(0, C.num(bd.itemDiscounts[p.id] || 0));
      return {
        id: p.id,
        type: p.type,
        coName: C.getCoName(p),
        pno: p.pno,
        plate: p.plate,
        ed: p.ed,
        amount: ps.remaining,
        discount: itemDisc,
        net: Math.max(0, C.round2(ps.remaining - itemDisc))
      };
    });

    var subtotal = C.round2(itemsBuilt.reduce(function (sum, x) { return sum + x.net; }, 0));
    var extraDiscAmt = bd.extraDiscType === 'pct'
      ? C.round2(subtotal * (Math.max(0, C.num(bd.extraDiscVal)) / 100))
      : C.round2(Math.max(0, C.num(bd.extraDiscVal)));
    var rawGrand = Math.max(0, C.round2(subtotal - extraDiscAmt));
    var grandTotal = bd.roundMode === 'round' ? Math.round(rawGrand) : (bd.roundMode === 'floor' ? Math.floor(rawGrand) : rawGrand);

    var hist = C.loadBillingHistory();

    var html =
      '<div class="flex-between mb-12">' +
        '<h2 style="margin:0;font-size:19px;font-weight:800">🧾 ใบวางบิล</h2>' +
        '<span class="badge b-yellow">เลขที่ถัดไป: ' + C.nextBillNumber() + '</span>' +
      '</div>';

    if (customers.length === 0) {
      html += '<div class="empty-box mb-12"><div class="big-ico">✅</div>ไม่มีรายการค้างชำระในขณะนี้</div>';
    } else {
      html +=
        '<div class="card">' +
          '<div class="form-row c3">' +
            '<div class="field"><label>เลือกลูกค้าที่มียอดค้าง</label><select class="select" id="blCust">' +
              customers.map(function (c) { return '<option value="' + C.escHtml(c) + '"' + (bd.customerKey === c ? ' selected' : '') + '>' + C.escHtml(c) + '</option>'; }).join('') +
            '</select></div>' +
            '<div class="field"><label>วันที่ออกใบวางบิล</label><input class="input" type="date" id="blDate" value="' + C.escHtml(bd.date) + '" /></div>' +
            '<div class="field"><label>ครบกำหนดชำระ</label><input class="input" type="date" id="blDue" value="' + C.escHtml(bd.dueDate) + '" /></div>' +
          '</div>' +

          '<div class="mb-8 fw-800" style="font-size:13.5px">รายการค้างชำระ (หมายเหตุ: พ.ร.บ. จะแสดงเฉพาะชื่อบริษัท ไม่แสดงเลขที่กรมธรรม์)</div>' +
          '<div class="table-wrap mb-12"><table class="neo-table"><thead><tr><th>เลือก</th><th>รายการ</th><th class="text-right">คงค้าง (บ.)</th><th class="text-right">ส่วนลดรายการ</th><th class="text-right">สุทธิ</th></tr></thead><tbody>' +
          custItems.map(function (p) {
            var ps = C.calcPaymentSummary(p);
            var checked = bd.selectedIds.indexOf(p.id) >= 0;
            var dVal = bd.itemDiscounts[p.id] || 0;
            var label = p.type === 'พ.ร.บ.' ? ('พ.ร.บ. ' + C.getCoName(p)) : (p.type + ' ' + C.getCoName(p) + (p.pno ? ' (' + p.pno + ')' : ''));
            return '<tr>' +
              '<td><input type="checkbox" data-bl-chk="' + p.id + '"' + (checked ? ' checked' : '') + ' style="width:18px;height:18px" /></td>' +
              '<td><strong>' + C.escHtml(label) + '</strong><div class="text-muted" style="font-size:12px">' + C.escHtml(p.plate || '') + ' • หมด ' + C.fmtDateTh(p.ed) + '</div></td>' +
              '<td class="text-right">' + C.fmtMoney(ps.remaining, 2) + '</td>' +
              '<td class="text-right"><input class="input input-sm" style="width:90px;text-align:right" type="number" step="0.01" data-bl-disc="' + p.id + '" value="' + (dVal || '') + '" placeholder="0" /></td>' +
              '<td class="text-right fw-800">' + C.fmtMoney(Math.max(0, ps.remaining - C.num(dVal)), 2) + '</td>' +
            '</tr>';
          }).join('') +
          '</tbody></table></div>' +

          '<div class="form-row c3">' +
            '<div class="field"><label>ส่วนลดท้ายบิล</label><div class="flex-gap" style="flex-wrap:nowrap">' +
              '<input class="input input-sm" type="number" step="0.01" id="blExtraVal" value="' + (bd.extraDiscVal || '') + '" placeholder="0" />' +
              '<select class="select input-sm" style="width:82px" id="blExtraType"><option value="baht"' + (bd.extraDiscType === 'baht' ? ' selected' : '') + '>บาท</option><option value="pct"' + (bd.extraDiscType === 'pct' ? ' selected' : '') + '>%</option></select>' +
            '</div></div>' +
            '<div class="field"><label>ปัดเศษยอดชำระ</label><select class="select input-sm" id="blRound">' +
              '<option value="none"' + (bd.roundMode === 'none' ? ' selected' : '') + '>ไม่ปัดเศษ</option>' +
              '<option value="round"' + (bd.roundMode === 'round' ? ' selected' : '') + '>ปัดใกล้สุด (บาท)</option>' +
              '<option value="floor"' + (bd.roundMode === 'floor' ? ' selected' : '') + '>ปัดเศษลง (บาท)</option>' +
            '</select></div>' +
            '<div class="card-flat card-mint flex-between"><span>ยอดสุทธิ:</span><strong style="font-size:19px">' + C.fmtMoney(grandTotal, 2) + ' บ.</strong></div>' +
          '</div>' +

          '<div class="form-row c3">' +
            '<div class="field"><label>ชื่อบัญชีผู้รับเงิน</label><input class="input input-sm" id="blPayName" value="' + C.escHtml(bd.payeeName) + '" /></div>' +
            '<div class="field"><label>ธนาคาร / พร้อมเพย์</label><input class="input input-sm" id="blPayBank" value="' + C.escHtml(bd.payeeBank) + '" /></div>' +
            '<div class="field"><label>เลขบัญชี</label><input class="input input-sm" id="blPayAcc" value="' + C.escHtml(bd.payeeAcc) + '" /></div>' +
          '</div>' +
          '<div class="field mb-12"><label>หมายเหตุใบวางบิล</label><input class="input input-sm" id="blNote" value="' + C.escHtml(bd.note) + '" /></div>' +

          '<div class="flex-gap">' +
            '<button class="btn btn-cyan" id="blCopyLine" type="button">💬 คัดลอกส่ง LINE</button>' +
            '<button class="btn btn-yellow" id="blExportPng" type="button">🖼️ ออกใบวางบิล PNG (และบันทึกประวัติ)</button>' +
          '</div>' +
        '</div>';
    }

    // Billing History
    html += '<div class="card"><div class="section-title"><span>📚 ประวัติใบวางบิลย้อนหลัง (' + hist.length + ')</span></div>' +
      (hist.length === 0 ? '<div class="text-muted">ยังไม่มีประวัติใบวางบิล</div>' :
        '<div class="table-wrap"><table class="neo-table"><thead><tr><th>เลขที่</th><th>วันที่</th><th>ลูกค้า</th><th class="text-right">ยอดสุทธิ</th><th>ดูซ้ำ</th></tr></thead><tbody>' +
        hist.slice(0, 20).map(function (h, idx) {
          return '<tr><td class="fw-800">' + C.escHtml(h.billNo) + '</td><td>' + C.fmtDateTh(h.date) + '</td><td>' + C.escHtml(h.customerName) + '</td><td class="text-right fw-800">' + C.fmtMoney(h.grandTotal, 2) + '</td>' +
            '<td><button class="btn btn-sm btn-cyan" data-reopen-bill="' + idx + '" type="button">เปิด PNG</button></td></tr>';
        }).join('') +
        '</tbody></table></div>') +
    '</div>';

    var el = $('view-billing');
    el.innerHTML = html;

    function buildBillPayload(billNo) {
      return {
        billNo: billNo || C.nextBillNumber(),
        date: bd.date,
        dueDate: bd.dueDate,
        customerName: bd.customerKey,
        customerPhone: custPhone,
        items: itemsBuilt,
        subtotal: subtotal,
        extraDiscAmt: extraDiscAmt,
        grandTotal: grandTotal,
        payeeName: bd.payeeName,
        payeeBank: bd.payeeBank,
        payeeAcc: bd.payeeAcc,
        note: bd.note
      };
    }

    function openBillCanvasModal(billObj) {
      var canvas = V.drawBillingCanvas(billObj, s);
      var url = canvas.toDataURL('image/png');
      openModal({
        title: '🧾 ใบวางบิล ' + billObj.billNo,
        wide: true,
        bodyHtml: '<div class="preview-canvas-wrap"><img src="' + url + '" alt="Billing Preview" /></div>',
        footHtml: '<button class="btn btn-mint" id="dlBillPng" type="button">⬇ ดาวน์โหลดรูป PNG</button>',
        onReady: function () {
          $('dlBillPng').addEventListener('click', function () {
            canvas.toBlob(function (blob) {
              C.downloadBlob(billObj.billNo + '.png', blob, 'image/png');
              toast('ดาวน์โหลด ' + billObj.billNo + '.png แล้ว ✓', 'ok');
            });
          });
        }
      });
    }

    if ($('blCust')) {
      $('blCust').addEventListener('change', function (e) {
        bd.customerKey = e.target.value;
        bd.selectedIds = openPols.filter(function (p) { return (p.name || 'ไม่ระบุชื่อ') === bd.customerKey; }).map(function (p) { return p.id; });
        saveBd(); renderBilling();
      });
      $('blDate').addEventListener('change', function (e) { bd.date = e.target.value; saveBd(); });
      $('blDue').addEventListener('change', function (e) { bd.dueDate = e.target.value; saveBd(); });
      $('blExtraVal').addEventListener('change', function (e) { bd.extraDiscVal = C.num(e.target.value); saveBd(); renderBilling(); });
      $('blExtraType').addEventListener('change', function (e) { bd.extraDiscType = e.target.value; saveBd(); renderBilling(); });
      $('blRound').addEventListener('change', function (e) { bd.roundMode = e.target.value; saveBd(); renderBilling(); });
      $('blPayName').addEventListener('change', function (e) { bd.payeeName = e.target.value; saveBd(); C.saveSettings({ payeeName: e.target.value }); });
      $('blPayBank').addEventListener('change', function (e) { bd.payeeBank = e.target.value; saveBd(); C.saveSettings({ payeeBank: e.target.value }); });
      $('blPayAcc').addEventListener('change', function (e) { bd.payeeAcc = e.target.value; saveBd(); C.saveSettings({ payeeAcc: e.target.value }); });
      $('blNote').addEventListener('change', function (e) { bd.note = e.target.value; saveBd(); });

      el.querySelectorAll('[data-bl-chk]').forEach(function (chk) {
        chk.addEventListener('change', function () {
          var id = chk.getAttribute('data-bl-chk');
          var idx = bd.selectedIds.indexOf(id);
          if (chk.checked && idx < 0) bd.selectedIds.push(id);
          if (!chk.checked && idx >= 0) bd.selectedIds.splice(idx, 1);
          saveBd(); renderBilling();
        });
      });
      el.querySelectorAll('[data-bl-disc]').forEach(function (inp) {
        inp.addEventListener('change', function () {
          bd.itemDiscounts[inp.getAttribute('data-bl-disc')] = C.num(inp.value);
          saveBd(); renderBilling();
        });
      });

      $('blCopyLine').addEventListener('click', function () {
        if (!itemsBuilt.length) { toast('กรุณาเลือกอย่างน้อย 1 รายการ', 'warn'); return; }
        var bill = buildBillPayload();
        var lines = [
          '🧾 ใบวางบิล ' + bill.billNo + ' (ตอบโจทย์ประกันภัย)',
          'เรียน คุณ' + bill.customerName,
          'ครบกำหนด: ' + C.fmtDateTh(bill.dueDate),
          '--------------------'
        ];
        bill.items.forEach(function (it, i) {
          var title = it.type === 'พ.ร.บ.' ? ('พ.ร.บ. ' + it.coName) : (it.type + ' ' + it.coName + (it.pno ? ' (' + it.pno + ')' : ''));
          lines.push((i + 1) + ') ' + title + ' — ' + C.fmtMoney(it.net, 2) + ' บ.');
        });
        if (bill.extraDiscAmt > 0) lines.push('ส่วนลดท้ายบิล: -' + C.fmtMoney(bill.extraDiscAmt, 2) + ' บ.');
        lines.push('ยอดสุทธิที่ต้องชำระ: ' + C.fmtMoney(bill.grandTotal, 2) + ' บาท');
        lines.push('โอนเข้า: ' + bill.payeeBank + ' | ' + bill.payeeAcc + ' (' + bill.payeeName + ')');
        copyText(lines.join('\n'), 'คัดลอกข้อความใบวางบิลส่ง LINE แล้ว ✓');
      });

      $('blExportPng').addEventListener('click', function () {
        if (!itemsBuilt.length) { toast('กรุณาเลือกอย่างน้อย 1 รายการ', 'warn'); return; }
        var bill = buildBillPayload(C.nextBillNumber());
        C.saveBillingRecord(bill);
        toast('บันทึกประวัติใบวางบิล ' + bill.billNo + ' เรียบร้อย ✓', 'ok');
        renderBilling();
        openBillCanvasModal(bill);
      });
    }

    el.querySelectorAll('[data-reopen-bill]').forEach(function (b) {
      b.addEventListener('click', function () {
        var bill = hist[Number(b.getAttribute('data-reopen-bill'))];
        if (bill) openBillCanvasModal(bill);
      });
    });
  }

  /* ============================================================
     TAB 5: SETTINGS (Profile, Commission Report, Backup, Trash, Repair)
     ============================================================ */
  function renderSettings() {
    var s = C.loadSettings();
    var allActive = getActivePolicies();
    var trash = C.loadTrashPolicies();
    var orphans = C.scanOrphanLinks();

    // Commission summary by insurer
    var byCo = {};
    allActive.forEach(function (p) {
      var k = C.getCoName(p);
      if (!byCo[k]) byCo[k] = { count: 0, prem: 0, comm: 0, payco: 0 };
      byCo[k].count++;
      byCo[k].prem += p.prem;
      byCo[k].comm += C.calcPayCompany(p.prem, p.net, p.comm).commAmt;
      byCo[k].payco += p.payco;
    });

    var html = '<h2 style="margin:0 0 12px;font-size:19px;font-weight:800">⚙️ ตั้งค่า รายงาน และจัดการข้อมูล</h2>';

    // Privacy Warning (PDPA)
    html +=
      '<div class="alert-banner warn mb-12">' +
        '<span>🔒 <strong>ข้อควรระวังด้าน PDPA:</strong> เวอร์ชัน Local เก็บข้อมูลไว้เฉพาะในเบราว์เซอร์เครื่องนี้เท่านั้น กรุณาใช้ <strong>ข้อมูลสมมติ</strong> ระหว่างทดสอบ และหลีกเลี่ยงการใช้เครื่องสาธารณะกับสำเนาบัตรประชาชนลูกค้าจริง</span>' +
      '</div>';

    // Profile & Default settings
    html +=
      '<div class="card"><div class="section-title"><span>👤 ตั้งค่าเริ่มต้นทั้งระบบ</span></div>' +
        '<div class="form-row">' +
          '<div class="field"><label>ชื่อผู้บริหารงาน / หัวแอป</label><input class="input" id="stExec" value="' + C.escHtml(s.execName) + '" /></div>' +
          '<div class="field"><label>เลขใบอนุญาต</label><input class="input" id="stLic" value="' + C.escHtml(s.licenseNo) + '" /></div>' +
        '</div>' +
        '<div class="form-row c3">' +
          '<div class="field"><label>เบอร์โทรติดต่อ</label><input class="input" id="stPhone" value="' + C.escHtml(s.phone) + '" /></div>' +
          '<div class="field"><label>ค่าคอมเริ่มต้น (%)</label><input class="input" type="number" min="0" max="20" step="0.5" id="stComm" value="' + s.defaultComm + '" /></div>' +
          '<div class="field"><label>แจ้งเตือนต่ออายุล่วงหน้า (วัน)</label><input class="input" type="number" min="7" max="120" id="stAlert" value="' + s.alertDays + '" /></div>' +
        '</div>' +
        '<div class="form-row c3">' +
          '<div class="field"><label>ชื่อบัญชีรับเงินเริ่มต้น</label><input class="input" id="stPayName" value="' + C.escHtml(s.payeeName) + '" /></div>' +
          '<div class="field"><label>ธนาคาร / พร้อมเพย์</label><input class="input" id="stPayBank" value="' + C.escHtml(s.payeeBank) + '" /></div>' +
          '<div class="field"><label>เลขบัญชี</label><input class="input" id="stPayAcc" value="' + C.escHtml(s.payeeAcc) + '" /></div>' +
        '</div>' +
        '<button class="btn btn-yellow" id="stSaveBtn" type="button">💾 บันทึกการตั้งค่า</button>' +
      '</div>';

    // Backup / Restore / CSV / Demo / Tests
    html +=
      '<div class="card"><div class="section-title"><span>💾 สำรองข้อมูล กู้คืน และเครื่องมือทดสอบ</span></div>' +
        '<div class="flex-gap">' +
          '<button class="btn btn-mint" id="stBackupJson" type="button">⬇ สำรองข้อมูล JSON</button>' +
          '<label class="btn btn-cyan" style="cursor:pointer">⬆ กู้คืน JSON<input type="file" accept=".json" class="hide" id="stRestoreInput" /></label>' +
          '<button class="btn btn-yellow" id="stExportCsv" type="button">📊 ส่งออก CSV (Google Sheet/Excel)</button>' +
          '<button class="btn btn-violet" id="stLoadDemo" type="button">✨ โหลดข้อมูลตัวอย่าง</button>' +
          '<a class="btn btn-dark" href="tests/test-suite.html">🧪 เปิดชุดทดสอบอัตโนมัติ</a>' +
        '</div>' +
      '</div>';

    // Commission & Remittance Report
    html +=
      '<div class="card"><div class="section-title"><span>📈 รายงานค่าคอมมิชชั่นและยอดชำระบริษัท</span></div>' +
        '<div class="table-wrap"><table class="neo-table"><thead><tr><th>บริษัท</th><th class="text-right">จำนวนใบ</th><th class="text-right">เบี้ยรวม</th><th class="text-right">ค่าคอมรวม</th><th class="text-right">ชำระบริษัท</th></tr></thead><tbody>' +
        (Object.keys(byCo).length ? Object.keys(byCo).map(function (k) {
          var r = byCo[k];
          return '<tr><td class="fw-800">' + C.escHtml(k) + '</td><td class="text-right">' + r.count + '</td><td class="text-right">' + C.fmtMoney(r.prem, 2) + '</td><td class="text-right">' + C.fmtMoney(r.comm, 2) + '</td><td class="text-right fw-800">' + C.fmtMoney(r.payco, 2) + '</td></tr>';
        }).join('') : '<tr><td colspan="5" class="text-muted">ยังไม่มีข้อมูล</td></tr>') +
        '</tbody></table></div></div>';

    // Orphan Link Scanner (Phase 0 Repair Tool)
    html +=
      '<div class="card"><div class="section-title"><span>🛠️ เครื่องมือตรวจสอบ/ซ่อมลิงก์ที่ขาด</span><span class="badge ' + (orphans.length ? 'b-unpaid' : 'b-paid') + '">' + (orphans.length ? 'พบ ' + orphans.length + ' จุด' : 'ปกติ') + '</span></div>' +
        (orphans.length === 0
          ? '<div class="text-muted">✅ ลิงก์ พ.ร.บ. คู่กันและสายต่ออายุทั้งหมดสมบูรณ์</div>'
          : orphans.map(function (o, i) {
              return '<div class="card-flat mb-8 flex-between">' +
                '<div><strong>' + C.escHtml(o.policyLabel) + '</strong> • ช่อง <code>' + o.field + '</code><div class="text-muted" style="font-size:12px">' + C.escHtml(o.reason) + ' (ปลายทาง: ' + C.escHtml(o.missingId) + ')</div></div>' +
                '<button class="btn btn-sm btn-orange" data-fix-orphan="' + i + '" type="button">ล้างลิงก์เสีย</button></div>';
            }).join('')) +
      '</div>';

    // Trash Bin (Soft Delete Recovery)
    html +=
      '<div class="card"><div class="section-title"><span>🗑️ ถังขยะ (กู้คืนรายการที่ลบได้)</span><span class="badge b-gray">' + trash.length + ' รายการ</span></div>' +
        (trash.length === 0
          ? '<div class="text-muted">ถังขยะว่างเปล่า</div>'
          : trash.map(function (p) {
              return '<div class="card-flat mb-8 flex-between">' +
                '<div><strong>' + C.escHtml(p.name) + '</strong> (' + C.escHtml(p.pno || p.type) + ')<div class="text-muted" style="font-size:12px">ลบเมื่อ ' + C.fmtDateTimeTh(p.del) + '</div></div>' +
                '<div class="flex-gap">' +
                  '<button class="btn btn-sm btn-mint" data-restore-id="' + p.id + '" type="button">กู้คืน</button>' +
                  '<button class="btn btn-sm btn-coral" data-harddel-id="' + p.id + '" type="button">ลบถาวร</button>' +
                '</div></div>';
            }).join('')) +
      '</div>';

    var el = $('view-settings');
    el.innerHTML = html;

    $('stSaveBtn').addEventListener('click', function () {
      C.saveSettings({
        execName: $('stExec').value.trim() || C.DEFAULT_SETTINGS.execName,
        licenseNo: $('stLic').value.trim(),
        phone: $('stPhone').value.trim(),
        defaultComm: Math.max(0, Math.min(20, C.num($('stComm').value))),
        alertDays: Math.max(7, Math.min(120, Math.round(C.num($('stAlert').value) || 45))),
        payeeName: $('stPayName').value.trim(),
        payeeBank: $('stPayBank').value.trim(),
        payeeAcc: $('stPayAcc').value.trim()
      });
      toast('บันทึกการตั้งค่าเรียบร้อย ✓', 'ok');
      updateHeader();
    });

    $('stBackupJson').addEventListener('click', function () {
      var payload = {
        app: 'INSURE-HUB',
        exportedAt: new Date().toISOString(),
        settings: C.loadSettings(),
        policies: C.loadAllPolicies(),
        billingHistory: C.loadBillingHistory()
      };
      C.downloadBlob('insurehub-backup-' + C.todayIso() + '.json', JSON.stringify(payload, null, 2), 'application/json');
      toast('ส่งออกไฟล์สำรอง JSON เรียบร้อย ✓', 'ok');
    });

    $('stRestoreInput').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var parsed = JSON.parse(fr.result);
          var list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.policies) ? parsed.policies : null);
          if (!list) { toast('รูปแบบไฟล์ JSON ไม่ถูกต้อง', 'err'); return; }
          confirmDialog(
            'ยืนยันกู้คืนข้อมูล JSON',
            'พบกรมธรรม์ <strong>' + list.length + ' รายการ</strong> — กดยืนยันเพื่อ <strong>รวมข้อมูลเข้ากับของเดิม (Merge)</strong> โดยใช้กฎข้อมูลล่าสุดชนะ',
            'นำเข้าข้อมูล',
            'btn-cyan',
            function () {
              var merged = C.mergePolicyArrays(C.loadAllPolicies(), list);
              C.saveAllPolicies(merged.list, 'กู้คืน/รวมข้อมูลจากไฟล์ JSON');
              if (parsed.settings) C.saveSettings(parsed.settings);
              toast('นำเข้าข้อมูลสำเร็จ (รวม ' + merged.list.length + ' รายการ, เพิ่ม/อัปเดต ' + merged.changed + ' รายการ)', 'ok');
              renderActiveTab();
            }
          );
        } catch (err) {
          toast('อ่านไฟล์ JSON ไม่ได้: ' + err.message, 'err');
        }
      };
      fr.readAsText(f);
    });

    $('stExportCsv').addEventListener('click', function () {
      var csv = C.policiesToCsv(allActive);
      C.downloadBlob('insurehub-export-' + C.todayIso() + '.csv', csv, 'text/csv;charset=utf-8');
      toast('ส่งออก CSV (เปิดใน Excel / Google Sheet ได้ทันที) ✓', 'ok');
    });

    $('stLoadDemo').addEventListener('click', loadDemoDataConfirm);

    el.querySelectorAll('[data-fix-orphan]').forEach(function (b) {
      b.addEventListener('click', function () {
        var o = orphans[Number(b.getAttribute('data-fix-orphan'))];
        if (!o) return;
        var patch = { id: o.policyId };
        patch[o.field] = '';
        C.upsertPolicy(patch, { label: 'ล้างลิงก์เสีย ' + o.field });
        toast('ล้างลิงก์ที่ขาดเรียบร้อย ✓', 'ok');
        renderSettings();
      });
    });

    el.querySelectorAll('[data-restore-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        var res = C.restorePolicy(b.getAttribute('data-restore-id'));
        if (res.ok) { toast('กู้คืนกรมธรรม์เรียบร้อย ✓', 'ok'); renderActiveTab(); }
      });
    });
    el.querySelectorAll('[data-harddel-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-harddel-id');
        confirmDialog('ยืนยันลบถาวร', 'การลบถาวรจะไม่สามารถกู้คืนได้อีก ดำเนินการต่อหรือไม่?', 'ลบถาวร', 'btn-coral', function () {
          var res = C.hardDeletePolicy(id);
          if (res.ok) { toast('ลบถาวรเรียบร้อย', 'ok'); renderActiveTab(); }
        });
      });
    });
  }

  /* ---------- Sync Status Modal (Phase 0 Observability) ---------- */
  function openSyncModal() {
    var st = C.getSyncStatus();
    var logs = C.getSyncLog();
    var html =
      '<div class="card-flat card-cream mb-12">' +
        '<div class="grid grid-3">' +
          '<div><div class="kpi-label">รายการทั้งหมด</div><div class="fw-800">' + st.total + ' ใบ</div></div>' +
          '<div><div class="kpi-label">รายการรอซิงค์</div><div class="fw-800">' + st.dirty + '</div></div>' +
          '<div><div class="kpi-label">ซิงค์ล่าสุด</div><div class="fw-800" style="font-size:13px">' + C.fmtDateTimeTh(st.ts) + '</div></div>' +
        '</div>' +
        '<div class="text-muted mt-8" style="font-size:12.5px">💡 <strong>โหมด Local:</strong> ซิงค์สดข้ามแท็บในเบราว์เซอร์เดียวกันผ่าน <code>BroadcastChannel</code> + <code>storage event</code> (ลองเปิด 2 แท็บพร้อมกันแล้วแก้ไขข้อมูลดูได้เลยครับ)</div>' +
      '</div>' +
      '<div class="flex-gap mb-12">' +
        '<button class="btn btn-mint" id="btnForceSync" type="button">🔄 บังคับซิงค์ทั้งหมด</button>' +
        '<button class="btn btn-sm btn-ghost" id="btnRefreshSyncLog" type="button">รีเฟรชประวัติ</button>' +
      '</div>' +
      '<div class="section-title"><span>📜 ประวัติการซิงค์ล่าสุด</span></div>' +
      (logs.length === 0 ? '<div class="text-muted">ยังไม่มีประวัติ</div>' :
        '<div style="max-height:280px;overflow-y:auto">' + logs.map(function (l) {
          var cls = l.level === 'error' ? 'b-unpaid' : (l.level === 'ok' ? 'b-paid' : 'b-auto');
          return '<div class="card-flat mb-8" style="padding:8px 10px;font-size:12.5px">' +
            '<div class="flex-between"><span class="badge ' + cls + '">' + C.escHtml(l.level.toUpperCase()) + '</span><span class="text-muted">' + C.fmtDateTimeTh(l.ts) + '</span></div>' +
            '<div class="mt-8"><strong>' + C.escHtml(l.message) + '</strong>' + (l.meta ? ' <span class="text-muted">(' + C.escHtml(l.meta) + ')</span>' : '') + '</div>' +
          '</div>';
        }).join('') + '</div>');

    openModal({
      title: '☁ สถานะและประวัติการซิงค์',
      bodyHtml: html,
      onReady: function () {
        $('btnForceSync').addEventListener('click', function () {
          var res = C.forceSyncNow();
          toast('บังคับซิงค์และตรวจสอบครบ ' + res.count + ' รายการ ✓', 'ok');
          updateHeader();
          openSyncModal();
        });
        $('btnRefreshSyncLog').addEventListener('click', openSyncModal);
      }
    });
  }

  /* ---------- Demo Data Loader ---------- */
  function loadDemoDataConfirm() {
    confirmDialog(
      'โหลดข้อมูลตัวอย่างสมมติ',
      'ต้องการเพิ่ม <strong>ข้อมูลตัวอย่าง 7 ใบ</strong> (รถยนต์+พ.ร.บ. คู่กัน, ผ่อนชำระบางส่วน, อัคคีภัยค้างชำระ, สายต่ออายุ) เพื่อทดลองใช้งานใช่หรือไม่?<br/><span class="text-muted">ข้อมูลจริงที่มีอยู่จะไม่ถูกลบ</span>',
      'โหลดข้อมูลตัวอย่าง',
      'btn-yellow',
      function () {
        var demo = window.IH_DEMO_DATA();
        var merged = C.mergePolicyArrays(C.loadAllPolicies(), demo);
        C.saveAllPolicies(merged.list, 'โหลดข้อมูลตัวอย่างสมมติ 7 ใบ');
        toast('โหลดข้อมูลตัวอย่างเรียบร้อยแล้ว ✓', 'ok');
        renderActiveTab();
      }
    );
  }

  /* ---------- Bootstrap ---------- */
  function init() {
    document.querySelectorAll('.nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
    });
    $('btnSyncBadge').addEventListener('click', openSyncModal);

    C.initSyncChannel(function (source) {
      if (source === 'external') {
        toast('🔄 ซิงค์ข้อมูลล่าสุดจากแท็บอื่นแล้ว', 'warn');
        renderActiveTab();
      }
    });

    renderActiveTab();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
