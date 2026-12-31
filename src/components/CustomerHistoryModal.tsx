import React, { useMemo } from 'react';
import { BillingRecord, Policy } from '../types';
import {
  buildCustomerHistory,
  calcPaymentSummary,
  daysUntil,
  fmtDateTh,
  fmtMoney,
  getCoName,
  round2
} from '../lib/math';
import { Modal } from './ui';

export const CustomerHistoryModal: React.FC<{
  customerName: string;
  policies: Policy[];
  billing: BillingRecord[];
  alertDays: number;
  onClose: () => void;
  onOpenPayment: (policyId: string) => void;
  onOpenEdit: (policy: Policy) => void;
  onOpenRenew: (policy: Policy) => void;
  onFilterCustomerPolicies: (customerName: string) => void;
}> = ({
  customerName,
  policies,
  billing,
  alertDays,
  onClose,
  onOpenPayment,
  onOpenEdit,
  onOpenRenew,
  onFilterCustomerPolicies
}) => {
  const hist = useMemo(
    () => buildCustomerHistory(policies, customerName, billing),
    [policies, customerName, billing]
  );

  return (
    <Modal
      title={`👤 ประวัติลูกค้า: ${hist.name}`}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn btn-cyan"
            type="button"
            onClick={() => {
              onFilterCustomerPolicies(hist.name);
              onClose();
            }}
          >
            🔍 กรองดูในหน้ากรมธรรม์
          </button>
          <button className="btn" type="button" onClick={onClose}>ปิด</button>
        </>
      }
    >
      <div className="card-flat card-cream mb-12">
        <div className="flex-between" style={{ gap: 8 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 15.5 }}>{hist.name}</div>
            <div className="text-muted" style={{ fontSize: 12.5, fontWeight: 600 }}>
              📞 {hist.phone || '-'} {hist.mail ? ` • 📮 ${hist.mail}` : ''}
            </div>
          </div>
          <div className="flex-gap" style={{ gap: 5 }}>
            <span className="badge b-auto">
              {hist.vehicleSummary.vehicleCount} คัน
              {hist.vehicleSummary.otherCount > 0 ? ` • อื่นๆ ${hist.vehicleSummary.otherCount}` : ''}
            </span>
            <span className="badge b-paid">ใช้งานอยู่ {hist.activeCount} ใบ</span>
            {hist.renewedCount > 0 && (
              <span className="badge b-renewed">ต่ออายุแล้ว {hist.renewedCount} ใบ</span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-4 mb-12">
        <div className="kpi-card card-yellow">
          <div className="kpi-label">เบี้ยสะสมรวม</div>
          <div className="kpi-val" style={{ fontSize: 20 }}>{fmtMoney(hist.totalPrem, 2)}</div>
          <div className="kpi-sub">ส่วนลดรวม {fmtMoney(hist.totalDisc, 2)} บ.</div>
        </div>
        <div className="kpi-card card-mint">
          <div className="kpi-label">รับชำระแล้วสะสม</div>
          <div className="kpi-val" style={{ fontSize: 20 }}>{fmtMoney(hist.totalPaid, 2)}</div>
          <div className="kpi-sub">คำนวณจากยอดชำระจริง</div>
        </div>
        <div className={`kpi-card ${hist.totalRemaining > 0 ? 'card-coral' : 'card-mint'}`}>
          <div className="kpi-label">ยอดค้างชำระ</div>
          <div className="kpi-val" style={{ fontSize: 20 }}>{fmtMoney(hist.totalRemaining, 2)}</div>
          <div className="kpi-sub">{hist.totalRemaining > 0 ? 'รอติดตามชำระ' : 'ชำระครบทุกใบแล้ว'}</div>
        </div>
        <div className="kpi-card card-cyan">
          <div className="kpi-label">รถ / กรมธรรม์</div>
          <div className="kpi-val" style={{ fontSize: 20 }}>{hist.vehicleSummary.vehicleCount} คัน</div>
          <div className="kpi-sub">ทั้งหมด {hist.policies.length} กรมธรรม์</div>
        </div>
      </div>

      {hist.vehicles.length === 0 ? (
        <div className="empty-box mb-12">📭 ไม่พบประวัติกรมธรรม์ของลูกค้ารายนี้</div>
      ) : (
        <div className="mb-12">
          <div className="fw-800 mb-8" style={{ fontSize: 14.5 }}>
            📋 ประวัติกรมธรรม์ทั้งหมด (จัดกลุ่มตามคันรถ)
          </div>
          {hist.vehicles.map((g) => {
            const gSum = round2(g.policies.reduce((s, x) => s + x.prem, 0));
            return (
              <div className="cust-hist-veh" key={g.key}>
                <div className="cust-hist-veh-head">
                  <div className="flex-gap" style={{ gap: 6 }}>
                    <strong>{g.isVehicle ? `🚗 ทะเบียน ${g.plateLabel}` : '🏠 อัคคีภัย / ทรัพย์สิน'}</strong>
                    <span className="badge">{g.policies.length} ใบ</span>
                  </div>
                  <span className="badge b-paid">รวม {fmtMoney(gSum, 2)} บ.</span>
                </div>

                {g.policies.map((p) => {
                  const ps = calcPaymentSummary(p);
                  const dLeft = daysUntil(p.ed);
                  const isSoon = !p.next_id && dLeft !== null && dLeft >= -30 && dLeft <= alertDays;
                  const typeCls = p.type === 'พ.ร.บ.' ? 'b-prb' : p.type === 'อัคคีภัย' ? 'b-fire' : 'b-auto';
                  const activePayments = (p.payments || []).filter((py) => !py.voided_at);

                  return (
                    <div className={`cust-hist-item ${p.next_id ? 'is-renewed' : ''}`} key={p.id}>
                      <div className="flex-between" style={{ alignItems: 'flex-start', gap: 8 }}>
                        <div className="flex-gap" style={{ gap: 4 }}>
                          <span className={`badge ${typeCls}`}>
                            {p.type}{p.cover && p.type === 'ประกันรถยนต์' ? ` ${p.cover}` : ''}
                          </span>
                          <span className="badge">{getCoName(p)}</span>
                          <span className={`badge ${ps.status === 'paid' ? 'b-paid' : ps.status === 'partial' ? 'b-partial' : 'b-unpaid'}`}>
                            {ps.status === 'paid' ? '✓ ชำระครบ' : ps.status === 'partial' ? `◐ บางส่วน (${ps.pct}%)` : '! ค้างชำระ'}
                          </span>
                          {p.next_id && <span className="badge b-renewed">↻ ต่ออายุแล้ว</span>}
                          {p.prev_id && <span className="badge b-gray">← ต่อจากปีก่อน</span>}
                          {isSoon && (
                            <span className="badge b-soon">
                              {dLeft! < 0 ? `หมดอายุ ${Math.abs(dLeft!)} วัน` : `อีก ${dLeft} วัน`}
                            </span>
                          )}
                          {p.ship === 'ได้รับแล้ว' && <span className="badge b-ship">📦 ได้รับแล้ว</span>}
                          {p.ship === 'ส่งแล้ว' && <span className="badge b-ship">🚚 ส่งแล้ว</span>}
                        </div>
                        <div className="text-right" style={{ flexShrink: 0 }}>
                          <div className="fw-800" style={{ fontSize: 15 }}>{fmtMoney(p.prem, 2)} บ.</div>
                          {ps.status !== 'paid' && (
                            <div className="tiny" style={{ color: '#B00020' }}>ค้าง {fmtMoney(ps.remaining, 2)} บ.</div>
                          )}
                        </div>
                      </div>

                      <div className="text-muted mt-8" style={{ fontSize: 12.5, fontWeight: 600 }}>
                        คุ้มครอง: <strong>{fmtDateTh(p.sd)} – {fmtDateTh(p.ed)}</strong> •{' '}
                        เลขที่: <strong>{p.pno || '-'}</strong> •{' '}
                        ตัวแทน: <strong>{p.agent || '-'}</strong> •{' '}
                        ชำระบริษัท: <strong>{fmtMoney(p.payco, 2)} บ.</strong>
                      </div>

                      {p.renew_meta && (p.renew_meta.note || (p.renew_meta.changes && p.renew_meta.changes.length > 0)) && (
                        <div style={{ fontSize: 12, background: '#EDE7FF', border: '2px solid #111', padding: '5px 8px', marginTop: 6 }}>
                          <strong>↻ ประวัติต่ออายุ{p.renew_meta.date ? ` (${fmtDateTh(p.renew_meta.date)})` : ''}:</strong>{' '}
                          {p.renew_meta.note || 'มีการเปลี่ยนแปลงเงื่อนไข'}
                          {p.renew_meta.changes && p.renew_meta.changes.length > 0 && (
                            <span> ({p.renew_meta.changes.map((c) => `${c.field}: ${c.oldVal}→${c.newVal}`).join(', ')})</span>
                          )}
                        </div>
                      )}

                      {p.notes && (
                        <div style={{ fontSize: 12, background: '#FFFBE6', border: '2px solid #111', padding: '5px 8px', marginTop: 6 }}>
                          <strong>📝 บันทึก:</strong> {p.notes}
                        </div>
                      )}

                      {activePayments.length > 0 && (
                        <div className="tiny mt-8" style={{ color: '#0a7a42' }}>
                          ✓ รับชำระ: {activePayments.map((py) => `${fmtDateTh(py.pay_date)} ${fmtMoney(py.amount, 2)} บ. (${py.method})`).join(' • ')}
                        </div>
                      )}

                      <div className="flex-gap mt-8" style={{ gap: 6 }}>
                        <button className="btn btn-sm btn-mint" type="button" onClick={() => { onClose(); onOpenPayment(p.id); }}>
                          💰 ชำระเงิน
                        </button>
                        <button className="btn btn-sm btn-cyan" type="button" onClick={() => { onClose(); onOpenEdit(p); }}>
                          ✏️ แก้ไข
                        </button>
                        {!p.next_id && (
                          <button className="btn btn-sm btn-yellow" type="button" onClick={() => { onClose(); onOpenRenew(p); }}>
                            ↻ ต่ออายุ
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {hist.billingRecords.length > 0 && (
        <div className="mt-12">
          <div className="fw-800 mb-8" style={{ fontSize: 14.5 }}>
            🧾 ประวัติใบวางบิลที่เคยออก ({hist.billingRecords.length})
          </div>
          <div className="table-wrap">
            <table className="neo-table">
              <thead>
                <tr>
                  <th>เลขที่</th>
                  <th>วันที่ออก</th>
                  <th>ครบกำหนด</th>
                  <th className="text-right">ยอดสุทธิ (บ.)</th>
                </tr>
              </thead>
              <tbody>
                {hist.billingRecords.map((b) => (
                  <tr key={b.id}>
                    <td className="fw-800">{b.bill_no}</td>
                    <td>{fmtDateTh(b.bill_date)}</td>
                    <td>{fmtDateTh(b.due_date)}</td>
                    <td className="text-right fw-800">{fmtMoney(b.grand_total, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
};
