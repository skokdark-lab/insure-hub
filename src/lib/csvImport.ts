import { COMPANIES, Policy, PolicyType } from '../types';
import { calcPayCompany, calcStampAndVat, fmtMoney, num, round2, todayIso } from './math';

export interface ParsedCsvPayment {
  id: string;
  pay_date: string;
  amount: number;
  method: string;
  note: string;
}

export interface ParsedCsvRow {
  policy: Omit<Policy, 'payments' | 'docs' | 'owner_id' | 'created_at' | 'updated_at'>;
  payment: ParsedCsvPayment | null;
  hasAttachments: boolean;
  isRenewLinked: boolean;
  isPaired: boolean;
}

export interface CsvImportSummary {
  total: number;
  paid: number;
  open: number;
  renewLinks: number;
  pairedCount: number;
  withAttachments: number;
}

/**
 * RFC-4180 CSV parser handling UTF-8 BOM, quoted fields, escaped quotes (""),
 * embedded commas, and CRLF / LF newlines inside quotes.
 */
export function parseCsvMatrix(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function normalizeDateIso(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const mIso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mIso) {
    let y = Number(mIso[1]);
    if (y > 2400) y -= 543;
    return `${y}-${mIso[2].padStart(2, '0')}-${mIso[3].padStart(2, '0')}`;
  }
  const mSlash = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (mSlash) {
    let y = Number(mSlash[3]);
    if (y > 2400) y -= 543;
    return `${y}-${mSlash[2].padStart(2, '0')}-${mSlash[1].padStart(2, '0')}`;
  }
  return s;
}

function normalizeType(raw: string): PolicyType {
  const s = raw.trim();
  if (s.includes('อัคคีภัย')) return 'อัคคีภัย';
  if (s.includes('พ.ร.บ') || s.includes('พรบ')) return 'พ.ร.บ.';
  return 'ประกันรถยนต์';
}

function normalizeRepair(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (s.includes('ห้าง')) return 'ซ่อมห้าง';
  if (s.includes('อู่')) return 'ซ่อมอู่';
  return s;
}

function normalizeShip(raw: string): string {
  const s = raw.trim();
  if (s.includes('ได้รับแล้ว')) return 'ได้รับแล้ว';
  if (s.includes('ส่งแล้ว')) return 'ส่งแล้ว';
  return 'ยังไม่ส่ง';
}

function normalizePlateKey(plate: string): string {
  return plate.toLowerCase().replace(/[\s\-_.]+/g, '');
}

function sanitizeIdPart(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
}

function isTruthyPaid(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  return s === 'ใช่' || s === 'true' || s === '1' || s === 'yes' || s === 'ชำระครบแล้ว';
}

function dateDiffDays(a: string, b: string): number {
  const ta = a ? Date.parse(`${a}T12:00:00`) : NaN;
  const tb = b ? Date.parse(`${b}T12:00:00`) : NaN;
  if (Number.isNaN(ta) || Number.isNaN(tb)) return Number.MAX_SAFE_INTEGER;
  return Math.abs(ta - tb) / 86400000;
}

export function parseInsureHubCsv(rawText: string): { rows: ParsedCsvRow[]; summary: CsvImportSummary } {
  const matrix = parseCsvMatrix(rawText);
  if (matrix.length < 2) {
    throw new Error('ไฟล์ CSV ไม่มีข้อมูลแถวสำหรับนำเข้า (พบเพียงหัวตารางหรือไฟล์ว่าง)');
  }

  const headers = matrix[0].map((h) => h.trim());
  const colIndex: Record<string, number> = {};
  headers.forEach((h, i) => {
    colIndex[h] = i;
  });

  const get = (cells: string[], ...names: string[]): string => {
    for (const n of names) {
      const idx = colIndex[n];
      if (idx !== undefined && cells[idx] !== undefined) {
        return cells[idx].trim();
      }
    }
    return '';
  };

  const rows: ParsedCsvRow[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i];
    const pno = get(cells, 'เลขที่กรมธรรม์', 'เลขกรมธรรม์');
    const name = get(cells, 'ชื่อลูกค้า', 'ลูกค้า');
    if (!pno && !name) continue;

    const rawId = get(cells, 'รหัสในระบบ (id)', 'id', 'รหัสในคลาวด์');
    const id = rawId || `csv_${sanitizeIdPart(pno) || 'row'}_${i}`;

    const phone = get(cells, 'เบอร์โทร', 'โทร');
    const mail = get(cells, 'ที่อยู่ส่งเอกสาร', 'ที่อยู่');
    const agent = get(cells, 'ตัวแทน');
    const type = normalizeType(get(cells, 'ประเภท'));

    const rawCo = get(cells, 'บริษัท');
    const rawOther = get(cells, 'บริษัท (ระบุเอง)');
    let co = rawCo || 'เทเวศ';
    let other = rawOther;
    if (!COMPANIES.includes(co)) {
      other = rawOther || co;
      co = 'อื่นๆ';
    }

    const cover = get(cells, 'ชั้นประกัน', 'ความคุ้มครอง', 'ชั้น') || (type === 'พ.ร.บ.' ? 'พ.ร.บ.' : type === 'อัคคีภัย' ? 'อัคคีภัยที่อยู่อาศัย/ร้านค้า' : 'ป.1');
    const repair = type === 'ประกันรถยนต์' ? normalizeRepair(get(cells, 'ประเภทซ่อม')) : '';

    const rawPlate = get(cells, 'ทะเบียน');
    const rawModel = get(cells, 'ยี่ห้อ/รุ่น', 'รุ่น/ทรัพย์สิน');
    const rawCombined = get(cells, 'ทรัพย์สิน/รถยนต์', 'ทรัพย์สิน/รถ');
    const rawFireLoc = get(cells, 'ที่ตั้งทรัพย์สิน (อัคคีภัย)');
    const rawSumInsured = get(cells, 'ทุนซ่อมตัวรถ');

    let plate = '';
    let model = '';
    let asset = '';
    if (type === 'อัคคีภัย') {
      plate = '';
      model = rawFireLoc || rawCombined || rawModel;
      asset = rawSumInsured
        ? (/^\d[\d,.\s]*$/.test(rawSumInsured) ? `ทุนประกัน ${fmtMoney(num(rawSumInsured), 0)} บาท` : rawSumInsured)
        : '';
    } else {
      plate = rawPlate || rawCombined.replace(/\s*\(-\)\s*$/, '').trim();
      model = rawModel;
      asset = rawSumInsured
        ? (/^\d[\d,.\s]*$/.test(rawSumInsured) ? `ทุนซ่อม ${fmtMoney(num(rawSumInsured), 0)} บาท` : rawSumInsured)
        : '';
    }

    const sd = normalizeDateIso(get(cells, 'เริ่มคุ้มครอง', 'วันเริ่ม'));
    const ed = normalizeDateIso(get(cells, 'หมดอายุ', 'วันหมดอายุ'));

    const rawNet = get(cells, 'เบี้ยสุทธิ');
    const rawStamp = get(cells, 'อากร');
    const rawVat = get(cells, 'ภาษี');
    const rawPrem = get(cells, 'เบี้ยรวมเป็นเงิน', 'เบี้ยรวม', 'เบี้ยประกัน');
    const rawDisc = get(cells, 'ส่วนลดเบี้ย', 'ส่วนลด');
    const rawComm = get(cells, 'ค่าคอม %', 'ค่าคอม(%)');
    const rawPayCo = get(cells, 'ชำระบริษัท');

    const net = round2(num(rawNet));
    const calc = calcStampAndVat(net);
    const stamp = rawStamp ? Math.round(num(rawStamp)) : (net > 0 ? calc.stamp : 0);
    const vat = rawVat ? round2(num(rawVat)) : (net > 0 ? calc.vat : 0);
    const prem = rawPrem ? round2(num(rawPrem)) : round2(net + stamp + vat);
    const disc = round2(num(rawDisc));
    const comm = rawComm !== '' ? Math.max(0, Math.min(20, num(rawComm))) : 15;
    const payco = num(rawPayCo) > 0 ? round2(num(rawPayCo)) : calcPayCompany(prem, net, comm).payco;

    const rawPayMethod = get(cells, 'วิธีชำระ');
    const pay = !rawPayMethod || rawPayMethod === 'ยังไม่ชำระ' ? 'โอน' : rawPayMethod;
    const inst = Math.max(1, Math.round(num(get(cells, 'จำนวนงวด', 'งวดทั้งหมด')) || 1));
    const ccd = normalizeDateIso(get(cells, 'วันที่ตัดบัตร'));
    const cca = round2(num(get(cells, 'จำนวนที่ตัดบัตร')));

    const ship = normalizeShip(get(cells, 'สถานะส่งเอกสาร'));
    const shipVia = get(cells, 'ส่งทาง');
    const shipDate = normalizeDateIso(get(cells, 'วันที่ส่ง'));
    const shipNo = get(cells, 'เลขพัสดุ');

    const prevId = get(cells, 'ต่ออายุจาก (id)');
    const nextId = get(cells, 'ต่ออายุเป็น (id)');
    const rawAttach = get(cells, 'ไฟล์แนบ');
    const existingNotes = get(cells, 'หมายเหตุ');
    const noteParts: string[] = [];
    if (existingNotes) noteParts.push(existingNotes);
    if (rawAttach) noteParts.push(`[ไฟล์แนบเดิม: ${rawAttach}]`);
    const notes = noteParts.join(' ');

    // Payment determination
    const paidFlag = get(cells, 'ชำระครบแล้ว');
    const statusFlag = get(cells, 'สถานะชำระ');
    const rawPaidAmt = get(cells, 'ชำระแล้ว');
    const rawPaidInst = get(cells, 'ชำระแล้ว (งวด)');
    const netDue = Math.max(0, round2(prem - disc));

    let payment: ParsedCsvPayment | null = null;
    if (isTruthyPaid(paidFlag) || statusFlag.trim() === 'ชำระครบแล้ว') {
      payment = {
        id: `csvpay_${id}`,
        pay_date: ccd || shipDate || sd || todayIso(),
        amount: cca > 0 ? cca : netDue,
        method: pay,
        note: 'นำเข้าจาก CSV (ชำระครบแล้ว)'
      };
    } else if (num(rawPaidAmt) > 0) {
      payment = {
        id: `csvpay_${id}`,
        pay_date: ccd || shipDate || sd || todayIso(),
        amount: round2(num(rawPaidAmt)),
        method: pay,
        note: 'นำเข้าจาก CSV (ยอดชำระบางส่วน)'
      };
    } else if (num(rawPaidInst) > 0 && inst > 1) {
      const doneCount = Math.min(inst, Math.round(num(rawPaidInst)));
      payment = {
        id: `csvpay_${id}`,
        pay_date: ccd || shipDate || sd || todayIso(),
        amount: round2((netDue / inst) * doneCount),
        method: pay,
        note: `นำเข้าจาก CSV (ชำระแล้ว ${doneCount}/${inst} งวด)`
      };
    }

    rows.push({
      policy: {
        id,
        pno,
        name,
        phone,
        mail,
        agent,
        co,
        other,
        type,
        cover,
        repair,
        plate,
        model,
        asset,
        sd,
        ed,
        net,
        stamp,
        vat,
        prem,
        disc,
        comm,
        payco,
        pay,
        inst,
        ccd,
        cca,
        ship,
        ship_via: shipVia,
        ship_date: shipDate,
        ship_no: shipNo,
        prev_id: prevId,
        next_id: nextId,
        pair_id: '',
        renew_meta: null,
        notes,
        deleted_at: null
      },
      payment,
      hasAttachments: Boolean(rawAttach),
      isRenewLinked: Boolean(prevId || nextId),
      isPaired: false
    });
  }

  // Auto-pair Auto + PRB rows sharing the same normalized plate (prefer closest start date)
  const autoRows = rows.filter((r) => r.policy.type === 'ประกันรถยนต์' && r.policy.plate);
  const prbRows = rows.filter((r) => r.policy.type === 'พ.ร.บ.' && r.policy.plate);

  for (const prb of prbRows) {
    if (prb.policy.pair_id) continue;
    const pKey = normalizePlateKey(prb.policy.plate);
    if (!pKey) continue;

    const candidates = autoRows
      .filter((a) => !a.policy.pair_id && normalizePlateKey(a.policy.plate) === pKey)
      .sort((a, b) => dateDiffDays(a.policy.sd, prb.policy.sd) - dateDiffDays(b.policy.sd, prb.policy.sd));

    if (candidates.length > 0) {
      const match = candidates[0];
      prb.policy.pair_id = match.policy.id;
      match.policy.pair_id = prb.policy.id;
      prb.isPaired = true;
      match.isPaired = true;
    }
  }

  const paid = rows.filter((r) => r.payment !== null && r.payment.amount >= Math.max(0, round2(r.policy.prem - r.policy.disc)) - 0.01).length;
  const summary: CsvImportSummary = {
    total: rows.length,
    paid,
    open: rows.length - paid,
    renewLinks: rows.filter((r) => r.isRenewLinked).length,
    pairedCount: rows.filter((r) => r.isPaired).length,
    withAttachments: rows.filter((r) => r.hasAttachments).length
  };

  return { rows, summary };
}
