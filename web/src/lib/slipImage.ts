import { appErr } from './errors';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** ไฟล์ที่เล็กพอและชนิดถูกต้องส่งตามเดิม ไม่ต้องบีบอัด */
const KEEP_AS_IS_BYTES = 2 * 1024 * 1024;
const MAX_EDGE = 1800;
const JPEG_QUALITY = 0.85;

/**
 * เตรียมรูปสลิปก่อนอัปโหลด: ตรวจชนิด/ว่างเปล่า และย่อรูปถ่ายใหญ่ ๆ ให้ไม่เกินเพดานของ bucket (5 MiB)
 * โยน AppError (UPL-002/003/004) เมื่อไฟล์ใช้ไม่ได้
 */
export async function prepareSlipImage(file: File): Promise<Blob> {
  if (!ALLOWED.has(file.type)) throw appErr('UPL-002', 400);
  if (file.size <= 0) throw appErr('UPL-003', 400);
  if (file.size <= KEEP_AS_IS_BYTES) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw appErr('UPL-004', 400);
  }
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw appErr('UPL-004', 400);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY);
    });
    if (!blob || blob.size <= 0) throw appErr('UPL-004', 400);
    return blob;
  } finally {
    bitmap.close();
  }
}
