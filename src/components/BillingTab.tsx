import React, { useMemo, useState } from 'react';
import { AppSettings, BillingItem, BillingPayload, BillingRecord, Policy } from '../types';
import {
  addDaysIso,
  buildBillingLineText,
  calcPaymentSummary,
  downloadBlob,
  fmtDateTh,
  fmtMoney,
  getCoName,
  num,
  round2,
  todayIso
} from '../lib/math';
import { drawBillingCanvas } from '../lib/canvas';
import { deleteBillingRecord, saveBillingRecord } from '../lib/db';
import { ConfirmModal, Modal } from './ui';

function computeNextBillNo(history: BillingRecord[]): string {
  const now = new Date();
  const yy = String(now.getFullYear() + 543).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const prefix = `BL-${yy}${mm}-`;
  let maxSeq = 0;
  history.forEach((h) => {
    if (h.bill_no && h.bill_no.startsWith(prefix)) {
      const seq = Number(h.bill_no.slice(prefix.length)) || 0;
      if (seq > maxSeq) maxSeq = seq;
    }
  });
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export const BillingTab: React.FC<{
  policies: Policy[];
  settings: AppSettings;
  billing: BillingRecord[];
  onSavedBill: () => Promise<void>;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onToast: (msg: string, type?: 'ok' | 'err' | 'warn') => void;
}> = ({ policies, settings, billing, onSavedBill, onUpdateSettings, onToast }) => {
  const openPolicies = useMemo(
    () => policies.filter((p) => !p.deleted_at && calcPaymentSummary(p).status !== 'paid'),
    [policies]
  );

  const customers = useMemo(
    () => Array.from(new Set(openPolicies.map((p) => p.name || 'ไม่ระบุชื่อ'))).sort(),
    [openPolicies]
  );

  const [customerKey, setCustomerKey] = useState(customers[0] || '');
  const [date, setDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState(addDaysIso(todayIso(), 7));
  const [extraDiscType, setExtraDiscType] = useState<'baht' | 'pct'>('baht');
  const [extraDiscVal, setExtraDiscVal] = useState('0');
  const [roundMode, setRoundMode] = useState<'none' | 'round' | 'floor'>('none');
  const [payeeName, setPayeeName] = useState(settings.payee_name);
  const [payeeBank, setPayeeBank] = useState(settings.payee_bank);
  const [payeeAcc, setPayeeAcc] = useState(settings.payee_acc);
  const [note, setNote] = useState('กรุณาส่งสลิปการโอนเพื่อยืนยันการชำระเงิน');
  const [itemDiscounts, setItemDiscounts] = useState<Record<string, string>>({});
  const [deselected, setDeselected] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BillingRecord | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [previewBill, setPreviewBill] = useState<{ bill: BillingPayload; url: string; canvas: HTMLCanvasElement } | null>(null);

  const activeCust = customerKey && customers.includes(customerKey) ? customerKey : customers[0] || '';
  const custItems = openPolicies.filter((p) => (p.name || 'ไม่ระบุชื่อ') === activeCust);
  const chosen = custItems.filter((p) => !deselected[p.id]);
  const custPhone = custItems[0]?.phone || '';

  const itemsBuilt: BillingItem[] = chosen.map((p) => {
    const ps = calcPaymentSummary(p);
    const d = Math.max(0, num(itemDiscounts[p.id] || 0));
    return {
      id: p.id,
      type: p.type,
      coName: getCoName(p),
      pno: p.pno,
      plate: p.plate,
      ed: p.ed,
      amount: ps.remaining,
      discount: d,
      net: Math.max(0, round2(ps.remaining - d))
    };
  });

  const subtotal = round2(itemsBuilt.reduce((sum, x) => sum + x.net, 0));
  const extraDiscAmt = extraDiscType === 'pct'
    ? round2(subtotal * (Math.max(0, num(extraDiscVal)) / 100))
    : round2(Math.max(0, num(extraDiscVal)));
  const rawGrand = Math.max(0, round2(subtotal - extraDiscAmt));
  const grandTotal = roundMode === 'round' ? Math.round(rawGrand) : roundMode === 'floor' ? Math.floor(rawGrand) : rawGrand;
  const nextBillNo = computeNextBillNo(billing);

  function buildPayload(billNo: string): BillingPayload {
    return {
      billNo,
      date,
      dueDate,
      customerName: activeCust,
      customerPhone: custPhone,
      items: itemsBuilt,
      subtotal,
      extraDiscAmt,
      grandTotal,
      payeeName,
      payeeBank,
      payeeAcc,
      note
    };
  }

  async function showCanvas(bill: BillingPayload) {
    const canvas = await drawBillingCanvas(bill, settings);
    setPreviewBill({ bill, url: canvas.toDataURL('image/png'), canvas });
  }

  function handleCopyLine() {
    if (!itemsBuilt.length) { onToast('กรุณาเลือกอย่างน้อย 1 รายการ', 'warn'); return; }
    const bill = buildPayload(nextBillNo);
    const text = buildBillingLineText(bill, settings);

    navigator.clipboard
      .writeText(text)
      .then(() => onToast('คัดลอกข้อความใบวางบิลทางการสำหรับ LINE แล้ว', 'ok'))
      .catch(() => onToast('คัดลอกอัตโนมัติไม่สำเร็จ', 'err'));
  }

  function handlePrintPreview() {
    if (!previewBill) return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      onToast('ไม่สามารถเปิดหน้าต่างพิมพ์ได้', 'err');
      return;
    }

    doc.open();
    doc.write(
      `<!doctype html><html><head><title>${previewBill.bill.billNo}</title>` +
      `<style>@page{size:A4 portrait;margin:6mm;}body{margin:0;padding:0;text-align:center;background:#fff;}img{width:100%;max-width:100%;height:auto;display:block;margin:0 auto;}</style>` +
      `</head><body><img id="bill-img" src="${previewBill.url}" alt="${previewBill.bill.billNo}" /></body></html>`
    );
    doc.close();

    const img = doc.getElementById('bill-img') as HTMLImageElement | null;
    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1200);
      }
    };
    if (img && !img.complete) {
      img.onload = triggerPrint;
      img.onerror = triggerPrint;
    } else {
      setTimeout(triggerPrint, 120);
    }
  }

  async function handleExportAndSave() {
    if (!itemsBuilt.length) { onToast('กรุณาเลือกอย่างน้อย 1 รายการ', 'warn'); return; }
    setBusy(true);
    try {
      const bill = buildPayload(nextBillNo);
      await saveBillingRecord(bill);
      if (
        payeeName !== settings.payee_name ||
        payeeBank !== settings.payee_bank ||
        payeeAcc !== settings.payee_acc
      ) {
        await onUpdateSettings({ payee_name: payeeName, payee_bank: payeeBank, payee_acc: payeeAcc });
      }
      onToast(`บันทึกประวัติใบวางบิล ${bill.billNo} เรียบร้อย`, 'ok');
      await onSavedBill();
      await showCanvas(bill);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'บันทึกใบวางบิลไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteBill() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      const billNo = deleteTarget.bill_no;
      await deleteBillingRecord(deleteTarget.id);
      setDeleteTarget(null);
      onToast(`ลบประวัติใบวางบิล ${billNo} เรียบร้อย`, 'ok');
      await onSavedBill();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ลบประวัติใบวางบิลไม่สำเร็จ', 'err');
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div>
      <div className="flex-between mb-12">
        <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>🧾 ใบวางบิล</h2>
        <span className="badge b-prb">เลขที่ถัดไป: {nextBillNo}</span>
      </div>

      {customers.length === 0 ? (
        <div className="empty-box mb-12">✅ ไม่มีรายการค้างชำระในขณะนี้</div>
      ) : (
        <div className="card">
          <div className="form-row c3">
            <div className="field">
              <label>เลือกลูกค้าที่มียอดค้าง</label>
              <select className="select" value={activeCust} onChange={(e) => { setCustomerKey(e.target.value); setDeselected({}); }}>
                {customers.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="field">
              <label>วันที่ออกใบวางบิล</label>
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="field">
              <label>ครบกำหนดชำระ</label>
              <input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          <div className="mb-8 fw-800" style={{ fontSize: 13.5 }}>
            รายการค้างชำระ (หมายเหตุ: พ.ร.บ. จะแสดงเฉพาะชื่อบริษัท ไม่แสดงเลขที่กรมธรรม์)
          </div>
          <div className="table-wrap mb-12">
            <table className="neo-table">
              <thead>
                <tr>
                  <th>เลือก</th>
                  <th>รายการ</th>
                  <th className="text-right">คงค้าง (บ.)</th>
                  <th className="text-right">ส่วนลดรายการ</th>
                  <th className="text-right">สุทธิ</th>
                </tr>
              </thead>
              <tbody>
                {custItems.map((p) => {
                  const ps = calcPaymentSummary(p);
                  const checked = !deselected[p.id];
                  const dVal = itemDiscounts[p.id] || '';
                  const label = p.type === 'พ.ร.บ.'
                    ? `พ.ร.บ. ${getCoName(p)}`
                    : `${p.type} ${getCoName(p)}${p.pno ? ` (${p.pno})` : ''}`;
                  return (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="checkbox"
                          style={{ width: 18, height: 18 }}
                          checked={checked}
                          onChange={(e) => setDeselected((prev) => ({ ...prev, [p.id]: !e.target.checked }))}
                        />
                      </td>
                      <td>
                        <strong>{label}</strong>
                        <div className="text-muted" style={{ fontSize: 12 }}>
                          {p.plate || ''} • หมด {fmtDateTh(p.ed)}
                        </div>
                      </td>
                      <td className="text-right">{fmtMoney(ps.remaining, 2)}</td>
                      <td className="text-right">
                        <input
                          className="input input-sm"
                          style={{ width: 90, textAlign: 'right' }}
                          type="number"
                          step="0.01"
                          value={dVal}
                          placeholder="0"
                          onChange={(e) => setItemDiscounts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        />
                      </td>
                      <td className="text-right fw-800">{fmtMoney(Math.max(0, ps.remaining - num(dVal)), 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="form-row c3">
            <div className="field">
              <label>ส่วนลดท้ายบิล</label>
              <div className="flex-gap" style={{ flexWrap: 'nowrap' }}>
                <input className="input input-sm" type="number" step="0.01" value={extraDiscVal} onChange={(e) => setExtraDiscVal(e.target.value)} />
                <select className="select input-sm" style={{ width: 82 }} value={extraDiscType} onChange={(e) => setExtraDiscType(e.target.value as 'baht' | 'pct')}>
                  <option value="baht">บาท</option>
                  <option value="pct">%</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label>ปัดเศษยอดชำระ</label>
              <select className="select input-sm" value={roundMode} onChange={(e) => setRoundMode(e.target.value as 'none' | 'round' | 'floor')}>
                <option value="none">ไม่ปัดเศษ</option>
                <option value="round">ปัดใกล้สุด (บาท)</option>
                <option value="floor">ปัดเศษลง (บาท)</option>
              </select>
            </div>
            <div className="card-flat card-mint flex-between">
              <span>ยอดสุทธิ:</span>
              <strong style={{ fontSize: 19 }}>{fmtMoney(grandTotal, 2)} บ.</strong>
            </div>
          </div>

          <div className="form-row c3">
            <div className="field"><label>ชื่อบัญชีผู้รับเงิน</label><input className="input input-sm" value={payeeName} onChange={(e) => setPayeeName(e.target.value)} /></div>
            <div className="field"><label>ธนาคาร / พร้อมเพย์</label><input className="input input-sm" value={payeeBank} onChange={(e) => setPayeeBank(e.target.value)} /></div>
            <div className="field"><label>เลขบัญชี</label><input className="input input-sm" value={payeeAcc} onChange={(e) => setPayeeAcc(e.target.value)} /></div>
          </div>
          <div className="field mb-12">
            <label>หมายเหตุใบวางบิล</label>
            <input className="input input-sm" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          <div className="flex-gap">
            <button className="btn btn-cyan" type="button" onClick={handleCopyLine}>💬 คัดลอกส่ง LINE</button>
            <button className="btn btn-yellow" type="button" disabled={busy} onClick={handleExportAndSave}>
              {busy ? 'กำลังบันทึก...' : '🖼️ ออกใบวางบิล PNG (และบันทึกประวัติ)'}
            </button>
          </div>
        </div>
      )}

      {/* Billing History */}
      <div className="card">
        <div className="section-title"><span>📚 ประวัติใบวางบิลย้อนหลัง ({billing.length})</span></div>
        {billing.length === 0 ? (
          <div className="text-muted">ยังไม่มีประวัติใบวางบิล</div>
        ) : (
          <div className="table-wrap">
            <table className="neo-table">
              <thead>
                <tr>
                  <th>เลขที่</th>
                  <th>วันที่</th>
                  <th>ลูกค้า</th>
                  <th className="text-right">ยอดสุทธิ</th>
                  <th>เปิดดู</th>
                </tr>
              </thead>
              <tbody>
                {billing.slice(0, 30).map((h) => (
                  <tr key={h.id}>
                    <td className="fw-800">{h.bill_no}</td>
                    <td>{fmtDateTh(h.bill_date)}</td>
                    <td>{h.customer_name}</td>
                    <td className="text-right fw-800">{fmtMoney(h.grand_total, 2)}</td>
                    <td>
                      <div className="flex-gap" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        <button className="btn btn-sm btn-cyan" type="button" onClick={() => showCanvas(h.payload)}>
                          เปิด PNG
                        </button>
                        <button className="btn btn-sm btn-coral" type="button" onClick={() => setDeleteTarget(h)}>
                          🗑️ ลบ
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {deleteTarget && (
        <ConfirmModal
          title="ยืนยันลบประวัติใบวางบิล"
          message={
            <>
              ต้องการลบประวัติใบวางบิล <strong>{deleteTarget.bill_no}</strong> ของ{' '}
              <strong>{deleteTarget.customer_name || '-'}</strong> (ยอดสุทธิ{' '}
              <strong>{fmtMoney(deleteTarget.grand_total, 2)} บาท</strong>) หรือไม่?
              <br />
              <span className="text-muted">ลบแล้วไม่สามารถกู้คืนได้ (ไม่กระทบข้อมูลกรมธรรม์หรือยอดชำระจริง)</span>
            </>
          }
          okLabel="ลบประวัติ"
          okClass="btn-coral"
          busy={deleteBusy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDeleteBill}
        />
      )}

      {previewBill && (
        <Modal
          title={`🧾 ใบวางบิล ${previewBill.bill.billNo}`}
          size="wide"
          onClose={() => setPreviewBill(null)}
          footer={
            <>
              <button className="btn btn-cyan" type="button" onClick={handlePrintPreview}>
                🖨️ พิมพ์ / บันทึก PDF (A4)
              </button>
              <button
                className="btn btn-mint"
                type="button"
                onClick={() => {
                  previewBill.canvas.toBlob((blob) => {
                    if (!blob) return;
                    downloadBlob(`${previewBill.bill.billNo}.png`, blob, 'image/png');
                    onToast(`ดาวน์โหลด ${previewBill.bill.billNo}.png แล้ว`, 'ok');
                  });
                }}
              >
                ⬇ ดาวน์โหลดรูป PNG
              </button>
            </>
          }
        >
          <div className="preview-canvas-wrap">
            <img src={previewBill.url} alt="Billing Preview" />
          </div>
        </Modal>
      )}
    </div>
  );
};
