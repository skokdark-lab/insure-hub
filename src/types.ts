export type PolicyType = 'ประกันรถยนต์' | 'พ.ร.บ.' | 'อัคคีภัย';
export type PayMethod = 'โอน' | 'เงินสด' | 'ตัดบัตรเครดิต' | 'ผ่อนชำระ';
export type ShipStatus = 'ยังไม่ส่ง' | 'ส่งแล้ว' | 'ได้รับแล้ว';
export type DocSlotKey = 'policy' | 'reg' | 'idcard' | 'other' | 'slip';

export interface PolicyPayment {
  id: string;
  policy_id: string;
  owner_id?: string;
  pay_date: string;
  amount: number;
  method: PayMethod | string;
  note: string;
  slip_path: string;
  voided_at: string | null;
  created_at?: string;
}

export interface PolicyDoc {
  id: string;
  policy_id: string;
  owner_id?: string;
  slot: DocSlotKey | string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  watermarked: boolean;
  created_at?: string;
}

export type RenewalDiffKey = 'co' | 'cover' | 'repair' | 'asset' | 'pno' | 'net' | 'prem' | 'disc';

export interface RenewalQuoteDraft {
  savedAt: string;
  validUntil: string;
  sd: string;
  ed: string;
  includePrb: boolean;
  prbPrem: number;
  note: string;
  picks: Record<RenewalDiffKey, 'old' | 'new'>;
  newVals: Record<RenewalDiffKey, string>;
}

export interface RenewMeta {
  date: string;
  note: string;
  changes: Array<{ field: string; oldVal: string; newVal: string }>;
  quote?: RenewalQuoteDraft | null;
}

export interface Policy {
  id: string;
  owner_id?: string;
  pno: string;
  name: string;
  phone: string;
  mail: string;
  agent: string;
  co: string;
  other: string;
  type: PolicyType | string;
  cover: string;
  repair: string;
  plate: string;
  model: string;
  asset: string;
  sd: string;
  ed: string;
  net: number;
  stamp: number;
  vat: number;
  prem: number;
  disc: number;
  comm: number;
  payco: number;
  pay: PayMethod | string;
  inst: number;
  ccd: string;
  cca: number;
  ship: ShipStatus | string;
  ship_via: string;
  ship_date: string;
  ship_no: string;
  prev_id: string;
  next_id: string;
  pair_id: string;
  renew_meta: RenewMeta | null;
  notes: string;
  deleted_at: string | null;
  created_at?: string;
  updated_at?: string;
  // Joined client-side
  payments: PolicyPayment[];
  docs: PolicyDoc[];
}

export interface QuotePlan {
  co: string;
  cover: string;
  repair: string;
  sumInsured: number;
  deductible: number;
  tpBody: string;
  tpProp: string;
  pa: string;
  med: string;
  bail: string;
  prem: number;
  prb: number;
  isBaseline?: boolean;
}

export interface QuoteDraft {
  custName: string;
  vehicle: string;
  validUntil: string;
  agentName: string;
  agentPhone: string;
  notes: string;
  plans: QuotePlan[];
  sourcePolicyId?: string;
}

export interface BillingItem {
  id: string;
  type: string;
  coName: string;
  pno: string;
  plate: string;
  ed: string;
  amount: number;
  discount: number;
  net: number;
}

export interface BillingPayload {
  billNo: string;
  date: string;
  dueDate: string;
  customerName: string;
  customerPhone: string;
  items: BillingItem[];
  subtotal: number;
  extraDiscAmt: number;
  grandTotal: number;
  payeeName: string;
  payeeBank: string;
  payeeAcc: string;
  note: string;
}

export interface BillingRecord {
  id: string;
  bill_no: string;
  bill_date: string;
  due_date: string;
  customer_name: string;
  grand_total: number;
  payload: BillingPayload;
  created_at: string;
}

export interface AppSettings {
  owner_id?: string;
  exec_name: string;
  license_no: string;
  phone: string;
  payee_name: string;
  payee_bank: string;
  payee_acc: string;
  default_comm: number;
  alert_days: number;
  quote_draft: QuoteDraft | null;
}

export interface PaymentSummary {
  grossPrem: number;
  disc: number;
  netDue: number;
  paidAmt: number;
  remaining: number;
  pct: number;
  status: 'unpaid' | 'partial' | 'paid';
  activeCount: number;
}

export const COMPANIES = ['เทเวศ', 'กรุงเทพ', 'กรุงไทย', 'ทิพยะ', 'ERGO', 'อื่นๆ'];
export const TYPES: PolicyType[] = ['ประกันรถยนต์', 'พ.ร.บ.', 'อัคคีภัย'];
export const COVERS = ['ป.1', 'ป.2+', 'ป.3+', 'ป.3', 'พ.ร.บ.', 'อัคคีภัยที่อยู่อาศัย/ร้านค้า', 'อื่นๆ'];
export const DOC_SLOTS: Array<{ key: DocSlotKey; label: string }> = [
  { key: 'policy', label: 'สำเนากรมธรรม์' },
  { key: 'reg', label: 'ทะเบียนรถ' },
  { key: 'idcard', label: 'บัตรประชาชน' },
  { key: 'other', label: 'อื่นๆ' },
  { key: 'slip', label: 'หลักฐานชำระ' }
];
export const DEFAULT_SETTINGS: AppSettings = {
  exec_name: 'คุณขจรศักดิ์ เอื้อเฟื้อ',
  license_no: '',
  phone: '',
  payee_name: 'คุณขจรศักดิ์ เอื้อเฟื้อ',
  payee_bank: 'ธ.กสิกรไทย / พร้อมเพย์',
  payee_acc: '',
  default_comm: 15,
  alert_days: 45,
  quote_draft: null
};
