/**
 * บันทึกภาพ QR เป็นไฟล์ PNG (พื้นขาว มีขอบ) เพื่อให้เปิดสแกนจากแกลเลอรีในแอปธนาคารได้
 * - PromptPay provider อาจส่ง QR เป็น SVG → แปลงเป็น PNG เพื่อให้แอปธนาคารอ่านจากแกลเลอรีได้
 * - ถ้า canvas ใช้ไม่ได้ (เช่น รูปข้ามโดเมน) จะ fallback ดาวน์โหลดไฟล์ต้นฉบับ
 */

const OUT_SIZE = 720;
const PADDING = 48;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('QR_IMAGE_LOAD_FAILED'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('QR_PNG_FAILED'));
    }, 'image/png');
  });
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function renderPng(src: string): Promise<Blob> {
  const img = await loadImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = OUT_SIZE;
  canvas.height = OUT_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('QR_CANVAS_UNAVAILABLE');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, OUT_SIZE, OUT_SIZE);
  // SVG ที่ไม่มีขนาดในตัวจะได้ naturalWidth 0 → ใช้พื้นที่เต็มช่อง
  const inner = OUT_SIZE - PADDING * 2;
  const w = img.naturalWidth || inner;
  const h = img.naturalHeight || inner;
  const scale = Math.min(inner / w, inner / h);
  const dw = w * scale;
  const dh = h * scale;
  ctx.imageSmoothingEnabled = false; // QR ต้องคมชัด
  ctx.drawImage(img, (OUT_SIZE - dw) / 2, (OUT_SIZE - dh) / 2, dw, dh);
  return canvasToBlob(canvas);
}

/** ชื่อไฟล์ปลอดภัยสำหรับทุกระบบ เช่น promptpay-300baht-chrg_test_abc.png */
export function qrFilename(parts: { amountThb: number; ref?: string | null }): string {
  const ref = (parts.ref || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  const amount = Math.round(parts.amountThb);
  return `promptpay-${amount}baht${ref ? `-${ref}` : ''}.png`;
}

/** คืน true เมื่อบันทึกเป็น PNG สำเร็จ, false เมื่อใช้ fallback (ไฟล์ต้นฉบับ) */
export async function downloadQrImage(src: string, filename: string): Promise<boolean> {
  try {
    saveBlob(await renderPng(src), filename);
    return true;
  } catch {
    // fallback: ดาวน์โหลดไฟล์ต้นฉบับ (data/blob URL ทำได้เสมอ, URL ข้ามโดเมนต้องพึ่ง CORS)
    const res = await fetch(src);
    if (!res.ok) throw new Error('QR_DOWNLOAD_FAILED');
    const blob = await res.blob();
    const ext = blob.type.includes('svg') ? 'svg' : blob.type.includes('jpeg') ? 'jpg' : 'png';
    saveBlob(blob, filename.replace(/\.png$/, `.${ext}`));
    return false;
  }
}

