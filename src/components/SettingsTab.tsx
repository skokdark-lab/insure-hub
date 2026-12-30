import React, { useState } from 'react';
import { AppSettings, DEFAULT_SETTINGS, Policy } from '../types';
import { calcPayCompany, downloadBlob, fmtDateTh, fmtMoney, getCoName, num, policiesToCsv, todayIso } from '../lib/math';
import {
  hardDeletePolicy,
  importLegacyJson,
  importParsedCsv,
  OrphanIssue,
  restorePolicy,
  savePolicy,
  saveSettings,
  scanOrphanLinks
} from '../lib/db';
import { CsvImportSummary, ParsedCsvRow, parseInsureHubCsv } from '../lib/csvImport';
import { ConfirmModal, Modal } from './ui';

export const SettingsTab: React.FC<{
  policies: Policy[];
  settings: AppSettings;
  userEmail: string;
  onRefresh: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToast: (msg: string, type?: 'ok' | 'err' | 'warn') => void;
}> = ({ policies, settings, userEmail, onRefresh, onSignOut, onToast }) => {
  const [execName, setExecName] = useState(settings.exec_name);
  const [licenseNo, setLicenseNo] = useState(settings.license_no);
  const [phone, setPhone] = useState(settings.phone);
  const [defaultComm, setDefaultComm] = useState(String(settings.default_comm));
  const [alertDays, setAlertDays] = useState(String(settings.alert_days));
  const [payeeName, setPayeeName] = useState(settings.payee_name);
  const [payeeBank, setPayeeBank] = useState(settings.payee_bank);
  const [payeeAcc, setPayeeAcc] = useState(settings.payee_acc);
  const [busy, setBusy] = useState(false);

  const [pendingImport, setPendingImport] = useState<Array<Record<string, unknown>> | null>(null);
  const [pendingCsv, setPendingCsv] = useState<{ rows: ParsedCsvRow[]; summary: CsvImportSummary; fileName: string } | null>(null);
  const [hardDeleteTarget, setHardDeleteTarget] = useState<Policy | null>(null);

  const activePolicies = policies.filter((p) => !p.deleted_at);
  const trashPolicies = policies.filter((p) => Boolean(p.deleted_at));
  const orphans = scanOrphanLinks(policies);

  const byCo: Record<string, { count: number; prem: number; comm: number; payco: number }> = {};
  activePolicies.forEach((p) => {
    const k = getCoName(p);
    if (!byCo[k]) byCo[k] = { count: 0, prem: 0, comm: 0, payco: 0 };
    byCo[k].count++;
    byCo[k].prem += p.prem;
    byCo[k].comm += calcPayCompany(p.prem, p.net, p.comm).commAmt;
    byCo[k].payco += p.payco;
  });

  async function handleSaveSettings() {
    setBusy(true);
    try {
      await saveSettings({
        exec_name: execName.trim() || DEFAULT_SETTINGS.exec_name,
        license_no: licenseNo.trim(),
        phone: phone.trim(),
        default_comm: Math.max(0, Math.min(20, num(defaultComm))),
        alert_days: Math.max(7, Math.min(120, Math.round(num(alertDays) || 45))),
        payee_name: payeeName.trim(),
        payee_bank: payeeBank.trim(),
        payee_acc: payeeAcc.trim()
      });
      onToast('บันทึกการตั้งค่าเรียบร้อย', 'ok');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  function handleBackupJson() {
    const payload = {
      app: 'INSURE-HUB-SUPABASE',
      exportedAt: new Date().toISOString(),
      settings,
      policies
    };
    downloadBlob(`insurehub-backup-${todayIso()}.json`, JSON.stringify(payload, null, 2), 'application/json');
    onToast('ส่งออกไฟล์สำรอง JSON เรียบร้อย', 'ok');
  }

  function handleExportCsv() {
    const csv = policiesToCsv(activePolicies);
    downloadBlob(`insurehub-export-${todayIso()}.csv`, csv, 'text/csv;charset=utf-8');
    onToast('ส่งออก CSV (เปิดใน Excel / Google Sheet ได้ทันที)', 'ok');
  }

  function handlePickImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.policies) ? parsed.policies : null;
        if (!list) {
          onToast('รูปแบบไฟล์ JSON ไม่ถูกต้อง', 'err');
          return;
        }
        setPendingImport(list as Array<Record<string, unknown>>);
      } catch (err) {
        onToast(err instanceof Error ? `อ่านไฟล์ JSON ไม่ได้: ${err.message}` : 'อ่านไฟล์ JSON ไม่ได้', 'err');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function confirmImport() {
    if (!pendingImport) return;
    setBusy(true);
    try {
      const count = await importLegacyJson(pendingImport);
      setPendingImport(null);
      onToast(`นำเข้าข้อมูลขึ้น Supabase สำเร็จ ${count} รายการ`, 'ok');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'นำเข้าข้อมูลไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  function handlePickCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const result = parseInsureHubCsv(String(reader.result));
        if (result.rows.length === 0) {
          onToast('ไม่พบรายการกรมธรรม์ในไฟล์ CSV นี้', 'warn');
          return;
        }
        setPendingCsv({ ...result, fileName: file.name });
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'อ่านไฟล์ CSV ไม่สำเร็จ', 'err');
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  }

  async function confirmImportCsv() {
    if (!pendingCsv) return;
    setBusy(true);
    try {
      const count = await importParsedCsv(pendingCsv.rows);
      setPendingCsv(null);
      onToast(`นำเข้า CSV ขึ้น Supabase สำเร็จ ${count} รายการ`, 'ok');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'นำเข้า CSV ไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleFixOrphan(o: OrphanIssue) {
    const target = policies.find((p) => p.id === o.policyId);
    if (!target) return;
    setBusy(true);
    try {
      await savePolicy({ id: o.policyId, [o.field]: '' }, target);
      onToast('ล้างลิงก์ที่ขาดเรียบร้อย', 'ok');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ซ่อมลิงก์ไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore(id: string) {
    setBusy(true);
    try {
      await restorePolicy(id);
      onToast('กู้คืนกรมธรรม์เรียบร้อย', 'ok');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'กู้คืนไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function confirmHardDelete() {
    if (!hardDeleteTarget) return;
    setBusy(true);
    try {
      await hardDeletePolicy(hardDeleteTarget);
      setHardDeleteTarget(null);
      onToast('ลบถาวรและลบไฟล์แนบใน Storage เรียบร้อย', 'ok');
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ลบถาวรไม่สำเร็จ', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2 style={{ margin: '0 0 12px', fontSize: 19, fontWeight: 800 }}>⚙️ ตั้งค่า รายงาน และจัดการข้อมูล</h2>

      {/* Security / PDPA & Account */}
      <div className="alert-banner warn mb-12">
        <span>
          🔒 <strong>PDPA & บัญชีส่วนตัว ({userEmail || '-'}):</strong> ไฟล์แนบเก็บใน Private Bucket และเปิดผ่าน Signed URL ชั่วคราวเท่านั้น
          <br />
          <span style={{ fontWeight: 600, fontSize: 12.5 }}>
            อย่าลืมปิด <strong>Allow new users to sign up</strong> ใน Supabase Auth หลังสร้างบัญชีของคุณ และเปิด 2FA บน GitHub / Vercel / Supabase
          </span>
        </span>
        <button className="btn btn-sm btn-dark" type="button" onClick={onSignOut}>
          ออกจากระบบ
        </button>
      </div>

      {/* App Settings */}
      <div className="card">
        <div className="section-title"><span>👤 ตั้งค่าเริ่มต้นทั้งระบบ</span></div>
        <div className="form-row">
          <div className="field"><label>ชื่อผู้บริหารงาน / หัวแอป</label><input className="input" value={execName} onChange={(e) => setExecName(e.target.value)} /></div>
          <div className="field"><label>เลขใบอนุญาต</label><input className="input" value={licenseNo} onChange={(e) => setLicenseNo(e.target.value)} /></div>
        </div>
        <div className="form-row c3">
          <div className="field"><label>เบอร์โทรติดต่อ</label><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <div className="field"><label>ค่าคอมเริ่มต้น (%)</label><input className="input" type="number" min="0" max="20" step="0.5" value={defaultComm} onChange={(e) => setDefaultComm(e.target.value)} /></div>
          <div className="field"><label>แจ้งเตือนต่ออายุล่วงหน้า (วัน)</label><input className="input" type="number" min="7" max="120" value={alertDays} onChange={(e) => setAlertDays(e.target.value)} /></div>
        </div>
        <div className="form-row c3">
          <div className="field"><label>ชื่อบัญชีรับเงินเริ่มต้น</label><input className="input" value={payeeName} onChange={(e) => setPayeeName(e.target.value)} /></div>
          <div className="field"><label>ธนาคาร / พร้อมเพย์</label><input className="input" value={payeeBank} onChange={(e) => setPayeeBank(e.target.value)} /></div>
          <div className="field"><label>เลขบัญชี</label><input className="input" value={payeeAcc} onChange={(e) => setPayeeAcc(e.target.value)} /></div>
        </div>
        <button className="btn btn-yellow" type="button" disabled={busy} onClick={handleSaveSettings}>
          {busy ? 'กำลังบันทึก...' : '💾 บันทึกการตั้งค่า'}
        </button>
      </div>

      {/* Backup / Migration */}
      <div className="card">
        <div className="section-title"><span>💾 สำรองข้อมูล นำเข้า JSON เดิม และส่งออก CSV</span></div>
        <div className="flex-gap">
          <button className="btn btn-mint" type="button" onClick={handleBackupJson}>⬇ สำรองข้อมูล JSON</button>
          <label className="btn btn-orange" style={{ cursor: 'pointer' }}>
            ⬆ นำเข้า CSV (แอปเดิม/Excel)
            <input type="file" accept=".csv,text/csv" className="hide" onChange={handlePickCsv} />
          </label>
          <label className="btn btn-cyan" style={{ cursor: 'pointer' }}>
            ⬆ นำเข้า JSON เดิมขึ้น Supabase
            <input type="file" accept=".json" className="hide" onChange={handlePickImport} />
          </label>
          <button className="btn btn-yellow" type="button" onClick={handleExportCsv}>📊 ส่งออก CSV (Excel / Google Sheet)</button>
        </div>
      </div>

      {/* Commission Report */}
      <div className="card">
        <div className="section-title"><span>📈 รายงานค่าคอมมิชชั่นและยอดชำระบริษัท</span></div>
        <div className="table-wrap">
          <table className="neo-table">
            <thead>
              <tr>
                <th>บริษัท</th>
                <th className="text-right">จำนวนใบ</th>
                <th className="text-right">เบี้ยรวม</th>
                <th className="text-right">ค่าคอมรวม</th>
                <th className="text-right">ชำระบริษัท</th>
              </tr>
            </thead>
            <tbody>
              {Object.keys(byCo).length ? (
                Object.keys(byCo).map((k) => {
                  const r = byCo[k];
                  return (
                    <tr key={k}>
                      <td className="fw-800">{k}</td>
                      <td className="text-right">{r.count}</td>
                      <td className="text-right">{fmtMoney(r.prem, 2)}</td>
                      <td className="text-right">{fmtMoney(r.comm, 2)}</td>
                      <td className="text-right fw-800">{fmtMoney(r.payco, 2)}</td>
                    </tr>
                  );
                })
              ) : (
                <tr><td colSpan={5} className="text-muted">ยังไม่มีข้อมูล</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Orphan Link Scanner */}
      <div className="card">
        <div className="section-title">
          <span>🛠️ เครื่องมือตรวจสอบ/ซ่อมลิงก์ที่ขาด</span>
          <span className={`badge ${orphans.length ? 'b-unpaid' : 'b-paid'}`}>
            {orphans.length ? `พบ ${orphans.length} จุด` : 'ปกติ'}
          </span>
        </div>
        {orphans.length === 0 ? (
          <div className="text-muted">✅ ลิงก์ พ.ร.บ. คู่กันและสายต่ออายุทั้งหมดสมบูรณ์</div>
        ) : (
          orphans.map((o, i) => (
            <div className="card-flat mb-8 flex-between" key={`${o.policyId}-${o.field}-${i}`}>
              <div>
                <strong>{o.policyLabel}</strong> • ช่อง <code>{o.field}</code>
                <div className="text-muted" style={{ fontSize: 12 }}>
                  {o.reason} (ปลายทาง: {o.missingId})
                </div>
              </div>
              <button className="btn btn-sm btn-orange" type="button" disabled={busy} onClick={() => handleFixOrphan(o)}>
                ล้างลิงก์เสีย
              </button>
            </div>
          ))
        )}
      </div>

      {/* Trash Bin */}
      <div className="card">
        <div className="section-title">
          <span>🗑️ ถังขยะ (กู้คืนรายการที่ลบได้)</span>
          <span className="badge b-gray">{trashPolicies.length} รายการ</span>
        </div>
        {trashPolicies.length === 0 ? (
          <div className="text-muted">ถังขยะว่างเปล่า</div>
        ) : (
          trashPolicies.map((p) => (
            <div className="card-flat mb-8 flex-between" key={p.id}>
              <div>
                <strong>{p.name}</strong> ({p.pno || p.type})
                <div className="text-muted" style={{ fontSize: 12 }}>
                  ลบเมื่อ {p.deleted_at ? new Date(p.deleted_at).toLocaleString('th-TH') : '-'}
                </div>
              </div>
              <div className="flex-gap">
                <button className="btn btn-sm btn-mint" type="button" disabled={busy} onClick={() => handleRestore(p.id)}>
                  กู้คืน
                </button>
                <button className="btn btn-sm btn-coral" type="button" disabled={busy} onClick={() => setHardDeleteTarget(p)}>
                  ลบถาวร
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {pendingCsv && (
        <Modal
          title={`📥 พรีวิวก่อนนำเข้า CSV — ${pendingCsv.fileName}`}
          size="wide"
          onClose={() => !busy && setPendingCsv(null)}
          footer={
            <>
              <button className="btn" type="button" onClick={() => setPendingCsv(null)} disabled={busy}>
                ยกเลิก
              </button>
              <button className="btn btn-mint" type="button" onClick={confirmImportCsv} disabled={busy}>
                {busy ? 'กำลังนำเข้าขึ้น Supabase...' : `☁ ยืนยันนำเข้าขึ้น Supabase (${pendingCsv.summary.total} รายการ)`}
              </button>
            </>
          }
        >
          <div className="grid grid-4 mb-12">
            <div className="kpi-card card-yellow">
              <div className="kpi-label">ทั้งหมด</div>
              <div className="kpi-val">{pendingCsv.summary.total} ใบ</div>
            </div>
            <div className="kpi-card card-mint">
              <div className="kpi-label">ชำระครบแล้ว</div>
              <div className="kpi-val">{pendingCsv.summary.paid} ใบ</div>
            </div>
            <div className="kpi-card card-coral">
              <div className="kpi-label">ค้างชำระ / ผ่อน</div>
              <div className="kpi-val">{pendingCsv.summary.open} ใบ</div>
            </div>
            <div className="kpi-card card-cyan">
              <div className="kpi-label">สายต่ออายุ / คู่ พ.ร.บ.</div>
              <div className="kpi-val">{pendingCsv.summary.renewLinks} / {pendingCsv.summary.pairedCount}</div>
            </div>
          </div>

          <div className="alert-banner info mb-12" style={{ fontSize: 12.5 }}>
            <span>
              ✅ ระบบใช้ <code>id</code> เดิมในการ Upsert (นำเข้าซ้ำจะอัปเดตทับ ไม่เกิดข้อมูลซ้ำ)
              • แปลงค่า <code>ประกันอัคคีภัย → อัคคีภัย</code>, <code>อู่/ห้าง → ซ่อมอู่/ซ่อมห้าง</code>, <code>ลูกค้าได้รับแล้ว → ได้รับแล้ว</code> และคำนวณ <code>ชำระบริษัท</code> อัตโนมัติ
              {pendingCsv.summary.withAttachments > 0 && (
                <>
                  <br />
                  📎 พบรายการที่มีชื่อไฟล์แนบเดิม <strong>{pendingCsv.summary.withAttachments} ใบ</strong> — บันทึกชื่อไฟล์ไว้ในช่อง <strong>หมายเหตุ (notes)</strong> เพื่อเตือนให้อัปโหลดรูปจริงเข้า Private Storage ภายหลัง
                </>
              )}
            </span>
          </div>

          <div className="table-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
            <table className="neo-table">
              <thead>
                <tr>
                  <th>ลูกค้า / เลขกรมธรรม์</th>
                  <th>ประเภท / บริษัท</th>
                  <th>ทะเบียน / ทรัพย์สิน</th>
                  <th>คุ้มครอง</th>
                  <th className="text-right">เบี้ยรวม</th>
                  <th className="text-right">ชำระบริษัท</th>
                  <th>สถานะชำระ</th>
                  <th>จัดส่ง</th>
                </tr>
              </thead>
              <tbody>
                {pendingCsv.rows.map((r) => {
                  const p = r.policy;
                  const netDue = Math.max(0, p.prem - p.disc);
                  const isPaid = Boolean(r.payment && r.payment.amount >= netDue - 0.01);
                  const isPartial = Boolean(r.payment && !isPaid && r.payment.amount > 0);
                  return (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.name}</strong>
                        <div className="text-muted" style={{ fontSize: 11.5 }}>{p.pno || '-'}</div>
                        {(r.isRenewLinked || r.isPaired || r.hasAttachments) && (
                          <div className="flex-gap mt-8" style={{ gap: 4 }}>
                            {r.isRenewLinked && <span className="badge b-renewed" style={{ fontSize: 10 }}>สายต่ออายุ</span>}
                            {r.isPaired && <span className="badge b-prb" style={{ fontSize: 10 }}>คู่ พ.ร.บ.</span>}
                            {r.hasAttachments && <span className="badge b-gray" style={{ fontSize: 10 }}>📎 ชื่อไฟล์เดิม</span>}
                          </div>
                        )}
                      </td>
                      <td>
                        <div>{p.type}</div>
                        <div className="text-muted" style={{ fontSize: 11.5 }}>{getCoName(p)}{p.repair ? ` • ${p.repair}` : ''}</div>
                      </td>
                      <td style={{ fontSize: 12 }}>{p.plate || p.model || '-'}</td>
                      <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtDateTh(p.sd)} – {fmtDateTh(p.ed)}</td>
                      <td className="text-right fw-800">{fmtMoney(p.prem, 2)}</td>
                      <td className="text-right">{fmtMoney(p.payco, 2)}</td>
                      <td>
                        <span className={`badge ${isPaid ? 'b-paid' : isPartial ? 'b-partial' : 'b-unpaid'}`} style={{ fontSize: 10.5 }}>
                          {isPaid ? 'ชำระครบ' : isPartial ? 'บางส่วน' : 'ค้างชำระ'}
                        </span>
                      </td>
                      <td style={{ fontSize: 12 }}>{p.ship}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {pendingImport && (
        <ConfirmModal
          title="ยืนยันนำเข้า JSON ขึ้น Supabase"
          message={
            <>
              พบกรมธรรม์ <strong>{pendingImport.length} รายการ</strong> — ต้องการนำเข้า/อัปเดต (Upsert) ขึ้นฐานข้อมูล Supabase ใช่หรือไม่?
              <br />
              <span className="text-muted">หมายเหตุ: ไฟล์ภาพจาก IndexedDB เก่าจะไม่รวมอยู่ใน JSON ต้องอัปโหลดใหม่ผ่าน Private Storage</span>
            </>
          }
          okLabel="นำเข้าขึ้นคลาวด์"
          okClass="btn-cyan"
          busy={busy}
          onCancel={() => setPendingImport(null)}
          onConfirm={confirmImport}
        />
      )}

      {hardDeleteTarget && (
        <ConfirmModal
          title="ยืนยันลบถาวร"
          message={
            <>
              ต้องการลบกรมธรรม์ของ <strong>{hardDeleteTarget.name}</strong> พร้อมไฟล์แนบใน Storage แบบถาวรหรือไม่?
              <br />
              <span className="text-muted">ไม่สามารถกู้คืนได้อีก</span>
            </>
          }
          okLabel="ลบถาวร"
          busy={busy}
          onCancel={() => setHardDeleteTarget(null)}
          onConfirm={confirmHardDelete}
        />
      )}
    </div>
  );
};
