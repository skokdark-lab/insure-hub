import { supabase, STORAGE_BUCKET } from './supabase';
import {
  AppSettings,
  BillingPayload,
  BillingRecord,
  DEFAULT_SETTINGS,
  DocSlotKey,
  Policy,
  PolicyDoc,
  PolicyPayment,
  QuoteDraft
} from '../types';
import { calcPayCompany, calcStampAndVat, num, round2, todayIso, uid } from './math';
import { processUploadFile } from './watermark';
import type { ParsedCsvRow } from './csvImport';

function client() {
  if (!supabase) throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase (.env.local)');
  return supabase;
}

async function currentUserId(): Promise<string> {
  const { data, error } = await client().auth.getUser();
  if (error || !data.user) throw new Error('กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
  return data.user.id;
}

export async function fetchAllData(): Promise<{
  policies: Policy[];
  settings: AppSettings;
  billing: BillingRecord[];
}> {
  const sb = client();
  const [polRes, payRes, docRes, setRes, billRes] = await Promise.all([
    sb.from('policies').select('*').order('updated_at', { ascending: false }),
    sb.from('policy_payments').select('*').order('created_at', { ascending: true }),
    sb.from('policy_docs').select('*').order('created_at', { ascending: true }),
    sb.from('app_settings').select('*').maybeSingle(),
    sb.from('billing_history').select('*').order('created_at', { ascending: false }).limit(200)
  ]);

  if (polRes.error) throw polRes.error;
  if (payRes.error) throw payRes.error;
  if (docRes.error) throw docRes.error;
  if (billRes.error) throw billRes.error;

  const payMap: Record<string, PolicyPayment[]> = {};
  (payRes.data || []).forEach((row) => {
    const item: PolicyPayment = {
      ...row,
      amount: num(row.amount)
    };
    if (!payMap[item.policy_id]) payMap[item.policy_id] = [];
    payMap[item.policy_id].push(item);
  });

  const docMap: Record<string, PolicyDoc[]> = {};
  (docRes.data || []).forEach((row) => {
    const item = row as PolicyDoc;
    if (!docMap[item.policy_id]) docMap[item.policy_id] = [];
    docMap[item.policy_id].push(item);
  });

  const policies: Policy[] = (polRes.data || []).map((r) => ({
    ...r,
    net: num(r.net),
    stamp: Math.round(num(r.stamp)),
    vat: num(r.vat),
    prem: num(r.prem),
    disc: num(r.disc),
    comm: num(r.comm),
    payco: num(r.payco),
    inst: Math.max(1, Math.round(num(r.inst) || 1)),
    cca: num(r.cca),
    payments: payMap[r.id] || [],
    docs: docMap[r.id] || []
  }));

  const settings: AppSettings = setRes.data
    ? {
        ...DEFAULT_SETTINGS,
        ...setRes.data,
        default_comm: num(setRes.data.default_comm),
        alert_days: Math.round(num(setRes.data.alert_days) || 45)
      }
    : { ...DEFAULT_SETTINGS };

  const billing: BillingRecord[] = (billRes.data || []).map((r) => ({
    ...r,
    grand_total: num(r.grand_total)
  }));

  return { policies, settings, billing };
}

export async function savePolicy(
  input: Partial<Policy> & { id?: string },
  existing?: Policy | null
): Promise<Policy> {
  const sb = client();
  const userId = await currentUserId();
  const isEdit = Boolean(existing?.id);
  const id = input.id || existing?.id || uid('pol');

  const row = {
    id,
    owner_id: userId,
    pno: input.pno ?? existing?.pno ?? '',
    name: input.name ?? existing?.name ?? '',
    phone: input.phone ?? existing?.phone ?? '',
    mail: input.mail ?? existing?.mail ?? '',
    agent: input.agent ?? existing?.agent ?? '',
    co: input.co ?? existing?.co ?? 'เทเวศ',
    other: input.other ?? existing?.other ?? '',
    type: input.type ?? existing?.type ?? 'ประกันรถยนต์',
    cover: input.cover ?? existing?.cover ?? 'ป.1',
    repair: input.repair ?? existing?.repair ?? '',
    plate: input.plate ?? existing?.plate ?? '',
    model: input.model ?? existing?.model ?? '',
    asset: input.asset ?? existing?.asset ?? '',
    sd: input.sd ?? existing?.sd ?? '',
    ed: input.ed ?? existing?.ed ?? '',
    net: round2(num(input.net ?? existing?.net ?? 0)),
    stamp: Math.round(num(input.stamp ?? existing?.stamp ?? 0)),
    vat: round2(num(input.vat ?? existing?.vat ?? 0)),
    prem: round2(num(input.prem ?? existing?.prem ?? 0)),
    disc: round2(num(input.disc ?? existing?.disc ?? 0)),
    comm: Math.max(0, Math.min(20, num(input.comm ?? existing?.comm ?? 15))),
    payco: round2(num(input.payco ?? existing?.payco ?? 0)),
    pay: input.pay ?? existing?.pay ?? 'โอน',
    inst: Math.max(1, Math.round(num(input.inst ?? existing?.inst ?? 1))),
    ccd: input.ccd ?? existing?.ccd ?? '',
    cca: round2(num(input.cca ?? existing?.cca ?? 0)),
    ship: input.ship ?? existing?.ship ?? 'ยังไม่ส่ง',
    ship_via: input.ship_via ?? existing?.ship_via ?? '',
    ship_date: input.ship_date ?? existing?.ship_date ?? '',
    ship_no: input.ship_no ?? existing?.ship_no ?? '',
    // Safe relational preservation: only overwrite when explicitly provided
    prev_id: Object.prototype.hasOwnProperty.call(input, 'prev_id') ? input.prev_id || '' : existing?.prev_id || '',
    next_id: Object.prototype.hasOwnProperty.call(input, 'next_id') ? input.next_id || '' : existing?.next_id || '',
    pair_id: Object.prototype.hasOwnProperty.call(input, 'pair_id') ? input.pair_id || '' : existing?.pair_id || '',
    renew_meta: Object.prototype.hasOwnProperty.call(input, 'renew_meta') ? input.renew_meta ?? null : existing?.renew_meta ?? null,
    notes: input.notes ?? existing?.notes ?? '',
    deleted_at: Object.prototype.hasOwnProperty.call(input, 'deleted_at') ? input.deleted_at ?? null : existing?.deleted_at ?? null
  };

  const { data, error } = isEdit
    ? await sb.from('policies').update(row).eq('id', id).select().single()
    : await sb.from('policies').insert(row).select().single();

  if (error) throw error;
  return {
    ...data,
    net: num(data.net),
    stamp: Math.round(num(data.stamp)),
    vat: num(data.vat),
    prem: num(data.prem),
    disc: num(data.disc),
    comm: num(data.comm),
    payco: num(data.payco),
    inst: Math.max(1, Math.round(num(data.inst) || 1)),
    cca: num(data.cca),
    payments: existing?.payments || [],
    docs: existing?.docs || []
  };
}

export async function softDeletePolicy(id: string): Promise<void> {
  const { error } = await client().from('policies').update({ deleted_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function restorePolicy(id: string): Promise<void> {
  const { error } = await client().from('policies').update({ deleted_at: null }).eq('id', id);
  if (error) throw error;
}

export async function hardDeletePolicy(p: Policy): Promise<void> {
  const sb = client();
  // Remove stored files first
  const paths: string[] = [];
  p.docs.forEach((d) => { if (d.storage_path) paths.push(d.storage_path); });
  p.payments.forEach((py) => { if (py.slip_path) paths.push(py.slip_path); });
  if (paths.length) {
    await sb.storage.from(STORAGE_BUCKET).remove(paths);
  }
  // Clear dangling references pointing to this policy
  await sb.from('policies').update({ pair_id: '' }).eq('pair_id', p.id);
  await sb.from('policies').update({ prev_id: '' }).eq('prev_id', p.id);
  await sb.from('policies').update({ next_id: '' }).eq('next_id', p.id);
  const { error } = await sb.from('policies').delete().eq('id', p.id);
  if (error) throw error;
}

export async function cancelRenewal(newPol: Policy): Promise<void> {
  const sb = client();
  if (newPol.prev_id) {
    await sb.from('policies').update({ next_id: '' }).eq('id', newPol.prev_id).eq('next_id', newPol.id);
  }
  const { error } = await sb.from('policies').update({ prev_id: '', renew_meta: null }).eq('id', newPol.id);
  if (error) throw error;
}

/* ---------- Payments ---------- */
export async function addPayment(
  policyId: string,
  payload: { pay_date: string; amount: number; method: string; note: string; slipFile?: File | null; watermark?: boolean }
): Promise<void> {
  const sb = client();
  const userId = await currentUserId();
  const payId = uid('pay');
  let slipPath = '';

  if (payload.slipFile) {
    const processed = await processUploadFile(payload.slipFile, { watermark: payload.watermark });
    slipPath = `${userId}/${policyId}/slip_${payId}.jpg`;
    const up = await sb.storage.from(STORAGE_BUCKET).upload(slipPath, processed.blob, {
      contentType: processed.mimeType,
      upsert: true
    });
    if (up.error) throw up.error;
  }

  const { error } = await sb.from('policy_payments').insert({
    id: payId,
    policy_id: policyId,
    owner_id: userId,
    pay_date: payload.pay_date,
    amount: round2(payload.amount),
    method: payload.method,
    note: payload.note,
    slip_path: slipPath
  });
  if (error) throw error;
}

export async function voidPayment(paymentId: string): Promise<void> {
  const { error } = await client()
    .from('policy_payments')
    .update({ voided_at: new Date().toISOString() })
    .eq('id', paymentId);
  if (error) throw error;
}

/* ---------- Private Storage Docs & Signed URLs ---------- */
export async function uploadPolicyDoc(
  policyId: string,
  slot: DocSlotKey,
  file: File,
  watermark: boolean
): Promise<PolicyDoc> {
  const sb = client();
  const userId = await currentUserId();
  const processed = await processUploadFile(file, {
    watermark,
    watermarkText: slot === 'idcard' ? `ใช้เพื่อทำประกันภัยเท่านั้น • ${todayIso()}` : undefined
  });
  const ext = processed.mimeType === 'application/pdf' ? 'pdf' : 'jpg';
  const storagePath = `${userId}/${policyId}/${slot}.${ext}`;

  const up = await sb.storage.from(STORAGE_BUCKET).upload(storagePath, processed.blob, {
    contentType: processed.mimeType,
    upsert: true
  });
  if (up.error) throw up.error;

  const docRow = {
    id: `${policyId}:${slot}`,
    policy_id: policyId,
    owner_id: userId,
    slot,
    storage_path: storagePath,
    file_name: processed.fileName,
    mime_type: processed.mimeType,
    file_size: processed.size,
    watermarked: processed.watermarked
  };

  const { data, error } = await sb
    .from('policy_docs')
    .upsert(docRow, { onConflict: 'policy_id,slot' })
    .select()
    .single();
  if (error) throw error;
  return data as PolicyDoc;
}

export async function deletePolicyDoc(doc: PolicyDoc): Promise<void> {
  const sb = client();
  if (doc.storage_path) {
    await sb.storage.from(STORAGE_BUCKET).remove([doc.storage_path]);
  }
  const { error } = await sb.from('policy_docs').delete().eq('id', doc.id);
  if (error) throw error;
}

export async function getSignedUrl(storagePath: string, expiresInSec = 600): Promise<string> {
  const { data, error } = await client().storage.from(STORAGE_BUCKET).createSignedUrl(storagePath, expiresInSec);
  if (error || !data?.signedUrl) throw error || new Error('สร้างลิงก์เปิดไฟล์ชั่วคราวไม่สำเร็จ');
  return data.signedUrl;
}

/* ---------- Settings, Quote Draft & Billing ---------- */
export async function saveSettings(patch: Partial<AppSettings>): Promise<void> {
  const sb = client();
  const userId = await currentUserId();
  const { error } = await sb.from('app_settings').upsert({ owner_id: userId, ...patch });
  if (error) throw error;
}

export async function saveQuoteDraft(draft: QuoteDraft): Promise<void> {
  await saveSettings({ quote_draft: draft });
}

export async function saveBillingRecord(payload: BillingPayload): Promise<void> {
  const sb = client();
  const userId = await currentUserId();
  const { error } = await sb.from('billing_history').insert({
    id: uid('bill'),
    owner_id: userId,
    bill_no: payload.billNo,
    bill_date: payload.date,
    due_date: payload.dueDate,
    customer_name: payload.customerName,
    grand_total: round2(payload.grandTotal),
    payload
  });
  if (error) throw error;
}

export async function deleteBillingRecord(id: string): Promise<void> {
  const { error } = await client().from('billing_history').delete().eq('id', id);
  if (error) throw error;
}

/* ---------- Legacy JSON Migration Helper ---------- */
export async function importLegacyJson(rawList: Array<Record<string, unknown>>): Promise<number> {
  const sb = client();
  const userId = await currentUserId();
  let imported = 0;

  for (const r of rawList) {
    const id = String(r.id || uid('imp'));
    const net = round2(num(r.net));
    const calc = calcStampAndVat(net);
    const prem = round2(num(r.prem) || calc.prem);
    const comm = Math.max(0, Math.min(20, num(r.comm || 15)));
    const payco = round2(num(r.payco) || calcPayCompany(prem, net, comm).payco);

    const row = {
      id,
      owner_id: userId,
      pno: String(r.pno || ''),
      name: String(r.name || ''),
      phone: String(r.phone || ''),
      mail: String(r.mail || ''),
      agent: String(r.agent || ''),
      co: String(r.co || 'เทเวศ'),
      other: String(r.other || ''),
      type: String(r.type || 'ประกันรถยนต์'),
      cover: String(r.cover || 'ป.1'),
      repair: String(r.repair || r.rtype || ''),
      plate: String(r.plate || ''),
      model: String(r.model || ''),
      asset: String(r.asset || ''),
      sd: String(r.sd || ''),
      ed: String(r.ed || ''),
      net,
      stamp: Math.round(num(r.stamp) || calc.stamp),
      vat: round2(num(r.vat) || calc.vat),
      prem,
      disc: round2(num(r.disc)),
      comm,
      payco,
      pay: String(r.pay || 'โอน'),
      inst: Math.max(1, Math.round(num(r.inst) || 1)),
      ccd: String(r.ccd || ''),
      cca: round2(num(r.cca)),
      ship: String(r.ship || 'ยังไม่ส่ง'),
      ship_via: String(r.shipVia || r.ship_via || ''),
      ship_date: String(r.shipDate || r.ship_date || ''),
      ship_no: String(r.shipNo || r.ship_no || ''),
      prev_id: String(r.prev || r.prev_id || ''),
      next_id: String(r.next || r.next_id || ''),
      pair_id: String(r.pair || r.pair_id || ''),
      renew_meta: r.renew || r.renew_meta || null,
      notes: String(r.notes || ''),
      deleted_at: r.del ? new Date(Number(r.del)).toISOString() : (r.deleted_at as string | null) || null
    };

    const { error } = await sb.from('policies').upsert(row);
    if (error) throw error;

    // Import payments array (or legacy paid flag)
    if (Array.isArray(r.payments) && r.payments.length > 0) {
      for (const py of r.payments as Array<Record<string, unknown>>) {
        await sb.from('policy_payments').upsert({
          id: String(py.id || uid('pay')),
          policy_id: id,
          owner_id: userId,
          pay_date: String(py.date || py.pay_date || todayIso()),
          amount: round2(num(py.amt ?? py.amount)),
          method: String(py.method || row.pay),
          note: String(py.note || ''),
          slip_path: '',
          voided_at: py.voided ? new Date().toISOString() : (py.voided_at as string | null) || null
        });
      }
    } else if (r.paid || r.done) {
      const due = Math.max(0, round2(prem - row.disc));
      await sb.from('policy_payments').upsert({
        id: `legacy_${id}`,
        policy_id: id,
        owner_id: userId,
        pay_date: row.ccd || row.sd || todayIso(),
        amount: row.cca > 0 ? row.cca : due,
        method: row.pay,
        note: 'นำเข้าจากข้อมูลชำระเดิม',
        slip_path: ''
      });
    }
    imported++;
  }
  return imported;
}

/* ---------- CSV Migration Helper (Idempotent Upsert) ---------- */
export async function importParsedCsv(rows: ParsedCsvRow[]): Promise<number> {
  const sb = client();
  const userId = await currentUserId();
  let count = 0;

  for (const item of rows) {
    const { error } = await sb.from('policies').upsert({
      ...item.policy,
      owner_id: userId
    });
    if (error) throw error;

    if (item.payment) {
      const { error: payErr } = await sb.from('policy_payments').upsert({
        id: item.payment.id,
        policy_id: item.policy.id,
        owner_id: userId,
        pay_date: item.payment.pay_date,
        amount: round2(item.payment.amount),
        method: item.payment.method,
        note: item.payment.note,
        slip_path: '',
        voided_at: null
      });
      if (payErr) throw payErr;
    }
    count++;
  }
  return count;
}

export interface OrphanIssue {
  policyId: string;
  policyLabel: string;
  field: 'pair_id' | 'prev_id' | 'next_id';
  missingId: string;
  reason: string;
}

export function scanOrphanLinks(policies: Policy[]): OrphanIssue[] {
  const activeMap: Record<string, Policy> = {};
  policies.forEach((p) => { if (!p.deleted_at) activeMap[p.id] = p; });
  const issues: OrphanIssue[] = [];

  policies.forEach((p) => {
    if (p.deleted_at) return;
    (['pair_id', 'prev_id', 'next_id'] as const).forEach((field) => {
      const targetId = p[field];
      if (!targetId) return;
      const target = activeMap[targetId];
      if (!target) {
        issues.push({
          policyId: p.id,
          policyLabel: `${p.name || '-'} (${p.pno || p.type})`,
          field,
          missingId: targetId,
          reason: 'ไม่พบใบปลายทาง (อาจถูกลบหรืออยู่ในถังขยะ)'
        });
      } else if (field === 'pair_id' && target.pair_id !== p.id) {
        issues.push({ policyId: p.id, policyLabel: `${p.name} (${p.pno || p.type})`, field, missingId: targetId, reason: 'ลิงก์ พ.ร.บ. คู่กันชี้กลับไม่ตรงกัน' });
      } else if (field === 'prev_id' && target.next_id !== p.id) {
        issues.push({ policyId: p.id, policyLabel: `${p.name} (${p.pno || p.type})`, field, missingId: targetId, reason: 'สายต่ออายุใบก่อนหน้าไม่ชี้กลับมา' });
      } else if (field === 'next_id' && target.prev_id !== p.id) {
        issues.push({ policyId: p.id, policyLabel: `${p.name} (${p.pno || p.type})`, field, missingId: targetId, reason: 'สายต่ออายุใบถัดไปไม่ชี้กลับมา' });
      }
    });
  });
  return issues;
}
