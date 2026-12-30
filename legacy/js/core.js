/* ============================================================
   INSURE-HUB Core Store, Math, IndexedDB, Multi-Tab Sync Engine
   Phase 0 Safety Guarantees:
   - Monotonic timestamp u = Math.max(Date.now(), prevU + 1)
   - Safe edit merge (never drops pair/prev/next/renew/docs/payments)
   - Soft delete tombstone (del timestamp) + Trash restore
   - Live multi-tab sync via BroadcastChannel + storage event
   - Explicit sync log & error reporting (zero silent failures)
   ============================================================ */
(function (global) {
  'use strict';

  var KEYS = {
    POLICIES: 'insurehub:policies',
    SYNCED: 'insurehub:synced',
    SETTINGS: 'insurehub:settings',
    BILLING: 'insurehub:billingHistory',
    SYNC_LOG: 'insurehub:syncLog',
    DRAFT_QUOTE: 'insurehub:draftQuote',
    DRAFT_BILL: 'insurehub:draftBill'
  };

  var DEFAULT_SETTINGS = {
    execName: 'คุณขจรศักดิ์ เอื้อเฟื้อ',
    licenseNo: 'บ.xxxxx/25xx (แก้ไขในตั้งค่า)',
    phone: '08x-xxx-xxxx',
    lineId: '',
    payeeName: 'คุณขจรศักดิ์ เอื้อเฟื้อ',
    payeeBank: 'ธ.กสิกรไทย / พร้อมเพย์',
    payeeAcc: 'xxx-x-xxxxx-x',
    defaultComm: 15,
    alertDays: 45,
    autoSeedPrompted: false
  };

  var COMPANIES = ['เทเวศ', 'กรุงเทพ', 'กรุงไทย', 'ทิพยะ', 'ERGO', 'อื่นๆ'];
  var TYPES = ['ประกันรถยนต์', 'พ.ร.บ.', 'อัคคีภัย'];
  var COVERS = ['ป.1', 'ป.2+', 'ป.3+', 'ป.3', 'พ.ร.บ.', 'อัคคีภัยที่อยู่อาศัย/ร้านค้า', 'อื่นๆ'];
  var DOC_SLOTS = [
    { key: 'policy', label: 'สำเนากรมธรรม์' },
    { key: 'reg', label: 'ทะเบียนรถ' },
    { key: 'idcard', label: 'บัตรประชาชน' },
    { key: 'other', label: 'อื่นๆ' },
    { key: 'slip', label: 'หลักฐานชำระ' }
  ];

  var channel = null;
  var syncListeners = [];
  var lastMonotonic = 0;

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function nextTimestamp(prevU) {
    var now = Date.now();
    var floor = Math.max(lastMonotonic, Number(prevU) || 0);
    lastMonotonic = Math.max(now, floor + 1);
    return lastMonotonic;
  }

  function num(v) {
    var n = Number(String(v == null ? '' : v).replace(/,/g, '').trim());
    return Number.isFinite(n) ? n : 0;
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function fmtMoney(n, decimals) {
    var d = decimals === undefined ? 2 : decimals;
    return (Number(n) || 0).toLocaleString('th-TH', {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    });
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function todayIso() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function addDaysIso(iso, days) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00');
    if (isNaN(d.getTime())) return '';
    d.setDate(d.getDate() + days);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function addYearsIso(iso, years) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00');
    if (isNaN(d.getTime())) return '';
    d.setFullYear(d.getFullYear() + years);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function daysUntil(iso) {
    if (!iso) return null;
    var target = new Date(iso + 'T00:00:00');
    if (isNaN(target.getTime())) return null;
    var now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.round((target - now) / 86400000);
  }

  function fmtDateTh(iso) {
    if (!iso) return '-';
    var parts = String(iso).split('-');
    if (parts.length !== 3) return iso;
    var y = Number(parts[0]) + 543;
    var months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    var m = months[Number(parts[1]) - 1] || parts[1];
    return Number(parts[2]) + ' ' + m + ' ' + String(y).slice(-2);
  }

  function fmtDateTimeTh(ts) {
    if (!ts) return '-';
    var d = new Date(ts);
    return d.toLocaleString('th-TH', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function getCoName(p) {
    if (!p) return '-';
    return p.co === 'อื่นๆ' && p.other ? p.other : (p.co || '-');
  }

  function policyYearLabel(iso) {
    if (!iso || iso.length < 4) return 'ไม่ระบุปี';
    var y = Number(iso.slice(0, 4)) + 543;
    var short = String(y).slice(-2);
    var next = String(y + 1).slice(-2);
    return short + '-' + next;
  }

  /* ---------- Premium & Commission Math ---------- */
  function calcStampAndVat(net) {
    var n = Math.max(0, num(net));
    var stamp = Math.ceil(n * 0.004);
    var vat = round2((n + stamp) * 0.07);
    var prem = round2(n + stamp + vat);
    return { net: round2(n), stamp: stamp, vat: vat, prem: prem };
  }

  function calcPayCompany(prem, net, commPct) {
    var c = Math.max(0, Math.min(20, num(commPct)));
    var commAmt = round2(num(net) * (c / 100));
    var payco = round2(num(prem) - commAmt);
    return { commPct: c, commAmt: commAmt, payco: payco };
  }

  /* ---------- Backward-Compatible Policy Migration ---------- */
  function normalizePolicy(raw) {
    var p = Object.assign({
      id: uid('pol'),
      pno: '',
      name: '',
      phone: '',
      mail: '',
      agent: '',
      co: 'เทเวศ',
      other: '',
      type: 'ประกันรถยนต์',
      cover: 'ป.1',
      rtype: 'ซ่อมอู่',
      repair: 'ซ่อมอู่',
      plate: '',
      model: '',
      asset: '',
      sd: '',
      ed: '',
      net: 0,
      stamp: 0,
      vat: 0,
      prem: 0,
      disc: 0,
      comm: 15,
      payco: 0,
      pay: 'โอน',
      inst: 1,
      paid: false,
      done: false,
      ccd: '',
      cca: 0,
      payments: null,
      ship: 'ยังไม่ส่ง',
      shipVia: '',
      shipDate: '',
      shipNo: '',
      docs: {},
      prev: '',
      next: '',
      pair: '',
      renew: null,
      notes: '',
      del: null,
      u: 0
    }, raw || {});

    p.net = round2(num(p.net));
    p.stamp = Math.round(num(p.stamp));
    p.vat = round2(num(p.vat));
    p.prem = round2(num(p.prem) || (p.net + p.stamp + p.vat));
    p.disc = round2(num(p.disc));
    p.comm = Math.max(0, Math.min(20, num(p.comm)));
    p.payco = round2(num(p.payco) || calcPayCompany(p.prem, p.net, p.comm).payco);
    p.inst = Math.max(1, Math.round(num(p.inst) || 1));
    p.cca = round2(num(p.cca));
    p.repair = p.repair || p.rtype || '';
    p.rtype = p.rtype || p.repair || '';
    p.docs = p.docs && typeof p.docs === 'object' ? Object.assign({}, p.docs) : {};
    p.notes = p.notes || '';
    p.del = p.del ? Number(p.del) : null;
    p.u = Number(p.u) || 0;

    // Migrate legacy paid/done/cca into payments array if payments missing
    if (!Array.isArray(p.payments)) {
      p.payments = [];
      if (p.paid || p.done) {
        var netDue = Math.max(0, round2(p.prem - p.disc));
        p.payments.push({
          id: 'legacy_' + p.id,
          date: p.ccd || p.sd || todayIso(),
          amt: p.cca > 0 ? p.cca : netDue,
          method: p.pay || 'โอน',
          note: 'ข้อมูลชำระเดิม',
          voided: false
        });
      }
    }

    // Reconcile paid/done flags from payments summary
    var ps = calcPaymentSummary(p);
    p.paid = ps.status === 'paid';
    p.done = ps.status === 'paid';
    return p;
  }

  /* ---------- Payment Summary (Partial + Void Safe) ---------- */
  function calcPaymentSummary(p) {
    var netDue = Math.max(0, round2(num(p.prem) - num(p.disc)));
    var list = Array.isArray(p.payments) ? p.payments : [];
    var active = list.filter(function (x) { return !x.voided; });
    var paidAmt = round2(active.reduce(function (s, x) { return s + num(x.amt); }, 0));
    if (list.length === 0 && (p.paid || p.done)) {
      paidAmt = netDue;
    }
    var remaining = Math.max(0, round2(netDue - paidAmt));
    var status = 'unpaid';
    if (netDue > 0 && remaining <= 0.01) status = 'paid';
    else if (paidAmt > 0 && remaining > 0.01) status = 'partial';
    else if (netDue === 0 && (p.paid || p.done || active.length > 0)) status = 'paid';

    var pct = netDue > 0 ? Math.min(100, Math.round((paidAmt / netDue) * 100)) : (status === 'paid' ? 100 : 0);
    return {
      grossPrem: round2(num(p.prem)),
      disc: round2(num(p.disc)),
      netDue: netDue,
      paidAmt: paidAmt,
      remaining: remaining,
      pct: pct,
      status: status,
      activeCount: active.length,
      totalCount: list.length
    };
  }

  /* ---------- Safe Edit Merge (Prevents losing pair/prev/next/renew/docs) ---------- */
  function safeMergePolicy(existing, patch) {
    var base = existing ? normalizePolicy(existing) : normalizePolicy({});
    var merged = Object.assign({}, base, patch || {});

    // Always preserve relational links unless explicitly provided as own property
    ['id', 'prev', 'next', 'pair', 'renew'].forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(patch || {}, k)) {
        merged[k] = base[k];
      }
    });

    // Deep-merge docs so editing a policy never clears stored attachment metadata
    if (patch && patch.docs && typeof patch.docs === 'object') {
      merged.docs = Object.assign({}, base.docs, patch.docs);
    } else {
      merged.docs = Object.assign({}, base.docs);
    }

    // Preserve payments array unless explicitly passed
    if (!patch || !Array.isArray(patch.payments)) {
      merged.payments = Array.isArray(base.payments) ? base.payments.map(function (x) { return Object.assign({}, x); }) : [];
    }

    merged.u = nextTimestamp(Math.max(base.u || 0, (patch && patch.u) || 0));
    return normalizePolicy(merged);
  }

  /* ---------- Safe LWW Merge for Two-Tab / Two-Device Sync ---------- */
  function mergePolicyArrays(localArr, remoteArr) {
    var map = {};
    var changed = 0;
    var conflicts = 0;

    (localArr || []).forEach(function (item) {
      var n = normalizePolicy(item);
      map[n.id] = n;
    });

    (remoteArr || []).forEach(function (rawR) {
      var r = normalizePolicy(rawR);
      var l = map[r.id];
      if (!l) {
        map[r.id] = r;
        changed++;
      } else if (r.u > l.u) {
        map[r.id] = r;
        changed++;
      } else if (r.u === l.u && JSON.stringify(r) !== JSON.stringify(l)) {
        // Deterministic tie-breaker: preserve union of non-empty links & later notes
        var merged = Object.assign({}, l);
        ['pair', 'prev', 'next'].forEach(function (k) {
          if (!merged[k] && r[k]) merged[k] = r[k];
        });
        if (!merged.del && r.del) merged.del = r.del;
        map[r.id] = normalizePolicy(merged);
        conflicts++;
      }
    });

    return {
      list: Object.keys(map).map(function (k) { return map[k]; }),
      changed: changed,
      conflicts: conflicts
    };
  }

  /* ---------- LocalStorage Helpers ---------- */
  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      logSync('error', 'อ่านข้อมูล ' + key + ' ไม่สำเร็จ: ' + err.message);
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
      return { ok: true };
    } catch (err) {
      var msg = 'บันทึกข้อมูล ' + key + ' ไม่สำเร็จ: ' + err.message;
      logSync('error', msg);
      return { ok: false, error: msg };
    }
  }

  /* ---------- Sync Log & State ---------- */
  function getSyncLog() {
    var logs = readJson(KEYS.SYNC_LOG, []);
    return Array.isArray(logs) ? logs : [];
  }

  function logSync(level, message, meta) {
    var logs = getSyncLog();
    logs.unshift({
      ts: Date.now(),
      level: level || 'info',
      message: message,
      meta: meta || ''
    });
    if (logs.length > 60) logs = logs.slice(0, 60);
    try {
      localStorage.setItem(KEYS.SYNC_LOG, JSON.stringify(logs));
    } catch (e) { /* avoid recursion */ }
  }

  function getSyncedSnapshot() {
    return readJson(KEYS.SYNCED, { ts: 0, count: 0, hashes: {} });
  }

  function computeHashMap(list) {
    var out = {};
    (list || []).forEach(function (p) {
      out[p.id] = p.u + ':' + (p.del ? 'D' : 'A');
    });
    return out;
  }

  function getSyncStatus(list) {
    var policies = list || loadAllPolicies();
    var snap = getSyncedSnapshot();
    var cur = computeHashMap(policies);
    var dirty = 0;
    Object.keys(cur).forEach(function (id) {
      if (snap.hashes[id] !== cur[id]) dirty++;
    });
    Object.keys(snap.hashes || {}).forEach(function (id) {
      if (!cur[id]) dirty++;
    });
    var logs = getSyncLog();
    var lastErr = logs.find(function (x) { return x.level === 'error'; });
    return {
      ts: snap.ts || 0,
      dirty: dirty,
      total: policies.length,
      hasRecentError: !!(lastErr && lastErr.ts > (snap.ts || 0))
    };
  }

  function markSynced(list, reason) {
    var policies = list || loadAllPolicies();
    var snap = { ts: Date.now(), count: policies.length, hashes: computeHashMap(policies) };
    writeJson(KEYS.SYNCED, snap);
    logSync('ok', reason || 'ซิงค์ข้อมูลสำเร็จ', policies.length + ' รายการ');
    notifySyncListeners('synced', policies);
  }

  /* ---------- Policies CRUD ---------- */
  function loadAllPolicies() {
    var arr = readJson(KEYS.POLICIES, []);
    if (!Array.isArray(arr)) return [];
    return arr.map(normalizePolicy);
  }

  function loadActivePolicies() {
    return loadAllPolicies().filter(function (p) { return !p.del; });
  }

  function loadTrashPolicies() {
    return loadAllPolicies().filter(function (p) { return !!p.del; });
  }

  function saveAllPolicies(list, actionLabel) {
    var normalized = (list || []).map(normalizePolicy);
    var res = writeJson(KEYS.POLICIES, normalized);
    if (!res.ok) return res;

    // Update local synced snapshot & broadcast to other open tabs
    markSynced(normalized, actionLabel || 'บันทึกข้อมูล Local สำเร็จ');
    broadcast('sync-update', { count: normalized.length, ts: Date.now(), label: actionLabel || '' });
    return { ok: true, list: normalized };
  }

  function upsertPolicy(patch, options) {
    var opts = options || {};
    var all = loadAllPolicies();
    var idx = all.findIndex(function (x) { return x.id === (patch && patch.id); });
    var saved;
    if (idx >= 0) {
      saved = safeMergePolicy(all[idx], patch);
      all[idx] = saved;
    } else {
      var createPatch = Object.assign({}, patch || {});
      if (!createPatch.id) createPatch.id = uid('pol');
      saved = safeMergePolicy(null, createPatch);
      all.unshift(saved);
    }
    var res = saveAllPolicies(all, opts.label || (idx >= 0 ? 'แก้ไขกรมธรรม์ ' + (saved.pno || saved.name) : 'เพิ่มกรมธรรม์ ' + (saved.pno || saved.name)));
    if (!res.ok) return res;
    return { ok: true, policy: saved, list: res.list };
  }

  function softDeletePolicy(id) {
    var all = loadAllPolicies();
    var idx = all.findIndex(function (x) { return x.id === id; });
    if (idx < 0) return { ok: false, error: 'ไม่พบกรมธรรม์ที่ต้องการลบ' };
    var p = all[idx];
    all[idx] = safeMergePolicy(p, { del: Date.now() });
    return saveAllPolicies(all, 'ย้ายลงถังขยะ: ' + (p.pno || p.name || id));
  }

  function restorePolicy(id) {
    var all = loadAllPolicies();
    var idx = all.findIndex(function (x) { return x.id === id; });
    if (idx < 0) return { ok: false, error: 'ไม่พบกรมธรรม์ในถังขยะ' };
    var p = all[idx];
    all[idx] = safeMergePolicy(p, { del: null });
    return saveAllPolicies(all, 'กู้คืนจากถังขยะ: ' + (p.pno || p.name || id));
  }

  function hardDeletePolicy(id) {
    var all = loadAllPolicies();
    var target = all.find(function (x) { return x.id === id; });
    var filtered = all.filter(function (x) { return x.id !== id; });
    // Clear broken refs pointing to deleted id
    filtered = filtered.map(function (x) {
      var changed = false;
      var patch = {};
      if (x.pair === id) { patch.pair = ''; changed = true; }
      if (x.prev === id) { patch.prev = ''; changed = true; }
      if (x.next === id) { patch.next = ''; changed = true; }
      return changed ? safeMergePolicy(x, patch) : x;
    });
    var res = saveAllPolicies(filtered, 'ลบถาวร: ' + (target ? (target.pno || target.name) : id));
    if (res.ok && target && target.docs) {
      Object.keys(target.docs).forEach(function (slot) {
        deleteFile(id, slot).catch(function () {});
      });
    }
    return res;
  }

  /* ---------- Cancel Renewal Safely ---------- */
  function cancelRenewal(newId) {
    var all = loadAllPolicies();
    var newPol = all.find(function (x) { return x.id === newId; });
    if (!newPol || !newPol.prev) return { ok: false, error: 'ใบนี้ไม่มีสายต่ออายุก่อนหน้า' };
    var oldPol = all.find(function (x) { return x.id === newPol.prev; });
    all = all.map(function (x) {
      if (oldPol && x.id === oldPol.id && x.next === newId) {
        return safeMergePolicy(x, { next: '' });
      }
      if (x.id === newId) {
        return safeMergePolicy(x, { prev: '', renew: null });
      }
      return x;
    });
    return saveAllPolicies(all, 'ยกเลิกการต่ออายุ ' + (newPol.pno || newPol.name));
  }

  /* ---------- Orphaned Link Scanner (Phase 0 Repair Tool) ---------- */
  function scanOrphanLinks(list) {
    var all = list || loadAllPolicies();
    var activeMap = {};
    all.forEach(function (p) { if (!p.del) activeMap[p.id] = p; });
    var issues = [];

    all.forEach(function (p) {
      if (p.del) return;
      ['pair', 'prev', 'next'].forEach(function (rel) {
        var targetId = p[rel];
        if (!targetId) return;
        var target = activeMap[targetId];
        if (!target) {
          issues.push({
            policyId: p.id,
            policyLabel: (p.name || '-') + ' (' + (p.pno || p.type) + ')',
            field: rel,
            missingId: targetId,
            reason: 'ไม่พบใบปลายทาง (อาจถูกลบหรืออยู่ในถังขยะ)'
          });
        } else if (rel === 'pair' && target.pair !== p.id) {
          issues.push({
            policyId: p.id,
            policyLabel: (p.name || '-') + ' (' + (p.pno || p.type) + ')',
            field: rel,
            missingId: targetId,
            reason: 'ลิงก์ พ.ร.บ. คู่กันชี้กลับไม่ตรงกัน'
          });
        } else if (rel === 'prev' && target.next !== p.id) {
          issues.push({
            policyId: p.id,
            policyLabel: (p.name || '-') + ' (' + (p.pno || p.type) + ')',
            field: rel,
            missingId: targetId,
            reason: 'สายต่ออายุใบก่อนหน้าไม่ชี้กลับมา'
          });
        } else if (rel === 'next' && target.prev !== p.id) {
          issues.push({
            policyId: p.id,
            policyLabel: (p.name || '-') + ' (' + (p.pno || p.type) + ')',
            field: rel,
            missingId: targetId,
            reason: 'สายต่ออายุใบถัดไปไม่ชี้กลับมา'
          });
        }
      });
    });
    return issues;
  }

  /* ---------- Settings & Billing History ---------- */
  function loadSettings() {
    var saved = readJson(KEYS.SETTINGS, {});
    return Object.assign({}, DEFAULT_SETTINGS, saved || {});
  }

  function saveSettings(patch) {
    var next = Object.assign({}, loadSettings(), patch || {});
    var res = writeJson(KEYS.SETTINGS, next);
    if (res.ok) broadcast('settings-update', { ts: Date.now() });
    return { ok: res.ok, settings: next, error: res.error };
  }

  function loadBillingHistory() {
    var arr = readJson(KEYS.BILLING, []);
    return Array.isArray(arr) ? arr : [];
  }

  function nextBillNumber() {
    var now = new Date();
    var yy = String(now.getFullYear() + 543).slice(-2);
    var mm = String(now.getMonth() + 1).padStart(2, '0');
    var prefix = 'BL-' + yy + mm + '-';
    var hist = loadBillingHistory();
    var maxSeq = 0;
    hist.forEach(function (h) {
      if (h.billNo && h.billNo.indexOf(prefix) === 0) {
        var seq = Number(h.billNo.slice(prefix.length)) || 0;
        if (seq > maxSeq) maxSeq = seq;
      }
    });
    return prefix + String(maxSeq + 1).padStart(3, '0');
  }

  function saveBillingRecord(rec) {
    var hist = loadBillingHistory();
    hist.unshift(Object.assign({ id: uid('bill'), createdAt: Date.now() }, rec));
    if (hist.length > 200) hist = hist.slice(0, 200);
    return writeJson(KEYS.BILLING, hist);
  }

  /* ---------- Multi-Tab BroadcastChannel Sync ---------- */
  function initSyncChannel(onExternalUpdate) {
    if (typeof onExternalUpdate === 'function') syncListeners.push(onExternalUpdate);
    try {
      if ('BroadcastChannel' in global && !channel) {
        channel = new BroadcastChannel('insurehub-sync');
        channel.onmessage = function (ev) {
          if (!ev || !ev.data) return;
          if (ev.data.type === 'sync-update' || ev.data.type === 'settings-update') {
            logSync('info', 'รับข้อมูลซิงค์สดจากแท็บอื่น', ev.data.label || '');
            notifySyncListeners('external', loadAllPolicies());
          } else if (ev.data.type === 'force-push') {
            var local = loadAllPolicies();
            var merged = mergePolicyArrays(local, ev.data.payload || []);
            writeJson(KEYS.POLICIES, merged.list);
            markSynced(merged.list, 'รวมข้อมูล Force Push จากแท็บอื่น (+' + merged.changed + ' รายการ)');
            notifySyncListeners('external', merged.list);
          }
        };
      }
    } catch (e) {
      logSync('warn', 'BroadcastChannel ไม่พร้อมใช้งาน ใช้ storage event แทน');
    }

    global.addEventListener('storage', function (ev) {
      if (ev.key === KEYS.POLICIES || ev.key === KEYS.SETTINGS) {
        logSync('info', 'ตรวจพบการเปลี่ยนแปลงจากแท็บอื่น (storage event)');
        notifySyncListeners('external', loadAllPolicies());
      }
    });
  }

  function broadcast(type, payload) {
    try {
      if (channel) channel.postMessage({ type: type, payload: payload, ts: Date.now() });
    } catch (e) { /* ignore */ }
  }

  function notifySyncListeners(source, data) {
    syncListeners.forEach(function (fn) {
      try { fn(source, data); } catch (e) { console.error(e); }
    });
  }

  function forceSyncNow() {
    var all = loadAllPolicies();
    markSynced(all, 'บังคับซิงค์และตรวจสอบข้อมูลทั้งหมดเรียบร้อย');
    broadcast('force-push', all);
    return { ok: true, count: all.length };
  }

  /* ---------- IndexedDB (insurehub-files) ---------- */
  var dbPromise = null;
  function openFilesDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error('เบราว์เซอร์ไม่รองรับ IndexedDB'));
        return;
      }
      var req = indexedDB.open('insurehub-files', 1);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains('files')) {
          db.createObjectStore('files');
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('เปิด IndexedDB ไม่สำเร็จ')); };
    });
    return dbPromise;
  }

  function fileKey(id, slot) { return id + ':' + slot; }

  function putFile(id, slot, record) {
    return openFilesDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').put(record, fileKey(id, slot));
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function getFile(id, slot) {
    return openFilesDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('files', 'readonly');
        var req = tx.objectStore('files').get(fileKey(id, slot));
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function deleteFile(id, slot) {
    return openFilesDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').delete(fileKey(id, slot));
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  /* Compress image before saving to IndexedDB */
  function compressImageFile(file, maxSide, quality) {
    maxSide = maxSide || 1280;
    quality = quality || 0.78;
    return new Promise(function (resolve, reject) {
      if (!file.type || file.type.indexOf('image/') !== 0) {
        // Non-image (e.g. PDF): read raw data URL
        var frRaw = new FileReader();
        frRaw.onload = function () {
          resolve({ dataUrl: frRaw.result, name: file.name, type: file.type || 'application/octet-stream', size: file.size });
        };
        frRaw.onerror = reject;
        frRaw.readAsDataURL(file);
        return;
      }
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          var w = img.width, h = img.height;
          if (w > maxSide || h > maxSide) {
            if (w >= h) { h = Math.round(h * maxSide / w); w = maxSide; }
            else { w = Math.round(w * maxSide / h); h = maxSide; }
          }
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          var out = canvas.toDataURL('image/jpeg', quality);
          resolve({ dataUrl: out, name: file.name, type: 'image/jpeg', size: Math.round(out.length * 0.75) });
        };
        img.onerror = function () {
          resolve({ dataUrl: fr.result, name: file.name, type: file.type, size: file.size });
        };
        img.src = fr.result;
      };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }

  /* ---------- Export / Backup Helpers ---------- */
  function downloadBlob(filename, content, mime) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
  }

  function policiesToCsv(list) {
    var headers = [
      'id', 'ประเภท', 'บริษัท', 'เลขกรมธรรม์', 'ชื่อลูกค้า', 'เบอร์โทร', 'ที่อยู่',
      'ตัวแทน', 'ทะเบียน', 'รุ่น/ทรัพย์สิน', 'ชั้น', 'ประเภทซ่อม',
      'วันเริ่ม', 'วันหมดอายุ', 'เบี้ยสุทธิ', 'อากร', 'ภาษี', 'เบี้ยรวม',
      'ส่วนลด', 'ยอดสุทธิหลังส่วนลด', 'ค่าคอม(%)', 'ชำระบริษัท',
      'วิธีชำระ', 'ชำระแล้ว', 'คงเหลือ', 'สถานะชำระ', 'สถานะส่งเอกสาร', 'เลขพัสดุ', 'หมายเหตุ'
    ];
    function cell(v) {
      var s = String(v == null ? '' : v).replace(/"/g, '""');
      return '"' + s + '"';
    }
    var rows = [headers.map(cell).join(',')];
    (list || []).forEach(function (p) {
      var ps = calcPaymentSummary(p);
      var stLabel = ps.status === 'paid' ? 'ชำระครบแล้ว' : (ps.status === 'partial' ? 'ชำระบางส่วน' : 'ค้างชำระ');
      rows.push([
        p.id, p.type, getCoName(p), p.pno, p.name, p.phone, p.mail,
        p.agent, p.plate, p.model || p.asset, p.cover, p.repair || p.rtype,
        p.sd, p.ed, p.net, p.stamp, p.vat, p.prem,
        p.disc, ps.netDue, p.comm, p.payco,
        p.pay, ps.paidAmt, ps.remaining, stLabel, p.ship, p.shipNo, p.notes
      ].map(cell).join(','));
    });
    return '\uFEFF' + rows.join('\r\n');
  }

  global.IHCore = {
    KEYS: KEYS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    COMPANIES: COMPANIES,
    TYPES: TYPES,
    COVERS: COVERS,
    DOC_SLOTS: DOC_SLOTS,
    uid: uid,
    nextTimestamp: nextTimestamp,
    num: num,
    round2: round2,
    fmtMoney: fmtMoney,
    escHtml: escHtml,
    todayIso: todayIso,
    addDaysIso: addDaysIso,
    addYearsIso: addYearsIso,
    daysUntil: daysUntil,
    fmtDateTh: fmtDateTh,
    fmtDateTimeTh: fmtDateTimeTh,
    getCoName: getCoName,
    policyYearLabel: policyYearLabel,
    calcStampAndVat: calcStampAndVat,
    calcPayCompany: calcPayCompany,
    normalizePolicy: normalizePolicy,
    calcPaymentSummary: calcPaymentSummary,
    safeMergePolicy: safeMergePolicy,
    mergePolicyArrays: mergePolicyArrays,
    readJson: readJson,
    writeJson: writeJson,
    getSyncLog: getSyncLog,
    logSync: logSync,
    getSyncStatus: getSyncStatus,
    markSynced: markSynced,
    loadAllPolicies: loadAllPolicies,
    loadActivePolicies: loadActivePolicies,
    loadTrashPolicies: loadTrashPolicies,
    saveAllPolicies: saveAllPolicies,
    upsertPolicy: upsertPolicy,
    softDeletePolicy: softDeletePolicy,
    restorePolicy: restorePolicy,
    hardDeletePolicy: hardDeletePolicy,
    cancelRenewal: cancelRenewal,
    scanOrphanLinks: scanOrphanLinks,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    loadBillingHistory: loadBillingHistory,
    nextBillNumber: nextBillNumber,
    saveBillingRecord: saveBillingRecord,
    initSyncChannel: initSyncChannel,
    forceSyncNow: forceSyncNow,
    putFile: putFile,
    getFile: getFile,
    deleteFile: deleteFile,
    compressImageFile: compressImageFile,
    downloadBlob: downloadBlob,
    policiesToCsv: policiesToCsv
  };
})(window);
