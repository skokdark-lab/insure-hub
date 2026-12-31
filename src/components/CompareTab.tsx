import React, { useEffect, useState } from 'react';
import { AppSettings, Policy, QuoteDraft, QuotePlan } from '../types';
import { addDaysIso, downloadBlob, fmtDateTh, fmtDiffLabel, fmtMoney, num, round2, todayIso } from '../lib/math';
import { drawQuotationCanvas } from '../lib/canvas';
import { Modal } from './ui';

function makeDefaultDraft(settings: AppSettings): QuoteDraft {
  if (settings.quote_draft && Array.isArray(settings.quote_draft.plans) && settings.quote_draft.plans.length > 0) {
    return settings.quote_draft;
  }
  return {
    custName: '',
    vehicle: '',
    validUntil: addDaysIso(todayIso(), 15),
    agentName: settings.exec_name,
    agentPhone: settings.phone,
    notes: 'เบี้ยประกันรวมภาษีและอากรแล้ว เงื่อนไขเป็นไปตามที่บริษัทกำหนด',
    plans: [
      { co: 'เทเวศ', cover: 'ป.1', repair: 'ซ่อมห้าง', sumInsured: 750000, deductible: 0, tpBody: '1,000,000/คน', tpProp: '2,500,000', pa: '100,000', med: '100,000', bail: '200,000', prem: 18400, prb: 645.21 },
      { co: 'กรุงเทพ', cover: 'ป.1', repair: 'ซ่อมห้าง', sumInsured: 750000, deductible: 0, tpBody: '1,000,000/คน', tpProp: '5,000,000', pa: '100,000', med: '100,000', bail: '300,000', prem: 19650, prb: 645.21 },
      { co: 'กรุงไทย', cover: 'ป.1', repair: 'ซ่อมอู่', sumInsured: 720000, deductible: 0, tpBody: '500,000/คน', tpProp: '1,000,000', pa: '100,000', med: '100,000', bail: '200,000', prem: 14900, prb: 645.21 }
    ]
  };
}

const COMPARE_ROWS: Array<{ key: Exclude<keyof QuotePlan, 'isBaseline'>; label: string; type: 'text' | 'number'; best?: 'max' | 'min' }> = [
  { key: 'cover', label: 'ชั้นประกัน', type: 'text' },
  { key: 'repair', label: 'อู่/ห้าง', type: 'text' },
  { key: 'sumInsured', label: 'ทุนประกัน (บาท)', type: 'number', best: 'max' },
  { key: 'deductible', label: 'ส่วนแรก (บาท)', type: 'number', best: 'min' },
  { key: 'tpBody', label: 'บุคคลภายนอก (คน)', type: 'text' },
  { key: 'tpProp', label: 'ทรัพย์สินบุคคลภายนอก', type: 'text' },
  { key: 'pa', label: 'อุบัติเหตุส่วนบุคคล (PA)', type: 'text' },
  { key: 'med', label: 'ค่ารักษาพยาบาล', type: 'text' },
  { key: 'bail', label: 'ประกันตัวผู้ขับขี่', type: 'text' },
  { key: 'prem', label: 'เบี้ยประกันภัย (บาท)', type: 'number', best: 'min' },
  { key: 'prb', label: 'เบี้ย พ.ร.บ. (บาท)', type: 'number', best: 'min' }
];

export const CompareTab: React.FC<{
  policies: Policy[];
  settings: AppSettings;
  incomingDraft: QuoteDraft | null;
  onConsumeIncomingDraft: () => void;
  onAdoptPlanForRenewal: (sourcePolicy: Policy, plan: QuotePlan) => void;
  onSaveDraft: (draft: QuoteDraft) => Promise<void>;
  onToast: (msg: string, type?: 'ok' | 'err' | 'warn') => void;
}> = ({
  policies,
  settings,
  incomingDraft,
  onConsumeIncomingDraft,
  onAdoptPlanForRenewal,
  onSaveDraft,
  onToast
}) => {
  const [draft, setDraft] = useState<QuoteDraft>(() => incomingDraft || makeDefaultDraft(settings));
  const [diffOnly, setDiffOnly] = useState(false);
  const [presentMode, setPresentMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewCanvas, setPreviewCanvas] = useState<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (incomingDraft) {
      setDraft(incomingDraft);
      setPresentMode(false);
      onConsumeIncomingDraft();
    }
  }, [incomingDraft, onConsumeIncomingDraft]);

  useEffect(() => {
    if (!incomingDraft && !draft.sourcePolicyId && settings.quote_draft && settings.quote_draft.plans?.length) {
      setDraft(settings.quote_draft);
    }
  }, [incomingDraft, draft.sourcePolicyId, settings.quote_draft]);

  function updatePlan(idx: number, key: keyof QuotePlan, value: string | number) {
    setDraft((prev) => ({
      ...prev,
      plans: prev.plans.map((pl, i) => (i === idx ? { ...pl, [key]: value } : pl))
    }));
  }

  function addPlan() {
    if (draft.plans.length >= 4) return;
    setDraft((prev) => ({
      ...prev,
      plans: [
        ...prev.plans,
        { co: 'ทิพยะ', cover: 'ป.1', repair: 'ซ่อมอู่', sumInsured: 720000, deductible: 0, tpBody: '500,000/คน', tpProp: '1,000,000', pa: '100,000', med: '100,000', bail: '200,000', prem: 15500, prb: 645.21 }
      ]
    }));
  }

  function removePlan(idx: number) {
    if (draft.plans.length <= 1) return;
    setDraft((prev) => ({ ...prev, plans: prev.plans.filter((_, i) => i !== idx) }));
  }

  function exitRenewalCompareMode() {
    setDraft((prev) => ({
      ...prev,
      sourcePolicyId: undefined,
      plans: prev.plans.map((pl) => ({ ...pl, isBaseline: false }))
    }));
  }

  const baselineIdx = draft.plans.findIndex((pl) => pl.isBaseline);
  const baselinePlan = baselineIdx >= 0 ? draft.plans[baselineIdx] : null;
  const baselineTotal = baselinePlan ? round2(num(baselinePlan.prem) + num(baselinePlan.prb)) : 0;
  const sourcePolicy = draft.sourcePolicyId
    ? policies.find((p) => p.id === draft.sourcePolicyId && !p.deleted_at) || null
    : null;

  async function handleSaveCloud() {
    setSaving(true);
    try {
      await onSaveDraft(draft);
      onToast('บันทึกร่างเทียบเบี้ยขึ้น Supabase แล้ว (ซิงค์ข้ามเครื่องได้)', 'ok');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'บันทึกร่างไม่สำเร็จ', 'err');
    } finally {
      setSaving(false);
    }
  }

  function handleCopyLine() {
    const lines = [
      baselinePlan ? '📋 ใบเสนอต่ออายุเทียบหลายบริษัท (ตอบโจทย์ประกันภัย)' : '📋 ใบเสนอราคาประกันภัย (ตอบโจทย์ประกันภัย)',
      draft.custName ? `เรียน คุณ${draft.custName}` : '',
      draft.vehicle ? `รถ/รายการ: ${draft.vehicle}` : '',
      `เสนอ ณ วันที่ ${fmtDateTh(todayIso())} (ใช้ได้ถึง ${fmtDateTh(draft.validUntil)})`,
      '--------------------'
    ].filter(Boolean);

    draft.plans.forEach((pl, i) => {
      const tot = round2(num(pl.prem) + num(pl.prb));
      lines.push(`${i + 1}) ${pl.co || '-'} | ${pl.cover} ${pl.repair}`);
      lines.push(`   ทุนประกัน: ${fmtMoney(pl.sumInsured, 0)} บ. | เบี้ย: ${fmtMoney(pl.prem, 2)}${num(pl.prb) > 0 ? ` + พ.ร.บ. ${fmtMoney(pl.prb, 2)}` : ''}`);
      lines.push(`   รวมทั้งสิ้น: ${fmtMoney(tot, 2)} บาท`);
      if (baselinePlan && !pl.isBaseline) {
        const d = round2(tot - baselineTotal);
        const pct = baselineTotal > 0 ? round2((d / baselineTotal) * 100) : 0;
        lines.push(`   เทียบปีเดิม: ${fmtDiffLabel(d, pct)}`);
      }
    });
    if (draft.notes) lines.push(`หมายเหตุ: ${draft.notes}`);
    lines.push(`ผู้เสนอ: ${draft.agentName} โทร ${draft.agentPhone}`);

    navigator.clipboard
      .writeText(lines.join('\n'))
      .then(() => onToast('คัดลอกข้อความใบเสนอราคาสำหรับ LINE แล้ว', 'ok'))
      .catch(() => onToast('คัดลอกอัตโนมัติไม่สำเร็จ', 'err'));
  }

  async function handleExportPng() {
    const canvas = await drawQuotationCanvas(draft, settings);
    setPreviewCanvas(canvas);
    setPreviewUrl(canvas.toDataURL('image/png'));
  }

  function handleDownloadPng() {
    if (!previewCanvas) return;
    previewCanvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(`quotation-${todayIso()}.png`, blob, 'image/png');
      onToast('ดาวน์โหลดรูปใบเสนอราคา PNG แล้ว', 'ok');
    });
  }

  const totals = draft.plans.map((pl) => round2(num(pl.prem) + num(pl.prb)));
  const candidateTotals = draft.plans
    .filter((pl) => !baselinePlan || !pl.isBaseline)
    .map((pl) => round2(num(pl.prem) + num(pl.prb)))
    .filter((v) => v > 0);
  const minTotal = candidateTotals.length ? Math.min(...candidateTotals) : 0;

  return (
    <div>
      <div className="flex-between mb-12">
        <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>⚖️ เทียบเบี้ยและใบเสนอราคา</h2>
        <div className="flex-gap">
          <button
            className={`btn btn-sm ${presentMode ? 'btn-violet' : ''}`}
            type="button"
            onClick={() => setPresentMode((v) => !v)}
          >
            {presentMode ? '👁 โหมดนำเสนอลูกค้า: เปิด' : '👁 โหมดนำเสนอลูกค้า'}
          </button>
          <button className="btn btn-sm btn-yellow" type="button" onClick={addPlan} disabled={draft.plans.length >= 4}>
            ＋ เพิ่มแผน ({draft.plans.length}/4)
          </button>
        </div>
      </div>

      {baselinePlan && (
        <div className="alert-banner info mb-12">
          <span>
            🔄 โหมดเทียบต่ออายุเทียบปีเดิม (<strong>{baselinePlan.co}</strong>) — ยอดรวมปีเดิม <strong>{fmtMoney(baselineTotal, 2)} บ.</strong>
          </span>
          <button className="btn btn-sm" type="button" onClick={exitRenewalCompareMode}>
            ออกจากโหมดเทียบต่ออายุ
          </button>
        </div>
      )}

      <div className="card">
        <div className="form-row c3">
          <div className="field">
            <label>ชื่อลูกค้า</label>
            <input className="input input-sm" value={draft.custName} onChange={(e) => setDraft({ ...draft, custName: e.target.value })} placeholder="คุณสมชาย ใจดี" />
          </div>
          <div className="field">
            <label>รถ / รายละเอียด</label>
            <input className="input input-sm" value={draft.vehicle} onChange={(e) => setDraft({ ...draft, vehicle: e.target.value })} placeholder="Toyota Corolla Cross 2024" />
          </div>
          <div className="field">
            <label>ใช้ได้ถึงวันที่</label>
            <input className="input input-sm" type="date" value={draft.validUntil} onChange={(e) => setDraft({ ...draft, validUntil: e.target.value })} />
          </div>
        </div>

        {!presentMode && (
          <>
            <div className="form-row c3">
              <div className="field">
                <label>ชื่อผู้เสนอ</label>
                <input className="input input-sm" value={draft.agentName} onChange={(e) => setDraft({ ...draft, agentName: e.target.value })} />
              </div>
              <div className="field">
                <label>เบอร์โทรผู้เสนอ</label>
                <input className="input input-sm" value={draft.agentPhone} onChange={(e) => setDraft({ ...draft, agentPhone: e.target.value })} />
              </div>
              <div className="field">
                <label>หมายเหตุท้ายใบ</label>
                <input className="input input-sm" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
              </div>
            </div>
            <div className="flex-between">
              <label className="check-row">
                <input type="checkbox" checked={diffOnly} onChange={(e) => setDiffOnly(e.target.checked)} />
                แสดงเฉพาะแถวที่ค่าแตกต่างกัน
              </label>
              <div className="flex-gap">
                <button className="btn btn-sm btn-yellow" type="button" onClick={handleSaveCloud} disabled={saving}>
                  {saving ? 'กำลังบันทึก...' : '☁ บันทึกร่างขึ้นคลาวด์'}
                </button>
                <button className="btn btn-sm btn-cyan" type="button" onClick={handleCopyLine}>
                  💬 คัดลอกส่ง LINE
                </button>
                <button className="btn btn-sm btn-mint" type="button" onClick={handleExportPng}>
                  🖼️ ส่งออกใบเสนอราคา PNG
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="table-wrap mb-12">
        <table className="neo-table">
          <thead>
            <tr>
              <th>รายการ</th>
              {draft.plans.map((pl, i) => (
                <th key={i}>
                  {presentMode ? (
                    <div className="flex-gap" style={{ gap: 4 }}>
                      <span>{pl.co || `แผน ${i + 1}`}</span>
                      {pl.isBaseline && <span className="badge b-gray">ปีเดิม</span>}
                    </div>
                  ) : (
                    <div className="flex-between" style={{ gap: 4 }}>
                      <div className="flex-gap" style={{ gap: 4, flex: 1 }}>
                        <input
                          className="input input-sm"
                          style={{ minWidth: 110 }}
                          value={pl.co}
                          placeholder="บริษัท"
                          onChange={(e) => updatePlan(i, 'co', e.target.value)}
                        />
                        {pl.isBaseline && <span className="badge b-gray">ปีเดิม</span>}
                      </div>
                      {draft.plans.length > 1 && !pl.isBaseline && (
                        <button className="btn btn-sm btn-coral" type="button" onClick={() => removePlan(i)}>✕</button>
                      )}
                    </div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COMPARE_ROWS.map((r) => {
              const vals = draft.plans.map((pl) => String(pl[r.key] ?? ''));
              const allSame = vals.every((v) => v === vals[0]);
              if (diffOnly && allSame) return null;

              let bestVal: number | null = null;
              if (r.best) {
                const nums = draft.plans
                  .filter((pl) => !baselinePlan || !pl.isBaseline)
                  .map((pl) => num(pl[r.key]))
                  .filter((v) => (r.key === 'deductible' ? true : v > 0));
                if (nums.length) {
                  bestVal = r.best === 'max' ? Math.max(...nums) : Math.min(...nums);
                }
              }

              return (
                <tr key={r.key} className={!allSame ? 'diff-row' : undefined}>
                  <th>{r.label}</th>
                  {draft.plans.map((pl, i) => {
                    const v = pl[r.key];
                    const isBest = Boolean(
                      r.best &&
                      (!baselinePlan || !pl.isBaseline) &&
                      bestVal !== null &&
                      num(v) === bestVal &&
                      (r.key === 'deductible' || num(v) > 0)
                    );
                    return (
                      <td key={i} className={isBest ? 'is-best' : undefined}>
                        {presentMode ? (
                          r.type === 'number'
                            ? fmtMoney(num(v), r.key === 'sumInsured' || r.key === 'deductible' ? 0 : 2)
                            : String(v || '-')
                        ) : (
                          <input
                            className="input input-sm"
                            type={r.type}
                            step="0.01"
                            value={v ?? ''}
                            onChange={(e) => updatePlan(i, r.key, r.type === 'number' ? num(e.target.value) : e.target.value)}
                          />
                        )}
                        {isBest && <span className="badge b-paid" style={{ fontSize: 10, marginLeft: 4 }}>ดีสุด</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr style={{ background: '#FFE14D' }}>
              <th>รวมทั้งสิ้น (ประกัน + พ.ร.บ.)</th>
              {totals.map((t, i) => {
                const isBestTotal = (!baselinePlan || !draft.plans[i].isBaseline) && minTotal > 0 && t === minTotal;
                return (
                  <td key={i} className={isBestTotal ? 'is-best fw-800' : 'fw-800'} style={{ fontSize: 15 }}>
                    {fmtMoney(t, 2)} บ.
                  </td>
                );
              })}
            </tr>
            {baselinePlan && (
              <tr className="compare-diff-row">
                <th>เทียบกับปีเดิม (+/-)</th>
                {draft.plans.map((pl, i) => {
                  if (pl.isBaseline) {
                    return (
                      <td key={i} style={{ background: '#EAE6D9', fontWeight: 700 }}>
                        เกณฑ์อ้างอิง (ปีเดิม)
                      </td>
                    );
                  }
                  const d = round2(totals[i] - baselineTotal);
                  const pct = baselineTotal > 0 ? round2((d / baselineTotal) * 100) : 0;
                  const cls = d < -0.005 ? 'b-paid' : d > 0.005 ? 'b-unpaid' : 'b-partial';
                  const prefix = d < -0.005 ? '↓ ' : d > 0.005 ? '↑ ' : '';
                  return (
                    <td key={i}>
                      <span className={`badge ${cls}`}>{prefix}{fmtDiffLabel(d, pct)}</span>
                    </td>
                  );
                })}
              </tr>
            )}
            {baselinePlan && !presentMode && sourcePolicy && !sourcePolicy.next_id && (
              <tr>
                <th>ต่ออายุจากแผนนี้</th>
                {draft.plans.map((pl, i) => (
                  <td key={i}>
                    {pl.isBaseline ? (
                      <span className="tiny">แผนปีก่อน</span>
                    ) : (
                      <button
                        className="btn btn-sm btn-mint btn-block"
                        type="button"
                        onClick={() => onAdoptPlanForRenewal(sourcePolicy, pl)}
                      >
                        ✓ ใช้แผนนี้ต่ออายุจริง
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {previewUrl && (
        <Modal
          title="🖼️ ตัวอย่างใบเสนอราคา PNG (Neubrutalism)"
          size="wide"
          onClose={() => { setPreviewUrl(null); setPreviewCanvas(null); }}
          footer={
            <button className="btn btn-mint" type="button" onClick={handleDownloadPng}>
              ⬇ ดาวน์โหลดรูป PNG
            </button>
          }
        >
          <div className="preview-canvas-wrap">
            <img src={previewUrl} alt="Quotation Preview" />
          </div>
        </Modal>
      )}
    </div>
  );
};
