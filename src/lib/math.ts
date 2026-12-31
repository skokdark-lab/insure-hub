import { PaymentSummary, Policy } from '../types';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function num(v: unknown): number {
  const n = Number(String(v ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function fmtMoney(n: number, decimals = 2): string {
  return (Number(n) || 0).toLocaleString('th-TH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDaysIso(iso: string, days: number): string {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addYearsIso(iso: string, years: number): string {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setFullYear(d.getFullYear() + years);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function daysUntil(iso: string): number | null {
  if (!iso) return null;
  const target = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - now.getTime()) / 86400000);
}

export function fmtDateTh(iso: string): string {
  if (!iso) return '-';
  const parts = String(iso).split('-');
  if (parts.length !== 3) return iso;
  const y = Number(parts[0]) + 543;
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const m = months[Number(parts[1]) - 1] || parts[1];
  return `${Number(parts[2])} ${m} ${String(y).slice(-2)}`;
}

export function getCoName(p: Pick<Policy, 'co' | 'other'> | null | undefined): string {
  if (!p) return '-';
  return p.co === 'อื่นๆ' && p.other ? p.other : p.co || '-';
}

export function policyYearLabel(iso: string): string {
  if (!iso || iso.length < 4) return 'ไม่ระบุปี';
  const y = Number(iso.slice(0, 4)) + 543;
  return `${String(y).slice(-2)}-${String(y + 1).slice(-2)}`;
}

export type DashPeriod = 'all' | 'month' | 'quarter' | 'year';

export function matchesDashPeriod(iso: string, period: DashPeriod, nowDate: Date = new Date()): boolean {
  if (period === 'all') return true;
  if (!iso) return false;
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || mo < 1 || mo > 12) return false;
  const nowY = nowDate.getFullYear();
  const nowM = nowDate.getMonth() + 1;
  if (period === 'year') return y === nowY;
  if (period === 'month') return y === nowY && mo === nowM;
  if (period === 'quarter') return y === nowY && Math.floor((mo - 1) / 3) === Math.floor((nowM - 1) / 3);
  return true;
}

export interface InsurerRemittanceRow {
  co: string;
  count: number;
  prem: number;
  comm: number;
  payco: number;
  collectedPayco: number;
  unpaidCount: number;
}

export function calcInsurerRemittance(policies: Policy[]): InsurerRemittanceRow[] {
  const map = new Map<string, InsurerRemittanceRow>();
  policies.forEach((p) => {
    const co = getCoName(p);
    let row = map.get(co);
    if (!row) {
      row = { co, count: 0, prem: 0, comm: 0, payco: 0, collectedPayco: 0, unpaidCount: 0 };
      map.set(co, row);
    }
    const commAmt = calcPayCompany(p.prem, p.net, p.comm).commAmt;
    const ps = calcPaymentSummary(p);
    row.count += 1;
    row.prem = round2(row.prem + num(p.prem));
    row.comm = round2(row.comm + commAmt);
    row.payco = round2(row.payco + num(p.payco));
    if (ps.status === 'paid') {
      row.collectedPayco = round2(row.collectedPayco + num(p.payco));
    } else {
      row.unpaidCount += 1;
    }
  });
  return Array.from(map.values()).sort((a, b) => b.payco - a.payco);
}

export function calcStampAndVat(netRaw: number | string) {
  const net = Math.max(0, num(netRaw));
  const stamp = Math.ceil(net * 0.004);
  const vat = round2((net + stamp) * 0.07);
  const prem = round2(net + stamp + vat);
  return { net: round2(net), stamp, vat, prem };
}

export function calcPayCompany(prem: number, net: number, commPct: number) {
  const c = Math.max(0, Math.min(20, num(commPct)));
  const commAmt = round2(num(net) * (c / 100));
  const payco = round2(num(prem) - commAmt);
  return { commPct: c, commAmt, payco };
}

export function calcPaymentSummary(p: Policy): PaymentSummary {
  const netDue = Math.max(0, round2(num(p.prem) - num(p.disc)));
  const active = (p.payments || []).filter((x) => !x.voided_at);
  const paidAmt = round2(active.reduce((s, x) => s + num(x.amount), 0));
  const remaining = Math.max(0, round2(netDue - paidAmt));
  let status: 'unpaid' | 'partial' | 'paid' = 'unpaid';
  if (netDue > 0 && remaining <= 0.01) status = 'paid';
  else if (paidAmt > 0 && remaining > 0.01) status = 'partial';
  else if (netDue === 0 && active.length > 0) status = 'paid';
  const pct = netDue > 0 ? Math.min(100, Math.round((paidAmt / netDue) * 100)) : status === 'paid' ? 100 : 0;
  return {
    grossPrem: round2(num(p.prem)),
    disc: round2(num(p.disc)),
    netDue,
    paidAmt,
    remaining,
    pct,
    status,
    activeCount: active.length
  };
}

export function parsePolicyText(raw: string): Partial<Policy> {
  const text = String(raw || '');
  const out: Partial<Policy> = {};
  if (/เทเวศ|deves/i.test(text)) out.co = 'เทเวศ';
  else if (/กรุงเทพ|bki/i.test(text)) out.co = 'กรุงเทพ';
  else if (/กรุงไทย|ktaxa|krungthai/i.test(text)) out.co = 'กรุงไทย';
  else if (/ทิพยะ|dhipaya/i.test(text)) out.co = 'ทิพยะ';
  else if (/ergo|เออร์โก/i.test(text)) out.co = 'ERGO';

  if (/พ\.?ร\.?บ\.?/.test(text)) { out.type = 'พ.ร.บ.'; out.cover = 'พ.ร.บ.'; }
  else if (/อัคคีภัย|fire/i.test(text)) { out.type = 'อัคคีภัย'; out.cover = 'อัคคีภัยที่อยู่อาศัย/ร้านค้า'; }
  else if (/ป\.?\s*1|ชั้น\s*1/.test(text)) { out.type = 'ประกันรถยนต์'; out.cover = 'ป.1'; }
  else if (/ป\.?\s*2\+|2\s*พลัส|2\+/.test(text)) { out.type = 'ประกันรถยนต์'; out.cover = 'ป.2+'; }
  else if (/ป\.?\s*3\+|3\s*พลัส|3\+/.test(text)) { out.type = 'ประกันรถยนต์'; out.cover = 'ป.3+'; }
  else if (/ป\.?\s*3|ชั้น\s*3/.test(text)) { out.type = 'ประกันรถยนต์'; out.cover = 'ป.3'; }

  if (/ซ่อมห้าง/.test(text)) out.repair = 'ซ่อมห้าง';
  else if (/ซ่อมอู่/.test(text)) out.repair = 'ซ่อมอู่';

  const mPno = text.match(/(?:เลขที่กรมธรรม์|เลขกรมธรรม์|policy\s*no\.?)\s*[:：]?\s*([A-Za-z0-9\-/]{5,30})/i);
  if (mPno) out.pno = mPno[1].trim();
  const mPhone = text.match(/(0[689]\d[-\s]?\d{3}[-\s]?\d{4}|02[-\s]?\d{3}[-\s]?\d{4})/);
  if (mPhone) out.phone = mPhone[1].replace(/\s+/g, '-');
  const mPlate = text.match(/(?:ทะเบียน)\s*[:：]?\s*([0-9]?[ก-ฮ]{1,3}\s*\d{1,4}(?:\s*[ก-ฮa-zA-Z.]+)?)/);
  if (mPlate) out.plate = mPlate[1].trim();
  const mName = text.match(/(?:ผู้เอาประกัน|ชื่อลูกค้า|ชื่อ)\s*[:：]?\s*([^\n\r]+)/);
  if (mName) out.name = mName[1].trim().slice(0, 80);

  const toCeIso = (s: string) => {
    const m = s.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (m) {
      let y = Number(m[3]);
      if (y > 2400) y -= 543;
      return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    }
    const m2 = s.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (m2) {
      let y = Number(m2[1]);
      if (y > 2400) y -= 543;
      return `${y}-${m2[2].padStart(2, '0')}-${m2[3].padStart(2, '0')}`;
    }
    return '';
  };
  const mDates = text.match(/(\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{4}[/-]\d{1,2}[/-]\d{1,2})/g);
  if (mDates && mDates.length >= 1) out.sd = toCeIso(mDates[0]);
  if (mDates && mDates.length >= 2) out.ed = toCeIso(mDates[1]);

  const matchAmt = (rx: RegExp) => {
    const m = text.match(rx);
    return m ? num(m[1]) : 0;
  };
  const net = matchAmt(/(?:เบี้ยสุทธิ|เบี้ยประกันสุทธิ)\s*[:：]?\s*([\d,]+\.?\d*)/);
  const stamp = matchAmt(/(?:อากรแสตมป์|อากร)\s*[:：]?\s*([\d,]+\.?\d*)/);
  const vat = matchAmt(/(?:ภาษีมูลค่าเพิ่ม|ภาษี|VAT)\s*[:：]?\s*([\d,]+\.?\d*)/i);
  const prem = matchAmt(/(?:เบี้ยรวม|รวมเป็นเงิน|รวมทั้งสิ้น)\s*[:：]?\s*([\d,]+\.?\d*)/);
  const disc = matchAmt(/(?:ส่วนลด)\s*[:：]?\s*([\d,]+\.?\d*)/);
  if (net > 0) out.net = net;
  if (stamp > 0) out.stamp = Math.round(stamp);
  if (vat > 0) out.vat = vat;
  if (prem > 0) out.prem = prem;
  if (disc > 0) out.disc = disc;

  const mAsset = text.match(/(?:ทุนประกัน|ทุนซ่อมตัวรถ|ทุนซ่อม)\s*[:：]?\s*([\d,]+)/);
  if (mAsset) out.asset = `ทุนซ่อม ${mAsset[1]} บาท`;
  return out;
}

export function policiesToCsv(list: Policy[]): string {
  const headers = [
    'id', 'ประเภท', 'บริษัท', 'เลขกรมธรรม์', 'ชื่อลูกค้า', 'เบอร์โทร', 'ที่อยู่',
    'ตัวแทน', 'ทะเบียน', 'รุ่น/ทรัพย์สิน', 'ชั้น', 'ประเภทซ่อม',
    'วันเริ่ม', 'วันหมดอายุ', 'เบี้ยสุทธิ', 'อากร', 'ภาษี', 'เบี้ยรวม',
    'ส่วนลด', 'ยอดสุทธิหลังส่วนลด', 'ค่าคอม(%)', 'ชำระบริษัท',
    'วิธีชำระ', 'ชำระแล้ว', 'คงเหลือ', 'สถานะชำระ', 'สถานะส่งเอกสาร', 'เลขพัสดุ', 'หมายเหตุ'
  ];
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [headers.map(cell).join(',')];
  list.forEach((p) => {
    const ps = calcPaymentSummary(p);
    const stLabel = ps.status === 'paid' ? 'ชำระครบแล้ว' : ps.status === 'partial' ? 'ชำระบางส่วน' : 'ค้างชำระ';
    rows.push(
      [
        p.id, p.type, getCoName(p), p.pno, p.name, p.phone, p.mail,
        p.agent, p.plate, p.model || p.asset, p.cover, p.repair,
        p.sd, p.ed, p.net, p.stamp, p.vat, p.prem,
        p.disc, ps.netDue, p.comm, p.payco,
        p.pay, ps.paidAmt, ps.remaining, stLabel, p.ship, p.ship_no, p.notes
      ].map(cell).join(',')
    );
  });
  return '\uFEFF' + rows.join('\r\n');
}

export function downloadBlob(filename: string, content: BlobPart, mime?: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 300);
}
