import { AppSettings, BillingPayload, QuoteDraft } from '../types';
import { RenewalProposalPayload, bahtText, fmtDateTh, fmtDiffLabel, fmtMoney, num, round2, todayIso } from './math';

const FONT = '"IBM Plex Sans Thai", "Noto Sans Thai", "Sarabun", system-ui, sans-serif';

let cachedLogo: HTMLImageElement | null | undefined = undefined;
function loadBrandLogo(): Promise<HTMLImageElement | null> {
  if (cachedLogo !== undefined) return Promise.resolve(cachedLogo);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { cachedLogo = img; resolve(img); };
    img.onerror = () => { cachedLogo = null; resolve(null); };
    img.src = '/logo.jpg';
  });
}

function drawLogoBox(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, size: number) {
  drawNeoBox(ctx, x, y, size, size, '#FFFFFF', 4, 3);
  if (!img) return;
  const pad = 6;
  const avail = size - pad * 2;
  const scale = Math.min(avail / img.width, avail / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.drawImage(img, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
}

function drawNeoBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, shadow = 5, lw = 3) {
  if (shadow > 0) {
    ctx.fillStyle = '#111111';
    ctx.fillRect(x + shadow, y + shadow, w, h);
  }
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = lw;
  ctx.strokeRect(x, y, w, h);
}

export async function drawQuotationCanvas(draft: QuoteDraft, settings: AppSettings): Promise<HTMLCanvasElement> {
  const logo = await loadBrandLogo();
  const plans = draft.plans.filter((p) => p.co || num(p.prem) > 0);
  const count = Math.max(1, plans.length);
  const baselineIdx = plans.findIndex((p) => p.isBaseline);
  const hasBaseline = baselineIdx >= 0;
  const baselineTotal = hasBaseline ? round2(num(plans[baselineIdx].prem) + num(plans[baselineIdx].prb)) : 0;
  const W = 1080;
  const rows: Array<{ key: keyof QuoteDraft['plans'][number] | 'total'; label: string; fmt?: 'm0' | 'm2' | 'total' }> = [
    { key: 'cover', label: 'ชั้นประกัน' },
    { key: 'repair', label: 'ประเภทซ่อม' },
    { key: 'sumInsured', label: 'ทุนประกัน', fmt: 'm0' },
    { key: 'deductible', label: 'ค่าเสียหายส่วนแรก', fmt: 'm0' },
    { key: 'tpBody', label: 'บุคคลภายนอก (บาดเจ็บ)' },
    { key: 'tpProp', label: 'ทรัพย์สินบุคคลภายนอก' },
    { key: 'pa', label: 'อุบัติเหตุส่วนบุคคล (PA)' },
    { key: 'med', label: 'ค่ารักษาพยาบาล' },
    { key: 'bail', label: 'ประกันตัวผู้ขับขี่' },
    { key: 'prem', label: 'เบี้ยประกันภัย', fmt: 'm2' },
    { key: 'prb', label: 'เบี้ย พ.ร.บ.', fmt: 'm2' },
    { key: 'total', label: 'รวมทั้งสิ้น (บาท)', fmt: 'total' }
  ];
  const H = 310 + rows.length * 48 + (hasBaseline ? 48 : 0) + 200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFDF5';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(17,17,17,0.08)';
  for (let gx = 20; gx < W; gx += 24) for (let gy = 20; gy < H; gy += 24) ctx.fillRect(gx, gy, 2, 2);

  drawNeoBox(ctx, 36, 30, W - 72, 128, '#FFE14D', 6, 4);
  drawLogoBox(ctx, logo, 54, 44, 100);
  ctx.fillStyle = '#111';
  ctx.fillRect(172, 52, hasBaseline ? 268 : 210, 30);
  ctx.fillStyle = '#FFE14D';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText(hasBaseline ? 'ใบเสนอต่ออายุ / RENEWAL QUOTE' : 'ใบเสนอราคา / QUOTATION', 186, 72);
  ctx.fillStyle = '#111';
  ctx.font = `800 32px ${FONT}`;
  ctx.fillText('ตอบโจทย์ประกันภัย (INSURE-HUB)', 172, 118);
  ctx.font = `700 18px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(`เสนอวันที่: ${fmtDateTh(todayIso())}`, W - 62, 82);
  ctx.fillText(`ใช้ได้ถึง: ${fmtDateTh(draft.validUntil)}`, W - 62, 112);
  ctx.textAlign = 'left';

  drawNeoBox(ctx, 36, 178, W - 72, 74, '#2DE1FC', 5, 3);
  ctx.fillStyle = '#111';
  ctx.font = `800 20px ${FONT}`;
  ctx.fillText(`ลูกค้า: ${draft.custName || '-'}`, 58, 210);
  ctx.font = `700 17px ${FONT}`;
  ctx.fillText(`รถ/รายละเอียด: ${draft.vehicle || '-'}`, 58, 238);

  const tableX = 36, tableY = 276, tableW = W - 72, labelW = 280;
  const colW = (tableW - labelW) / count;
  drawNeoBox(ctx, tableX, tableY, tableW, 52, '#111111', 5, 3);
  ctx.fillStyle = '#FFE14D';
  ctx.font = `800 18px ${FONT}`;
  ctx.fillText('รายการความคุ้มครอง', tableX + 18, tableY + 33);
  plans.forEach((pl, i) => {
    const cx = tableX + labelW + i * colW;
    ctx.strokeStyle = '#FFF';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, tableY); ctx.lineTo(cx, tableY + 52); ctx.stroke();
    ctx.fillStyle = pl.isBaseline ? '#FFE14D' : '#FFF';
    ctx.font = `800 19px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(pl.co || `แผน ${i + 1}`, cx + colW / 2, tableY + 33);
  });
  ctx.textAlign = 'left';

  const totals = plans.map((pl) => round2(num(pl.prem) + num(pl.prb)));
  const candidateTotals = plans
    .filter((pl) => !hasBaseline || !pl.isBaseline)
    .map((pl) => round2(num(pl.prem) + num(pl.prb)))
    .filter((v) => v > 0);
  const minTotal = candidateTotals.length ? Math.min(...candidateTotals) : 0;
  let rowY = tableY + 52;
  rows.forEach((r, idx) => {
    const isTotal = r.fmt === 'total';
    drawNeoBox(ctx, tableX, rowY, tableW, 48, isTotal ? '#3CE39B' : idx % 2 === 0 ? '#FFFFFF' : '#FFF6CC', 0, 2.5);
    ctx.fillStyle = '#111';
    ctx.font = `${isTotal ? 800 : 700} 17px ${FONT}`;
    ctx.fillText(r.label, tableX + 16, rowY + 30);
    plans.forEach((pl, i) => {
      const cx = tableX + labelW + i * colW;
      const raw = isTotal ? num(pl.prem) + num(pl.prb) : pl[r.key as keyof QuoteDraft['plans'][number]];
      const txt = r.fmt === 'm0' ? (num(raw) > 0 ? fmtMoney(num(raw), 0) : '-') : r.fmt === 'm2' || r.fmt === 'total' ? (num(raw) > 0 ? fmtMoney(num(raw), 2) : '-') : raw ? String(raw) : '-';
      if (isTotal && (!hasBaseline || !pl.isBaseline) && minTotal > 0 && num(raw) === minTotal) {
        ctx.fillStyle = '#FFE14D';
        ctx.fillRect(cx + 2, rowY + 2, colW - 4, 44);
      }
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, rowY); ctx.lineTo(cx, rowY + 48); ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.font = `${isTotal ? '800 19px' : '700 16px'} ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(txt, cx + colW / 2, rowY + 30);
    });
    ctx.textAlign = 'left';
    rowY += 48;
  });

  if (hasBaseline) {
    drawNeoBox(ctx, tableX, rowY, tableW, 48, '#FFFFFF', 0, 2.5);
    ctx.fillStyle = '#111';
    ctx.font = `800 17px ${FONT}`;
    ctx.fillText('เทียบปีเดิม (+/-)', tableX + 16, rowY + 30);
    plans.forEach((pl, i) => {
      const cx = tableX + labelW + i * colW;
      const total = totals[i];
      if (pl.isBaseline) {
        ctx.fillStyle = '#EAE6D9';
        ctx.fillRect(cx + 2, rowY + 2, colW - 4, 44);
        ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, rowY); ctx.lineTo(cx, rowY + 48); ctx.stroke();
        ctx.fillStyle = '#111';
        ctx.font = `800 15px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('ปีเดิม (อ้างอิง)', cx + colW / 2, rowY + 30);
      } else {
        const d = round2(total - baselineTotal);
        const pct = baselineTotal > 0 ? round2((d / baselineTotal) * 100) : 0;
        const fill = d < 0 ? '#3CE39B' : d > 0 ? '#FF8DA6' : '#FFE14D';
        const label =
          Math.abs(d) < 0.005
            ? 'เท่าเดิม (0.0%)'
            : d < 0
              ? `↓ ${fmtMoney(d, 0)} บ. (${pct.toFixed(1)}%)`
              : `↑ +${fmtMoney(d, 0)} บ. (+${pct.toFixed(1)}%)`;
        ctx.fillStyle = fill;
        ctx.fillRect(cx + 2, rowY + 2, colW - 4, 44);
        ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, rowY); ctx.lineTo(cx, rowY + 48); ctx.stroke();
        ctx.fillStyle = '#111';
        ctx.font = `800 15px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(label, cx + colW / 2, rowY + 30);
      }
    });
    ctx.textAlign = 'left';
    rowY += 48;
  }

  let footY = rowY + 26;
  if (draft.notes) {
    drawNeoBox(ctx, 36, footY, W - 72, 62, '#FFFFFF', 4, 3);
    ctx.fillStyle = '#111'; ctx.font = `800 15px ${FONT}`; ctx.fillText('หมายเหตุ:', 54, footY + 24);
    ctx.font = `600 15px ${FONT}`; ctx.fillText(draft.notes.slice(0, 110), 54, footY + 46);
    footY += 78;
  }
  drawNeoBox(ctx, 36, footY, W - 72, 84, '#111111', 5, 3);
  ctx.fillStyle = '#FFE14D'; ctx.font = `800 20px ${FONT}`;
  ctx.fillText(`ผู้เสนอราคา: ${draft.agentName || settings.exec_name}`, 58, footY + 34);
  ctx.fillStyle = '#FFF'; ctx.font = `600 17px ${FONT}`;
  ctx.fillText(`เลขใบอนุญาต: ${settings.license_no || '-'}  |  โทร: ${draft.agentPhone || settings.phone || '-'}`, 58, footY + 62);
  return canvas;
}

export async function drawRenewalComparisonCanvas(
  payload: RenewalProposalPayload,
  settings: AppSettings
): Promise<HTMLCanvasElement> {
  const logo = await loadBrandLogo();
  const c = payload.comparison;
  const rows: Array<{ label: string; oldTxt: string; newTxt: string; isTotal?: boolean }> = [
    { label: 'บริษัทประกัน', oldTxt: payload.oldCo || '-', newTxt: payload.newCo || '-' },
    {
      label: 'ชั้น / ประเภทซ่อม',
      oldTxt: `${payload.oldCover || '-'}${payload.oldRepair ? ` (${payload.oldRepair})` : ''}`,
      newTxt: `${payload.newCover || '-'}${payload.newRepair ? ` (${payload.newRepair})` : ''}`
    },
    { label: 'ทุนซ่อม / ทรัพย์สิน', oldTxt: payload.oldAsset || '-', newTxt: payload.newAsset || '-' },
    { label: 'เบี้ยประกันภัย', oldTxt: `${fmtMoney(c.oldPrem, 2)} บ.`, newTxt: `${fmtMoney(c.newPrem, 2)} บ.` }
  ];
  if (c.oldDisc > 0 || c.newDisc > 0) {
    rows.push({
      label: 'ส่วนลดเบี้ย',
      oldTxt: c.oldDisc > 0 ? `-${fmtMoney(c.oldDisc, 2)} บ.` : '-',
      newTxt: c.newDisc > 0 ? `-${fmtMoney(c.newDisc, 2)} บ.` : '-'
    });
  }
  rows.push({
    label: 'ยอดสุทธิหลังส่วนลด',
    oldTxt: `${fmtMoney(c.oldNetPay, 2)} บ.`,
    newTxt: `${fmtMoney(c.newNetPay, 2)} บ.`
  });
  if (payload.includePrb) {
    rows.push({
      label: 'เบี้ย พ.ร.บ.',
      oldTxt: `${fmtMoney(c.oldPrbPrem, 2)} บ.`,
      newTxt: `${fmtMoney(c.newPrbPrem, 2)} บ.`
    });
  }
  rows.push({
    label: payload.includePrb ? 'รวมทั้งสิ้น (ประกัน + พ.ร.บ.)' : 'รวมที่ลูกค้าจ่ายจริง',
    oldTxt: `${fmtMoney(c.oldGrandTotal, 2)} บ.`,
    newTxt: `${fmtMoney(c.newGrandTotal, 2)} บ.`,
    isTotal: true
  });

  const W = 980;
  const H = 430 + rows.length * 52 + (payload.note.trim() ? 84 : 0) + 120;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFDF5';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(17,17,17,0.08)';
  for (let gx = 20; gx < W; gx += 24) for (let gy = 20; gy < H; gy += 24) ctx.fillRect(gx, gy, 2, 2);

  drawNeoBox(ctx, 36, 30, W - 72, 126, '#FFE14D', 6, 4);
  drawLogoBox(ctx, logo, 54, 43, 100);
  ctx.fillStyle = '#111';
  ctx.fillRect(172, 50, 290, 30);
  ctx.fillStyle = '#FFE14D';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText('ใบเสนอต่ออายุ / RENEWAL PROPOSAL', 186, 70);
  ctx.fillStyle = '#111';
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText('ตอบโจทย์ประกันภัย (INSURE-HUB)', 172, 116);
  ctx.textAlign = 'right';
  ctx.font = `700 17px ${FONT}`;
  ctx.fillText(`เสนอวันที่: ${fmtDateTh(todayIso())}`, W - 58, 78);
  ctx.fillText(`ยืนยันราคาถึง: ${fmtDateTh(payload.validUntil)}`, W - 58, 108);
  ctx.textAlign = 'left';

  drawNeoBox(ctx, 36, 176, W - 72, 82, '#2DE1FC', 5, 3);
  ctx.fillStyle = '#111';
  ctx.font = `800 20px ${FONT}`;
  ctx.fillText(`เรียน: คุณ${payload.custName || '-'}`, 56, 208);
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText(
    `รถ/รายการ: ${payload.vehicle || '-'}   |   รอบคุ้มครองใหม่: ${fmtDateTh(payload.newSd)} – ${fmtDateTh(payload.newEd)}`,
    56,
    238
  );

  const diffFill = c.grandDiff < -0.005 ? '#3CE39B' : c.grandDiff > 0.005 ? '#FF8DA6' : '#FFE14D';
  drawNeoBox(ctx, 36, 278, W - 72, 80, diffFill, 5, 3);
  ctx.fillStyle = '#111';
  ctx.font = `700 17px ${FONT}`;
  ctx.fillText(
    `ยอดปีเดิม ${fmtMoney(c.oldGrandTotal, 2)} บ.  →  ปีใหม่ ${fmtMoney(c.newGrandTotal, 2)} บ.`,
    56,
    312
  );
  ctx.font = `800 22px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(fmtDiffLabel(c.grandDiff, c.grandPct), W - 56, 325);
  ctx.textAlign = 'left';

  const tx = 36, ty = 378, tw = W - 72, labelW = 300, colW = (tw - labelW) / 2;
  drawNeoBox(ctx, tx, ty, tw, 50, '#111111', 5, 3);
  ctx.fillStyle = '#FFE14D';
  ctx.font = `800 18px ${FONT}`;
  ctx.fillText('รายการเปรียบเทียบ', tx + 18, ty + 32);
  ctx.strokeStyle = '#FFF'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(tx + labelW, ty); ctx.lineTo(tx + labelW, ty + 50); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(tx + labelW + colW, ty); ctx.lineTo(tx + labelW + colW, ty + 50); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFF';
  ctx.fillText('ปีเดิม', tx + labelW + colW / 2, ty + 32);
  ctx.fillStyle = '#FFE14D';
  ctx.fillText('ข้อเสนอต่ออายุใหม่', tx + labelW + colW * 1.5, ty + 32);
  ctx.textAlign = 'left';

  let ry = ty + 50;
  rows.forEach((r, idx) => {
    drawNeoBox(ctx, tx, ry, tw, 52, r.isTotal ? '#FFE14D' : idx % 2 === 0 ? '#FFFFFF' : '#FFF6CC', 0, 2.5);
    ctx.fillStyle = '#111';
    ctx.font = `${r.isTotal ? 800 : 700} 17px ${FONT}`;
    ctx.fillText(r.label, tx + 18, ry + 32);
    ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(tx + labelW, ry); ctx.lineTo(tx + labelW, ry + 52); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tx + labelW + colW, ry); ctx.lineTo(tx + labelW + colW, ry + 52); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = `${r.isTotal ? 800 : 700} 17px ${FONT}`;
    ctx.fillText(r.oldTxt, tx + labelW + colW / 2, ry + 32);
    ctx.font = `${r.isTotal ? 800 : 700} ${r.isTotal ? 19 : 17}px ${FONT}`;
    ctx.fillText(r.newTxt, tx + labelW + colW * 1.5, ry + 32);
    ctx.textAlign = 'left';
    ry += 52;
  });

  let fy = ry + 26;
  if (payload.note.trim()) {
    drawNeoBox(ctx, 36, fy, W - 72, 64, '#FFFFFF', 4, 3);
    ctx.fillStyle = '#111';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillText('หมายเหตุ:', 54, fy + 25);
    ctx.font = `600 15px ${FONT}`;
    ctx.fillText(payload.note.trim().slice(0, 100), 54, fy + 48);
    fy += 82;
  }

  drawNeoBox(ctx, 36, fy, W - 72, 82, '#111111', 5, 3);
  ctx.fillStyle = '#FFE14D';
  ctx.font = `800 20px ${FONT}`;
  ctx.fillText(`ผู้เสนอราคา: ${payload.agentName || settings.exec_name}`, 56, fy + 33);
  ctx.fillStyle = '#FFF';
  ctx.font = `600 17px ${FONT}`;
  ctx.fillText(
    `เลขใบอนุญาต: ${settings.license_no || '-'}  |  โทร: ${payload.agentPhone || settings.phone || '-'}`,
    56,
    fy + 61
  );
  return canvas;
}

function truncText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  const s = String(text ?? '');
  if (ctx.measureText(s).width <= maxW) return s;
  let out = s;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export async function drawBillingCanvas(bill: BillingPayload, settings: AppSettings): Promise<HTMLCanvasElement> {
  const logo = await loadBrandLogo();
  const items = bill.items || [];
  const NAVY = '#0B2545';
  const TEAL = '#0E8A7C';
  const TEAL_SOFT = '#EEF6F5';
  const SLATE_BG = '#F8FAFC';
  const BORDER = '#CBD5E1';
  const TEXT_MAIN = '#0F172A';
  const TEXT_MUTED = '#475569';

  const W = 1040;
  const M = 48; // horizontal margin
  const CW = W - M * 2; // 944px content width
  const rowH = 62;
  const displayRows = Math.max(3, items.length);
  const tableTop = 344;
  const tableHeadH = 44;
  const tableBodyH = displayRows * rowH;
  const bahtRowH = 44;
  const afterTableY = tableTop + tableHeadH + tableBodyH + bahtRowH;
  const payBoxH = 166;
  const sigTop = afterTableY + 26 + payBoxH + 46;
  const H = sigTop + 128 + 56;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Clean white formal paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Outer document subtle border
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, W - 36, H - 36);

  // Brand top accent bar (Navy + Teal matching /logo.jpg)
  ctx.fillStyle = NAVY;
  ctx.fillRect(18, 18, W - 36, 12);
  ctx.fillStyle = TEAL;
  ctx.fillRect(18, 30, W - 36, 4);

  // Header Left: Logo + Company Name + Executive details
  const logoSize = 98;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(M, 56, logoSize, logoSize);
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(M, 56, logoSize, logoSize);
  if (logo) {
    const pad = 6;
    const avail = logoSize - pad * 2;
    const scale = Math.min(avail / logo.width, avail / logo.height);
    const dw = logo.width * scale;
    const dh = logo.height * scale;
    ctx.drawImage(logo, M + (logoSize - dw) / 2, 56 + (logoSize - dh) / 2, dw, dh);
  }

  const brandX = M + logoSize + 20;
  ctx.textAlign = 'left';
  ctx.fillStyle = NAVY;
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText('ตอบโจทย์ประกันภัย', brandX, 88);
  ctx.fillStyle = TEAL;
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText('INSURE-HUB  •  ศูนย์บริหารงานประกันภัยครบวงจร', brandX, 112);
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `600 14.5px ${FONT}`;
  ctx.fillText(truncText(ctx, `ผู้บริหารงาน: ${settings.exec_name || '-'}`, 430), brandX, 134);
  ctx.fillText(
    truncText(ctx, `เลขที่ใบอนุญาต: ${settings.license_no || '-'}  |  โทร: ${settings.phone || '-'}`, 430),
    brandX,
    154
  );

  // Header Right: Formal Title & Document Meta Card
  const metaW = 304;
  const metaX = W - M - metaW;
  ctx.fillStyle = NAVY;
  ctx.fillRect(metaX, 56, metaW, 44);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 20px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('ใบวางบิล / BILLING NOTE', metaX + metaW / 2, 85);

  ctx.fillStyle = SLATE_BG;
  ctx.fillRect(metaX, 100, metaW, 92);
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(metaX, 100, metaW, 92);

  ctx.textAlign = 'left';
  ctx.font = `600 13.5px ${FONT}`;
  ctx.fillStyle = TEXT_MUTED;
  ctx.fillText('ต้นฉบับ / ORIGINAL', metaX + 14, 120);
  ctx.fillStyle = TEXT_MUTED;
  ctx.fillText('เลขที่เอกสาร:', metaX + 14, 144);
  ctx.fillText('วันที่ออกเอกสาร:', metaX + 14, 165);
  ctx.fillText('ครบกำหนดชำระ:', metaX + 14, 185);

  ctx.textAlign = 'right';
  ctx.fillStyle = NAVY;
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText(bill.billNo || '-', metaX + metaW - 14, 144);
  ctx.font = `700 14px ${FONT}`;
  ctx.fillStyle = TEXT_MAIN;
  ctx.fillText(fmtDateTh(bill.date), metaX + metaW - 14, 165);
  ctx.fillStyle = '#B91C1C';
  ctx.fillText(fmtDateTh(bill.dueDate), metaX + metaW - 14, 185);
  ctx.textAlign = 'left';

  // Horizontal divider under header
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(M, 212);
  ctx.lineTo(W - M, 212);
  ctx.stroke();

  // Customer Information Card
  const custY = 230;
  const custH = 92;
  ctx.fillStyle = SLATE_BG;
  ctx.fillRect(M, custY, CW, custH);
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(M, custY, CW, custH);
  ctx.fillStyle = NAVY;
  ctx.fillRect(M, custY, 6, custH);

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `700 13.5px ${FONT}`;
  ctx.fillText('ข้อมูลลูกค้า / BILL TO', M + 22, custY + 25);
  ctx.fillStyle = TEXT_MAIN;
  ctx.font = `800 20px ${FONT}`;
  ctx.fillText(truncText(ctx, `เรียน  คุณ${bill.customerName || '-'}`, 560), M + 22, custY + 54);
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `600 15px ${FONT}`;
  ctx.fillText(`เบอร์โทรศัพท์: ${bill.customerPhone || '-'}`, M + 22, custY + 78);

  // Right side of customer box
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(W - M - 260, custY + 14);
  ctx.lineTo(W - M - 260, custY + custH - 14);
  ctx.stroke();

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `600 14px ${FONT}`;
  ctx.fillText('จำนวนรายการ:', W - M - 238, custY + 38);
  ctx.fillText('สถานะเอกสาร:', W - M - 238, custY + 66);
  ctx.textAlign = 'right';
  ctx.fillStyle = NAVY;
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText(`${items.length} รายการ`, W - M - 20, custY + 38);
  ctx.fillStyle = TEAL;
  ctx.fillText('แจ้งยอดรอชำระ', W - M - 20, custY + 66);
  ctx.textAlign = 'left';

  // Formal Line-Items Table
  const colNoX = M;
  const colNoW = 58;
  const colNetW = 160;
  const colDiscW = 128;
  const colAmtW = 148;
  const colDescX = colNoX + colNoW;
  const colDescW = CW - colNoW - colAmtW - colDiscW - colNetW;
  const colAmtX = colDescX + colDescW;
  const colDiscX = colAmtX + colAmtW;
  const colNetX = colDiscX + colDiscW;

  // Table header
  ctx.fillStyle = NAVY;
  ctx.fillRect(M, tableTop, CW, tableHeadH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 14.5px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('ลำดับ', colNoX + colNoW / 2, tableTop + 28);
  ctx.textAlign = 'left';
  ctx.fillText('รายการกรมธรรม์ / รายละเอียด', colDescX + 14, tableTop + 28);
  ctx.textAlign = 'right';
  ctx.fillText('ยอดเบี้ยค้าง (บาท)', colAmtX + colAmtW - 14, tableTop + 28);
  ctx.fillText('ส่วนลด (บาท)', colDiscX + colDiscW - 14, tableTop + 28);
  ctx.fillText('จำนวนเงินสุทธิ (บาท)', colNetX + colNetW - 14, tableTop + 28);
  ctx.textAlign = 'left';

  // Table rows (minimum 3 visual rows for balanced formal proportions)
  let ry = tableTop + tableHeadH;
  for (let idx = 0; idx < displayRows; idx++) {
    const it = items[idx];
    ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : SLATE_BG;
    ctx.fillRect(M, ry, CW, rowH);
    ctx.strokeStyle = BORDER;
    ctx.lineWidth = 1;
    ctx.strokeRect(M, ry, CW, rowH);

    // Column vertical lines
    [colDescX, colAmtX, colDiscX, colNetX].forEach((vx) => {
      ctx.beginPath();
      ctx.moveTo(vx, ry);
      ctx.lineTo(vx, ry + rowH);
      ctx.stroke();
    });

    if (it) {
      ctx.fillStyle = TEXT_MAIN;
      ctx.font = `700 15px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(idx + 1), colNoX + colNoW / 2, ry + 36);

      ctx.textAlign = 'left';
      // PRB hides policy number per business specification
      const title = it.type === 'พ.ร.บ.'
        ? `พ.ร.บ. ${it.coName}`
        : `${it.type} ${it.coName}${it.pno ? ` (${it.pno})` : ''}`;
      const sub = [it.plate ? `ทะเบียน ${it.plate}` : '', it.ed ? `คุ้มครองถึง ${fmtDateTh(it.ed)}` : '']
        .filter(Boolean)
        .join('  •  ');
      ctx.fillStyle = TEXT_MAIN;
      ctx.font = `700 15.5px ${FONT}`;
      ctx.fillText(truncText(ctx, title, colDescW - 24), colDescX + 14, ry + 27);
      ctx.fillStyle = TEXT_MUTED;
      ctx.font = `500 13px ${FONT}`;
      ctx.fillText(truncText(ctx, sub || '-', colDescW - 24), colDescX + 14, ry + 48);

      ctx.textAlign = 'right';
      ctx.fillStyle = TEXT_MAIN;
      ctx.font = `600 15px ${FONT}`;
      ctx.fillText(fmtMoney(it.amount, 2), colAmtX + colAmtW - 14, ry + 36);
      ctx.fillStyle = it.discount > 0 ? '#0F766E' : TEXT_MUTED;
      ctx.fillText(it.discount > 0 ? `-${fmtMoney(it.discount, 2)}` : '-', colDiscX + colDiscW - 14, ry + 36);
      ctx.fillStyle = NAVY;
      ctx.font = `800 16px ${FONT}`;
      ctx.fillText(fmtMoney(it.net, 2), colNetX + colNetW - 14, ry + 36);
      ctx.textAlign = 'left';
    }
    ry += rowH;
  }

  // Thai Baht wording bar under table
  ctx.fillStyle = TEAL_SOFT;
  ctx.fillRect(M, ry, CW, bahtRowH);
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(M, ry, CW, bahtRowH);
  ctx.fillStyle = TEAL;
  ctx.font = `700 14.5px ${FONT}`;
  ctx.fillText('ตัวอักษร (THAI BAHT):', M + 16, ry + 28);
  ctx.fillStyle = NAVY;
  ctx.font = `800 15.5px ${FONT}`;
  ctx.fillText(truncText(ctx, `( ${bahtText(bill.grandTotal)} )`, CW - 210), M + 190, ry + 28);

  // Payment Info (Left) & Totals Summary (Right)
  const boxY = afterTableY + 26;
  const payW = 516;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(M, boxY, payW, payBoxH);
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(M, boxY, payW, payBoxH);
  ctx.fillStyle = TEAL;
  ctx.fillRect(M, boxY, payW, 34);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 14.5px ${FONT}`;
  ctx.fillText('ช่องทางการชำระเงิน / PAYMENT DETAILS', M + 16, boxY + 23);

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `600 14px ${FONT}`;
  ctx.fillText('ธนาคาร / ช่องทาง:', M + 16, boxY + 62);
  ctx.fillText('เลขที่บัญชี:', M + 16, boxY + 91);
  ctx.fillText('ชื่อบัญชี:', M + 16, boxY + 119);
  ctx.fillText('หมายเหตุ:', M + 16, boxY + 146);

  ctx.fillStyle = TEXT_MAIN;
  ctx.font = `700 14.5px ${FONT}`;
  ctx.fillText(truncText(ctx, bill.payeeBank || settings.payee_bank || '-', payW - 160), M + 144, boxY + 62);
  ctx.fillStyle = NAVY;
  ctx.font = `800 18px ${FONT}`;
  ctx.fillText(truncText(ctx, bill.payeeAcc || settings.payee_acc || '-', payW - 160), M + 144, boxY + 92);
  ctx.fillStyle = TEXT_MAIN;
  ctx.font = `700 14.5px ${FONT}`;
  ctx.fillText(truncText(ctx, bill.payeeName || settings.payee_name || '-', payW - 160), M + 144, boxY + 119);
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 13.5px ${FONT}`;
  ctx.fillText(truncText(ctx, bill.note || 'กรุณาส่งหลักฐานการโอนเงินเพื่อยืนยันการชำระ', payW - 160), M + 144, boxY + 146);

  // Totals Summary Box (Right)
  const sumW = 404;
  const sumX = W - M - sumW;
  ctx.fillStyle = SLATE_BG;
  ctx.fillRect(sumX, boxY, sumW, payBoxH);
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(sumX, boxY, sumW, payBoxH);

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `600 15px ${FONT}`;
  ctx.fillText('รวมก่อนหักส่วนลดท้ายบิล', sumX + 18, boxY + 38);
  ctx.fillText('ส่วนลดท้ายบิล', sumX + 18, boxY + 72);
  ctx.textAlign = 'right';
  ctx.fillStyle = TEXT_MAIN;
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText(`${fmtMoney(bill.subtotal, 2)} บาท`, sumX + sumW - 18, boxY + 38);
  ctx.fillStyle = bill.extraDiscAmt > 0 ? '#0F766E' : TEXT_MUTED;
  ctx.fillText(bill.extraDiscAmt > 0 ? `-${fmtMoney(bill.extraDiscAmt, 2)} บาท` : '0.00 บาท', sumX + sumW - 18, boxY + 72);

  // Highlighted Grand Total bar
  ctx.fillStyle = NAVY;
  ctx.fillRect(sumX, boxY + 94, sumW, payBoxH - 94);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#E2E8F0';
  ctx.font = `700 15.5px ${FONT}`;
  ctx.fillText('ยอดสุทธิที่ต้องชำระ', sumX + 18, boxY + 126);
  ctx.font = `500 12px ${FONT}`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('NET TOTAL DUE', sumX + 18, boxY + 148);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 24px ${FONT}`;
  ctx.fillText(`${fmtMoney(bill.grandTotal, 2)} บาท`, sumX + sumW - 18, boxY + 139);
  ctx.textAlign = 'left';

  // Signature Section (2 balanced columns)
  const sigColW = 360;
  const sigLeftX = M + 40;
  const sigRightX = W - M - 40 - sigColW;

  const drawSigBlock = (x: number, title: string, nameLine: string, dateLine: string) => {
    ctx.textAlign = 'center';
    ctx.fillStyle = TEXT_MAIN;
    ctx.font = `700 14.5px ${FONT}`;
    ctx.fillText(title, x + sigColW / 2, sigTop + 20);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x + 28, sigTop + 68);
    ctx.lineTo(x + sigColW - 28, sigTop + 68);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = TEXT_MAIN;
    ctx.font = `600 14px ${FONT}`;
    ctx.fillText(nameLine, x + sigColW / 2, sigTop + 92);
    ctx.fillStyle = TEXT_MUTED;
    ctx.font = `500 13.5px ${FONT}`;
    ctx.fillText(dateLine, x + sigColW / 2, sigTop + 114);
    ctx.textAlign = 'left';
  };

  drawSigBlock(sigLeftX, 'ผู้รับวางบิล / ลูกค้า', `( ................................................ )`, 'วันที่ ........ / ........ / ............');
  drawSigBlock(
    sigRightX,
    'ผู้วางบิล / ผู้มีอำนาจลงนาม',
    `( ${settings.exec_name || 'คุณขจรศักดิ์ เอื้อเฟื้อ'} )`,
    `วันที่ ${fmtDateTh(bill.date)}`
  );

  // Formal Footer
  const footerLineY = H - 56;
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(M, footerLineY);
  ctx.lineTo(W - M, footerLineY);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = `500 12.5px ${FONT}`;
  ctx.fillText(
    'เอกสารนี้ออกโดยระบบ ตอบโจทย์ประกันภัย (INSURE-HUB)  •  กรุณาตรวจสอบรายการและยอดชำระก่อนดำเนินการโอนเงิน',
    W / 2,
    footerLineY + 23
  );
  ctx.textAlign = 'left';

  return canvas;
}
