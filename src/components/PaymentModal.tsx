import React, { useState } from 'react';
import { Policy } from '../types';
import { calcPaymentSummary, fmtDateTh, fmtMoney, getCoName, num, round2, todayIso } from '../lib/math';
import { addPayment, getSignedUrl, voidPayment } from '../lib/db';
import { ConfirmModal, Modal } from './ui';

export const PaymentModal: React.FC<{
  policy: Policy;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onToast: (msg: string, type?: 'ok' | 'err' | 'warn') => void;
  onViewImage: (url: string, caption: string, isPdf?: boolean) => void;
}> = ({ policy, onClose, onChanged, onToast, onViewImage }) => {
  const ps = calcPaymentSummary(policy);
  const defaultAmt = ps.remaining > 0
    ? (policy.pay === 'ผ่อนชำระ' && policy.inst > 1 ? round2(Math.min(ps.remaining, ps.netDue / policy.inst)) : ps.remaining)
    : 0;

  const [amt, setAmt] = useState(String(defaultAmt || ''));
  const [payDate, setPayDate] = useState(todayIso());
  const [method, setMethod] = useState<string>(policy.pay || 'โอน');
  const [note, setNote] = useState('');
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [voidTarget, setVoidTarget] = useState<{ id: string; amt: number } | null>(null);

  async function handleAdd() {
    const val = round2(num(amt));
    if (val <= 0) { onToast('กรุณากรอกจำนวนเงินมากกว่า 0', 'warn'); return; }
    setBusy(true);
    try {
      await addPayment(policy.id, { pay_date: payDate, amount: val, method, note: note.trim(), slipFile });
      onToast(`บันทึกรับชำระ ${fmtMoney(val, 2)} บ. เรียบร้อย`, 'ok');
      setSlipFile(null);
      setNote('');
      await onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleViewSlip(path: string) {
    try {
      const url = await getSignedUrl(path, 300);
      onViewImage(url, 'สลิปการชำระเงิน (Signed URL 5 นาที)', path.endsWith('.pdf'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'เปิดไฟล์สลิปไม่สำเร็จ', 'err');
    }
  }

  async function confirmVoid() {
    if (!voidTarget) return;
    setBusy(true);
    try {
      await voidPayment(voidTarget.id);
      setVoidTarget(null);
      onToast('ยกเลิกรายการชำระและคำนวณยอดคงเหลือใหม่แล้ว', 'ok');
      await onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ยกเลิกไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal title="💰 จัดการการชำระเงิน" onClose={onClose}>
        <div className="card-flat card-cream mb-12">
          <div className="flex-between">
            <div>
              <strong>{policy.name}</strong>
              <div className="text-muted" style={{ fontSize: 12.5 }}>
                {getCoName(policy)} • {policy.pno || policy.type}
              </div>
            </div>
            <span className={`badge ${ps.status === 'paid' ? 'b-paid' : ps.status === 'partial' ? 'b-partial' : 'b-unpaid'}`}>
              {ps.status === 'paid' ? '✓ ชำระครบแล้ว' : ps.status === 'partial' ? '◐ ชำระบางส่วน' : '! ค้างชำระ'}
            </span>
          </div>
          <div className="grid grid-3 mt-8">
            <div><div className="kpi-label">ยอดสุทธิ (หักส่วนลด)</div><div className="fw-800">{fmtMoney(ps.netDue, 2)} บ.</div></div>
            <div><div className="kpi-label">ชำระแล้ว</div><div className="fw-800" style={{ color: '#0a7a42' }}>{fmtMoney(ps.paidAmt, 2)} บ.</div></div>
            <div><div className="kpi-label">คงเหลือ</div><div className="fw-800" style={{ color: '#B00020' }}>{fmtMoney(ps.remaining, 2)} บ.</div></div>
          </div>
          <div className="prog-wrap"><div className={`prog-bar ${ps.status === 'paid' ? '' : 'orange'}`} style={{ width: `${ps.pct}%` }} /></div>
        </div>

        {ps.remaining > 0 && (
          <div className="form-section">
            <div className="form-section-head"><span className="step-num">＋</span>บันทึกรับชำระใหม่ (รองรับบางส่วน/รายงวด)</div>
            <div className="form-row c3">
              <div className="field">
                <label>จำนวนเงิน (บาท)</label>
                <input className="input" type="number" step="0.01" value={amt} onChange={(e) => setAmt(e.target.value)} />
              </div>
              <div className="field">
                <label>วันที่ชำระ</label>
                <input className="input" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </div>
              <div className="field">
                <label>วิธีชำระ</label>
                <select className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
                  {['โอน', 'เงินสด', 'ตัดบัตรเครดิต', 'ผ่อนชำระ'].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label>หมายเหตุ / งวดที่</label>
                <input
                  className="input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={policy.pay === 'ผ่อนชำระ' ? `งวดที่ ${ps.activeCount + 1}/${policy.inst}` : 'เช่น โอนเต็ม / มัดจำ'}
                />
              </div>
              <div className="field">
                <label>แนบสลิป (Private Storage)</label>
                <input className="input input-sm" type="file" accept="image/*,application/pdf" onChange={(e) => setSlipFile(e.target.files?.[0] || null)} />
              </div>
            </div>
            <div className="flex-gap">
              <button className="btn btn-mint" type="button" disabled={busy} onClick={handleAdd}>
                {busy ? 'กำลังบันทึก...' : '💾 บันทึกรายการชำระนี้'}
              </button>
              <button className="btn btn-sm btn-yellow" type="button" onClick={() => setAmt(String(ps.remaining))}>
                ใส่เต็มยอดคงเหลือ ({fmtMoney(ps.remaining, 2)})
              </button>
            </div>
          </div>
        )}

        <div className="form-section">
          <div className="form-section-head"><span className="step-num">📋</span>ประวัติการชำระเงิน</div>
          {policy.payments.length === 0 ? (
            <div className="empty-box" style={{ padding: 12 }}>ยังไม่มีประวัติการชำระเงิน</div>
          ) : (
            policy.payments.map((item) => (
              <div
                key={item.id}
                className="card-flat mb-8 flex-between"
                style={{ opacity: item.voided_at ? 0.55 : 1, background: item.voided_at ? '#EAE6D9' : '#FFF' }}
              >
                <div>
                  <strong>
                    {item.voided_at ? <s>{fmtMoney(item.amount, 2)} บาท</s> : `${fmtMoney(item.amount, 2)} บาท`}
                    {item.voided_at ? ' (ยกเลิกแล้ว)' : ''}
                  </strong>{' '}
                  <span className="badge">{item.method}</span>
                  <div className="text-muted" style={{ fontSize: 12 }}>
                    {fmtDateTh(item.pay_date)}{item.note ? ` • ${item.note}` : ''}
                  </div>
                </div>
                <div className="flex-gap">
                  {item.slip_path && (
                    <button className="btn btn-sm btn-cyan" type="button" onClick={() => handleViewSlip(item.slip_path)}>
                      ดูสลิป
                    </button>
                  )}
                  {!item.voided_at && (
                    <button className="btn btn-sm btn-coral" type="button" onClick={() => setVoidTarget({ id: item.id, amt: item.amount })}>
                      ยกเลิก
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      {voidTarget && (
        <ConfirmModal
          title="ยืนยันยกเลิกรายการชำระ"
          message={
            <>
              ต้องการยกเลิกรายการรับชำระ <strong>{fmtMoney(voidTarget.amt, 2)} บาท</strong> ใช่หรือไม่?
              ยอดคงเหลือจะถูกคำนวณใหม่ทันที
            </>
          }
          okLabel="ยกเลิกรายการนี้"
          busy={busy}
          onCancel={() => setVoidTarget(null)}
          onConfirm={confirmVoid}
        />
      )}
    </>
  );
};
