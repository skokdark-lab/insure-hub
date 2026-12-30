import React from 'react';
import { fmtMoney } from '../lib/math';

export interface ToastItem {
  id: number;
  msg: string;
  type: 'ok' | 'err' | 'warn' | '';
}

export const ToastStack: React.FC<{ items: ToastItem[] }> = ({ items }) => (
  <div className="toast-wrap" aria-live="polite">
    {items.map((t) => (
      <div key={t.id} className={`toast ${t.type}`}>
        {t.msg}
      </div>
    ))}
  </div>
);

export const Modal: React.FC<{
  title: string;
  size?: 'normal' | 'wide' | 'narrow';
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, size = 'normal', onClose, footer, children }) => (
  <div
    className="modal-backdrop"
    onClick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div className={`modal-box ${size === 'wide' ? 'wide' : size === 'narrow' ? 'narrow' : ''}`} role="dialog" aria-modal="true">
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="btn btn-sm btn-dark" type="button" onClick={onClose}>
          ✕ ปิด
        </button>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
    </div>
  </div>
);

export const ConfirmModal: React.FC<{
  title: string;
  message: React.ReactNode;
  okLabel?: string;
  okClass?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ title, message, okLabel = 'ยืนยัน', okClass = 'btn-coral', busy, onCancel, onConfirm }) => (
  <Modal
    title={title}
    size="narrow"
    onClose={onCancel}
    footer={
      <>
        <button className="btn" type="button" onClick={onCancel} disabled={busy}>ยกเลิก</button>
        <button className={`btn ${okClass}`} type="button" onClick={onConfirm} disabled={busy}>
          {busy ? 'กำลังทำรายการ...' : okLabel}
        </button>
      </>
    }
  >
    <div style={{ fontSize: 14.5, fontWeight: 600, lineHeight: 1.6 }}>{message}</div>
  </Modal>
);

export const LightboxModal: React.FC<{ url: string; caption: string; isPdf?: boolean; onClose: () => void }> = ({
  url,
  caption,
  isPdf,
  onClose
}) => (
  <Modal title={caption || 'ดูเอกสารแนบ'} size="wide" onClose={onClose}>
    {isPdf ? (
      <iframe src={url} title={caption} style={{ width: '100%', height: '72vh', border: '3px solid #111' }} />
    ) : (
      <img className="lightbox-img" src={url} alt={caption} />
    )}
    <div className="mt-8 text-right">
      <a className="btn btn-sm btn-cyan" href={url} target="_blank" rel="noreferrer">
        เปิดในแท็บใหม่ ↗
      </a>
    </div>
  </Modal>
);

export const DonutChart: React.FC<{ segments: Array<{ label: string; value: number; color: string }> }> = ({ segments }) => {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (total <= 0) return <div className="empty-box" style={{ padding: 16 }}>ยังไม่มีข้อมูล</div>;
  const r = 64, cx = 86, cy = 86, stroke = 28;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="chart-box">
      <svg viewBox="0 0 172 172" width="168" height="168" aria-label="สัดส่วนเบี้ยตามประเภท">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#111" strokeWidth={stroke + 6} />
        {segments.filter((s) => s.value > 0).map((seg) => {
          const dash = (seg.value / total) * circ;
          const el = (
            <circle
              key={seg.label}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth={stroke}
              strokeDasharray={`${dash.toFixed(2)} ${circ.toFixed(2)}`}
              strokeDashoffset={(-offset).toFixed(2)}
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          );
          offset += dash;
          return el;
        })}
        <circle cx={cx} cy={cy} r={r - stroke / 2 - 2} fill="#FFFDF5" stroke="#111" strokeWidth="3" />
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#4A4A4A">เบี้ยรวม</text>
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#111">{fmtMoney(total, 0)}</text>
      </svg>
      <div className="legend-list">
        {segments.map((seg) => (
          <div className="legend-row" key={seg.label}>
            <span><span className="legend-swatch" style={{ background: seg.color }} />{seg.label}</span>
            <span>{fmtMoney(seg.value, 0)} บ. ({Math.round((seg.value / total) * 100)}%)</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const MonthlyBarChart: React.FC<{ items: Array<{ label: string; value: number }>; color?: string }> = ({
  items,
  color = '#3CE39B'
}) => {
  if (!items.length) return <div className="empty-box" style={{ padding: 16 }}>ยังไม่มีข้อมูลรายเดือน</div>;
  const maxVal = Math.max(...items.map((x) => x.value), 1);
  const colW = 46, gap = 8, padL = 10, padR = 10, padT = 22, padB = 34, chartH = 120;
  const width = Math.max(320, padL + padR + items.length * (colW + gap));
  const height = padT + chartH + padB;

  return (
    <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} style={{ display: 'block', minWidth: '100%' }}>
        <line x1="0" y1={padT + chartH} x2={width} y2={padT + chartH} stroke="#111" strokeWidth="3" />
        {items.map((it, i) => {
          const bh = Math.max(3, Math.round((it.value / maxVal) * chartH));
          const x = padL + i * (colW + gap);
          const y = padT + (chartH - bh);
          const lbl = it.value > 0 ? (it.value >= 1000 ? `${(it.value / 1000).toFixed(1)}k` : String(Math.round(it.value))) : '';
          return (
            <g key={`${it.label}-${i}`}>
              <rect x={x + 3} y={y + 3} width={colW} height={bh} fill="#111" />
              <rect x={x} y={y} width={colW} height={bh} fill={color} stroke="#111" strokeWidth="2.5" />
              {lbl && <text x={x + colW / 2} y={y - 6} textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#111">{lbl}</text>}
              <text x={x + colW / 2} y={padT + chartH + 17} textAnchor="middle" fontSize="11" fontWeight="700" fill="#111">{it.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
