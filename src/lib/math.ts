import { AppSettings, BillingPayload, BillingRecord, PaymentSummary, Policy, QuoteDraft } from '../types';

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

export function normalizePlateKey(plate: string): string {
  return String(plate || '').trim().toLowerCase().replace(/[\s\-_.]+/g, '');
}

export interface VehicleGroup {
  key: string;
  isVehicle: boolean;
  plateLabel: string;
  customerName: string;
  policies: Policy[];
}

export interface VehicleCountSummary {
  vehicleCount: number;
  otherCount: number;
  policyCount: number;
}

export function groupPoliciesByVehicle(list: Policy[]): VehicleGroup[] {
  const byId = new Map<string, Policy>();
  list.forEach((p) => byId.set(p.id, p));

  const groups: VehicleGroup[] = [];
  const plateMap = new Map<string, VehicleGroup>();
  const unplatedMap = new Map<string, VehicleGroup>();

  list.forEach((p) => {
    if (p.type === 'อัคคีภัย') {
      groups.push({
        key: `other:${p.id}`,
        isVehicle: false,
        plateLabel: '',
        customerName: p.name || 'ไม่ระบุชื่อ',
        policies: [p]
      });
      return;
    }

    let plateKey = normalizePlateKey(p.plate);
    let displayPlate = p.plate.trim();
    if (!plateKey && p.pair_id) {
      const partner = byId.get(p.pair_id);
      if (partner) {
        plateKey = normalizePlateKey(partner.plate);
        if (!displayPlate) displayPlate = partner.plate.trim();
      }
    }

    if (plateKey) {
      let g = plateMap.get(plateKey);
      if (!g) {
        g = {
          key: `plate:${plateKey}`,
          isVehicle: true,
          plateLabel: displayPlate || p.plate.trim(),
          customerName: p.name || 'ไม่ระบุชื่อ',
          policies: []
        };
        plateMap.set(plateKey, g);
        groups.push(g);
      } else if (!g.plateLabel && displayPlate) {
        g.plateLabel = displayPlate;
      }
      g.policies.push(p);
      return;
    }

    if (p.pair_id) {
      const partnerGroup = unplatedMap.get(p.pair_id);
      if (partnerGroup) {
        partnerGroup.policies.push(p);
        unplatedMap.set(p.id, partnerGroup);
        return;
      }
    }

    const g: VehicleGroup = {
      key: `unplated:${p.id}`,
      isVehicle: true,
      plateLabel: 'ไม่ระบุทะเบียน',
      customerName: p.name || 'ไม่ระบุชื่อ',
      policies: [p]
    };
    unplatedMap.set(p.id, g);
    groups.push(g);
  });

  groups.forEach((g) => {
    g.policies.sort((a, b) => {
      const ar = a.next_id ? 1 : 0;
      const br = b.next_id ? 1 : 0;
      if (ar !== br) return ar - br;
      const at = a.type === 'พ.ร.บ.' ? 1 : 0;
      const bt = b.type === 'พ.ร.บ.' ? 1 : 0;
      if (at !== bt) return at - bt;
      return (b.sd || b.ed || '').localeCompare(a.sd || a.ed || '');
    });
  });

  return groups;
}

export function countPoliciesByVehicle(list: Policy[]): VehicleCountSummary {
  const groups = groupPoliciesByVehicle(list);
  let vehicleCount = 0;
  let otherCount = 0;
  groups.forEach((g) => {
    if (g.isVehicle) vehicleCount += 1;
    else otherCount += 1;
  });
  return { vehicleCount, otherCount, policyCount: list.length };
}

export function normalizeCustomerKey(name: string): string {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export interface CustomerHistorySummary {
  name: string;
  phone: string;
  mail: string;
  policies: Policy[];
  vehicles: VehicleGroup[];
  vehicleSummary: VehicleCountSummary;
  activeCount: number;
  renewedCount: number;
  totalPrem: number;
  totalDisc: number;
  totalPaid: number;
  totalRemaining: number;
  billingRecords: BillingRecord[];
}

export function buildCustomerHistory(
  policies: Policy[],
  customerName: string,
  billing: BillingRecord[] = []
): CustomerHistorySummary {
  const rawTarget = String(customerName || '').trim();
  const isUnnamed = !rawTarget || rawTarget === 'ไม่ระบุชื่อ';
  const targetKey = normalizeCustomerKey(rawTarget);

  const matched = policies
    .filter((p) => {
      if (p.deleted_at) return false;
      const pName = String(p.name || '').trim();
      if (isUnnamed) return !pName || pName === 'ไม่ระบุชื่อ';
      return normalizeCustomerKey(pName) === targetKey;
    })
    .sort((a, b) => {
      const dateCmp = (b.sd || b.ed || '').localeCompare(a.sd || a.ed || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.next_id ? 1 : 0) - (b.next_id ? 1 : 0);
    });

  let totalPrem = 0;
  let totalDisc = 0;
  let totalPaid = 0;
  let totalRemaining = 0;
  let activeCount = 0;
  let renewedCount = 0;
  let phone = '';
  let mail = '';

  matched.forEach((p) => {
    const ps = calcPaymentSummary(p);
    totalPrem += num(p.prem);
    totalDisc += num(p.disc);
    totalPaid += ps.paidAmt;
    totalRemaining += ps.remaining;
    if (p.next_id) renewedCount += 1;
    else activeCount += 1;
    if (!phone && p.phone.trim()) phone = p.phone.trim();
    if (!mail && p.mail.trim()) mail = p.mail.trim();
  });

  const displayName = matched.find((p) => p.name.trim())?.name.trim() || rawTarget || 'ไม่ระบุชื่อ';
  const billingRecords = billing.filter((b) => {
    const bName = String(b.customer_name || '').trim();
    if (isUnnamed) return !bName || bName === 'ไม่ระบุชื่อ';
    return normalizeCustomerKey(bName) === targetKey;
  });

  return {
    name: displayName,
    phone,
    mail,
    policies: matched,
    vehicles: groupPoliciesByVehicle(matched),
    vehicleSummary: countPoliciesByVehicle(matched),
    activeCount,
    renewedCount,
    totalPrem: round2(totalPrem),
    totalDisc: round2(totalDisc),
    totalPaid: round2(totalPaid),
    totalRemaining: round2(totalRemaining),
    billingRecords
  };
}

export function bahtText(amount: number): string {
  const totalSatang = Math.round(Math.max(0, num(amount)) * 100);
  const baht = Math.floor(totalSatang / 100);
  const satang = totalSatang % 100;
  if (baht === 0 && satang === 0) return 'ศูนย์บาทถ้วน';

  const digits = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  const positions = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];

  const readChunk = (n: number, forceEd = false): string => {
    const s = String(n);
    const len = s.length;
    let out = '';
    for (let i = 0; i < len; i++) {
      const d = Number(s[i]);
      if (d === 0) continue;
      const pos = len - 1 - i;
      if (pos === 1) {
        if (d === 1) out += 'สิบ';
        else if (d === 2) out += 'ยี่สิบ';
        else out += `${digits[d]}สิบ`;
      } else if (pos === 0) {
        out += d === 1 && (len > 1 || forceEd) ? 'เอ็ด' : digits[d];
      } else {
        out += `${digits[d]}${positions[pos]}`;
      }
    }
    return out;
  };

  const readInt = (n: number): string => {
    if (n === 0) return '';
    if (n >= 1000000) {
      const high = Math.floor(n / 1000000);
      const low = n % 1000000;
      return `${readInt(high)}ล้าน${low > 0 ? readChunk(low, true) : ''}`;
    }
    return readChunk(n, false);
  };

  const bahtPart = baht > 0 ? `${readInt(baht)}บาท` : '';
  const satangPart = satang === 0 ? 'ถ้วน' : `${readChunk(satang, false)}สตางค์`;
  return `${bahtPart}${satangPart}`;
}

export function buildBillingLineText(bill: BillingPayload, settings: AppSettings): string {
  const lines = [
    'ใบวางบิล / แจ้งยอดชำระค่าเบี้ยประกันภัย',
    'ตอบโจทย์ประกันภัย (INSURE-HUB)',
    '────────────────────',
    `เลขที่เอกสาร: ${bill.billNo}`,
    `วันที่ออกเอกสาร: ${fmtDateTh(bill.date)}`,
    `ครบกำหนดชำระ: ${fmtDateTh(bill.dueDate)}`,
    `เรียน คุณ${bill.customerName || '-'}`,
    '────────────────────',
    'รายละเอียดกรมธรรม์:'
  ];

  bill.items.forEach((it, i) => {
    // PRB hides policy number per business specification
    const title = it.type === 'พ.ร.บ.'
      ? `พ.ร.บ. ${it.coName}`
      : `${it.type} ${it.coName}${it.pno ? ` (${it.pno})` : ''}`;
    const platePart = it.plate ? ` [ทะเบียน ${it.plate}]` : '';
    lines.push(`${i + 1}. ${title}${platePart} — ${fmtMoney(it.net, 2)} บาท`);
  });

  lines.push('────────────────────');
  if (bill.extraDiscAmt > 0) {
    lines.push(`รวมก่อนส่วนลดท้ายบิล: ${fmtMoney(bill.subtotal, 2)} บาท`);
    lines.push(`ส่วนลดท้ายบิล: -${fmtMoney(bill.extraDiscAmt, 2)} บาท`);
  }
  lines.push(`ยอดสุทธิที่ต้องชำระ: ${fmtMoney(bill.grandTotal, 2)} บาท`);
  lines.push(`(${bahtText(bill.grandTotal)})`);
  lines.push('────────────────────');
  lines.push('ช่องทางการชำระเงิน:');
  lines.push(`• ธนาคาร / ช่องทาง: ${bill.payeeBank || settings.payee_bank || '-'}`);
  lines.push(`• เลขที่บัญชี: ${bill.payeeAcc || settings.payee_acc || '-'}`);
  lines.push(`• ชื่อบัญชี: ${bill.payeeName || settings.payee_name || '-'}`);
  if (bill.note.trim()) {
    lines.push(`หมายเหตุ: ${bill.note.trim()}`);
  }
  lines.push('────────────────────');
  lines.push('ขอแสดงความนับถือ');
  lines.push(`${settings.exec_name}`);
  lines.push(`เลขที่ใบอนุญาต: ${settings.license_no || '-'} | โทร: ${settings.phone || '-'}`);
  return lines.join('\n');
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

export function parseSumInsured(assetText: string): number {
  const m = String(assetText || '').match(/[\d,]+(?:\.\d+)?/);
  return m ? Math.max(0, num(m[0])) : 0;
}

export function estimateNetFromPrem(prem: number): number {
  const p = num(prem);
  return p > 0 ? round2(p / 1.07428) : 0;
}

export interface RenewalComparisonInput {
  oldPrem: number;
  oldDisc: number;
  oldPrbPrem: number;
  newPrem: number;
  newDisc: number;
  newPrbPrem: number;
}

export interface RenewalComparisonResult {
  oldPrem: number;
  newPrem: number;
  premDiff: number;
  premPct: number;
  oldDisc: number;
  newDisc: number;
  oldNetPay: number;
  newNetPay: number;
  netPayDiff: number;
  netPayPct: number;
  oldPrbPrem: number;
  newPrbPrem: number;
  oldGrandTotal: number;
  newGrandTotal: number;
  grandDiff: number;
  grandPct: number;
}

export function calcRenewalComparison(input: RenewalComparisonInput): RenewalComparisonResult {
  const oldPrem = round2(num(input.oldPrem));
  const newPrem = round2(num(input.newPrem));
  const premDiff = round2(newPrem - oldPrem);
  const premPct = oldPrem > 0 ? round2((premDiff / oldPrem) * 100) : 0;

  const oldDisc = round2(num(input.oldDisc));
  const newDisc = round2(num(input.newDisc));
  const oldNetPay = Math.max(0, round2(oldPrem - oldDisc));
  const newNetPay = Math.max(0, round2(newPrem - newDisc));
  const netPayDiff = round2(newNetPay - oldNetPay);
  const netPayPct = oldNetPay > 0 ? round2((netPayDiff / oldNetPay) * 100) : 0;

  const oldPrbPrem = round2(num(input.oldPrbPrem));
  const newPrbPrem = round2(num(input.newPrbPrem));
  const oldGrandTotal = round2(oldNetPay + oldPrbPrem);
  const newGrandTotal = round2(newNetPay + newPrbPrem);
  const grandDiff = round2(newGrandTotal - oldGrandTotal);
  const grandPct = oldGrandTotal > 0 ? round2((grandDiff / oldGrandTotal) * 100) : 0;

  return {
    oldPrem,
    newPrem,
    premDiff,
    premPct,
    oldDisc,
    newDisc,
    oldNetPay,
    newNetPay,
    netPayDiff,
    netPayPct,
    oldPrbPrem,
    newPrbPrem,
    oldGrandTotal,
    newGrandTotal,
    grandDiff,
    grandPct
  };
}

export function fmtDiffLabel(diff: number, pct: number): string {
  if (Math.abs(diff) < 0.005) return 'เท่าเดิม (0.0%)';
  if (diff > 0) return `เพิ่มขึ้น +${fmtMoney(diff, 2)} บ. (+${pct.toFixed(1)}%)`;
  return `ลดลง ${fmtMoney(Math.abs(diff), 2)} บ. (${pct.toFixed(1)}%)`;
}

export interface RenewalProposalPayload {
  custName: string;
  vehicle: string;
  oldSd: string;
  oldEd: string;
  newSd: string;
  newEd: string;
  validUntil: string;
  oldCo: string;
  newCo: string;
  oldCover: string;
  newCover: string;
  oldRepair: string;
  newRepair: string;
  oldAsset: string;
  newAsset: string;
  includePrb: boolean;
  comparison: RenewalComparisonResult;
  changes: Array<{ field: string; oldVal: string; newVal: string }>;
  note: string;
  agentName: string;
  agentPhone: string;
}

export function buildRenewalLineText(payload: RenewalProposalPayload): string {
  const c = payload.comparison;
  const lines = [
    '📋 ใบเสนอต่ออายุประกันภัย (ตอบโจทย์ประกันภัย)',
    payload.custName ? `เรียน คุณ${payload.custName}` : '',
    payload.vehicle ? `รถ/รายการ: ${payload.vehicle}` : '',
    `รอบคุ้มครองใหม่: ${fmtDateTh(payload.newSd)} – ${fmtDateTh(payload.newEd)}`,
    payload.validUntil ? `ยืนยันราคานี้ถึงวันที่: ${fmtDateTh(payload.validUntil)}` : '',
    '--------------------',
    `• ปีเดิม: ${payload.oldCo || '-'} | ${payload.oldCover || '-'}${payload.oldRepair ? ` ${payload.oldRepair}` : ''}${payload.oldAsset ? ` (${payload.oldAsset})` : ''}`,
    `  เบี้ยประกัน: ${fmtMoney(c.oldPrem, 2)} บ.${c.oldDisc > 0 ? ` (ส่วนลด ${fmtMoney(c.oldDisc, 2)} บ.)` : ''}`,
    payload.includePrb ? `  พ.ร.บ.: ${fmtMoney(c.oldPrbPrem, 2)} บ.` : '',
    `  รวมจ่ายปีเดิม: ${fmtMoney(c.oldGrandTotal, 2)} บ.`,
    '--------------------',
    `• ข้อเสนอใหม่: ${payload.newCo || '-'} | ${payload.newCover || '-'}${payload.newRepair ? ` ${payload.newRepair}` : ''}${payload.newAsset ? ` (${payload.newAsset})` : ''}`,
    `  เบี้ยประกัน: ${fmtMoney(c.newPrem, 2)} บ.${c.newDisc > 0 ? ` (ส่วนลด ${fmtMoney(c.newDisc, 2)} บ.)` : ''}`,
    payload.includePrb ? `  พ.ร.บ.: ${fmtMoney(c.newPrbPrem, 2)} บ.` : '',
    `  รวมจ่ายปีใหม่: ${fmtMoney(c.newGrandTotal, 2)} บ.`,
    '--------------------',
    `📊 สรุปส่วนต่าง: ${fmtDiffLabel(c.grandDiff, c.grandPct)}`
  ].filter(Boolean);

  if (payload.changes.length > 0) {
    lines.push('📝 จุดที่เปลี่ยนแปลงจากปีเดิม:');
    payload.changes.forEach((ch) => {
      lines.push(`  - ${ch.field}: ${ch.oldVal} → ${ch.newVal}`);
    });
  }
  if (payload.note.trim()) lines.push(`หมายเหตุ: ${payload.note.trim()}`);
  lines.push(`ผู้เสนอ: ${payload.agentName || '-'}${payload.agentPhone ? ` โทร ${payload.agentPhone}` : ''}`);
  return lines.join('\n');
}

export function buildRenewalCompareDraft(
  oldPolicy: Policy,
  pairedPrb: Policy | null,
  settings: AppSettings,
  proposed?: Partial<{ co: string; cover: string; repair: string; asset: string; prem: number; prb: number }>
): QuoteDraft {
  const oldCo = getCoName(oldPolicy);
  const prbAmt = pairedPrb ? pairedPrb.prem : 0;
  const oldSum = parseSumInsured(oldPolicy.asset);
  const newSum = proposed?.asset !== undefined ? parseSumInsured(proposed.asset) : oldSum;
  return {
    sourcePolicyId: oldPolicy.id,
    custName: oldPolicy.name,
    vehicle: [oldPolicy.plate, oldPolicy.model].filter(Boolean).join(' • ') || oldPolicy.type,
    validUntil: addDaysIso(todayIso(), 15),
    agentName: settings.exec_name,
    agentPhone: settings.phone,
    notes: 'เปรียบเทียบเบี้ยต่ออายุกับกรมธรรม์ปีเดิม (รวมภาษีและอากรแล้ว)',
    plans: [
      {
        co: `${oldCo} (ปีเดิม)`,
        cover: oldPolicy.cover,
        repair: oldPolicy.repair,
        sumInsured: oldSum,
        deductible: 0,
        tpBody: '-',
        tpProp: '-',
        pa: '-',
        med: '-',
        bail: '-',
        prem: round2(oldPolicy.prem),
        prb: round2(prbAmt),
        isBaseline: true
      },
      {
        co: proposed?.co || oldCo,
        cover: proposed?.cover ?? oldPolicy.cover,
        repair: proposed?.repair ?? oldPolicy.repair,
        sumInsured: newSum,
        deductible: 0,
        tpBody: '-',
        tpProp: '-',
        pa: '-',
        med: '-',
        bail: '-',
        prem: round2(proposed?.prem ?? oldPolicy.prem),
        prb: round2(proposed?.prb ?? prbAmt),
        isBaseline: false
      }
    ]
  };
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
