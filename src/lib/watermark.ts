import { fmtDateTh, todayIso } from './math';

export interface ProcessedFile {
  blob: Blob;
  fileName: string;
  mimeType: string;
  size: number;
  watermarked: boolean;
}

/**
 * Compress image before uploading to Supabase Private Storage.
 * Optionally applies a diagonal PDPA watermark (ideal for ID card copies).
 */
export async function processUploadFile(
  file: File,
  options: { maxSide?: number; quality?: number; watermark?: boolean; watermarkText?: string } = {}
): Promise<ProcessedFile> {
  const maxSide = options.maxSide ?? 1400;
  const quality = options.quality ?? 0.8;

  if (!file.type.startsWith('image/')) {
    return {
      blob: file,
      fileName: file.name,
      mimeType: file.type || 'application/pdf',
      size: file.size,
      watermarked: false
    };
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ไม่สามารถเปิดไฟล์ภาพได้'));
    el.src = dataUrl;
  });

  let w = img.width;
  let h = img.height;
  if (w > maxSide || h > maxSide) {
    if (w >= h) { h = Math.round((h * maxSide) / w); w = maxSide; }
    else { w = Math.round((w * maxSide) / h); h = maxSide; }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);

  if (options.watermark) {
    const text = options.watermarkText || `ใช้เพื่อทำประกันภัยเท่านั้น • ${fmtDateTh(todayIso())}`;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 6);
    const fontSize = Math.max(20, Math.round(Math.min(w, h) * 0.055));
    ctx.font = `800 ${fontSize}px "IBM Plex Sans Thai", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(200, 0, 0, 0.32)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 3;

    for (let y = -h; y <= h; y += fontSize * 3.4) {
      ctx.strokeText(text, 0, y);
      ctx.fillText(text, 0, y);
    }
    ctx.restore();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('แปลงไฟล์ภาพไม่สำเร็จ'))),
      'image/jpeg',
      quality
    );
  });

  return {
    blob,
    fileName: file.name.replace(/\.[^.]+$/, '') + '.jpg',
    mimeType: 'image/jpeg',
    size: blob.size,
    watermarked: Boolean(options.watermark)
  };
}
