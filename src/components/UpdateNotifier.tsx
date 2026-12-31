import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from './ui';

const LAST_SEEN_KEY = 'insurehub:lastSeenBuild';
const POLL_INTERVAL_MS = 180_000;
const MIN_CHECK_GAP_MS = 15_000;

function formatBuildTimeTh(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function shouldShowWhatsNew(): boolean {
  try {
    const lastSeen = localStorage.getItem(LAST_SEEN_KEY);
    if (lastSeen === null) {
      localStorage.setItem(LAST_SEEN_KEY, __APP_BUILD__.buildId);
      return false;
    }
    return lastSeen !== __APP_BUILD__.buildId;
  } catch {
    return false;
  }
}

export const UpdateNotifier: React.FC = () => {
  const [whatsNewOpen, setWhatsNewOpen] = useState<boolean>(shouldShowWhatsNew);
  const [remoteUpdate, setRemoteUpdate] = useState<AppBuildMeta | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);

  const lastCheckRef = useRef<number>(0);

  const checkForUpdate = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastCheckRef.current < MIN_CHECK_GAP_MS) return;
    lastCheckRef.current = now;

    try {
      const res = await fetch(`/version.json?t=${now}`, { cache: 'no-store' });
      if (!res.ok) return;
      const remote = (await res.json()) as Partial<AppBuildMeta>;
      if (remote.buildId && remote.buildId !== __APP_BUILD__.buildId) {
        setRemoteUpdate({
          version: remote.version || __APP_BUILD__.version,
          buildId: remote.buildId,
          builtAt: remote.builtAt || new Date().toISOString(),
          summary: remote.summary || 'มีการอัปเดตปรับปรุงระบบใหม่พร้อมใช้งานแล้ว',
          highlights: Array.isArray(remote.highlights) ? remote.highlights : []
        });
        setUpdateModalOpen(true);
      }
    } catch {
      // Quietly ignore when offline or unreachable
    }
  }, []);

  useEffect(() => {
    const initTimer = window.setTimeout(() => {
      void checkForUpdate(true);
    }, 3000);

    const intervalId = window.setInterval(() => {
      void checkForUpdate(false);
    }, POLL_INTERVAL_MS);

    const onFocus = () => { void checkForUpdate(false); };
    const onOnline = () => { void checkForUpdate(true); };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    };
    const onSwUpdate = () => {
      setRemoteUpdate((prev) => prev || {
        version: 'ล่าสุด',
        buildId: `sw-${Date.now()}`,
        builtAt: new Date().toISOString(),
        summary: 'ดาวน์โหลดไฟล์เวอร์ชันใหม่เรียบร้อยแล้ว กรุณากดรีเฟรชเพื่อใช้งานล่าสุด',
        highlights: []
      });
      setUpdateModalOpen(true);
    };

    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('insurehub:update-available', onSwUpdate);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('insurehub:update-available', onSwUpdate);
    };
  }, [checkForUpdate]);

  function handleAcknowledgeWhatsNew() {
    try {
      localStorage.setItem(LAST_SEEN_KEY, __APP_BUILD__.buildId);
    } catch {
      // ignore storage quota errors
    }
    setWhatsNewOpen(false);
  }

  async function handleReloadNow() {
    if (busy) return;
    setBusy(true);
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
      }
    } catch {
      // Proceed with reload regardless
    } finally {
      window.location.reload();
    }
  }

  if (remoteUpdate && updateModalOpen) {
    return (
      <Modal
        title="✨ มีอัปเดตเวอร์ชันใหม่พร้อมใช้งาน!"
        size="narrow"
        onClose={() => setUpdateModalOpen(false)}
        footer={
          <>
            <button className="btn" type="button" onClick={() => setUpdateModalOpen(false)} disabled={busy}>
              ไว้ทีหลัง
            </button>
            <button className="btn btn-mint" type="button" onClick={handleReloadNow} disabled={busy}>
              {busy ? 'กำลังอัปเดต...' : '🔄 อัปเดตและรีเฟรชทันที'}
            </button>
          </>
        }
      >
        <div className="mb-8">
          <span className="badge b-prb">เวอร์ชัน {remoteUpdate.version}</span>
          <span className="text-muted" style={{ fontSize: 12, marginLeft: 8 }}>
            {formatBuildTimeTh(remoteUpdate.builtAt)}
          </span>
        </div>
        <p style={{ margin: '6px 0 10px', fontWeight: 700 }}>{remoteUpdate.summary}</p>
        {remoteUpdate.highlights.length > 0 && (
          <ul style={{ margin: '0 0 8px', paddingLeft: 20, fontSize: 13.5, lineHeight: 1.65 }}>
            {remoteUpdate.highlights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        )}
        <div className="text-muted" style={{ fontSize: 12 }}>
          หากกำลังกรอกฟอร์มค้างไว้ สามารถกด “ไว้ทีหลัง” แล้วค่อยกดอัปเดตจากปุ่มด้านล่างขวาได้ตลอดเวลาครับ
        </div>
      </Modal>
    );
  }

  if (remoteUpdate && !updateModalOpen) {
    return (
      <button
        type="button"
        className="update-pill"
        onClick={() => setUpdateModalOpen(true)}
        title="กดเพื่อดูรายละเอียดและอัปเดตเวอร์ชันใหม่"
      >
        ✨ มีอัปเดตใหม่ (v{remoteUpdate.version})
      </button>
    );
  }

  if (whatsNewOpen) {
    return (
      <Modal
        title="🎉 อัปเดตระบบเป็นเวอร์ชันล่าสุดแล้ว"
        size="narrow"
        onClose={handleAcknowledgeWhatsNew}
        footer={
          <button className="btn btn-yellow" type="button" onClick={handleAcknowledgeWhatsNew}>
            ✓ รับทราบ
          </button>
        }
      >
        <div className="mb-8">
          <span className="badge b-paid">เวอร์ชัน {__APP_BUILD__.version}</span>
          <span className="text-muted" style={{ fontSize: 12, marginLeft: 8 }}>
            {formatBuildTimeTh(__APP_BUILD__.builtAt)}
          </span>
        </div>
        <p style={{ margin: '6px 0 10px', fontWeight: 700 }}>{__APP_BUILD__.summary}</p>
        {__APP_BUILD__.highlights.length > 0 && (
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.65 }}>
            {__APP_BUILD__.highlights.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        )}
      </Modal>
    );
  }

  return null;
};
