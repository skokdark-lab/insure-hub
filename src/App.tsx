import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AppSettings, BillingRecord, DEFAULT_SETTINGS, Policy, QuoteDraft, QuotePlan, TYPES } from './types';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  DashPeriod,
  VehicleGroup,
  buildRenewalCompareDraft,
  calcInsurerRemittance,
  calcPayCompany,
  calcPaymentSummary,
  calcRenewalComparison,
  countPoliciesByVehicle,
  daysUntil,
  fmtDateTh,
  fmtDiffLabel,
  fmtMoney,
  getCoName,
  groupPoliciesByVehicle,
  matchesDashPeriod,
  normalizePlateKey,
  num,
  policyYearLabel,
  round2
} from './lib/math';
import {
  cancelRenewal,
  fetchAllData,
  saveQuoteDraft,
  saveSettings,
  softDeletePolicy
} from './lib/db';
import { AuthGate } from './components/AuthGate';
import { PolicyFormModal } from './components/PolicyFormModal';
import { PaymentModal } from './components/PaymentModal';
import { RenewalModal } from './components/RenewalModal';
import { CompareTab } from './components/CompareTab';
import { BillingTab } from './components/BillingTab';
import { SettingsTab } from './components/SettingsTab';
import { CustomerHistoryModal } from './components/CustomerHistoryModal';
import { ConfirmModal, DonutChart, LightboxModal, MonthlyBarChart, ToastItem, ToastStack } from './components/ui';

type TabKey = 'home' | 'policies' | 'compare' | 'billing' | 'settings';
type ViewMode = 'grouped' | 'single' | 'customer' | 'expMonth' | 'startMonth';

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);

  const [tab, setTab] = useState<TabKey>('home');
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_SETTINGS });
  const [billing, setBilling] = useState<BillingRecord[]>([]);
  const [syncState, setSyncState] = useState<'ok' | 'syncing' | 'err'>('ok');
  const [syncErr, setSyncErr] = useState('');

  // Filters & view state
  const [dashYear, setDashYear] = useState('all');
  const [dashPeriod, setDashPeriod] = useState<DashPeriod>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grouped');
  const [search, setSearch] = useState('');
  const [fType, setFType] = useState('');
  const [fCo, setFCo] = useState('');
  const [fAgent, setFAgent] = useState('');
  const [fPay, setFPay] = useState('');
  const [fShip, setFShip] = useState('');
  const [fSoon, setFSoon] = useState(false);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Policy | null>(null);
  const [payPolicyId, setPayPolicyId] = useState<string | null>(null);
  const [renewPolicyId, setRenewPolicyId] = useState<string | null>(null);
  const [renewInitialPlan, setRenewInitialPlan] = useState<QuotePlan | null>(null);
  const [incomingCompareDraft, setIncomingCompareDraft] = useState<QuoteDraft | null>(null);
  const [historyCustomer, setHistoryCustomer] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Policy | null>(null);
  const [cancelRenewTarget, setCancelRenewTarget] = useState<Policy | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; caption: string; isPdf?: boolean } | null>(null);
  const [modalBusy, setModalBusy] = useState(false);

  // Toast queue
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);
  const pushToast = useCallback((msg: string, type: 'ok' | 'err' | 'warn' | '' = '') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev, { id, msg, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  // Auth listener
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  const refreshAll = useCallback(async (showToastOnSuccess = false) => {
    if (!supabase || !session) return;
    setSyncState('syncing');
    setSyncErr('');
    try {
      const data = await fetchAllData();
      setPolicies(data.policies);
      setSettings(data.settings);
      setBilling(data.billing);
      setSyncState('ok');
      if (showToastOnSuccess) pushToast(`ซิงค์ข้อมูลล่าสุดแล้ว (${data.policies.filter((p) => !p.deleted_at).length} ใบ)`, 'ok');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ดึงข้อมูลไม่สำเร็จ';
      setSyncState('err');
      setSyncErr(message);
      pushToast(`ซิงค์ผิดพลาด: ${message}`, 'err');
    }
  }, [session, pushToast]);

  // Initial load + focus/online auto-sync
  useEffect(() => {
    if (!session) return;
    refreshAll(false);
    const onFocus = () => refreshAll(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
    };
  }, [session, refreshAll]);

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setPolicies([]);
    setBilling([]);
    setSettings({ ...DEFAULT_SETTINGS });
    pushToast('ออกจากระบบเรียบร้อย', 'ok');
  }

  async function handleUpdateSettings(patch: Partial<AppSettings>) {
    await saveSettings(patch);
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  async function handleSaveQuoteDraft(draft: QuoteDraft) {
    await saveQuoteDraft(draft);
    setSettings((prev) => ({ ...prev, quote_draft: draft }));
  }

  // Derived lists
  const activePolicies = useMemo(() => policies.filter((p) => !p.deleted_at), [policies]);
  const alertDays = settings.alert_days || 45;

  const soonList = useMemo(
    () =>
      activePolicies
        .filter((p) => {
          if (p.next_id) return false;
          const d = daysUntil(p.ed);
          return d !== null && d >= -30 && d <= alertDays;
        })
        .sort((a, b) => (a.ed || '').localeCompare(b.ed || '')),
    [activePolicies, alertDays]
  );

  // Dashboard metrics
  const dashData = useMemo(() => {
    const yearSet: Record<string, boolean> = {};
    activePolicies.forEach((p) => { yearSet[policyYearLabel(p.sd || p.ed)] = true; });
    const years = Object.keys(yearSet).sort().reverse();
    const filtered = activePolicies.filter((p) => {
      const refDate = p.sd || p.ed;
      const yearOk = dashYear === 'all' || policyYearLabel(refDate) === dashYear;
      return yearOk && matchesDashPeriod(refDate, dashPeriod);
    });

    let totPrem = 0, totNetDue = 0, totCollected = 0, totDisc = 0, totComm = 0, totPayCo = 0, totUnpaid = 0, unpaidCount = 0;
    const byType: Record<string, number> = { 'ประกันรถยนต์': 0, 'พ.ร.บ.': 0, 'อัคคีภัย': 0 };
    const byCo: Record<string, number> = {};
    const byAgent: Record<string, number> = {};
    const byMonth: Record<string, number> = {};

    filtered.forEach((p) => {
      const ps = calcPaymentSummary(p);
      totPrem += p.prem;
      totNetDue += ps.netDue;
      totCollected += ps.paidAmt;
      totDisc += p.disc;
      totComm += calcPayCompany(p.prem, p.net, p.comm).commAmt;
      totPayCo += p.payco;
      if (ps.status !== 'paid') { totUnpaid += ps.remaining; unpaidCount++; }
      byType[p.type] = (byType[p.type] || 0) + p.prem;
      const co = getCoName(p);
      byCo[co] = (byCo[co] || 0) + p.prem;
      const ag = p.agent || 'ไม่ระบุ';
      byAgent[ag] = (byAgent[ag] || 0) + p.prem;
      if (p.sd && p.sd.length >= 7) {
        const ym = p.sd.slice(0, 7);
        byMonth[ym] = (byMonth[ym] || 0) + p.prem;
      }
    });

    const collectPct = totNetDue > 0 ? Math.min(100, Math.round((totCollected / totNetDue) * 100)) : 0;
    const avgCommPct = totPrem > 0 ? ((totComm / totPrem) * 100).toFixed(1) : '0.0';
    const remittanceRows = calcInsurerRemittance(filtered);
    const totCollectedPayco = round2(remittanceRows.reduce((s, r) => s + r.collectedPayco, 0));

    const monthsArr = Object.keys(byMonth).sort().slice(-12).map((ym) => ({
      label: THAI_MONTHS[Number(ym.slice(5, 7)) - 1] || ym.slice(5, 7),
      value: round2(byMonth[ym])
    }));
    const coRanks = Object.entries(byCo).map(([name, val]) => ({ name, val })).sort((a, b) => b.val - a.val);
    const agRanks = Object.entries(byAgent).map(([name, val]) => ({ name, val })).sort((a, b) => b.val - a.val);
    const notShipped = filtered.filter((p) => p.ship === 'ยังไม่ส่ง');
    const discItems = filtered.filter((p) => p.disc > 0).sort((a, b) => b.disc - a.disc).slice(0, 6);

    return {
      years,
      filtered,
      totPrem,
      totNetDue,
      totCollected,
      collectPct,
      avgCommPct,
      totDisc,
      totComm,
      totPayCo,
      totCollectedPayco,
      remittanceRows,
      totUnpaid,
      unpaidCount,
      byType,
      monthsArr,
      coRanks,
      agRanks,
      notShipped,
      discItems
    };
  }, [activePolicies, dashYear, dashPeriod]);

  // Filtered policies list
  const filteredPolicies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activePolicies.filter((p) => {
      if (fType && p.type !== fType) return false;
      if (fCo && getCoName(p) !== fCo) return false;
      if (fAgent && p.agent !== fAgent) return false;
      if (fShip && p.ship !== fShip) return false;
      const ps = calcPaymentSummary(p);
      if (fPay === 'unpaid' && ps.status !== 'unpaid') return false;
      if (fPay === 'partial' && ps.status !== 'partial') return false;
      if (fPay === 'paid' && ps.status !== 'paid') return false;
      if (fPay === 'open' && ps.status === 'paid') return false;
      if (fSoon) {
        if (p.next_id) return false;
        const d = daysUntil(p.ed);
        if (d === null || d < -30 || d > alertDays) return false;
      }
      if (q) {
        const hay = [p.name, p.phone, p.plate, p.pno, getCoName(p), p.model, p.asset, p.notes, p.agent].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activePolicies, search, fType, fCo, fAgent, fPay, fShip, fSoon, alertDays]);

  const filteredVehicleSummary = useMemo(
    () => countPoliciesByVehicle(filteredPolicies),
    [filteredPolicies]
  );

  const filterAgents = useMemo(() => Array.from(new Set(activePolicies.map((p) => p.agent).filter(Boolean))), [activePolicies]);
  const filterCos = useMemo(() => Array.from(new Set(activePolicies.map((p) => getCoName(p)).filter(Boolean))), [activePolicies]);

  async function confirmSoftDelete() {
    if (!deleteTarget) return;
    setModalBusy(true);
    try {
      await softDeletePolicy(deleteTarget.id);
      setDeleteTarget(null);
      pushToast('ย้ายลงถังขยะเรียบร้อย (กู้คืนได้ในเมนูตั้งค่า)', 'ok');
      await refreshAll(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'ลบไม่สำเร็จ', 'err');
    } finally {
      setModalBusy(false);
    }
  }

  async function confirmCancelRenewal() {
    if (!cancelRenewTarget) return;
    setModalBusy(true);
    try {
      await cancelRenewal(cancelRenewTarget);
      setCancelRenewTarget(null);
      pushToast('ยกเลิกการต่ออายุและคืนสถานะใบเดิมแล้ว', 'ok');
      await refreshAll(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'ยกเลิกไม่สำเร็จ', 'err');
    } finally {
      setModalBusy(false);
    }
  }

  function findPairedPrb(p: Policy): Policy | null {
    if (p.pair_id) {
      const linked = activePolicies.find((other) => other.id === p.pair_id && !other.next_id);
      if (linked) return linked;
    }
    const plateKey = normalizePlateKey(p.plate);
    if (p.type === 'ประกันรถยนต์' && plateKey) {
      return (
        activePolicies.find(
          (other) =>
            other.id !== p.id &&
            !other.next_id &&
            other.type === 'พ.ร.บ.' &&
            other.name.trim() === p.name.trim() &&
            normalizePlateKey(other.plate) === plateKey
        ) || null
      );
    }
    return null;
  }

  function openCompareForPolicy(p: Policy, customDraft?: QuoteDraft) {
    setIncomingCompareDraft(customDraft || buildRenewalCompareDraft(p, findPairedPrb(p), settings));
    setTab('compare');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openCustomerHistory(name: string) {
    setHistoryCustomer(String(name || '').trim() || 'ไม่ระบุชื่อ');
  }

  function renderPolicyCard(p: Policy, pairedPrb: Policy | null) {
    const ps = calcPaymentSummary(p);
    const prbPs = pairedPrb ? calcPaymentSummary(pairedPrb) : null;
    const daysLeft = daysUntil(p.ed);
    const isSoon = !p.next_id && daysLeft !== null && daysLeft >= -30 && daysLeft <= alertDays;
    const isExpired = !p.next_id && daysLeft !== null && daysLeft < 0;
    const savedQuote = !p.next_id ? p.renew_meta?.quote || null : null;
    const savedQuotePrb = savedQuote && savedQuote.includePrb ? round2(num(savedQuote.prbPrem)) : 0;
    const savedQuoteComp = savedQuote
      ? calcRenewalComparison({
          oldPrem: p.prem,
          oldDisc: p.disc,
          oldPrbPrem: savedQuote.includePrb && pairedPrb ? pairedPrb.prem : 0,
          newPrem: savedQuote.picks.prem === 'old' ? p.prem : num(savedQuote.newVals.prem),
          newDisc: savedQuote.picks.disc === 'old' ? p.disc : num(savedQuote.newVals.disc),
          newPrbPrem: savedQuotePrb
        })
      : null;
    const typeCls = p.type === 'พ.ร.บ.' ? 'b-prb' : p.type === 'อัคคีภัย' ? 'b-fire' : 'b-auto';

    return (
      <article className={`policy-card ${p.next_id ? 'is-renewed' : ''} ${isSoon ? 'is-soon' : ''}`} key={p.id}>
        <div className="policy-top">
          <div>
            <div className="flex-gap mb-8" style={{ gap: 5 }}>
              <span className={`badge ${typeCls}`}>
                {p.type}{p.cover && p.type === 'ประกันรถยนต์' ? ` ${p.cover}` : ''}
              </span>
              <span className="badge">{getCoName(p)}</span>
              <span className={`badge ${ps.status === 'paid' ? 'b-paid' : ps.status === 'partial' ? 'b-partial' : 'b-unpaid'}`}>
                {ps.status === 'paid' ? '✓ ชำระครบแล้ว' : ps.status === 'partial' ? `◐ ชำระบางส่วน (${ps.pct}%)` : '! ค้างชำระ'}
              </span>
              {p.next_id && <span className="badge b-renewed">↻ ต่ออายุแล้ว</span>}
              {savedQuote && <span className="badge b-partial">⏳ เสนอต่ออายุแล้ว</span>}
              {isExpired ? (
                <span className="badge b-expired">หมดอายุ {Math.abs(daysLeft!)} วัน</span>
              ) : isSoon ? (
                <span className="badge b-soon">อีก {daysLeft} วัน</span>
              ) : null}
              {p.ship === 'ได้รับแล้ว' && <span className="badge b-ship">📦 ได้รับแล้ว</span>}
              {p.ship === 'ส่งแล้ว' && <span className="badge b-ship">🚚 ส่งแล้ว</span>}
            </div>
            <div className="policy-name-row">
              <button
                type="button"
                className="cust-name-btn"
                title="กดดูประวัติกรมธรรม์ทั้งหมดของลูกค้ารายนี้"
                onClick={() => openCustomerHistory(p.name)}
              >
                {p.name || 'ไม่ระบุชื่อ'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost cust-hist-btn"
                onClick={() => openCustomerHistory(p.name)}
              >
                📜 ประวัติ
              </button>
            </div>
            <div className="policy-sub">
              {p.plate ? `🚗 ${p.plate} • ` : ''}
              {p.model ? `${p.model} • ` : ''}
              เลขที่: <strong>{p.pno || '-'}</strong>
            </div>
          </div>
          <div className="policy-amt">
            <div className="tiny">เบี้ยรวม{pairedPrb ? ' (รวม พ.ร.บ.)' : ''}</div>
            <div className="big">{fmtMoney(p.prem + (pairedPrb ? pairedPrb.prem : 0), 2)}</div>
            {ps.status !== 'paid' && (
              <div className="tiny" style={{ color: '#B00020' }}>ค้าง {fmtMoney(ps.remaining, 2)} บ.</div>
            )}
            {p.disc > 0 && <div className="tiny">ส่วนลด {fmtMoney(p.disc, 0)} บ.</div>}
          </div>
        </div>

        {ps.status === 'partial' && (
          <>
            <div style={{ fontSize: 12, fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
              <span>ชำระแล้ว {fmtMoney(ps.paidAmt, 2)} / {fmtMoney(ps.netDue, 2)} บ.</span>
              <span>คงเหลือ {fmtMoney(ps.remaining, 2)} บ.</span>
            </div>
            <div className="prog-wrap"><div className="prog-bar orange" style={{ width: `${ps.pct}%` }} /></div>
          </>
        )}

        <div className="policy-meta">
          <div>คุ้มครอง: <strong>{fmtDateTh(p.sd)} – {fmtDateTh(p.ed)}</strong></div>
          <div>ชำระบริษัท: <strong>{fmtMoney(p.payco, 2)} บ.</strong> (คอม {p.comm}%)</div>
          <div>ตัวแทน: <strong>{p.agent || '-'}</strong></div>
          <div>วิธีชำระ: <strong>{p.pay}{p.pay === 'ผ่อนชำระ' ? ` (${p.inst} งวด)` : ''}</strong></div>
          {p.ship_no && <div>พัสดุ: <strong>{p.ship_via} {p.ship_no}</strong></div>}
          {p.docs.length > 0 && <div>เอกสารแนบ: <strong>{p.docs.length} ไฟล์</strong></div>}
        </div>

        {p.notes && (
          <div style={{ fontSize: 12.5, background: '#FFFBE6', border: '2px solid #111', padding: '6px 9px', margin: '6px 0' }}>
            <strong>📝 บันทึก:</strong> {p.notes}
          </div>
        )}

        {p.renew_meta?.note && (
          <div style={{ fontSize: 12, background: '#EDE7FF', border: '2px solid #111', padding: '6px 9px', margin: '6px 0' }}>
            <strong>↻ ประวัติต่ออายุ ({fmtDateTh(p.renew_meta.date)}):</strong> {p.renew_meta.note}
          </div>
        )}

        {pairedPrb && prbPs && (
          <div className="policy-pair-box">
            <div>
              <span className="badge b-prb">พ.ร.บ. คู่กัน</span> <strong>{getCoName(pairedPrb)}</strong> • {fmtMoney(pairedPrb.prem, 2)} บ. •{' '}
              {prbPs.status === 'paid' ? (
                <span style={{ color: '#0a7a42', fontWeight: 800 }}>✓ ชำระครบ</span>
              ) : (
                <span style={{ color: '#B00020', fontWeight: 800 }}>ค้าง {fmtMoney(prbPs.remaining, 2)}</span>
              )}
            </div>
            <div className="flex-gap">
              <button className="btn btn-sm btn-mint" type="button" onClick={() => setPayPolicyId(pairedPrb.id)}>ชำระ พ.ร.บ.</button>
              <button className="btn btn-sm" type="button" onClick={() => { setEditTarget(pairedPrb); setFormOpen(true); }}>แก้ พ.ร.บ.</button>
            </div>
          </div>
        )}

        {savedQuote && savedQuoteComp && (
          <div className="renew-quote-box">
            <strong>⏳ ร่างเสนอต่ออายุ:</strong>{' '}
            ยอดใหม่ <strong>{fmtMoney(savedQuoteComp.newGrandTotal, 2)} บ.</strong> ({fmtDiffLabel(savedQuoteComp.grandDiff, savedQuoteComp.grandPct)})
            {savedQuote.validUntil ? ` • ยืนยันราคาถึง ${fmtDateTh(savedQuote.validUntil)}` : ''}
          </div>
        )}

        <div className="policy-actions">
          <button className="btn btn-sm btn-mint" type="button" onClick={() => setPayPolicyId(p.id)}>💰 ชำระเงิน</button>
          <button className="btn btn-sm btn-cyan" type="button" onClick={() => { setEditTarget(p); setFormOpen(true); }}>✏️ แก้ไข</button>
          <button
            className="btn btn-sm btn-yellow"
            type="button"
            onClick={() => { setRenewInitialPlan(null); setRenewPolicyId(p.id); }}
          >
            {savedQuote ? '↻ ดูร่างเสนอ / ต่ออายุ' : '↻ เทียบรายละเอียด + ต่ออายุ'}
          </button>
          {!p.next_id && (
            <button className="btn btn-sm btn-violet" type="button" onClick={() => openCompareForPolicy(p)}>
              ⚖️ เทียบหลายเจ้า
            </button>
          )}
          {p.prev_id && (
            <button className="btn btn-sm btn-violet" type="button" onClick={() => setCancelRenewTarget(p)}>ยกเลิกต่ออายุ</button>
          )}
          <button className="btn btn-sm btn-coral" type="button" onClick={() => setDeleteTarget(p)}>🗑️ ลบ</button>
        </div>
      </article>
    );
  }

  function renderVehicleGroup(group: VehicleGroup) {
    if (group.policies.length === 1) {
      return renderPolicyCard(group.policies[0], null);
    }

    if (group.policies.length === 2) {
      const [a, b] = group.policies;
      const isPairTypes =
        (a.type === 'ประกันรถยนต์' && b.type === 'พ.ร.บ.') ||
        (a.type === 'พ.ร.บ.' && b.type === 'ประกันรถยนต์');
      if (isPairTypes && Boolean(a.next_id) === Boolean(b.next_id)) {
        const main = a.type === 'พ.ร.บ.' ? b : a;
        const prb = a.type === 'พ.ร.บ.' ? a : b;
        return renderPolicyCard(main, prb);
      }
    }

    const totalPrem = round2(group.policies.reduce((s, x) => s + x.prem, 0));
    const byId: Record<string, Policy> = {};
    group.policies.forEach((p) => { byId[p.id] = p; });
    const consumed: Record<string, boolean> = {};
    const innerCards: React.ReactNode[] = [];

    group.policies.forEach((p) => {
      if (consumed[p.id]) return;
      let paired: Policy | null = null;
      if (p.pair_id && byId[p.pair_id] && !consumed[p.pair_id]) {
        paired = byId[p.pair_id];
      } else {
        paired = group.policies.find((other) =>
          !consumed[other.id] &&
          other.id !== p.id &&
          Boolean(other.next_id) === Boolean(p.next_id) &&
          ((p.type === 'ประกันรถยนต์' && other.type === 'พ.ร.บ.') || (p.type === 'พ.ร.บ.' && other.type === 'ประกันรถยนต์'))
        ) || null;
      }
      if (paired) {
        consumed[p.id] = true;
        consumed[paired.id] = true;
        const main = p.type === 'พ.ร.บ.' ? paired : p;
        const prb = p.type === 'พ.ร.บ.' ? p : paired;
        innerCards.push(renderPolicyCard(main, prb));
      } else {
        consumed[p.id] = true;
        innerCards.push(renderPolicyCard(p, null));
      }
    });

    return (
      <div className="vehicle-group-card" key={group.key}>
        <div className="vehicle-group-head">
          <div className="flex-gap" style={{ gap: 6 }}>
            <strong>🚗 ทะเบียน {group.plateLabel}</strong>
            <span className="badge b-auto">นับ 1 คัน</span>
            <span className="badge">{group.policies.length} กรมธรรม์</span>
          </div>
          <div className="flex-gap" style={{ gap: 6 }}>
            <button
              type="button"
              className="co-link-btn"
              style={{ fontSize: 12.5 }}
              onClick={() => openCustomerHistory(group.customerName)}
            >
              {group.customerName}
            </button>
            <span className="badge b-paid">{fmtMoney(totalPrem, 2)} บ.</span>
          </div>
        </div>
        {innerCards}
      </div>
    );
  }

  function renderPolicyListBody() {
    if (filteredPolicies.length === 0) {
      return <div className="empty-box">📭 ไม่พบรายการกรมธรรม์ตามเงื่อนไขที่เลือก</div>;
    }

    if (viewMode === 'single') {
      return filteredPolicies.map((p) => renderPolicyCard(p, null));
    }

    if (viewMode === 'grouped') {
      return groupPoliciesByVehicle(filteredPolicies).map(renderVehicleGroup);
    }

    if (viewMode === 'customer') {
      const byCust: Record<string, Policy[]> = {};
      filteredPolicies.forEach((p) => {
        const key = (p.name || 'ไม่ระบุชื่อ').trim();
        if (!byCust[key]) byCust[key] = [];
        byCust[key].push(p);
      });
      return Object.keys(byCust).sort().map((cust) => {
        const items = byCust[cust];
        const custSummary = countPoliciesByVehicle(items);
        const sum = items.reduce((s, x) => s + x.prem, 0);
        return (
          <div className="card card-cream" style={{ padding: 12 }} key={cust}>
            <div className="flex-between mb-8">
              <button
                type="button"
                className="co-link-btn"
                style={{ fontSize: 15 }}
                onClick={() => openCustomerHistory(cust)}
              >
                👤 {cust} ({custSummary.vehicleCount} คัน
                {custSummary.otherCount > 0 ? ` • อื่นๆ ${custSummary.otherCount}` : ''} • {items.length} ใบ)
              </button>
              <div className="flex-gap" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-yellow"
                  onClick={() => openCustomerHistory(cust)}
                >
                  📜 ดูประวัติลูกค้า
                </button>
                <span className="badge b-paid">{fmtMoney(sum, 2)} บ.</span>
              </div>
            </div>
            {groupPoliciesByVehicle(items).map(renderVehicleGroup)}
          </div>
        );
      });
    }

    // expMonth or startMonth
    const isExp = viewMode === 'expMonth';
    const buckets: Record<string, Policy[]> = {};
    filteredPolicies.forEach((p) => {
      const d = isExp ? p.ed : p.sd;
      const key = d && d.length >= 7 ? d.slice(0, 7) : 'ไม่ระบุ';
      if (!buckets[key]) buckets[key] = [];
      buckets[key].push(p);
    });
    const mKeys = Object.keys(buckets).sort();
    const chartItems = mKeys
      .filter((k) => k !== 'ไม่ระบุ')
      .map((k) => ({
        label: `${k.slice(5, 7)}/${String(Number(k.slice(0, 4)) + 543).slice(-2)}`,
        value: round2(buckets[k].reduce((s, x) => s + x.prem, 0))
      }));

    return (
      <>
        <div className="card">
          <div className="section-title">
            <span>กราฟเบี้ย{isExp ? 'ตามเดือนหมดอายุ' : 'ตามเดือนเริ่มคุ้มครอง'}</span>
          </div>
          <MonthlyBarChart items={chartItems} color={isExp ? '#FF9F43' : '#2DE1FC'} />
        </div>
        {mKeys.map((k) => {
          const items = buckets[k];
          const label = k === 'ไม่ระบุ' ? 'ไม่ระบุวันที่' : `เดือน ${k.slice(5, 7)}/${Number(k.slice(0, 4)) + 543}`;
          const sum = items.reduce((s, x) => s + x.prem, 0);
          return (
            <div className="card" style={{ padding: 12 }} key={k}>
              <div className="flex-between mb-8">
                <strong>📅 {label} ({items.length} ใบ)</strong>
                <span className="badge b-auto">{fmtMoney(sum, 2)} บ.</span>
              </div>
              {items.map((p) => renderPolicyCard(p, null))}
            </div>
          );
        })}
      </>
    );
  }

  // Gate while checking auth or if not signed in
  if (!authReady) {
    return (
      <div className="auth-screen">
        <div className="card card-yellow" style={{ fontWeight: 800 }}>กำลังตรวจสอบสถานะการเข้าสู่ระบบ...</div>
      </div>
    );
  }

  if (!isSupabaseConfigured || !session) {
    return <AuthGate onSignedIn={() => refreshAll(false)} />;
  }

  const payPolicy = payPolicyId ? policies.find((p) => p.id === payPolicyId) || null : null;
  const renewPolicy = renewPolicyId ? policies.find((p) => p.id === renewPolicyId) || null : null;
  const renewPairedPrb = renewPolicy ? findPairedPrb(renewPolicy) : null;

  const maxCo = dashData.coRanks[0]?.val || 1;
  const maxAg = dashData.agRanks[0]?.val || 1;
  const nowRef = new Date();
  const beShort = String(nowRef.getFullYear() + 543).slice(-2);
  const periodLabel =
    dashPeriod === 'month'
      ? `เดือน ${THAI_MONTHS[nowRef.getMonth()]} ${beShort}`
      : dashPeriod === 'quarter'
        ? `ไตรมาส ${Math.floor(nowRef.getMonth() / 3) + 1}/${beShort}`
        : dashPeriod === 'year'
          ? `ปี ${nowRef.getFullYear() + 543}`
          : dashYear !== 'all'
            ? `ปีกรมธรรม์ ${dashYear}`
            : 'ทั้งหมด';

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <img src="/logo.jpg" alt="ตอบโจทย์ประกันภัย" className="brand-logo" />
            <div className="brand-text">
              <div className="brand-title">ตอบโจทย์ประกันภัย</div>
              <div className="brand-sub">
                {settings.exec_name}{settings.license_no ? ` • ${settings.license_no}` : ''}
              </div>
            </div>
          </div>
          <div className="header-actions">
            <button
              className={`sync-badge ${syncState === 'syncing' ? 'syncing' : syncState === 'err' ? 'err' : ''}`}
              type="button"
              title={syncErr || 'คลิกเพื่อซิงค์ข้อมูลล่าสุดจาก Supabase'}
              onClick={() => refreshAll(true)}
            >
              <span>☁</span>
              <span>
                {syncState === 'syncing'
                  ? 'กำลังซิงค์...'
                  : syncState === 'err'
                    ? 'ซิงค์ผิดพลาด'
                    : `ซิงค์แล้ว (${activePolicies.length})`}
              </span>
            </button>
          </div>
        </div>
      </header>

      <nav className="app-nav" aria-label="เมนูหลัก">
        {([
          { k: 'home', ico: '📊', lbl: 'หน้าแรก' },
          { k: 'policies', ico: '📁', lbl: 'กรมธรรม์' },
          { k: 'compare', ico: '⚖️', lbl: 'เทียบเบี้ย' },
          { k: 'billing', ico: '🧾', lbl: 'ใบวางบิล' },
          { k: 'settings', ico: '⚙️', lbl: 'ตั้งค่า' }
        ] as Array<{ k: TabKey; ico: string; lbl: string }>).map((item) => (
          <button
            key={item.k}
            className={`nav-btn ${tab === item.k ? 'active' : ''}`}
            type="button"
            onClick={() => { setTab(item.k); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
          >
            <span>{item.ico}</span>
            <span>{item.lbl}</span>
            {item.k === 'policies' && soonList.length > 0 && (
              <span className="nav-dot">{soonList.length}</span>
            )}
          </button>
        ))}
      </nav>

      <main className="container">
        {tab === 'home' && (
          <div>
            <div className="hero">
              <div className="hero-head">
                <img src="/logo.jpg" alt="ตอบโจทย์ประกันภัย" className="hero-logo" />
                <div>
                  <span className="hero-tag" style={{ marginBottom: 6 }}>INSURE-HUB • CLOUD SYNC (SUPABASE)</span>
                  <h1 style={{ margin: 0 }}>ศูนย์บริหารงานประกันภัยครบวงจร</h1>
                </div>
              </div>
              <p>จัดการกรมธรรม์รถยนต์ พ.ร.บ. และอัคคีภัย ซิงค์สดข้ามมือถือ-คอม เก็บเอกสารแนบแบบ Private พร้อมออกใบเสนอราคาและใบวางบิล PNG</p>
              <div className="hero-ctas">
                <button className="btn btn-lg btn-yellow" type="button" onClick={() => { setEditTarget(null); setFormOpen(true); }}>
                  ＋ เพิ่มกรมธรรม์
                </button>
                <button className="btn btn-lg btn-cyan" type="button" onClick={() => setTab('compare')}>
                  ⚖️ เทียบเบี้ย / เสนอราคา
                </button>
                <button className="btn btn-lg btn-mint" type="button" onClick={() => setTab('billing')}>
                  🧾 ออกใบวางบิล
                </button>
              </div>
              <div className="hero-meta">
                <span>👤 {settings.exec_name}</span>
                <span>📁 ทั้งหมด {activePolicies.length} ใบ</span>
                <span>⚡ แจ้งเตือนต่ออายุล่วงหน้า {alertDays} วัน</span>
              </div>
            </div>

            {activePolicies.length === 0 && (
              <div className="alert-banner info">
                <span>👋 ยังไม่มีกรมธรรม์ในคลาวด์ — เริ่มเพิ่มใบแรก หรือไปที่เมนู <strong>ตั้งค่า</strong> เพื่อนำเข้าไฟล์ JSON เดิม</span>
                <button className="btn btn-sm btn-yellow" type="button" onClick={() => setTab('settings')}>
                  ไปนำเข้า JSON →
                </button>
              </div>
            )}

            {soonList.length > 0 && (
              <div className="alert-banner warn">
                <span>⏰ มีกรมธรรม์ใกล้หมดอายุภายใน {alertDays} วัน จำนวน <strong>{soonList.length} ใบ</strong></span>
                <button
                  className="btn btn-sm btn-dark"
                  type="button"
                  onClick={() => { setFSoon(true); setViewMode('single'); setTab('policies'); }}
                >
                  ดูรายการที่ต้องติดตาม →
                </button>
              </div>
            )}

            <div className="dash-filter-bar">
              <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>📊 แดชบอร์ดสรุปยอด</h2>
              <div className="dash-filter-controls">
                <div className="chips" role="group" aria-label="ช่วงเวลาสรุปยอด">
                  {([
                    { k: 'all', l: 'ทั้งหมด' },
                    { k: 'month', l: 'เดือนนี้' },
                    { k: 'quarter', l: 'ไตรมาสนี้' },
                    { k: 'year', l: 'ปีนี้' }
                  ] as Array<{ k: DashPeriod; l: string }>).map((opt) => (
                    <button
                      key={opt.k}
                      type="button"
                      className={`chip-btn ${dashPeriod === opt.k && dashYear === 'all' ? 'active' : ''}`}
                      onClick={() => { setDashPeriod(opt.k); setDashYear('all'); }}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
                <div className="flex-gap" style={{ gap: 6 }}>
                  <label style={{ fontSize: 12.5, fontWeight: 700 }}>ปีกรมธรรม์:</label>
                  <select
                    className="select input-sm"
                    style={{ width: 'auto', minWidth: 128 }}
                    value={dashYear}
                    onChange={(e) => { setDashYear(e.target.value); setDashPeriod('all'); }}
                  >
                    <option value="all">ทุกปีทั้งหมด</option>
                    {dashData.years.map((y) => <option key={y} value={y}>ปี {y}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-4 mb-12">
              <div className="kpi-card card-yellow">
                <div className="kpi-top">
                  <div className="kpi-label">เบี้ยรวมทั้งหมด</div>
                  <span className="kpi-ico">💰</span>
                </div>
                <div className="kpi-val">{fmtMoney(dashData.totPrem, 0)} บ.</div>
                <div className="kpi-sub">{dashData.filtered.length} กรมธรรม์</div>
              </div>
              <div className="kpi-card card-mint">
                <div className="kpi-top">
                  <div className="kpi-label">ค่าคอมมิชชั่นรวม</div>
                  <span className="kpi-ico">📈</span>
                </div>
                <div className="kpi-val">{fmtMoney(dashData.totComm, 0)} บ.</div>
                <div className="kpi-sub">เฉลี่ย {dashData.avgCommPct}% ของเบี้ยรวม</div>
              </div>
              <div className="kpi-card card-cyan">
                <div className="kpi-top">
                  <div className="kpi-label">ยอดชำระบริษัท</div>
                  <span className="kpi-ico">🏢</span>
                </div>
                <div className="kpi-val">{fmtMoney(dashData.totPayCo, 0)} บ.</div>
                <div className="kpi-sub">เบี้ยรวม − ค่าคอม</div>
              </div>
              <button
                type="button"
                className="kpi-card card-coral kpi-clickable"
                onClick={() => {
                  setSearch(''); setFType(''); setFCo(''); setFAgent(''); setFShip(''); setFSoon(false);
                  setFPay('open');
                  setTab('policies');
                }}
              >
                <div className="kpi-top">
                  <div className="kpi-label">ค้างชำระ / บางส่วน</div>
                  <span className="kpi-ico">⚠️</span>
                </div>
                <div className="kpi-val">{fmtMoney(dashData.totUnpaid, 0)} บ.</div>
                <div className="kpi-sub">{dashData.unpaidCount} ใบ • ใกล้หมด {soonList.length} ใบ</div>
                <span className="kpi-cue">ดูรายการ →</span>
              </button>
            </div>

            <div className="collection-card">
              <div className="flex-between">
                <strong style={{ fontSize: 14 }}>📊 อัตราการเก็บเบี้ยสุทธิ: {dashData.collectPct}%</strong>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                  เก็บแล้ว {fmtMoney(dashData.totCollected, 0)} บ. • ค้างเก็บ {fmtMoney(dashData.totUnpaid, 0)} บ.
                </span>
              </div>
              <div className="collection-track" role="progressbar" aria-valuenow={dashData.collectPct} aria-valuemin={0} aria-valuemax={100}>
                <div className="collection-fill" style={{ width: `${dashData.collectPct}%`, borderRight: dashData.collectPct > 0 && dashData.collectPct < 100 ? '3px solid #111111' : 'none' }} />
              </div>
              <div className="tiny">คิดจากยอดสุทธิหลังหักส่วนลด ({fmtMoney(dashData.totNetDue, 0)} บ.) — สีเขียวคือรับชำระแล้ว สีชมพูคือยอดค้างเก็บ</div>
            </div>

            <div className="grid grid-3 mb-12">
              <div className="kpi-card kpi-violet-soft">
                <div className="kpi-top">
                  <div className="kpi-label">ส่วนลดเบี้ยรายคันรวม</div>
                  <span className="kpi-ico">🏷️</span>
                </div>
                <div className="kpi-val">{fmtMoney(dashData.totDisc, 0)} บ.</div>
                <div className="kpi-sub">ลดให้แล้ว {dashData.discItems.length} รายการ</div>
              </div>
              <button
                type="button"
                className="kpi-card kpi-orange-soft kpi-clickable"
                onClick={() => {
                  setSearch(''); setFType(''); setFCo(''); setFAgent(''); setFPay(''); setFShip('');
                  setFSoon(true);
                  setViewMode('single');
                  setTab('policies');
                }}
              >
                <div className="kpi-top">
                  <div className="kpi-label">ใกล้หมดอายุ (≤ {alertDays} วัน)</div>
                  <span className="kpi-ico">⏰</span>
                </div>
                <div className="kpi-val">{soonList.length} ใบ</div>
                <div className="kpi-sub">ไม่นับใบที่ต่ออายุแล้ว</div>
                <span className="kpi-cue">ดูรายการ →</span>
              </button>
              <button
                type="button"
                className="kpi-card kpi-sky-soft kpi-clickable"
                onClick={() => {
                  setSearch(''); setFType(''); setFCo(''); setFAgent(''); setFPay(''); setFSoon(false);
                  setFShip('ยังไม่ส่ง');
                  setTab('policies');
                }}
              >
                <div className="kpi-top">
                  <div className="kpi-label">เอกสารยังไม่จัดส่ง</div>
                  <span className="kpi-ico">📦</span>
                </div>
                <div className="kpi-val">{dashData.notShipped.length} ใบ</div>
                <div className="kpi-sub">รอส่งกรมธรรม์ให้ลูกค้า</div>
                <span className="kpi-cue">ดูรายการ →</span>
              </button>
            </div>

            <div className="card">
              <div className="dash-panel-head head-cyan">
                <span>🏦 สรุปยอดต้องโอนบริษัท (รายบริษัท)</span>
                <span className="badge">{periodLabel} • รวม {fmtMoney(dashData.totPayCo, 2)} บ.</span>
              </div>
              {dashData.remittanceRows.length === 0 ? (
                <div className="empty-box" style={{ padding: 14 }}>📭 ไม่มีรายการกรมธรรม์ในช่วงเวลาที่เลือก</div>
              ) : (
                <>
                  <div className="table-wrap">
                    <table className="neo-table">
                      <thead>
                        <tr>
                          <th>บริษัทประกัน</th>
                          <th className="text-right">จำนวน</th>
                          <th className="text-right">เบี้ยรวม (บ.)</th>
                          <th className="text-right">ค่าคอม (บ.)</th>
                          <th className="text-right">ยอดต้องโอน (บ.)</th>
                          <th>สถานะเก็บลูกค้า</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dashData.remittanceRows.map((row) => (
                          <tr key={row.co}>
                            <td>
                              <button
                                type="button"
                                className="co-link-btn"
                                title={`ดูรายการกรมธรรม์บริษัท ${row.co}`}
                                onClick={() => {
                                  setSearch(''); setFType(''); setFAgent(''); setFPay(''); setFShip(''); setFSoon(false);
                                  setFCo(row.co);
                                  setTab('policies');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                              >
                                {row.co}
                              </button>
                            </td>
                            <td className="text-right">{row.count} ใบ</td>
                            <td className="text-right">{fmtMoney(row.prem, 2)}</td>
                            <td className="text-right">{fmtMoney(row.comm, 2)}</td>
                            <td className="text-right fw-800">{fmtMoney(row.payco, 2)}</td>
                            <td>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                                <span className="badge b-paid">รับแล้วพร้อมโอน {fmtMoney(row.collectedPayco, 2)} บ.</span>
                                {row.unpaidCount > 0 ? (
                                  <span className="badge b-unpaid">รอเก็บลูกค้า {row.unpaidCount} ใบ</span>
                                ) : (
                                  <span className="badge b-gray">เก็บครบทุกใบ</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="remit-total-row">
                          <td>รวมทั้งหมด</td>
                          <td className="text-right">{dashData.filtered.length} ใบ</td>
                          <td className="text-right">{fmtMoney(dashData.totPrem, 2)}</td>
                          <td className="text-right">{fmtMoney(dashData.totComm, 2)}</td>
                          <td className="text-right">{fmtMoney(dashData.totPayCo, 2)}</td>
                          <td>รับแล้วพร้อมโอน {fmtMoney(dashData.totCollectedPayco, 2)} บ.</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <div className="tiny mt-8">กดชื่อบริษัทเพื่อกระโดดไปดูรายการกรมธรรม์ของบริษัทนั้นได้ทันที • &ldquo;รับแล้วพร้อมโอน&rdquo; นับเฉพาะใบที่ลูกค้าชำระครบแล้ว</div>
                </>
              )}
            </div>

            <div className="grid grid-2">
              <div className="card">
                <div className="dash-panel-head head-cyan"><span>🍩 สัดส่วนเบี้ยตามประเภท</span></div>
                <DonutChart
                  segments={[
                    { label: 'ประกันรถยนต์', value: dashData.byType['ประกันรถยนต์'] || 0, color: '#2DE1FC' },
                    { label: 'พ.ร.บ.', value: dashData.byType['พ.ร.บ.'] || 0, color: '#FFE14D' },
                    { label: 'อัคคีภัย', value: dashData.byType['อัคคีภัย'] || 0, color: '#FF9F43' }
                  ]}
                />
              </div>
              <div className="card">
                <div className="dash-panel-head head-mint"><span>📅 กราฟเบี้ยรายเดือน</span><span className="sub">ตามวันเริ่มคุ้มครอง</span></div>
                <MonthlyBarChart items={dashData.monthsArr} color="#3CE39B" />
              </div>
            </div>

            <div className="grid grid-2">
              <div className="card">
                <div className="dash-panel-head head-yellow"><span>🏢 อันดับบริษัทประกัน</span></div>
                {dashData.coRanks.length ? dashData.coRanks.map((r) => (
                  <div className="rank-row" key={r.name}>
                    <div className="rank-row-head"><span>{r.name}</span><span>{fmtMoney(r.val, 0)} บ.</span></div>
                    <div className="prog-wrap"><div className="prog-bar cyan" style={{ width: `${Math.round((r.val / maxCo) * 100)}%` }} /></div>
                  </div>
                )) : <div className="text-muted">ยังไม่มีข้อมูล</div>}
              </div>
              <div className="card">
                <div className="dash-panel-head head-violet"><span>🧑‍💼 อันดับตัวแทน</span></div>
                {dashData.agRanks.length ? dashData.agRanks.map((r) => (
                  <div className="rank-row" key={r.name}>
                    <div className="rank-row-head"><span>{r.name}</span><span>{fmtMoney(r.val, 0)} บ.</span></div>
                    <div className="prog-wrap"><div className="prog-bar violet" style={{ width: `${Math.round((r.val / maxAg) * 100)}%` }} /></div>
                  </div>
                )) : <div className="text-muted">ยังไม่มีข้อมูล</div>}
              </div>
            </div>

            <div className="card">
              <div className="dash-panel-head head-orange"><span>🔔 รายการต้องติดตามด่วน</span><span className="sub">ใกล้หมดอายุ / ค้างชำระ</span></div>
              {soonList.length === 0 && dashData.unpaidCount === 0 ? (
                <div className="empty-box" style={{ padding: 14 }}>✅ ไม่มีรายการค้างติดตาม</div>
              ) : (
                <>
                  {soonList.slice(0, 5).map((p) => {
                    const d = daysUntil(p.ed) ?? 0;
                    return (
                      <div className="card-flat mb-8 flex-between followup-item is-soon" key={`s-${p.id}`}>
                        <div>
                          <button type="button" className="co-link-btn" onClick={() => openCustomerHistory(p.name)}>{p.name}</button>{' '}
                          <span className="badge b-soon">หมดอายุ {d < 0 ? `เกิน ${Math.abs(d)} วัน` : `อีก ${d} วัน`}</span>
                          {p.renew_meta?.quote && <span className="badge b-partial" style={{ marginLeft: 4 }}>⏳ เสนอราคาแล้ว</span>}
                          <div className="text-muted" style={{ fontSize: 12.5 }}>{getCoName(p)} • {p.plate || p.type} • หมด {fmtDateTh(p.ed)}</div>
                        </div>
                        <button className="btn btn-sm btn-yellow" type="button" onClick={() => { setRenewInitialPlan(null); setRenewPolicyId(p.id); }}>ต่ออายุ</button>
                      </div>
                    );
                  })}
                  {dashData.filtered.filter((p) => calcPaymentSummary(p).status !== 'paid').slice(0, 4).map((p) => {
                    const ps = calcPaymentSummary(p);
                    return (
                      <div className="card-flat mb-8 flex-between followup-item is-unpaid" key={`u-${p.id}`}>
                        <div>
                          <button type="button" className="co-link-btn" onClick={() => openCustomerHistory(p.name)}>{p.name}</button>{' '}
                          <span className={`badge ${ps.status === 'partial' ? 'b-partial' : 'b-unpaid'}`}>
                            {ps.status === 'partial' ? 'ชำระบางส่วน' : 'ค้างชำระ'} {fmtMoney(ps.remaining, 0)} บ.
                          </span>
                          <div className="text-muted" style={{ fontSize: 12.5 }}>{getCoName(p)} • {p.pno || p.type}</div>
                        </div>
                        <button className="btn btn-sm btn-mint" type="button" onClick={() => setPayPolicyId(p.id)}>ชำระเงิน</button>
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            {dashData.discItems.length > 0 && (
              <div className="card">
                <div className="dash-panel-head head-coral">
                  <span>🏷️ สรุปส่วนลดเบี้ยรายคัน</span>
                  <span className="sub">รวม {fmtMoney(dashData.totDisc, 2)} บาท</span>
                </div>
                <div className="table-wrap">
                  <table className="neo-table">
                    <thead><tr><th>ลูกค้า</th><th>บริษัท/ทะเบียน</th><th className="text-right">ส่วนลด (บ.)</th></tr></thead>
                    <tbody>
                      {dashData.discItems.map((p) => (
                        <tr key={p.id}>
                          <td><button type="button" className="co-link-btn" onClick={() => openCustomerHistory(p.name)}>{p.name}</button></td>
                          <td>{getCoName(p)} {p.plate || p.type}</td>
                          <td className="text-right fw-800">{fmtMoney(p.disc, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'policies' && (
          <div>
            <div className="flex-between mb-12">
              <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>
                📁 รายการกรมธรรม์ ({filteredVehicleSummary.vehicleCount} คัน
                {filteredVehicleSummary.otherCount > 0 ? ` • อื่นๆ ${filteredVehicleSummary.otherCount}` : ''} • {filteredPolicies.length} ใบ)
              </h2>
              <div className="flex-gap">
                <button className="btn btn-sm btn-yellow" type="button" onClick={() => { setEditTarget(null); setFormOpen(true); }}>
                  ＋ เพิ่มกรมธรรม์
                </button>
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  onClick={() => { setSearch(''); setFType(''); setFCo(''); setFAgent(''); setFPay(''); setFShip(''); setFSoon(false); }}
                >
                  ล้างตัวกรอง
                </button>
              </div>
            </div>

            <div className="card" style={{ padding: 12 }}>
              <div className="chips mb-8">
                {([
                  { k: 'grouped', l: 'รวมตามคันรถ (ทะเบียนเดียวกัน)' },
                  { k: 'single', l: 'แยกทีละใบ' },
                  { k: 'customer', l: 'ตามลูกค้า' },
                  { k: 'expMonth', l: 'ตามเดือนหมดอายุ' },
                  { k: 'startMonth', l: 'ตามเดือนเริ่มคุ้มครอง' }
                ] as Array<{ k: ViewMode; l: string }>).map((v) => (
                  <button key={v.k} className={`chip-btn ${viewMode === v.k ? 'active' : ''}`} type="button" onClick={() => setViewMode(v.k)}>
                    {v.l}
                  </button>
                ))}
              </div>

              <div className="form-row c3" style={{ marginBottom: 8 }}>
                <input className="input input-sm" placeholder="🔍 ค้นหาชื่อ / ทะเบียน / เลขกรมธรรม์ / โทร..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <select className="select input-sm" value={fType} onChange={(e) => setFType(e.target.value)}>
                  <option value="">ทุกประเภท</option>
                  {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <select className="select input-sm" value={fCo} onChange={(e) => setFCo(e.target.value)}>
                  <option value="">ทุกบริษัท</option>
                  {filterCos.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div className="form-row c3" style={{ marginBottom: 8 }}>
                <select className="select input-sm" value={fAgent} onChange={(e) => setFAgent(e.target.value)}>
                  <option value="">ทุกตัวแทน</option>
                  {filterAgents.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
                <select className="select input-sm" value={fPay} onChange={(e) => setFPay(e.target.value)}>
                  <option value="">ทุกสถานะชำระ</option>
                  <option value="open">ยังไม่ครบ (ค้าง+บางส่วน)</option>
                  <option value="unpaid">ค้างชำระ</option>
                  <option value="partial">ชำระบางส่วน</option>
                  <option value="paid">ชำระครบแล้ว</option>
                </select>
                <select className="select input-sm" value={fShip} onChange={(e) => setFShip(e.target.value)}>
                  <option value="">ทุกสถานะจัดส่ง</option>
                  {['ยังไม่ส่ง', 'ส่งแล้ว', 'ได้รับแล้ว'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              <label className="check-row">
                <input type="checkbox" checked={fSoon} onChange={(e) => setFSoon(e.target.checked)} />
                เฉพาะใกล้หมดอายุภายใน {alertDays} วัน (ไม่นับใบต่ออายุแล้ว)
              </label>
            </div>

            {renderPolicyListBody()}
          </div>
        )}

        {tab === 'compare' && (
          <CompareTab
            policies={policies}
            settings={settings}
            incomingDraft={incomingCompareDraft}
            onConsumeIncomingDraft={() => setIncomingCompareDraft(null)}
            onAdoptPlanForRenewal={(srcPol, plan) => {
              setRenewInitialPlan(plan);
              setRenewPolicyId(srcPol.id);
            }}
            onSaveDraft={handleSaveQuoteDraft}
            onToast={pushToast}
          />
        )}

        {tab === 'billing' && (
          <BillingTab
            policies={policies}
            settings={settings}
            billing={billing}
            onSavedBill={() => refreshAll(false)}
            onUpdateSettings={handleUpdateSettings}
            onToast={pushToast}
          />
        )}

        {tab === 'settings' && (
          <SettingsTab
            policies={policies}
            settings={settings}
            userEmail={session.user.email || ''}
            onRefresh={() => refreshAll(false)}
            onSignOut={handleSignOut}
            onToast={pushToast}
          />
        )}
      </main>

      {/* Modals */}
      {formOpen && (
        <PolicyFormModal
          existing={editTarget}
          settings={settings}
          onClose={() => { setFormOpen(false); setEditTarget(null); }}
          onSaved={() => refreshAll(false)}
          onToast={pushToast}
          onViewImage={(url, caption, isPdf) => setLightbox({ url, caption, isPdf })}
        />
      )}

      {payPolicy && (
        <PaymentModal
          policy={payPolicy}
          onClose={() => setPayPolicyId(null)}
          onChanged={() => refreshAll(false)}
          onToast={pushToast}
          onViewImage={(url, caption, isPdf) => setLightbox({ url, caption, isPdf })}
        />
      )}

      {renewPolicy && (
        <RenewalModal
          oldPolicy={renewPolicy}
          pairedPrb={renewPairedPrb}
          settings={settings}
          initialPlan={renewInitialPlan}
          onSendToCompare={(draft) => {
            setRenewPolicyId(null);
            setRenewInitialPlan(null);
            openCompareForPolicy(renewPolicy, draft);
          }}
          onClose={() => { setRenewPolicyId(null); setRenewInitialPlan(null); }}
          onDone={() => refreshAll(false)}
          onToast={pushToast}
        />
      )}

      {deleteTarget && (
        <ConfirmModal
          title="ย้ายกรมธรรม์ลงถังขยะ"
          message={
            <>
              ต้องการย้ายกรมธรรม์ของ <strong>{deleteTarget.name}</strong> ลงถังขยะหรือไม่?
              <br />
              <span className="text-muted">สามารถกู้คืนได้จากเมนู ตั้งค่า → ถังขยะ</span>
            </>
          }
          okLabel="ย้ายลงถังขยะ"
          busy={modalBusy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmSoftDelete}
        />
      )}

      {cancelRenewTarget && (
        <ConfirmModal
          title="ยืนยันยกเลิกการต่ออายุ"
          message="ต้องการยกเลิกสายต่ออายุของใบนี้และคืนสถานะให้ใบเดิมใช่หรือไม่?"
          okLabel="ยืนยันยกเลิก"
          okClass="btn-violet"
          busy={modalBusy}
          onCancel={() => setCancelRenewTarget(null)}
          onConfirm={confirmCancelRenewal}
        />
      )}

      {historyCustomer && (
        <CustomerHistoryModal
          customerName={historyCustomer}
          policies={policies}
          billing={billing}
          alertDays={alertDays}
          onClose={() => setHistoryCustomer(null)}
          onOpenPayment={(id) => setPayPolicyId(id)}
          onOpenEdit={(pol) => { setEditTarget(pol); setFormOpen(true); }}
          onOpenRenew={(pol) => { setRenewInitialPlan(null); setRenewPolicyId(pol.id); }}
          onFilterCustomerPolicies={(name) => {
            setFType(''); setFCo(''); setFAgent(''); setFPay(''); setFShip(''); setFSoon(false);
            setSearch(name);
            setTab('policies');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {lightbox && (
        <LightboxModal
          url={lightbox.url}
          caption={lightbox.caption}
          isPdf={lightbox.isPdf}
          onClose={() => setLightbox(null)}
        />
      )}

      <ToastStack items={toasts} />
    </>
  );
}
