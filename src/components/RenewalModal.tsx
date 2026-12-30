import React, { useState } from 'react';
import { COMPANIES, COVERS, Policy } from '../types';
import { addDaysIso, addYearsIso, calcPayCompany, calcStampAndVat, fmtDateTh, fmtMoney, getCoName, num, round2, todayIso, uid } from '../lib/math';
import { savePolicy } from '../lib/db';
import { ConfirmModal, Modal } from './ui';

type DiffKey = 'co' | 'cover' | 'repair' | 'asset' | 'pno' | 'net' | 'prem' | 'disc';

export const RenewalModal: React.FC<{
  oldPolicy: Policy;
  pairedPrb: Policy | null;
  onClose: () => void;
  onDone: () => Promise<void>;
  onToast: (msg: string, type?: 'ok' | 'err' | 'warn') => void;
}> = ({ oldPolicy, pairedPrb, onClose, onDone, onToast }) => {
  const initSd = oldPolicy.ed ? addDaysIso(oldPolicy.ed, 1) : todayIso();
  const [sd, setSd] = useState(initSd);
  const [ed, setEd] = useState(addYearsIso(initSd, 1));
  const [note, setNote] = useState('');
  const [includePrb, setIncludePrb] = useState(Boolean(pairedPrb));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [picks, setPicks] = useState<Record<DiffKey, 'old' | 'new'>>({
    co: 'new', cover: 'new', repair: 'new', asset: 'new', pno: 'new', net: 'new', prem: 'new', disc: 'new'
  });
  const [newVals, setNewVals] = useState<Record<DiffKey, string>>({
    co: getCoName(oldPolicy),
    cover: oldPolicy.cover,
    repair: oldPolicy.repair,
    asset: oldPolicy.asset,
    pno: '',
    net: String(oldPolicy.net),
    prem: String(oldPolicy.prem),
    disc: '0'
  });

  const rows: Array<{ key: DiffKey; label: string; oldVal: string; type: 'select' | 'text' | 'number'; opts?: string[] }> = [
    { key: 'co', label: 'บริษัทประกัน', oldVal: getCoName(oldPolicy), type: 'select', opts: COMPANIES },
    { key: 'cover', label: 'ชั้นประกัน', oldVal: oldPolicy.cover, type: 'select', opts: COVERS },
    { key: 'repair', label: 'ประเภทซ่อม', oldVal: oldPolicy.repair, type: 'select', opts: ['ซ่อมอู่', 'ซ่อมห้าง', ''] },
    { key: 'asset', label: 'ทุนซ่อม / ทรัพย์สิน', oldVal: oldPolicy.asset, type: 'text' },
    { key: 'pno', label: 'เลขกรมธรรม์', oldVal: oldPolicy.pno, type: 'text' },
    { key: 'net', label: 'เบี้ยสุทธิ (บาท)', oldVal: String(oldPolicy.net), type: 'number' },
    { key: 'prem', label: 'เบี้ยรวม (บาท)', oldVal: String(oldPolicy.prem), type: 'number' },
    { key: 'disc', label: 'ส่วนลด (บาท)', oldVal: String(oldPolicy.disc), type: 'number' }
  ];

  const chosenPrem = picks.prem === 'old' ? oldPolicy.prem : num(newVals.prem);
  const diff = round2(chosenPrem - oldPolicy.prem);
  const pct = oldPolicy.prem > 0 ? ((diff / oldPolicy.prem) * 100).toFixed(1) : '0.0';

  function pickAll(side: 'old' | 'new') {
    setPicks({ co: side, cover: side, repair: side, asset: side, pno: side, net: side, prem: side, disc: side });
  }

  async function executeRenewal() {
    setBusy(true);
    try {
      const changes: Array<{ field: string; oldVal: string; newVal: string }> = [];
      const finalVals: Record<DiffKey, string> = {} as Record<DiffKey, string>;
      rows.forEach((r) => {
        const chosen = picks[r.key] === 'old' ? r.oldVal : newVals[r.key];
        finalVals[r.key] = chosen;
        if (String(chosen) !== String(r.oldVal)) {
          changes.push({ field: r.label, oldVal: r.oldVal || '-', newVal: chosen || '-' });
        }
      });

      const net = round2(num(finalVals.net));
      const calc = calcStampAndVat(net);
      const prem = round2(num(finalVals.prem) || calc.prem);
      const newId = uid('pol');
      const newPrbId = includePrb && pairedPrb ? uid('prb') : '';
      const isOther = !COMPANIES.includes(finalVals.co);

      await savePolicy({
        id: newId,
        name: oldPolicy.name,
        phone: oldPolicy.phone,
        mail: oldPolicy.mail,
        agent: oldPolicy.agent,
        type: oldPolicy.type,
        co: isOther ? 'อื่นๆ' : finalVals.co,
        other: isOther ? finalVals.co : '',
        cover: finalVals.cover,
        repair: finalVals.repair,
        plate: oldPolicy.plate,
        model: oldPolicy.model,
        asset: finalVals.asset,
        pno: finalVals.pno,
        sd,
        ed,
        net,
        stamp: calc.stamp,
        vat: calc.vat,
        prem,
        disc: round2(num(finalVals.disc)),
        comm: oldPolicy.comm,
        payco: calcPayCompany(prem, net, oldPolicy.comm).payco,
        pay: oldPolicy.pay,
        inst: oldPolicy.inst,
        ship: 'ยังไม่ส่ง',
        prev_id: oldPolicy.id,
        next_id: '',
        pair_id: newPrbId,
        renew_meta: { date: todayIso(), note: note.trim(), changes },
        notes: ''
      });

      await savePolicy({ id: oldPolicy.id, next_id: newId }, oldPolicy);

      if (includePrb && pairedPrb && newPrbId) {
        await savePolicy({
          id: newPrbId,
          name: pairedPrb.name,
          phone: pairedPrb.phone,
          mail: pairedPrb.mail,
          agent: pairedPrb.agent,
          type: 'พ.ร.บ.',
          co: pairedPrb.co,
          other: pairedPrb.other,
          cover: 'พ.ร.บ.',
          plate: pairedPrb.plate,
          model: pairedPrb.model,
          pno: '',
          sd,
          ed,
          net: pairedPrb.net,
          stamp: pairedPrb.stamp,
          vat: pairedPrb.vat,
          prem: pairedPrb.prem,
          comm: pairedPrb.comm,
          payco: pairedPrb.payco,
          pay: pairedPrb.pay,
          ship: 'ยังไม่ส่ง',
          prev_id: pairedPrb.id,
          next_id: '',
          pair_id: newId,
          renew_meta: { date: todayIso(), note: 'ต่ออายุคู่กับกรมธรรม์หลัก', changes: [] }
        });
        await savePolicy({ id: pairedPrb.id, next_id: newPrbId }, pairedPrb);
      }

      setConfirmOpen(false);
      onToast(includePrb && pairedPrb ? 'ต่ออายุกรมธรรม์ + พ.ร.บ. คู่กันสำเร็จ' : 'บันทึกการต่ออายุสำเร็จ', 'ok');
      await onDone();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ต่ออายุไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal
        title="↻ เทียบรายละเอียด + ต่ออายุ"
        size="wide"
        onClose={onClose}
        footer={
          <>
            <button className="btn" type="button" onClick={onClose}>ยกเลิก</button>
            <button className="btn btn-mint" type="button" onClick={() => setConfirmOpen(true)}>✓ ยืนยันบันทึกการต่ออายุ</button>
          </>
        }
      >
        <div className="alert-banner info mb-12">
          <span>
            ต่ออายุจาก <strong>{oldPolicy.name}</strong> ({oldPolicy.plate || oldPolicy.type})<br />
            ช่วงคุ้มครองใหม่: <strong>{fmtDateTh(sd)} – {fmtDateTh(ed)}</strong>
          </span>
          <div className="flex-gap">
            <button className="btn btn-sm" type="button" onClick={() => pickAll('old')}>ใช้เดิมทั้งหมด</button>
            <button className="btn btn-sm btn-yellow" type="button" onClick={() => pickAll('new')}>ใช้ใหม่ทั้งหมด</button>
          </div>
        </div>

        <div className="form-row mb-12">
          <div className="field"><label>วันเริ่มคุ้มครองใหม่</label><input className="input" type="date" value={sd} onChange={(e) => setSd(e.target.value)} /></div>
          <div className="field"><label>วันหมดอายุใหม่</label><input className="input" type="date" value={ed} onChange={(e) => setEd(e.target.value)} /></div>
        </div>

        <div className={`card-flat mb-12 flex-between ${diff < 0 ? 'card-mint' : diff > 0 ? 'card-coral' : 'card-yellow'}`}>
          <strong>สรุปการเปลี่ยนแปลงเบี้ย:</strong>
          <strong>
            {diff === 0 ? 'เท่าเดิม (0.0%)' : `${diff > 0 ? 'เพิ่มขึ้น +' : 'ลดลง '}${fmtMoney(diff, 2)} บ. (${diff > 0 ? '+' : ''}${pct}%)`}
          </strong>
        </div>

        {rows.map((r) => (
          <div className="diff-item" key={r.key}>
            <div className="fw-800" style={{ fontSize: 13 }}>{r.label}</div>
            <div className="diff-choices">
              <div className={`diff-opt ${picks[r.key] === 'old' ? 'picked' : ''}`} onClick={() => setPicks((p) => ({ ...p, [r.key]: 'old' }))}>
                <div className="tiny">ค่าเดิม</div>
                <div><strong>{r.oldVal || '-'}</strong></div>
              </div>
              <div className={`diff-opt ${picks[r.key] === 'new' ? 'picked' : ''}`} onClick={() => setPicks((p) => ({ ...p, [r.key]: 'new' }))}>
                <div className="tiny">ค่าใหม่ (แก้ไขได้)</div>
                <div className="mt-8" onClick={(e) => e.stopPropagation()}>
                  {r.type === 'select' ? (
                    <select className="select input-sm" value={newVals[r.key]} onChange={(e) => setNewVals((v) => ({ ...v, [r.key]: e.target.value }))}>
                      {(r.opts || []).map((o) => <option key={o} value={o}>{o || '-'}</option>)}
                    </select>
                  ) : (
                    <input
                      className="input input-sm"
                      type={r.type}
                      step="0.01"
                      value={newVals[r.key]}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewVals((v) => {
                          const next = { ...v, [r.key]: val };
                          if (r.key === 'net') next.prem = String(calcStampAndVat(val).prem);
                          return next;
                        });
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}

        {pairedPrb && (
          <label className="check-row card-flat mb-12" style={{ background: '#FFF9D6' }}>
            <input type="checkbox" checked={includePrb} onChange={(e) => setIncludePrb(e.target.checked)} />
            ต่ออายุ <strong>พ.ร.บ. คู่กัน</strong> ({getCoName(pairedPrb)} • {fmtMoney(pairedPrb.prem, 2)} บ.) ในคลิกเดียว
          </label>
        )}

        <div className="field">
          <label>บันทึกการต่ออายุ</label>
          <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ย้ายบริษัทได้เบี้ยถูกลง / เพิ่มทุนประกัน" />
        </div>
      </Modal>

      {confirmOpen && (
        <ConfirmModal
          title="ยืนยันบันทึกการต่ออายุ"
          message={
            <>
              สร้างใบต่ออายุใหม่สำหรับ <strong>{oldPolicy.name}</strong><br />
              เบี้ยใหม่: <strong>{fmtMoney(chosenPrem, 2)} บาท</strong>
              {includePrb && pairedPrb && <><br />+ ต่ออายุ พ.ร.บ. คู่กันด้วย</>}
              <br /><span className="text-muted">ใบเดิมจะขึ้น “ต่ออายุแล้ว” และไม่นับในแจ้งเตือนใกล้หมดอายุ</span>
            </>
          }
          okLabel="บันทึกการต่ออายุ"
          okClass="btn-mint"
          busy={busy}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={executeRenewal}
        />
      )}
    </>
  );
};
