import React, { useState } from 'react';
import {
  AppSettings,
  COMPANIES,
  COVERS,
  DOC_SLOTS,
  DocSlotKey,
  Policy,
  PolicyDoc,
  TYPES
} from '../types';
import {
  addYearsIso,
  calcPayCompany,
  calcStampAndVat,
  fmtDateTh,
  fmtMoney,
  num,
  parsePolicyText,
  round2,
  todayIso,
  uid
} from '../lib/math';
import { deletePolicyDoc, getSignedUrl, savePolicy, uploadPolicyDoc } from '../lib/db';
import { Modal } from './ui';

export const PolicyFormModal: React.FC<{
  existing: Policy | null;
  settings: AppSettings;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onToast: (msg: string, type?: 'ok' | 'err' | 'warn') => void;
  onViewImage: (url: string, caption: string, isPdf?: boolean) => void;
}> = ({ existing, settings, onClose, onSaved, onToast, onViewImage }) => {
  const isEdit = Boolean(existing?.id);
  const initSd = existing?.sd || todayIso();
  const initEd = existing?.ed || addYearsIso(initSd, 1);

  const [rawText, setRawText] = useState('');
  const [name, setName] = useState(existing?.name || '');
  const [phone, setPhone] = useState(existing?.phone || '');
  const [mail, setMail] = useState(existing?.mail || '');
  const [agent, setAgent] = useState(existing?.agent || settings.exec_name);
  const [type, setType] = useState<string>(existing?.type || 'ประกันรถยนต์');
  const [co, setCo] = useState<string>(existing?.co || 'เทเวศ');
  const [other, setOther] = useState(existing?.other || '');
  const [plate, setPlate] = useState(existing?.plate || '');
  const [model, setModel] = useState(existing?.model || '');
  const [asset, setAsset] = useState(existing?.asset || '');
  const [pno, setPno] = useState(existing?.pno || '');
  const [sd, setSd] = useState(initSd);
  const [ed, setEd] = useState(initEd);
  const [cover, setCover] = useState(existing?.cover || 'ป.1');
  const [repair, setRepair] = useState(existing?.repair || 'ซ่อมอู่');
  const [net, setNet] = useState(existing && existing.net > 0 ? String(existing.net) : '');
  const [stamp, setStamp] = useState(existing && existing.stamp > 0 ? String(existing.stamp) : '');
  const [vat, setVat] = useState(existing && existing.vat > 0 ? String(existing.vat) : '');
  const [prem, setPrem] = useState(existing && existing.prem > 0 ? String(existing.prem) : '');
  const [disc, setDisc] = useState(existing && existing.disc > 0 ? String(existing.disc) : '');
  const [comm, setComm] = useState(String(existing?.comm ?? settings.default_comm ?? 15));

  // Paired PRB (create mode + Auto only)
  const [addPrb, setAddPrb] = useState(false);
  const [prbNet, setPrbNet] = useState('600');
  const [prbPrem, setPrbPrem] = useState('645.21');
  const [prbPno, setPrbPno] = useState('');

  // Payment & Shipping
  const [pay, setPay] = useState<string>(existing?.pay || 'โอน');
  const [inst, setInst] = useState(String(existing?.inst ?? 1));
  const [ccd, setCcd] = useState(existing?.ccd || '');
  const [ship, setShip] = useState<string>(existing?.ship || 'ยังไม่ส่ง');
  const [shipVia, setShipVia] = useState(existing?.ship_via || '');
  const [shipDate, setShipDate] = useState(existing?.ship_date || '');
  const [shipNo, setShipNo] = useState(existing?.ship_no || '');
  const [notes, setNotes] = useState(existing?.notes || '');

  // Attachments
  const [watermarkIdCard, setWatermarkIdCard] = useState(true);
  const [watermarkAll, setWatermarkAll] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<Partial<Record<DocSlotKey, File>>>({});
  const [pendingDeletes, setPendingDeletes] = useState<Partial<Record<DocSlotKey, PolicyDoc>>>({});
  const [busy, setBusy] = useState(false);

  const existingDocMap: Partial<Record<DocSlotKey, PolicyDoc>> = {};
  (existing?.docs || []).forEach((d) => {
    existingDocMap[d.slot as DocSlotKey] = d;
  });

  const paycoPreview = calcPayCompany(num(prem), num(net), num(comm));

  function handleSmartParse() {
    const parsed = parsePolicyText(rawText);
    const count = Object.keys(parsed).length;
    if (count === 0) {
      onToast('ยังไม่พบข้อมูลที่ดึงได้ ลองตรวจสอบข้อความอีกครั้ง', 'warn');
      return;
    }
    if (parsed.co) setCo(parsed.co);
    if (parsed.type) setType(parsed.type);
    if (parsed.cover) setCover(parsed.cover);
    if (parsed.repair) setRepair(parsed.repair);
    if (parsed.pno) setPno(parsed.pno);
    if (parsed.name) setName(parsed.name);
    if (parsed.phone) setPhone(parsed.phone);
    if (parsed.plate) setPlate(parsed.plate);
    if (parsed.sd) setSd(parsed.sd);
    if (parsed.ed) setEd(parsed.ed);
    if (parsed.asset) setAsset(parsed.asset);
    if (parsed.net) setNet(String(parsed.net));
    if (parsed.stamp) setStamp(String(parsed.stamp));
    if (parsed.vat) setVat(String(parsed.vat));
    if (parsed.prem) setPrem(String(parsed.prem));
    if (parsed.disc) setDisc(String(parsed.disc));
    onToast(`ดึงข้อมูลเข้าฟอร์มสำเร็จ ${count} ช่อง (กรุณาตรวจสอบก่อนบันทึก)`, 'ok');
  }

  function handleCalcTax() {
    const r = calcStampAndVat(net);
    setStamp(String(r.stamp));
    setVat(String(r.vat));
    setPrem(String(r.prem));
    onToast('คำนวณอากร 0.4% (ปัดขึ้น) และ VAT 7% แล้ว', 'ok');
  }

  async function handleViewExistingDoc(doc: PolicyDoc, label: string) {
    try {
      const url = await getSignedUrl(doc.storage_path, 600);
      onViewImage(url, `${label} (Signed URL 10 นาที)`, doc.mime_type === 'application/pdf' || doc.storage_path.endsWith('.pdf'));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'เปิดไฟล์ไม่สำเร็จ', 'err');
    }
  }

  async function handleSave() {
    if (!name.trim()) {
      onToast('กรุณากรอกชื่อลูกค้า', 'warn');
      return;
    }
    setBusy(true);
    try {
      const netNum = round2(num(net));
      const stampNum = Math.round(num(stamp));
      const vatNum = round2(num(vat));
      const premNum = round2(num(prem) || netNum + stampNum + vatNum);
      const commNum = Math.max(0, Math.min(20, num(comm)));
      const paycoNum = calcPayCompany(premNum, netNum, commNum).payco;

      const targetId = isEdit && existing ? existing.id : uid('pol');
      const shouldCreatePrb = !isEdit && addPrb && type === 'ประกันรถยนต์';
      const prbId = shouldCreatePrb ? uid('prb') : '';

      const payload: Partial<Policy> & { id: string } = {
        id: targetId,
        name: name.trim(),
        phone: phone.trim(),
        mail: mail.trim(),
        agent: agent.trim(),
        type,
        co,
        other: co === 'อื่นๆ' ? other.trim() : '',
        plate: type === 'อัคคีภัย' ? '' : plate.trim(),
        model: model.trim(),
        asset: asset.trim(),
        pno: pno.trim(),
        sd,
        ed,
        cover: type === 'พ.ร.บ.' ? 'พ.ร.บ.' : type === 'อัคคีภัย' ? 'อัคคีภัยที่อยู่อาศัย/ร้านค้า' : cover,
        repair: type === 'ประกันรถยนต์' ? repair : '',
        net: netNum,
        stamp: stampNum,
        vat: vatNum,
        prem: premNum,
        disc: round2(num(disc)),
        comm: commNum,
        payco: paycoNum,
        pay,
        inst: Math.max(1, Math.round(num(inst) || 1)),
        ccd,
        ship,
        ship_via: shipVia.trim(),
        ship_date: shipDate,
        ship_no: shipNo.trim(),
        notes: notes.trim()
      };

      // Only set pair_id when creating paired PRB; edits preserve existing relational links automatically in savePolicy
      if (shouldCreatePrb) {
        payload.pair_id = prbId;
      }

      await savePolicy(payload, existing);

      if (shouldCreatePrb) {
        const pNet = round2(num(prbNet));
        const pCalc = calcStampAndVat(pNet);
        const pPrem = round2(num(prbPrem) || pCalc.prem);
        await savePolicy({
          id: prbId,
          name: payload.name,
          phone: payload.phone,
          mail: payload.mail,
          agent: payload.agent,
          type: 'พ.ร.บ.',
          co: payload.co,
          other: payload.other,
          cover: 'พ.ร.บ.',
          repair: '',
          plate: payload.plate,
          model: payload.model,
          pno: prbPno.trim(),
          sd: payload.sd,
          ed: payload.ed,
          net: pNet,
          stamp: pCalc.stamp,
          vat: pCalc.vat,
          prem: pPrem,
          comm: 12,
          payco: calcPayCompany(pPrem, pNet, 12).payco,
          pay: payload.pay,
          ship: payload.ship,
          pair_id: targetId
        });
      }

      // Apply pending doc deletions
      const delEntries = Object.values(pendingDeletes).filter(Boolean) as PolicyDoc[];
      for (const d of delEntries) {
        await deletePolicyDoc(d);
      }

      // Apply pending doc uploads
      const upEntries = Object.entries(pendingFiles) as Array<[DocSlotKey, File | undefined]>;
      for (const [slot, file] of upEntries) {
        if (!file) continue;
        const applyWm = watermarkAll || (slot === 'idcard' && watermarkIdCard);
        await uploadPolicyDoc(targetId, slot, file, applyWm);
      }

      onToast(
        isEdit
          ? 'บันทึกการแก้ไขเรียบร้อย'
          : shouldCreatePrb
            ? 'เพิ่มประกันรถยนต์ + พ.ร.บ. คู่กันเรียบร้อย'
            : 'เพิ่มกรมธรรม์ใหม่เรียบร้อย',
        'ok'
      );
      await onSaved();
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isEdit ? `✏️ แก้ไขกรมธรรม์ — ${existing?.name || existing?.pno}` : '＋ เพิ่มกรมธรรม์ใหม่'}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button className="btn" type="button" onClick={onClose} disabled={busy}>ยกเลิก</button>
          <button className="btn btn-yellow" type="button" onClick={handleSave} disabled={busy}>
            {busy ? 'กำลังบันทึก...' : '💾 บันทึกกรมธรรม์'}
          </button>
        </>
      }
    >
      {/* Smart Paste Parser */}
      <div className="card-flat mb-12" style={{ background: '#D9F9FF' }}>
        <div className="flex-between mb-8">
          <strong>⚡ ช่วยกรอกอัตโนมัติ (วางข้อความจากใบแจ้ง/PDF/LINE)</strong>
          <button className="btn btn-sm btn-yellow" type="button" onClick={handleSmartParse}>
            ดึงข้อมูลเข้าฟอร์ม
          </button>
        </div>
        <textarea
          className="textarea"
          style={{ minHeight: 58 }}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="ตัวอย่าง: บริษัท เทเวศ ผู้เอาประกัน: สมชาย ใจดี ทะเบียน: 1กข 4521 ชั้น 1 ซ่อมห้าง คุ้มครอง 01/01/2569 ถึง 01/01/2570 เบี้ยสุทธิ 15,000 ..."
        />
      </div>

      {/* Renewal Diff Summary Box */}
      {isEdit && existing?.prev_id && existing.renew_meta?.changes?.length ? (
        <div className="card-flat mb-12" style={{ background: '#EDE7FF' }}>
          <strong>↻ สรุปการเปลี่ยนแปลงจากใบเดิม ({fmtDateTh(existing.renew_meta.date)})</strong>
          <div style={{ fontSize: 12.5, marginTop: 4 }}>
            {existing.renew_meta.changes.map((c, idx) => (
              <div key={idx}>
                • <strong>{c.field}:</strong> {c.oldVal} → {c.newVal}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Section 1: Customer */}
      <div className="form-section">
        <div className="form-section-head"><span className="step-num">1</span>ข้อมูลลูกค้า</div>
        <div className="form-row">
          <div className="field">
            <label>ชื่อลูกค้า *</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="ชื่อ-นามสกุล หรือบริษัท" />
          </div>
          <div className="field">
            <label>เบอร์โทร</label>
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08x-xxx-xxxx" />
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label>ที่อยู่ส่งเอกสารทางไปรษณีย์</label>
            <input className="input" value={mail} onChange={(e) => setMail(e.target.value)} />
          </div>
          <div className="field">
            <label>ตัวแทนผู้ดูแล</label>
            <input className="input" value={agent} onChange={(e) => setAgent(e.target.value)} />
          </div>
        </div>
      </div>

      {/* Section 2: Type & Company */}
      <div className="form-section">
        <div className="form-section-head"><span className="step-num">2</span>ประเภทและบริษัทประกัน</div>
        <div className="form-row c3">
          <div className="field">
            <label>ประเภท</label>
            <select className="select" value={type} onChange={(e) => setType(e.target.value)}>
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="field">
            <label>บริษัท</label>
            <select className="select" value={co} onChange={(e) => setCo(e.target.value)}>
              {COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {co === 'อื่นๆ' && (
            <div className="field">
              <label>ระบุชื่อบริษัท</label>
              <input className="input" value={other} onChange={(e) => setOther(e.target.value)} />
            </div>
          )}
        </div>
      </div>

      {/* Section 3: Vehicle / Property */}
      <div className="form-section">
        <div className="form-section-head">
          <span className="step-num">3</span>
          {type === 'อัคคีภัย' ? 'ข้อมูลทรัพย์สิน / อาคาร' : 'ข้อมูลรถยนต์'}
        </div>
        <div className="form-row">
          {type !== 'อัคคีภัย' && (
            <div className="field">
              <label>ทะเบียนรถ</label>
              <input className="input" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="เช่น 1กข 4521 กทม" />
            </div>
          )}
          <div className="field">
            <label>{type === 'อัคคีภัย' ? 'ลักษณะอาคาร / ที่ตั้งทรัพย์สิน' : 'ยี่ห้อ / รุ่น / ปี'}</label>
            <input className="input" value={model} onChange={(e) => setModel(e.target.value)} />
          </div>
        </div>
        <div className="form-row c1">
          <div className="field">
            <label>{type === 'อัคคีภัย' ? 'ทุนประกันอัคคีภัย' : 'ทุนซ่อมตัวรถ'}</label>
            <input className="input" value={asset} onChange={(e) => setAsset(e.target.value)} />
          </div>
        </div>
      </div>

      {/* Section 4: Details */}
      <div className="form-section">
        <div className="form-section-head"><span className="step-num">4</span>รายละเอียดกรมธรรม์</div>
        <div className="form-row c3">
          <div className="field">
            <label>เลขกรมธรรม์</label>
            <input className="input" value={pno} onChange={(e) => setPno(e.target.value)} />
          </div>
          <div className="field">
            <label>วันเริ่มคุ้มครอง</label>
            <input className="input" type="date" value={sd} onChange={(e) => setSd(e.target.value)} />
          </div>
          <div className="field">
            <label>วันหมดอายุ</label>
            <input className="input" type="date" value={ed} onChange={(e) => setEd(e.target.value)} />
          </div>
        </div>
        {type === 'ประกันรถยนต์' && (
          <div className="form-row">
            <div className="field">
              <label>ชั้นประกัน</label>
              <select className="select" value={cover} onChange={(e) => setCover(e.target.value)}>
                {COVERS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="field">
              <label>ประเภทซ่อม</label>
              <select className="select" value={repair} onChange={(e) => setRepair(e.target.value)}>
                <option value="ซ่อมอู่">ซ่อมอู่</option>
                <option value="ซ่อมห้าง">ซ่อมห้าง</option>
                <option value="">-</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Section 5: Premium & Commission */}
      <div className="form-section">
        <div className="form-section-head"><span className="step-num">5</span>เบี้ยประกันและค่าคอมมิชชั่น</div>
        <div className="flex-gap mb-8">
          <button className="btn btn-sm btn-yellow" type="button" onClick={handleCalcTax}>
            🧮 คำนวณอากร 0.4% (ปัดขึ้น) + VAT 7%
          </button>
        </div>
        <div className="form-row c3">
          <div className="field">
            <label>เบี้ยสุทธิ (บาท)</label>
            <input className="input" type="number" step="0.01" value={net} onChange={(e) => setNet(e.target.value)} />
          </div>
          <div className="field">
            <label>อากรแสตมป์</label>
            <input className="input" type="number" step="1" value={stamp} onChange={(e) => setStamp(e.target.value)} />
          </div>
          <div className="field">
            <label>ภาษี VAT 7%</label>
            <input className="input" type="number" step="0.01" value={vat} onChange={(e) => setVat(e.target.value)} />
          </div>
        </div>
        <div className="form-row c3">
          <div className="field">
            <label>รวมเป็นเงิน (บาท)</label>
            <input className="input" type="number" step="0.01" value={prem} onChange={(e) => setPrem(e.target.value)} />
          </div>
          <div className="field">
            <label>ส่วนลดเบี้ยรายคัน</label>
            <input className="input" type="number" step="0.01" value={disc} onChange={(e) => setDisc(e.target.value)} />
          </div>
          <div className="field">
            <label>ค่าคอมมิชชั่น (0–20%)</label>
            <input className="input" type="number" min="0" max="20" step="0.5" value={comm} onChange={(e) => setComm(e.target.value)} />
          </div>
        </div>
        <div className="card-flat card-cyan flex-between">
          <strong>ชำระบริษัท (รวมเป็นเงิน − ค่าคอม)</strong>
          <strong style={{ fontSize: 17 }}>
            {fmtMoney(paycoPreview.payco, 2)} บาท (คอม {fmtMoney(paycoPreview.commAmt, 2)} บ.)
          </strong>
        </div>
      </div>

      {/* Section 6: Paired PRB */}
      {!isEdit && type === 'ประกันรถยนต์' && (
        <div className="form-section">
          <div className="form-section-head"><span className="step-num">6</span>พ.ร.บ. ที่ทำคู่กัน</div>
          <label className="check-row mb-8">
            <input type="checkbox" checked={addPrb} onChange={(e) => setAddPrb(e.target.checked)} />
            สร้างรายการ พ.ร.บ. ผูกกับรถคันเดียวกันพร้อมกันเลย
          </label>
          {addPrb && (
            <div className="form-row c3">
              <div className="field">
                <label>เบี้ย พ.ร.บ. สุทธิ</label>
                <input className="input" type="number" step="0.01" value={prbNet} onChange={(e) => setPrbNet(e.target.value)} />
              </div>
              <div className="field">
                <label>เบี้ย พ.ร.บ. รวม</label>
                <input className="input" type="number" step="0.01" value={prbPrem} onChange={(e) => setPrbPrem(e.target.value)} />
              </div>
              <div className="field">
                <label>เลขกรมธรรม์ พ.ร.บ.</label>
                <input className="input" value={prbPno} onChange={(e) => setPrbPno(e.target.value)} placeholder="เว้นว่างได้" />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Section 7: Payment */}
      <div className="form-section">
        <div className="form-section-head"><span className="step-num">7</span>การชำระเงิน</div>
        <div className="form-row c3">
          <div className="field">
            <label>วิธีชำระ</label>
            <select className="select" value={pay} onChange={(e) => setPay(e.target.value)}>
              {['โอน', 'เงินสด', 'ตัดบัตรเครดิต', 'ผ่อนชำระ'].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div className="field">
            <label>จำนวนงวด (กรณีผ่อน)</label>
            <input className="input" type="number" min="1" max="24" value={inst} onChange={(e) => setInst(e.target.value)} />
          </div>
          <div className="field">
            <label>วันที่ตัดบัตร (ถ้ามี)</label>
            <input className="input" type="date" value={ccd} onChange={(e) => setCcd(e.target.value)} />
          </div>
        </div>
        <div className="text-muted" style={{ fontSize: 12.5 }}>
          💡 บันทึกการชำระเงินจริง ชำระบางส่วน แนบสลิป และยกเลิกงวดได้ที่ปุ่ม <strong>“💰 ชำระเงิน”</strong> บนการ์ดกรมธรรม์
        </div>
      </div>

      {/* Section 8: Shipping */}
      <div className="form-section">
        <div className="form-section-head"><span className="step-num">8</span>สถานะการส่งเอกสาร</div>
        <div className="form-row c3">
          <div className="field">
            <label>สถานะจัดส่ง</label>
            <select className="select" value={ship} onChange={(e) => setShip(e.target.value)}>
              {['ยังไม่ส่ง', 'ส่งแล้ว', 'ได้รับแล้ว'].map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </div>
          <div className="field">
            <label>ช่องทางส่ง</label>
            <input className="input" value={shipVia} onChange={(e) => setShipVia(e.target.value)} placeholder="EMS / Kerry / Flash / มือ" />
          </div>
          <div className="field">
            <label>วันที่ส่ง</label>
            <input className="input" type="date" value={shipDate} onChange={(e) => setShipDate(e.target.value)} />
          </div>
        </div>
        <div className="form-row c1">
          <div className="field">
            <label>เลขพัสดุ</label>
            <input className="input" value={shipNo} onChange={(e) => setShipNo(e.target.value)} />
          </div>
        </div>
      </div>

      {/* Section 9: Private Storage Attachments */}
      <div className="form-section">
        <div className="form-section-head"><span className="step-num">9</span>เอกสารแนบ (5 ช่อง — Private Storage)</div>
        <div className="flex-gap mb-12" style={{ fontSize: 13 }}>
          <label className="check-row">
            <input type="checkbox" checked={watermarkIdCard} onChange={(e) => setWatermarkIdCard(e.target.checked)} />
            ใส่ลายน้ำ PDPA อัตโนมัติสำหรับบัตรประชาชน
          </label>
          <label className="check-row">
            <input type="checkbox" checked={watermarkAll} onChange={(e) => setWatermarkAll(e.target.checked)} />
            ใส่ลายน้ำกับไฟล์ภาพทั้งหมด
          </label>
        </div>
        <div className="doc-grid">
          {DOC_SLOTS.map((sl) => {
            const existingDoc = existingDocMap[sl.key];
            const isDeleting = Boolean(pendingDeletes[sl.key]);
            const pendingFile = pendingFiles[sl.key];
            const showExisting = existingDoc && !isDeleting && !pendingFile;

            return (
              <div className="doc-slot" key={sl.key}>
                <div className="doc-slot-title">{sl.label}</div>
                {pendingFile ? (
                  <div className="doc-empty" style={{ background: '#D9F9FF', color: '#111' }}>
                    📎 {pendingFile.name}
                    <br />
                    <span className="tiny">พร้อมอัปโหลดเมื่อบันทึก</span>
                  </div>
                ) : showExisting ? (
                  <div
                    className="doc-empty"
                    style={{ background: '#C8FFE3', color: '#111', cursor: 'pointer' }}
                    onClick={() => handleViewExistingDoc(existingDoc, sl.label)}
                  >
                    📄 {existingDoc.file_name || 'ไฟล์ที่แนบไว้'}
                    <br />
                    <span className="tiny">แตะเปิดดู{existingDoc.watermarked ? ' • ลายน้ำ' : ''}</span>
                  </div>
                ) : (
                  <div className="doc-empty">{isDeleting ? 'จะถูกลบเมื่อบันทึก' : 'ยังไม่มีไฟล์'}</div>
                )}

                <label className="btn btn-sm btn-cyan" style={{ textAlign: 'center', cursor: 'pointer' }}>
                  📎 เลือกไฟล์
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hide"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setPendingFiles((prev) => ({ ...prev, [sl.key]: f }));
                      setPendingDeletes((prev) => {
                        const next = { ...prev };
                        delete next[sl.key];
                        return next;
                      });
                    }}
                  />
                </label>

                {pendingFile && (
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() =>
                      setPendingFiles((prev) => {
                        const next = { ...prev };
                        delete next[sl.key];
                        return next;
                      })
                    }
                  >
                    ยกเลิกไฟล์ใหม่
                  </button>
                )}

                {showExisting && (
                  <button
                    className="btn btn-sm btn-coral"
                    type="button"
                    onClick={() => setPendingDeletes((prev) => ({ ...prev, [sl.key]: existingDoc }))}
                  >
                    ลบไฟล์
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* General Notes */}
      <div className="form-section">
        <div className="form-section-head"><span className="step-num">📝</span>บันทึกทั่วไปของกรมธรรม์</div>
        <textarea
          className="textarea"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="เช่น ลูกค้าขอนัดส่งใบเสนอราคาทุกเดือน, เงื่อนไขพิเศษ ฯลฯ"
        />
      </div>
    </Modal>
  );
};
