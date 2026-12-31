'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = process.cwd();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'insurehub-logic-'));

function resolveEsbuildBinary() {
  const winBin = path.join(ROOT, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe');
  if (fs.existsSync(winBin)) return winBin;
  const localBin = path.join(ROOT, 'node_modules', '.bin', 'esbuild');
  if (fs.existsSync(localBin)) return localBin;
  return null;
}

function bundleModule(entryRel, outName) {
  const outFile = path.join(tmpDir, outName);
  const bin = resolveEsbuildBinary();
  if (bin) {
    execFileSync(bin, [
      path.join(ROOT, entryRel),
      '--bundle',
      '--format=esm',
      '--platform=node',
      `--outfile=${outFile}`
    ], { stdio: 'pipe' });
  } else {
    const esbuild = require('esbuild');
    esbuild.buildSync({
      entryPoints: [path.join(ROOT, entryRel)],
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: outFile
    });
  }
  return outFile;
}

async function main() {
  const mathOut = bundleModule('src/lib/math.ts', 'math.mjs');
  const csvOut = bundleModule('src/lib/csvImport.ts', 'csvImport.mjs');

  const math = await import(pathToFileURL(mathOut).href);
  const csv = await import(pathToFileURL(csvOut).href);

  // 1. calcStampAndVat
  {
    assert.deepEqual(math.calcStampAndVat(0), { net: 0, stamp: 0, vat: 0, prem: 0 });
    assert.deepEqual(math.calcStampAndVat(1000), { net: 1000, stamp: 4, vat: 70.28, prem: 1074.28 });
    assert.deepEqual(math.calcStampAndVat(1001), { net: 1001, stamp: 5, vat: 70.42, prem: 1076.42 });
    assert.deepEqual(math.calcStampAndVat('1,000'), { net: 1000, stamp: 4, vat: 70.28, prem: 1074.28 });
  }

  // 2. calcPayCompany (0-20% clamp)
  {
    assert.deepEqual(math.calcPayCompany(1074.28, 1000, 15), { commPct: 15, commAmt: 150, payco: 924.28 });
    assert.deepEqual(math.calcPayCompany(1074.28, 1000, 0), { commPct: 0, commAmt: 0, payco: 1074.28 });
    assert.deepEqual(math.calcPayCompany(1074.28, 1000, 20), { commPct: 20, commAmt: 200, payco: 874.28 });
    assert.deepEqual(math.calcPayCompany(1074.28, 1000, 35), { commPct: 20, commAmt: 200, payco: 874.28 });
    assert.deepEqual(math.calcPayCompany(1074.28, 1000, -5), { commPct: 0, commAmt: 0, payco: 1074.28 });
  }

  // 3. calcPaymentSummary (unpaid, partial, paid, voided, 0-baht)
  {
    const base = { prem: 10000, disc: 500, payments: [] };
    assert.equal(math.calcPaymentSummary(base).status, 'unpaid');
    assert.equal(math.calcPaymentSummary(base).netDue, 9500);

    const partial = { ...base, payments: [{ amount: 4000, voided_at: null }] };
    const ps1 = math.calcPaymentSummary(partial);
    assert.equal(ps1.status, 'partial');
    assert.equal(ps1.remaining, 5500);
    assert.equal(ps1.activeCount, 1);

    const paid = { ...base, payments: [{ amount: 4000, voided_at: null }, { amount: 5500, voided_at: null }] };
    assert.equal(math.calcPaymentSummary(paid).status, 'paid');
    assert.equal(math.calcPaymentSummary(paid).remaining, 0);

    const voided = { ...base, payments: [{ amount: 4000, voided_at: null }, { amount: 5500, voided_at: '2026-12-01T00:00:00Z' }] };
    const psVoid = math.calcPaymentSummary(voided);
    assert.equal(psVoid.status, 'partial');
    assert.equal(psVoid.remaining, 5500);
    assert.equal(psVoid.activeCount, 1);

    const zero = { prem: 0, disc: 0, payments: [] };
    assert.equal(math.calcPaymentSummary(zero).status, 'unpaid');
    assert.equal(math.calcPaymentSummary({ prem: 0, disc: 0, payments: [{ amount: 0, voided_at: null }] }).status, 'paid');
  }

  // 4. parsePolicyText (BE->CE conversion & Thai fields)
  {
    const sample = 'บริษัท เทเวศประกันภัย\nผู้เอาประกัน: ทดสอบ ระบบ\nทะเบียน: 1กข 1234 กทม\nเลขที่กรมธรรม์: DV-69-0001\nชั้น 1 ซ่อมห้าง\nคุ้มครอง 01/01/2569 ถึง 01/01/2570\nทุนประกัน 500,000\nเบี้ยสุทธิ 10,000\nอากร 40\nVAT 702.80\nรวมเป็นเงิน 10,742.80\nโทร 081-000-0000';
    const parsed = math.parsePolicyText(sample);
    assert.equal(parsed.co, 'เทเวศ');
    assert.equal(parsed.cover, 'ป.1');
    assert.equal(parsed.repair, 'ซ่อมห้าง');
    assert.equal(parsed.sd, '2026-01-01');
    assert.equal(parsed.ed, '2027-01-01');
    assert.equal(parsed.net, 10000);
    assert.equal(parsed.prem, 10742.8);
    assert.equal(parsed.phone, '081-000-0000');
  }

  // 5. policiesToCsv (UTF-8 BOM & quoting)
  {
    const out = math.policiesToCsv([{
      id: 't1', pno: 'P-1', name: 'ทดสอบ "A"', phone: '', mail: '', agent: '',
      co: 'เทเวศ', other: '', type: 'ประกันรถยนต์', cover: 'ป.1', repair: 'ซ่อมอู่',
      plate: '1กข 1111', model: '', asset: '', sd: '2026-01-01', ed: '2027-01-01',
      net: 1000, stamp: 4, vat: 70.28, prem: 1074.28, disc: 0, comm: 15, payco: 924.28,
      pay: 'โอน', inst: 1, ccd: '', cca: 0, ship: 'ยังไม่ส่ง', ship_via: '', ship_date: '', ship_no: '',
      prev_id: '', next_id: '', pair_id: '', renew_meta: null, notes: '', deleted_at: null,
      payments: [{ id: 'p1', policy_id: 't1', pay_date: '2026-01-01', amount: 500, method: 'โอน', note: '', slip_path: '', voided_at: null }],
      docs: []
    }]);
    assert.equal(out.charCodeAt(0), 0xFEFF);
    assert.match(out, /"ทดสอบ ""A"""/);
    assert.match(out, /"ชำระบางส่วน"/);
  }

  // 6. parseInsureHubCsv (synthetic 40-col fixture covering all normalization rules)
  {
    const headers = [
      'เลขที่กรมธรรม์','ชื่อลูกค้า','เบอร์โทร','ที่อยู่ส่งเอกสาร','ตัวแทน','ประเภท','บริษัท','บริษัท (ระบุเอง)',
      'ชั้นประกัน','ประเภทซ่อม','ทะเบียน','ยี่ห้อ/รุ่น','ทรัพย์สิน/รถยนต์','เริ่มคุ้มครอง','หมดอายุ','ทุนซ่อมตัวรถ',
      'เบี้ยสุทธิ','อากร','ภาษี','ส่วนลดเบี้ย','เบี้ยรวมเป็นเงิน','ค่าคอม %','ชำระบริษัท','วิธีชำระ','ชำระครบแล้ว',
      'จำนวนงวด','ชำระแล้ว (งวด)','วันที่ตัดบัตร','จำนวนที่ตัดบัตร','สถานะส่งเอกสาร','ส่งทาง','วันที่ส่ง','เลขพัสดุ',
      'ไฟล์แนบ','ต่ออายุจาก (id)','ต่ออายุเป็น (id)','รหัสในระบบ (id)','รหัสในคลาวด์','แก้ไขล่าสุด (คลาวด์)','ที่ตั้งทรัพย์สิน (อัคคีภัย)'
    ];
    const mkRow = (obj) => headers.map((h) => (obj[h] ?? '')).join(',');
    const header = headers.join(',');
    const r1 = mkRow({ 'เลขที่กรมธรรม์': 'A-01', 'ชื่อลูกค้า': 'ลูกค้า ทดสอบ 1', 'เบอร์โทร': '0800000001', 'ตัวแทน': 'ตัวแทน1', 'ประเภท': 'ประกันรถยนต์', 'บริษัท': 'กรุงเทพ', 'ชั้นประกัน': 'ป.1', 'ประเภทซ่อม': 'อู่', 'ทะเบียน': '1กข-1234 กท', 'ทรัพย์สิน/รถยนต์': '1กข-1234 กท (-)', 'เริ่มคุ้มครอง': '2026-01-01', 'หมดอายุ': '2027-01-01', 'ทุนซ่อมตัวรถ': '500000', 'เบี้ยสุทธิ': '10000', 'อากร': '40', 'ภาษี': '702.80', 'ส่วนลดเบี้ย': '0', 'เบี้ยรวมเป็นเงิน': '10742.80', 'ค่าคอม %': '15', 'วิธีชำระ': 'โอน', 'ชำระครบแล้ว': 'ใช่', 'สถานะส่งเอกสาร': 'ลูกค้าได้รับแล้ว', 'ส่งทาง': 'ไปรษณีย์', 'วันที่ส่ง': '2026-01-02', 'ไฟล์แนบ': 'car:img1.jpg', 'ต่ออายุเป็น (id)': 'rn_new', 'รหัสในระบบ (id)': 'id_a1', 'รหัสในคลาวด์': 'id_a1' });
    const r2 = mkRow({ 'เลขที่กรมธรรม์': 'PRB-01', 'ชื่อลูกค้า': 'ลูกค้า ทดสอบ 1', 'เบอร์โทร': '0800000001', 'ตัวแทน': 'ตัวแทน1', 'ประเภท': 'พ.ร.บ.', 'บริษัท': 'กรุงเทพ', 'ทะเบียน': '1กข 1234 กท', 'ทรัพย์สิน/รถยนต์': '1กข 1234 กท (-)', 'เริ่มคุ้มครอง': '2026-01-01', 'หมดอายุ': '2027-01-01', 'เบี้ยสุทธิ': '600', 'อากร': '3', 'ภาษี': '42.21', 'ส่วนลดเบี้ย': '0', 'เบี้ยรวมเป็นเงิน': '645.21', 'ค่าคอม %': '12', 'วิธีชำระ': 'ยังไม่ชำระ', 'สถานะส่งเอกสาร': 'ส่งแล้ว', 'วันที่ส่ง': '2026-01-02', 'รหัสในระบบ (id)': 'id_prb1', 'รหัสในคลาวด์': 'id_prb1' });
    const r3 = mkRow({ 'เลขที่กรมธรรม์': 'F-01', 'ชื่อลูกค้า': 'ลูกค้า ทดสอบ 2', 'เบอร์โทร': '0800000002', 'ตัวแทน': 'ตัวแทน1', 'ประเภท': 'ประกันอัคคีภัย', 'บริษัท': 'เทเวศ', 'ทรัพย์สิน/รถยนต์': 'ที่ตั้งบ้าน', 'เริ่มคุ้มครอง': '2026-01-01', 'หมดอายุ': '2027-01-01', 'ทุนซ่อมตัวรถ': '2000000', 'เบี้ยสุทธิ': '2000', 'อากร': '8', 'ภาษี': '140.56', 'ส่วนลดเบี้ย': '0', 'เบี้ยรวมเป็นเงิน': '2148.56', 'ค่าคอม %': '17', 'วิธีชำระ': 'โอน', 'ชำระครบแล้ว': 'ใช่', 'สถานะส่งเอกสาร': 'ลูกค้าได้รับแล้ว', 'รหัสในระบบ (id)': 'id_f1', 'รหัสในคลาวด์': 'id_f1', 'ที่ตั้งทรัพย์สิน (อัคคีภัย)': '99 หมู่ 1 ต.ทดสอบ' });
    const r4 = mkRow({ 'เลขที่กรมธรรม์': 'A-02', 'ชื่อลูกค้า': 'ลูกค้า ทดสอบ 1', 'เบอร์โทร': '0800000001', 'ตัวแทน': 'ตัวแทน1', 'ประเภท': 'ประกันรถยนต์', 'บริษัท': 'บริษัทนอก', 'ชั้นประกัน': 'ป.2+', 'ประเภทซ่อม': 'ห้าง', 'ทะเบียน': '2ขค-9999 กท', 'ทรัพย์สิน/รถยนต์': '2ขค-9999 กท (-)', 'เริ่มคุ้มครอง': '2027-01-01', 'หมดอายุ': '2028-01-01', 'ทุนซ่อมตัวรถ': '300000', 'เบี้ยสุทธิ': '6000', 'อากร': '24', 'ภาษี': '421.68', 'ส่วนลดเบี้ย': '0', 'เบี้ยรวมเป็นเงิน': '6445.68', 'ค่าคอม %': '15', 'วิธีชำระ': 'ผ่อนชำระ', 'จำนวนงวด': '4', 'ชำระแล้ว (งวด)': '1', 'ต่ออายุจาก (id)': 'id_a1', 'รหัสในระบบ (id)': 'rn_new', 'รหัสในคลาวด์': 'rn_new' });
    const fixture = '\uFEFF' + [header, r1, r2, r3, r4].join('\r\n');

    const { rows, summary } = csv.parseInsureHubCsv(fixture);
    assert.equal(summary.total, 4);
    assert.equal(summary.paid, 2);
    assert.equal(summary.open, 2);
    assert.equal(summary.pairedCount, 2);
    assert.equal(summary.renewLinks, 2);
    assert.equal(summary.withAttachments, 1);

    const byId = Object.fromEntries(rows.map((r) => [r.policy.id, r]));
    assert.equal(byId.id_a1.policy.repair, 'ซ่อมอู่');
    assert.equal(byId.id_a1.policy.ship, 'ได้รับแล้ว');
    assert.equal(byId.id_a1.policy.payco, 9242.8);
    assert.equal(byId.id_a1.policy.pair_id, 'id_prb1');
    assert.equal(byId.id_prb1.policy.pair_id, 'id_a1');
    assert.equal(byId.id_prb1.policy.pay, 'โอน');
    assert.equal(byId.id_prb1.payment, null);
    assert.match(byId.id_a1.policy.notes, /\[ไฟล์แนบเดิม: car:img1\.jpg\]/);
    assert.equal(byId.id_f1.policy.type, 'อัคคีภัย');
    assert.equal(byId.id_f1.policy.plate, '');
    assert.equal(byId.id_f1.policy.model, '99 หมู่ 1 ต.ทดสอบ');
    assert.equal(byId.rn_new.policy.co, 'อื่นๆ');
    assert.equal(byId.rn_new.policy.other, 'บริษัทนอก');
    assert.equal(byId.rn_new.policy.repair, 'ซ่อมห้าง');
    assert.equal(byId.rn_new.payment.amount, 1611.42);

    assert.throws(() => csv.parseInsureHubCsv(header), /ไม่มีข้อมูล/);
  }

  // 7. parseInsureHubCsv (synthetic 17-col legacy format)
  {
    const legacy17 = [
      '"เลขที่กรมธรรม์","ลูกค้า","โทร","ประเภท","ความคุ้มครอง","บริษัท","ตัวแทน","ทรัพย์สิน/รถ","เริ่มคุ้มครอง","หมดอายุ","เบี้ยประกัน","ทุนซ่อมตัวรถ","วิธีชำระ","สถานะชำระ","งวดทั้งหมด","ชำระแล้ว (งวด)","ที่อยู่ส่งเอกสาร"',
      '"7001","ลูกค้าเก่า","0899999999","ประกันรถยนต์","ป.1","กรุงเทพ","สมชาย","1กก-999 กท (-)","2026-02-01","2027-02-01","12000","500000","ยังไม่ชำระ","ค้างชำระ","","","ที่อยู่ทดสอบ"'
    ].join('\n');
    const { rows, summary } = csv.parseInsureHubCsv(legacy17);
    assert.equal(summary.total, 1);
    assert.equal(summary.open, 1);
    assert.equal(rows[0].policy.plate, '1กก-999 กท');
    assert.equal(rows[0].policy.pay, 'โอน');
    assert.equal(rows[0].policy.asset, 'ทุนซ่อม 500,000 บาท');
  }

  // 8. src/releaseNotes.json schema check
  {
    const notesPath = path.join(ROOT, 'src', 'releaseNotes.json');
    const notes = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
    assert.equal(typeof notes.version, 'string');
    assert.ok(notes.version.trim().length > 0, 'releaseNotes.version must be non-empty');
    assert.equal(typeof notes.summary, 'string');
    assert.ok(notes.summary.trim().length > 0, 'releaseNotes.summary must be non-empty');
    assert.ok(Array.isArray(notes.highlights) && notes.highlights.length > 0, 'releaseNotes.highlights must be non-empty array');
    for (const h of notes.highlights) {
      assert.equal(typeof h, 'string');
      assert.ok(h.trim().length > 0);
    }
  }

  // 9. matchesDashPeriod & calcInsurerRemittance
  {
    const nowQ4 = new Date('2026-12-15T12:00:00');
    assert.equal(math.matchesDashPeriod('', 'all', nowQ4), true);
    assert.equal(math.matchesDashPeriod('', 'month', nowQ4), false);
    assert.equal(math.matchesDashPeriod('bad-date', 'year', nowQ4), false);
    assert.equal(math.matchesDashPeriod('2026-13-01', 'year', nowQ4), false);
    assert.equal(math.matchesDashPeriod('2026-12-01', 'month', nowQ4), true);
    assert.equal(math.matchesDashPeriod('2026-11-30', 'month', nowQ4), false);
    assert.equal(math.matchesDashPeriod('2025-12-01', 'month', nowQ4), false);
    assert.equal(math.matchesDashPeriod('2026-10-01', 'quarter', nowQ4), true);
    assert.equal(math.matchesDashPeriod('2026-11-15', 'quarter', nowQ4), true);
    assert.equal(math.matchesDashPeriod('2026-12-31', 'quarter', nowQ4), true);
    assert.equal(math.matchesDashPeriod('2026-09-30', 'quarter', nowQ4), false);
    assert.equal(math.matchesDashPeriod('2026-01-01', 'year', nowQ4), true);
    assert.equal(math.matchesDashPeriod('2025-12-31', 'year', nowQ4), false);

    const nowQ1 = new Date('2026-02-10T12:00:00');
    assert.equal(math.matchesDashPeriod('2026-01-01', 'quarter', nowQ1), true);
    assert.equal(math.matchesDashPeriod('2026-03-31', 'quarter', nowQ1), true);
    assert.equal(math.matchesDashPeriod('2026-04-01', 'quarter', nowQ1), false);

    assert.deepEqual(math.calcInsurerRemittance([]), []);

    const mkPol = (over) => ({
      id: 'x', pno: '', name: '', phone: '', mail: '', agent: '',
      co: 'เทเวศ', other: '', type: 'ประกันรถยนต์', cover: 'ป.1', repair: 'ซ่อมอู่',
      plate: '', model: '', asset: '', sd: '2026-12-01', ed: '2027-12-01',
      net: 1000, stamp: 4, vat: 70.28, prem: 1074.28, disc: 0, comm: 15, payco: 924.28,
      pay: 'โอน', inst: 1, ccd: '', cca: 0, ship: 'ยังไม่ส่ง', ship_via: '', ship_date: '', ship_no: '',
      prev_id: '', next_id: '', pair_id: '', renew_meta: null, notes: '', deleted_at: null,
      payments: [], docs: [],
      ...over
    });

    const remit = math.calcInsurerRemittance([
      mkPol({ id: 'p1', co: 'เทเวศ', net: 1000, prem: 1074.28, comm: 15, payco: 924.28, payments: [{ amount: 1074.28, voided_at: null }] }),
      mkPol({ id: 'p2', co: 'เทเวศ', net: 2000, prem: 2148.56, comm: 10, payco: 1948.56, payments: [] }),
      mkPol({ id: 'p3', co: 'อื่นๆ', other: 'บริษัทนอก', net: 5000, prem: 5371.40, comm: 12, payco: 4771.40, payments: [{ amount: 5371.40, voided_at: null }] }),
      mkPol({ id: 'p4', co: 'กรุงเทพ', net: 500, prem: 537.14, comm: 15, payco: 462.14, payments: [{ amount: 200, voided_at: null }] })
    ]);

    assert.equal(remit.length, 3);
    // Sorted descending by payco: บริษัทนอก (4771.40) > เทเวศ (2872.84) > กรุงเทพ (462.14)
    assert.equal(remit[0].co, 'บริษัทนอก');
    assert.equal(remit[0].count, 1);
    assert.equal(remit[0].payco, 4771.4);
    assert.equal(remit[0].collectedPayco, 4771.4);
    assert.equal(remit[0].unpaidCount, 0);

    assert.equal(remit[1].co, 'เทเวศ');
    assert.equal(remit[1].count, 2);
    assert.equal(remit[1].prem, 3222.84);
    assert.equal(remit[1].comm, 350);
    assert.equal(remit[1].payco, 2872.84);
    assert.equal(remit[1].collectedPayco, 924.28);
    assert.equal(remit[1].unpaidCount, 1);

    assert.equal(remit[2].co, 'กรุงเทพ');
    assert.equal(remit[2].collectedPayco, 0);
    assert.equal(remit[2].unpaidCount, 1);
  }

  // 10. Renewal comparison, LINE text & CompareTab draft helpers
  {
    assert.equal(math.parseSumInsured('ทุนซ่อม 500,000 บาท'), 500000);
    assert.equal(math.parseSumInsured('750000'), 750000);
    assert.equal(math.parseSumInsured('ไม่ระบุทุน'), 0);
    assert.equal(math.estimateNetFromPrem(10742.8), 10000);
    assert.equal(math.estimateNetFromPrem(0), 0);

    const cheaper = math.calcRenewalComparison({
      oldPrem: 15000, oldDisc: 0, oldPrbPrem: 645.21,
      newPrem: 14000, newDisc: 500, newPrbPrem: 645.21
    });
    assert.equal(cheaper.premDiff, -1000);
    assert.equal(cheaper.oldNetPay, 15000);
    assert.equal(cheaper.newNetPay, 13500);
    assert.equal(cheaper.netPayDiff, -1500);
    assert.equal(cheaper.oldGrandTotal, 15645.21);
    assert.equal(cheaper.newGrandTotal, 14145.21);
    assert.equal(cheaper.grandDiff, -1500);
    assert.equal(cheaper.grandPct, -9.59);

    const pricier = math.calcRenewalComparison({
      oldPrem: 10000, oldDisc: 0, oldPrbPrem: 0,
      newPrem: 11200, newDisc: 0, newPrbPrem: 0
    });
    assert.equal(pricier.grandDiff, 1200);
    assert.equal(pricier.grandPct, 12);

    const same = math.calcRenewalComparison({
      oldPrem: 10000, oldDisc: 200, oldPrbPrem: 0,
      newPrem: 10000, newDisc: 200, newPrbPrem: 0
    });
    assert.equal(same.grandDiff, 0);
    assert.equal(same.grandPct, 0);

    const zeroOld = math.calcRenewalComparison({
      oldPrem: 0, oldDisc: 0, oldPrbPrem: 0,
      newPrem: 5000, newDisc: 0, newPrbPrem: 0
    });
    assert.equal(zeroOld.grandPct, 0);

    assert.equal(math.fmtDiffLabel(-1500, -9.6), 'ลดลง 1,500.00 บ. (-9.6%)');
    assert.equal(math.fmtDiffLabel(1200, 12), 'เพิ่มขึ้น +1,200.00 บ. (+12.0%)');
    assert.equal(math.fmtDiffLabel(0, 0), 'เท่าเดิม (0.0%)');

    const lineText = math.buildRenewalLineText({
      custName: 'ทดสอบ ระบบ',
      vehicle: '1กข 1234',
      oldSd: '2026-01-01',
      oldEd: '2027-01-01',
      newSd: '2027-01-02',
      newEd: '2028-01-02',
      validUntil: '2026-12-31',
      oldCo: 'เทเวศ',
      newCo: 'กรุงเทพ',
      oldCover: 'ป.1',
      newCover: 'ป.1',
      oldRepair: 'ซ่อมห้าง',
      newRepair: 'ซ่อมอู่',
      oldAsset: 'ทุนซ่อม 500,000 บาท',
      newAsset: 'ทุนซ่อม 450,000 บาท',
      includePrb: true,
      comparison: cheaper,
      changes: [{ field: 'บริษัทประกัน', oldVal: 'เทเวศ', newVal: 'กรุงเทพ' }],
      note: 'เสนอพิเศษก่อนสิ้นปี',
      agentName: 'คุณขจรศักดิ์ เอื้อเฟื้อ',
      agentPhone: '081-000-0000'
    });
    assert.match(lineText, /ทดสอบ ระบบ/);
    assert.match(lineText, /15,645\.21/);
    assert.match(lineText, /14,145\.21/);
    assert.match(lineText, /ลดลง 1,500\.00 บ\./);
    assert.match(lineText, /ยืนยันราคานี้ถึงวันที่/);
    assert.match(lineText, /บริษัทประกัน: เทเวศ → กรุงเทพ/);

    const oldPol = {
      id: 'old_1', pno: 'P-1', name: 'ลูกค้า A', phone: '', mail: '', agent: '',
      co: 'เทเวศ', other: '', type: 'ประกันรถยนต์', cover: 'ป.1', repair: 'ซ่อมห้าง',
      plate: '1กข 1234', model: 'Civic', asset: 'ทุนซ่อม 600,000 บาท', sd: '2026-01-01', ed: '2027-01-01',
      net: 14000, stamp: 56, vat: 983.92, prem: 15039.92, disc: 0, comm: 15, payco: 12939.92,
      pay: 'โอน', inst: 1, ccd: '', cca: 0, ship: 'ได้รับแล้ว', ship_via: '', ship_date: '', ship_no: '',
      prev_id: '', next_id: '', pair_id: 'prb_1', renew_meta: null, notes: '', deleted_at: null,
      payments: [], docs: []
    };
    const prbPol = { ...oldPol, id: 'prb_1', type: 'พ.ร.บ.', cover: 'พ.ร.บ.', prem: 645.21, pair_id: 'old_1' };
    const cmpDraft = math.buildRenewalCompareDraft(oldPol, prbPol, {
      exec_name: 'คุณขจรศักดิ์ เอื้อเฟื้อ', license_no: '', phone: '081-000-0000',
      payee_name: '', payee_bank: '', payee_acc: '', default_comm: 15, alert_days: 45, quote_draft: null
    }, { co: 'กรุงเทพ', prem: 13800, prb: 645.21 });
    assert.equal(cmpDraft.sourcePolicyId, 'old_1');
    assert.equal(cmpDraft.plans.length, 2);
    assert.equal(cmpDraft.plans[0].isBaseline, true);
    assert.equal(cmpDraft.plans[0].sumInsured, 600000);
    assert.equal(cmpDraft.plans[0].prb, 645.21);
    assert.equal(cmpDraft.plans[1].isBaseline, false);
    assert.equal(cmpDraft.plans[1].co, 'กรุงเทพ');
    assert.equal(cmpDraft.plans[1].prem, 13800);
  }

  // 11. normalizePlateKey, groupPoliciesByVehicle & countPoliciesByVehicle
  {
    assert.equal(math.normalizePlateKey('1กข-1234 กทม.'), math.normalizePlateKey('1กข 1234 กทม'));
    assert.equal(math.normalizePlateKey('  Ab-12_34  '), 'ab1234');
    assert.equal(math.normalizePlateKey(''), '');

    const mkVehPol = (over) => ({
      id: 'v', pno: '', name: 'ลูกค้า ก', phone: '', mail: '', agent: '',
      co: 'เทเวศ', other: '', type: 'ประกันรถยนต์', cover: 'ป.1', repair: 'ซ่อมอู่',
      plate: '', model: '', asset: '', sd: '2026-01-01', ed: '2027-01-01',
      net: 1000, stamp: 4, vat: 70.28, prem: 1074.28, disc: 0, comm: 15, payco: 924.28,
      pay: 'โอน', inst: 1, ccd: '', cca: 0, ship: 'ยังไม่ส่ง', ship_via: '', ship_date: '', ship_no: '',
      prev_id: '', next_id: '', pair_id: '', renew_meta: null, notes: '', deleted_at: null,
      payments: [], docs: [],
      ...over
    });

    // Auto + PRB with differently formatted same plate => 1 vehicle
    const auto1 = mkVehPol({ id: 'a1', type: 'ประกันรถยนต์', plate: '1กข-1234 กท', sd: '2026-06-01' });
    const prb1 = mkVehPol({ id: 'p1', type: 'พ.ร.บ.', plate: '1กข 1234 กท', sd: '2026-06-01' });
    // Renewed old policy on same plate => still 1 vehicle
    const oldAuto1 = mkVehPol({ id: 'a1_old', type: 'ประกันรถยนต์', plate: '1กข1234กท', sd: '2025-06-01', next_id: 'a1' });
    // Second car (different plate)
    const car2 = mkVehPol({ id: 'a2', type: 'ประกันรถยนต์', plate: '2ขค 9999 กท', sd: '2026-01-01' });
    // Fire policy (non-vehicle)
    const fire1 = mkVehPol({ id: 'f1', type: 'อัคคีภัย', plate: '', name: 'ลูกค้า ข' });

    const list = [oldAuto1, prb1, auto1, car2, fire1];
    const groups = math.groupPoliciesByVehicle(list);
    const summary = math.countPoliciesByVehicle(list);

    assert.equal(summary.vehicleCount, 2);
    assert.equal(summary.otherCount, 1);
    assert.equal(summary.policyCount, 5);

    const g1 = groups.find((g) => g.key === 'plate:1กข1234กท');
    assert.ok(g1);
    assert.equal(g1.policies.length, 3);
    // Active Auto first, active PRB second, renewed old Auto last
    assert.deepEqual(g1.policies.map((x) => x.id), ['a1', 'p1', 'a1_old']);

    // Unplated Auto + paired PRB via pair_id => counts as 1 vehicle
    const uAuto = mkVehPol({ id: 'ua1', type: 'ประกันรถยนต์', plate: '', pair_id: 'up1' });
    const uPrb = mkVehPol({ id: 'up1', type: 'พ.ร.บ.', plate: '', pair_id: 'ua1' });
    const uSummary = math.countPoliciesByVehicle([uAuto, uPrb]);
    assert.equal(uSummary.vehicleCount, 1);
    assert.equal(uSummary.otherCount, 0);
    assert.equal(uSummary.policyCount, 2);

    // Two unrelated unplated policies => count as 2 separate vehicles
    const uOther = mkVehPol({ id: 'ua2', type: 'ประกันรถยนต์', plate: '' });
    assert.equal(math.countPoliciesByVehicle([uAuto, uOther]).vehicleCount, 2);
  }

  // 12. normalizeCustomerKey & buildCustomerHistory
  {
    assert.equal(math.normalizeCustomerKey('  คุณสมชาย   ใจดี '), 'คุณสมชาย ใจดี');
    assert.equal(math.normalizeCustomerKey(''), '');

    const mkPol = (over) => ({
      id: 'h', pno: '', name: 'คุณสมชาย  ใจดี', phone: '', mail: '', agent: '',
      co: 'เทเวศ', other: '', type: 'ประกันรถยนต์', cover: 'ป.1', repair: 'ซ่อมอู่',
      plate: '1กข-1234 กท', model: '', asset: '', sd: '2026-01-01', ed: '2027-01-01',
      net: 1000, stamp: 4, vat: 70.28, prem: 10000, disc: 0, comm: 15, payco: 8500,
      pay: 'โอน', inst: 1, ccd: '', cca: 0, ship: 'ยังไม่ส่ง', ship_via: '', ship_date: '', ship_no: '',
      prev_id: '', next_id: '', pair_id: '', renew_meta: null, notes: '', deleted_at: null,
      payments: [], docs: [],
      ...over
    });

    const histPolicies = [
      mkPol({ id: 'h_old', sd: '2025-01-01', prem: 12000, disc: 200, next_id: 'h_new', phone: '081-111-1111', payments: [{ amount: 11800, voided_at: null }] }),
      mkPol({ id: 'h_new', name: 'คุณสมชาย ใจดี', plate: '1กข 1234 กท', sd: '2026-01-01', prem: 10000, disc: 500, mail: '123 กทม', payments: [{ amount: 4000, voided_at: null }] }),
      mkPol({ id: 'h_del', deleted_at: '2026-06-01T00:00:00Z', prem: 99999 }),
      mkPol({ id: 'h_other', name: 'ลูกค้าคนอื่น', prem: 5000 })
    ];
    const histBills = [
      { id: 'b1', bill_no: 'BL-6901-001', bill_date: '2026-01-02', due_date: '2026-01-09', customer_name: 'คุณสมชาย ใจดี', grand_total: 5500, payload: {}, created_at: '' },
      { id: 'b2', bill_no: 'BL-6901-002', bill_date: '2026-01-03', due_date: '2026-01-10', customer_name: 'ลูกค้าคนอื่น', grand_total: 5000, payload: {}, created_at: '' }
    ];

    const h = math.buildCustomerHistory(histPolicies, 'คุณสมชาย ใจดี', histBills);
    assert.equal(h.policies.length, 2);
    assert.equal(h.policies[0].id, 'h_new');
    assert.equal(h.phone, '081-111-1111');
    assert.equal(h.mail, '123 กทม');
    assert.equal(h.vehicleSummary.vehicleCount, 1);
    assert.equal(h.activeCount, 1);
    assert.equal(h.renewedCount, 1);
    assert.equal(h.totalPrem, 22000);
    assert.equal(h.totalDisc, 700);
    assert.equal(h.totalPaid, 15800);
    assert.equal(h.totalRemaining, 5500);
    assert.equal(h.billingRecords.length, 1);
    assert.equal(h.billingRecords[0].bill_no, 'BL-6901-001');

    const emptyH = math.buildCustomerHistory(histPolicies, 'ไม่มีชื่อนี้', histBills);
    assert.equal(emptyH.policies.length, 0);
    assert.equal(emptyH.totalPrem, 0);
    assert.equal(emptyH.billingRecords.length, 0);
  }

  // 13. bahtText & buildBillingLineText (formal format + PRB masking)
  {
    assert.equal(math.bahtText(0), 'ศูนย์บาทถ้วน');
    assert.equal(math.bahtText(1), 'หนึ่งบาทถ้วน');
    assert.equal(math.bahtText(11), 'สิบเอ็ดบาทถ้วน');
    assert.equal(math.bahtText(21), 'ยี่สิบเอ็ดบาทถ้วน');
    assert.equal(math.bahtText(101), 'หนึ่งร้อยเอ็ดบาทถ้วน');
    assert.equal(math.bahtText(1000), 'หนึ่งพันบาทถ้วน');
    assert.equal(math.bahtText(1000000), 'หนึ่งล้านบาทถ้วน');
    assert.equal(math.bahtText(1000001), 'หนึ่งล้านเอ็ดบาทถ้วน');
    assert.equal(math.bahtText(1234.5), 'หนึ่งพันสองร้อยสามสิบสี่บาทห้าสิบสตางค์');
    assert.equal(math.bahtText(100.01), 'หนึ่งร้อยบาทหนึ่งสตางค์');
    assert.equal(math.bahtText(21.21), 'ยี่สิบเอ็ดบาทยี่สิบเอ็ดสตางค์');
    assert.equal(math.bahtText(0.5), 'ห้าสิบสตางค์');

    const billText = math.buildBillingLineText({
      billNo: 'BL-6912-001',
      date: '2026-12-31',
      dueDate: '2027-01-07',
      customerName: 'ทดสอบ ทางการ',
      customerPhone: '081-000-0000',
      items: [
        { id: '1', type: 'ประกันรถยนต์', coName: 'เทเวศ', pno: 'AUTO-12345', plate: '1กข 1234', ed: '2027-12-31', amount: 15000, discount: 0, net: 15000 },
        { id: '2', type: 'พ.ร.บ.', coName: 'กรุงเทพ', pno: 'PRB-SECRET-999', plate: '1กข 1234', ed: '2027-12-31', amount: 645.21, discount: 0, net: 645.21 }
      ],
      subtotal: 15645.21,
      extraDiscAmt: 0,
      grandTotal: 15645.21,
      payeeName: 'คุณขจรศักดิ์ เอื้อเฟื้อ',
      payeeBank: 'ธ.กสิกรไทย',
      payeeAcc: '000-0-00000-0',
      note: 'กรุณาส่งสลิปหลังโอน'
    }, {
      exec_name: 'คุณขจรศักดิ์ เอื้อเฟื้อ',
      license_no: 'ว00001/2569',
      phone: '089-000-0000',
      payee_name: 'คุณขจรศักดิ์ เอื้อเฟื้อ',
      payee_bank: 'ธ.กสิกรไทย',
      payee_acc: '000-0-00000-0',
      default_comm: 15,
      alert_days: 45,
      quote_draft: null
    });

    assert.match(billText, /ใบวางบิล \/ แจ้งยอดชำระค่าเบี้ยประกันภัย/);
    assert.match(billText, /AUTO-12345/);
    assert.match(billText, /พ\.ร\.บ\. กรุงเทพ/);
    assert.ok(!billText.includes('PRB-SECRET-999'), 'PRB policy number must be hidden in Billing Note LINE text');
    assert.match(billText, /หนึ่งหมื่นห้าพันหกร้อยสี่สิบห้าบาทยี่สิบเอ็ดสตางค์/);
    assert.match(billText, /ขอแสดงความนับถือ/);
  }

  console.log('Pure logic assertions PASSED (13 test groups)');
}

main()
  .catch((err) => {
    console.error('Pure logic assertions FAILED:', err);
    process.exit(1);
  })
  .finally(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
