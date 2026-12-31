import React, { useState } from 'react';
import { AppSettings, COMPANIES, COVERS, Policy, QuoteDraft, QuotePlan, RenewalDiffKey, RenewalQuoteDraft } from '../types';
import {
  RenewalProposalPayload,
  addDaysIso,
  addYearsIso,
  buildRenewalCompareDraft,
  buildRenewalLineText,
  calcPayCompany,
  calcRenewalComparison,
  calcStampAndVat,
  downloadBlob,
  estimateNetFromPrem,
  fmtDateTh,
  fmtDiffLabel,
  fmtMoney,
  getCoName,
  num,
  round2,
  todayIso,
  uid
} from '../lib/math';
import { drawRenewalComparisonCanvas } from '../lib/canvas';
import { savePolicy } from '../lib/db';
import { ConfirmModal, Modal } from './ui';

export const RenewalModal: React.FC<{
  oldPolicy: Policy;
  pairedPrb: Policy | null;
  settings: AppSettings;
  initialPlan?: QuotePlan | null;
  onSendToCompare: (draft: QuoteDraft) => void;
  onClose: () => void;
  onDone: () => Promise<void>;
  onToast: (msg: string, type?: 'ok' | 'err' | 'warn') => void;
}> = ({ oldPolicy, pairedPrb, settings, initialPlan, onSendToCompare, onClose, onDone, onToast }) => {
  const savedQuote = oldPolicy.renew_meta?.quote || null;
  const defaultSd = oldPolicy.ed ? addDaysIso(oldPolicy.ed, 1) : todayIso();
  const defaultEd = addYearsIso(defaultSd, 1);

  const [sd, setSd] = useState(() => (!initialPlan && savedQuote?.sd ? savedQuote.sd : defaultSd));
  const [ed, setEd] = useState(() => (!initialPlan && savedQuote?.ed ? savedQuote.ed : defaultEd));
  const [validUntil, setValidUntil] = useState(() =>
    !initialPlan && savedQuote?.validUntil ? savedQuote.validUntil : addDaysIso(todayIso(), 15)
  );
  const [note, setNote] = useState(() => {
    if (initialPlan) return `เลือกจากแผนเทียบเบี้ย: ${initialPlan.co}`;
    return savedQuote?.note || '';
  });
  const [includePrb, setIncludePrb] = useState(() => {
    if (initialPlan) return Boolean(pairedPrb);
    if (savedQuote) return Boolean(pairedPrb) && savedQuote.includePrb;
    return Boolean(pairedPrb);
  });
  const [prbPrem, setPrbPrem] = useState(() => {
    if (initialPlan && num(initialPlan.prb) > 0) return String(round2(num(initialPlan.prb)));
    if (!initialPlan && savedQuote && num(savedQuote.prbPrem) > 0) return String(round2(num(savedQuote.prbPrem)));
    return pairedPrb ? String(round2(pairedPrb.prem)) : '0';
  });

  const [picks, setPicks] = useState<Record<RenewalDiffKey, 'old' | 'new'>>(() => {
    if (!initialPlan && savedQuote?.picks) return { ...savedQuote.picks };
    return { co: 'new', cover: 'new', repair: 'new', asset: 'new', pno: 'new', net: 'new', prem: 'new', disc: 'new' };
  });

  const [newVals, setNewVals] = useState<Record<RenewalDiffKey, string>>(() => {
    if (initialPlan) {
      const premVal = round2(num(initialPlan.prem));
      const assetVal = initialPlan.sumInsured > 0
        ? `ทุนซ่อม ${fmtMoney(initialPlan.sumInsured, 0)} บาท`
        : oldPolicy.asset;
      return {
        co: initialPlan.co || getCoName(oldPolicy),
        cover: initialPlan.cover || oldPolicy.cover,
        repair: initialPlan.repair ?? oldPolicy.repair,
        asset: assetVal,
        pno: '',
        net: String(estimateNetFromPrem(premVal)),
        prem: String(premVal),
        disc: '0'
      };
    }
    if (savedQuote?.newVals) return { ...savedQuote.newVals };
    return {
      co: getCoName(oldPolicy),
      cover: oldPolicy.cover,
      repair: oldPolicy.repair,
      asset: oldPolicy.asset,
      pno: '',
      net: String(oldPolicy.net),
      prem: String(oldPolicy.prem),
      disc: '0'
    };
  });

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewCanvas, setPreviewCanvas] = useState<HTMLCanvasElement | null>(null);

  const coOptions = Array.from(new Set([...COMPANIES, newVals.co].filter(Boolean)));
  const rows: Array<{ key: RenewalDiffKey; label: string; oldVal: string; type: 'select' | 'text' | 'number'; opts?: string[] }> = [
    { key: 'co', label: 'บริษัทประกัน', oldVal: getCoName(oldPolicy), type: 'select', opts: coOptions },
    { key: 'cover', label: 'ชั้นประกัน', oldVal: oldPolicy.cover, type: 'select', opts: COVERS },
    { key: 'repair', label: 'ประเภทซ่อม', oldVal: oldPolicy.repair, type: 'select', opts: ['ซ่อมอู่', 'ซ่อมห้าง', ''] },
    { key: 'asset', label: 'ทุนซ่อม / ทรัพย์สิน', oldVal: oldPolicy.asset, type: 'text' },
    { key: 'pno', label: 'เลขกรมธรรม์', oldVal: oldPolicy.pno, type: 'text' },
    { key: 'net', label: 'เบี้ยสุทธิ (บาท)', oldVal: String(oldPolicy.net), type: 'number' },
    { key: 'prem', label: 'เบี้ยรวม (บาท)', oldVal: String(oldPolicy.prem), type: 'number' },
    { key: 'disc', label: 'ส่วนลด (บาท)', oldVal: String(oldPolicy.disc), type: 'number' }
  ];

  const chosenCo = picks.co === 'old' ? getCoName(oldPolicy) : newVals.co;
  const chosenCover = picks.cover === 'old' ? oldPolicy.cover : newVals.cover;
  const chosenRepair = picks.repair === 'old' ? oldPolicy.repair : newVals.repair;
  const chosenAsset = picks.asset === 'old' ? oldPolicy.asset : newVals.asset;
  const chosenPrem = picks.prem === 'old' ? oldPolicy.prem : num(newVals.prem);
  const chosenDisc = picks.disc === 'old' ? oldPolicy.disc : num(newVals.disc);
  const activePrb = Boolean(pairedPrb) && includePrb;
  const oldPrbPrem = activePrb && pairedPrb ? round2(pairedPrb.prem) : 0;
  const newPrbPrem = activePrb ? round2(num(prbPrem)) : 0;

  const comparison = calcRenewalComparison({
    oldPrem: oldPolicy.prem,
    oldDisc: oldPolicy.disc,
    oldPrbPrem,
    newPrem: chosenPrem,
    newDisc: chosenDisc,
    newPrbPrem
  });

  const liveChanges: Array<{ field: string; oldVal: string; newVal: string }> = [];
  rows.forEach((r) => {
    const chosen = picks[r.key] === 'old' ? r.oldVal : newVals[r.key];
    if (String(chosen) !== String(r.oldVal)) {
      liveChanges.push({ field: r.label, oldVal: r.oldVal || '-', newVal: chosen || '-' });
    }
  });
  const nonPriceChanges = liveChanges.filter((c) => ['บริษัทประกัน', 'ชั้นประกัน', 'ประเภทซ่อม', 'ทุนซ่อม / ทรัพย์สิน'].includes(c.field));

  const proposalPayload: RenewalProposalPayload = {
    custName: oldPolicy.name,
    vehicle: [oldPolicy.plate, oldPolicy.model].filter(Boolean).join(' • ') || oldPolicy.type,
    oldSd: oldPolicy.sd,
    oldEd: oldPolicy.ed,
    newSd: sd,
    newEd: ed,
    validUntil,
    oldCo: getCoName(oldPolicy),
    newCo: chosenCo,
    oldCover: oldPolicy.cover,
    newCover: chosenCover,
    oldRepair: oldPolicy.repair,
    newRepair: chosenRepair,
    oldAsset: oldPolicy.asset,
    newAsset: chosenAsset,
    includePrb: activePrb,
    comparison,
    changes: liveChanges,
    note,
    agentName: settings.exec_name,
    agentPhone: settings.phone
  };

  function pickAll(side: 'old' | 'new') {
    setPicks({ co: side, cover: side, repair: side, asset: side, pno: side, net: side, prem: side, disc: side });
  }

  async function handleSaveQuoteDraft() {
    setSavingDraft(true);
    try {
      const quote: RenewalQuoteDraft = {
        savedAt: todayIso(),
        validUntil,
        sd,
        ed,
        includePrb: activePrb,
        prbPrem: newPrbPrem,
        note,
        picks: { ...picks },
        newVals: { ...newVals }
      };
      const baseMeta = oldPolicy.renew_meta || { date: '', note: '', changes: [] };
      await savePolicy({ id: oldPolicy.id, renew_meta: { ...baseMeta, quote } }, oldPolicy);
      await onDone();
      onToast('บันทึกร่างข้อเสนอต่ออายุแล้ว (เปิดกลับมาต่ออายุได้ทันที)', 'ok');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'บันทึกร่างไม่สำเร็จ', 'err');
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleClearQuoteDraft() {
    setSavingDraft(true);
    try {
      const prev = oldPolicy.renew_meta;
      const hasHistory = Boolean(prev && (prev.note || (prev.changes && prev.changes.length > 0)));
      const nextMeta = hasHistory && prev ? { ...prev, quote: null } : null;
      await savePolicy({ id: oldPolicy.id, renew_meta: nextMeta }, oldPolicy);
      await onDone();
      onToast('ล้างร่างข้อเสนอต่ออายุแล้ว', 'ok');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ล้างร่างไม่สำเร็จ', 'err');
    } finally {
      setSavingDraft(false);
    }
  }

  function handleCopyLine() {
    const text = buildRenewalLineText(proposalPayload);
    navigator.clipboard
      .writeText(text)
      .then(() => onToast('คัดลอกสรุปเทียบเบี้ยต่ออายุสำหรับ LINE แล้ว', 'ok'))
      .catch(() => onToast('คัดลอกอัตโนมัติไม่สำเร็จ', 'err'));
  }

  async function handleExportPng() {
    const canvas = await drawRenewalComparisonCanvas(proposalPayload, settings);
    setPreviewCanvas(canvas);
    setPreviewUrl(canvas.toDataURL('image/png'));
  }

  function handleDownloadPng() {
    if (!previewCanvas) return;
    previewCanvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(`renewal-proposal-${todayIso()}.png`, blob, 'image/png');
      onToast('ดาวน์โหลดรูปใบเสนอต่ออายุ PNG แล้ว', 'ok');
    });
  }

  function handleSendToCompare() {
    const draft = buildRenewalCompareDraft(oldPolicy, pairedPrb, settings, {
      co: chosenCo,
      cover: chosenCover,
      repair: chosenRepair,
      asset: chosenAsset,
      prem: chosenPrem,
      prb: newPrbPrem
    });
    onSendToCompare(draft);
  }

  async function executeRenewal() {
    setBusy(true);
    try {
      const changes: Array<{ field: string; oldVal: string; newVal: string }> = [];
      const finalVals: Record<RenewalDiffKey, string> = {} as Record<RenewalDiffKey, string>;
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
      const newPrbId = activePrb && pairedPrb ? uid('prb') : '';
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
        renew_meta: { date: todayIso(), note: note.trim(), changes, quote: null },
        notes: ''
      });

      const prevMeta = oldPolicy.renew_meta;
      const keepPrevMeta = Boolean(prevMeta && (prevMeta.note || (prevMeta.changes && prevMeta.changes.length > 0)));
      const oldNextMeta = keepPrevMeta && prevMeta ? { ...prevMeta, quote: null } : null;
      await savePolicy({ id: oldPolicy.id, next_id: newId, renew_meta: oldNextMeta }, oldPolicy);

      if (activePrb && pairedPrb && newPrbId) {
        const prbChanged = Math.abs(newPrbPrem - pairedPrb.prem) > 0.005;
        const prbNet = prbChanged ? estimateNetFromPrem(newPrbPrem) : pairedPrb.net;
        const prbCalc = prbChanged
          ? calcStampAndVat(prbNet)
          : { stamp: pairedPrb.stamp, vat: pairedPrb.vat, prem: pairedPrb.prem };
        const prbFinalPrem = prbChanged ? newPrbPrem : pairedPrb.prem;
        const prbPayco = prbChanged
          ? calcPayCompany(prbFinalPrem, prbNet, pairedPrb.comm).payco
          : pairedPrb.payco;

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
          net: prbNet,
          stamp: prbCalc.stamp,
          vat: prbCalc.vat,
          prem: prbFinalPrem,
          comm: pairedPrb.comm,
          payco: prbPayco,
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
      onToast(activePrb && pairedPrb ? 'ต่ออายุกรมธรรม์ + พ.ร.บ. คู่กันสำเร็จ' : 'บันทึกการต่ออายุสำเร็จ', 'ok');
      await onDone();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ต่ออายุไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  const diffToneClass =
    comparison.grandDiff < -0.005 ? 'card-mint' : comparison.grandDiff > 0.005 ? 'card-coral' : 'card-yellow';

  return (
    <>
      <Modal
        title="↻ เทียบรายละเอียด + เสนอต่ออายุ"
        size="wide"
        onClose={onClose}
        footer={
          <>
            <button className="btn" type="button" onClick={onClose} disabled={busy || savingDraft}>ปิด</button>
            <button
              className="btn btn-yellow"
              type="button"
              onClick={handleSaveQuoteDraft}
              disabled={busy || savingDraft}
            >
              {savingDraft ? 'กำลังบันทึกร่าง...' : '💾 บันทึกร่างรอคำตอบ'}
            </button>
            <button className="btn btn-mint" type="button" onClick={() => setConfirmOpen(true)} disabled={busy || savingDraft}>
              ✓ ยืนยันบันทึกการต่ออายุ
            </button>
          </>
        }
      >
        {initialPlan ? (
          <div className="alert-banner info mb-12">
            <span>✓ โหลดข้อมูลจากแผน <strong>&ldquo;{initialPlan.co}&rdquo;</strong> ในแท็บเทียบเบี้ยแล้ว — ตรวจสอบรายละเอียดก่อนยืนยันต่ออายุ</span>
          </div>
        ) : savedQuote ? (
          <div className="alert-banner warn mb-12">
            <span>
              💾 โหลดร่างเสนอต่ออายุที่บันทึกไว้เมื่อ <strong>{fmtDateTh(savedQuote.savedAt)}</strong>
              {savedQuote.validUntil ? ` (ยืนยันราคาถึง ${fmtDateTh(savedQuote.validUntil)})` : ''}
            </span>
            <button className="btn btn-sm" type="button" onClick={handleClearQuoteDraft} disabled={savingDraft || busy}>
              ล้างร่าง
            </button>
          </div>
        ) : null}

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

        <div className="form-row c3 mb-12">
          <div className="field"><label>วันเริ่มคุ้มครองใหม่</label><input className="input" type="date" value={sd} onChange={(e) => setSd(e.target.value)} /></div>
          <div className="field"><label>วันหมดอายุใหม่</label><input className="input" type="date" value={ed} onChange={(e) => setEd(e.target.value)} /></div>
          <div className="field"><label>ยืนยันราคาถึงวันที่</label><input className="input" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></div>
        </div>

        <div className={`renew-summary-card mb-12 ${diffToneClass}`}>
          <div className="flex-between mb-8">
            <strong style={{ fontSize: 15 }}>📊 สรุปเทียบปีเดิม vs ข้อเสนอใหม่</strong>
            <span className="badge" style={{ fontSize: 13 }}>
              {fmtDiffLabel(comparison.grandDiff, comparison.grandPct)}
            </span>
          </div>
          <div className="table-wrap">
            <table className="neo-table">
              <thead>
                <tr>
                  <th>รายการ</th>
                  <th className="text-right">ปีเดิม (บ.)</th>
                  <th className="text-right">ปีใหม่ (บ.)</th>
                  <th className="text-right">ส่วนต่าง</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>เบี้ยประกัน</td>
                  <td className="text-right">{fmtMoney(comparison.oldPrem, 2)}</td>
                  <td className="text-right">{fmtMoney(comparison.newPrem, 2)}</td>
                  <td className="text-right">{fmtDiffLabel(comparison.premDiff, comparison.premPct)}</td>
                </tr>
                {(comparison.oldDisc > 0 || comparison.newDisc > 0) && (
                  <tr>
                    <td>ส่วนลดเบี้ย</td>
                    <td className="text-right">{comparison.oldDisc > 0 ? `-${fmtMoney(comparison.oldDisc, 2)}` : '-'}</td>
                    <td className="text-right">{comparison.newDisc > 0 ? `-${fmtMoney(comparison.newDisc, 2)}` : '-'}</td>
                    <td className="text-right">{comparison.newDisc === comparison.oldDisc ? 'เท่าเดิม' : fmtMoney(round2(comparison.newDisc - comparison.oldDisc), 2)}</td>
                  </tr>
                )}
                <tr>
                  <td>ยอดสุทธิหลังส่วนลด</td>
                  <td className="text-right">{fmtMoney(comparison.oldNetPay, 2)}</td>
                  <td className="text-right">{fmtMoney(comparison.newNetPay, 2)}</td>
                  <td className="text-right">{fmtDiffLabel(comparison.netPayDiff, comparison.netPayPct)}</td>
                </tr>
                {activePrb && (
                  <tr>
                    <td>พ.ร.บ. คู่กัน</td>
                    <td className="text-right">{fmtMoney(comparison.oldPrbPrem, 2)}</td>
                    <td className="text-right">{fmtMoney(comparison.newPrbPrem, 2)}</td>
                    <td className="text-right">
                      {Math.abs(comparison.newPrbPrem - comparison.oldPrbPrem) < 0.005
                        ? 'เท่าเดิม'
                        : `${comparison.newPrbPrem > comparison.oldPrbPrem ? '+' : ''}${fmtMoney(round2(comparison.newPrbPrem - comparison.oldPrbPrem), 2)} บ.`}
                    </td>
                  </tr>
                )}
                <tr className="remit-total-row">
                  <td><strong>{activePrb ? 'รวมที่ลูกค้าจ่ายจริง (รวม พ.ร.บ.)' : 'รวมที่ลูกค้าจ่ายจริง'}</strong></td>
                  <td className="text-right">{fmtMoney(comparison.oldGrandTotal, 2)}</td>
                  <td className="text-right">{fmtMoney(comparison.newGrandTotal, 2)}</td>
                  <td className="text-right">{fmtDiffLabel(comparison.grandDiff, comparison.grandPct)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {nonPriceChanges.length > 0 && (
            <div className="renew-changes-chips mt-8">
              <span className="tiny">จุดที่เปลี่ยน:</span>
              {nonPriceChanges.map((ch) => (
                <span className="badge" key={ch.field}>
                  {ch.field}: {ch.oldVal} → {ch.newVal}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="renew-proposal-bar mb-12">
          <button className="btn btn-sm btn-cyan" type="button" onClick={handleCopyLine}>
            💬 คัดลอกสรุปส่ง LINE
          </button>
          <button className="btn btn-sm btn-mint" type="button" onClick={handleExportPng}>
            🖼️ รูปใบเสนอต่ออายุ PNG
          </button>
          <button className="btn btn-sm btn-violet" type="button" onClick={handleSendToCompare}>
            ⚖️ เทียบหลายบริษัท
          </button>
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
          <div className="card-flat mb-12" style={{ background: '#FFF9D6' }}>
            <label className="check-row">
              <input type="checkbox" checked={includePrb} onChange={(e) => setIncludePrb(e.target.checked)} />
              ต่ออายุ <strong>พ.ร.บ. คู่กัน</strong> ({getCoName(pairedPrb)} • เดิม {fmtMoney(pairedPrb.prem, 2)} บ.) ในคลิกเดียว
            </label>
            {includePrb && (
              <div className="flex-gap mt-8" style={{ paddingLeft: 26 }}>
                <label style={{ fontSize: 12.5, fontWeight: 700 }}>เบี้ย พ.ร.บ. ปีใหม่ (บาท):</label>
                <input
                  className="input input-sm"
                  style={{ width: 140 }}
                  type="number"
                  step="0.01"
                  value={prbPrem}
                  onChange={(e) => setPrbPrem(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        <div className="field">
          <label>บันทึกการต่ออายุ</label>
          <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น ย้ายบริษัทได้เบี้ยถูกลง / เพิ่มทุนประกัน" />
        </div>
      </Modal>

      {previewUrl && (
        <Modal
          title="🖼️ ตัวอย่างใบเสนอต่ออายุ PNG (Neubrutalism)"
          size="wide"
          onClose={() => { setPreviewUrl(null); setPreviewCanvas(null); }}
          footer={
            <button className="btn btn-mint" type="button" onClick={handleDownloadPng}>
              ⬇ ดาวน์โหลดรูป PNG
            </button>
          }
        >
          <div className="preview-canvas-wrap">
            <img src={previewUrl} alt="Renewal Proposal Preview" />
          </div>
        </Modal>
      )}

      {confirmOpen && (
        <ConfirmModal
          title="ยืนยันบันทึกการต่ออายุ"
          message={
            <>
              สร้างใบต่ออายุใหม่สำหรับ <strong>{oldPolicy.name}</strong><br />
              เบี้ยประกันใหม่: <strong>{fmtMoney(chosenPrem, 2)} บาท</strong>
              {chosenDisc > 0 && <> (ส่วนลด {fmtMoney(chosenDisc, 2)} บ.)</>}
              {activePrb && pairedPrb && <><br />+ ต่ออายุ พ.ร.บ. คู่กัน ({fmtMoney(newPrbPrem, 2)} บ.)</>}
              <br />ยอดรวมสุทธิ: <strong>{fmtMoney(comparison.newGrandTotal, 2)} บาท</strong> ({fmtDiffLabel(comparison.grandDiff, comparison.grandPct)})
              <br /><span className="text-muted">ใบเดิมจะขึ้น &ldquo;ต่ออายุแล้ว&rdquo; และไม่นับในแจ้งเตือนใกล้หมดอายุ</span>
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
