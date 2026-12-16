/** Client-side image normalize: accept any image/*, store smallest practical format, keep animation. */

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

/** Manga strip: cap width only (never shrink just because the strip is tall). */
export const MANGA_MAX_WIDTH = 1200;
/** Manga strip: max height per stored file; taller sources are sliced. */
export const MANGA_MAX_SLICE_HEIGHT = 2400;
/** Soft target bytes per slice; quality stays ≥ 0.8 (do not crush further). */
export const MANGA_SLICE_MAX_BYTES = 1_400_000;
const MANGA_MIN_QUALITY = 0.8;

export type OptimizeImageOptions = {
  /** Longest edge after resize (static only). Default 1600 — covers/avatars, not manga strips */
  maxEdge?: number;
  /** Optional independent width cap, used for portrait cover thumbnails. */
  maxWidth?: number;
  /** Soft target size; quality steps down until under this when possible */
  maxBytes?: number;
  /** Starting quality for lossy encode (0–1). Default 0.82 */
  quality?: number;
};

export type OptimizedImage = {
  blob: Blob;
  dataUrl: string;
  mime: 'image/webp' | 'image/jpeg' | 'image/png' | 'image/gif';
  animated: boolean;
  width: number;
  height: number;
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
    };
    reader.onerror = () => reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
    reader.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), type, quality);
  });
}

/** GIF with >1 image descriptor, or WebP with ANIM/ANMF chunk */
export async function detectAnimatedImage(file: Blob): Promise<boolean> {
  const probeSize = Math.min(file.size, 1024 * 1024);
  const buf = new Uint8Array(await file.slice(0, probeSize).arrayBuffer());
  if (buf.length < 12) return false;

  const isGif =
    file.type === 'image/gif'
    || (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46);
  if (isGif) {
    let frames = 0;
    for (let i = 0; i < buf.length; i += 1) {
      if (buf[i] === 0x2c) frames += 1;
      if (frames > 1) return true;
    }
    return false;
  }

  const isWebp =
    file.type === 'image/webp'
    || (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
      && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50);
  if (isWebp) {
    const text = new TextDecoder('latin1').decode(buf);
    return text.includes('ANIM') || text.includes('ANMF');
  }

  return false;
}

function supportsWebpEncode(): boolean {
  try {
    return document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

async function encodeCanvasLossy(
  canvas: HTMLCanvasElement,
  quality: number,
  maxBytes: number,
  minQuality = 0.45,
): Promise<{ blob: Blob; mime: OptimizedImage['mime'] }> {
  const canWebp = supportsWebpEncode();
  const qualities = [quality, 0.8, 0.75, 0.65, 0.55, 0.45]
    .filter((q) => q >= minQuality)
    .filter((q, i, arr) => arr.indexOf(q) === i);

  let best: { blob: Blob; mime: OptimizedImage['mime'] } | null = null;

  for (const q of qualities) {
    const candidates: { blob: Blob; mime: OptimizedImage['mime'] }[] = [];
    if (canWebp) {
      const webp = await canvasToBlob(canvas, 'image/webp', q);
      if (webp) candidates.push({ blob: webp, mime: 'image/webp' });
    }
    const jpeg = await canvasToBlob(canvas, 'image/jpeg', q);
    if (jpeg) candidates.push({ blob: jpeg, mime: 'image/jpeg' });

    if (!candidates.length) continue;
    candidates.sort((a, b) => a.blob.size - b.blob.size);
    const pick = candidates[0];
    if (!best || pick.blob.size < best.blob.size) best = pick;
    if (pick.blob.size <= maxBytes) break;
  }

  if (!best) throw new Error('ไม่สามารถแปลงรูปได้');
  return best;
}

async function encodeStatic(
  file: Blob,
  maxEdge: number,
  quality: number,
  maxBytes: number,
  maxWidth?: number,
): Promise<{ blob: Blob; mime: OptimizedImage['mime']; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const srcW = bitmap.width;
  const srcH = bitmap.height;

  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH), maxWidth ? maxWidth / srcW : 1);
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('ไม่สามารถประมวลผลรูปได้');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const best = await encodeCanvasLossy(canvas, quality, maxBytes);
  return { ...best, width, height };
}

async function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('อ่านรูปไม่ได้');
  }
}

function sliceFileName(fileName: string, index: number, total: number): string {
  if (total <= 1) return fileName;
  const base = fileName.replace(/\.[^.]+$/, '') || fileName;
  return `${base}_s${String(index + 1).padStart(2, '0')}.webp`;
}

/**
 * Manga / webtoon page prepare:
 * - Scale by width only (cap {@link MANGA_MAX_WIDTH}, never upscale, never shrink for height)
 * - Slice tall strips into files of height ≤ {@link MANGA_MAX_SLICE_HEIGHT}
 * - Draw each slice onto its own small canvas (Safari ~16.7M px canvas limit)
 */
export async function optimizeMangaStripFile(
  file: File,
  options?: { maxWidth?: number; maxSliceHeight?: number; maxBytes?: number; quality?: number },
): Promise<OptimizedImage[]> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif)$/i.test(file.name)) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพ (JPEG, PNG, WebP, GIF, …)');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('ไฟล์ใหญ่เกินไป (สูงสุด 25MB)');
  }

  const animated = await detectAnimatedImage(file);
  if (animated) {
    // Keep animation as a single asset (no slice / flatten)
    const one = await optimizeImageFile(file, {
      maxEdge: options?.maxWidth ?? MANGA_MAX_WIDTH,
      maxBytes: (options?.maxBytes ?? MANGA_SLICE_MAX_BYTES) * 2,
      quality: options?.quality ?? 0.82,
    });
    return [one];
  }

  const maxWidth = options?.maxWidth ?? MANGA_MAX_WIDTH;
  const maxSliceHeight = options?.maxSliceHeight ?? MANGA_MAX_SLICE_HEIGHT;
  const maxBytes = options?.maxBytes ?? MANGA_SLICE_MAX_BYTES;
  const quality = options?.quality ?? 0.82;

  const img = await loadImageElement(file);
  const objectUrl = img.src;
  try {
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    if (!srcW || !srcH) throw new Error('อ่านขนาดรูปไม่ได้');

    const scale = Math.min(1, maxWidth / srcW);
    const outW = Math.max(1, Math.round(srcW * scale));
    // Source-space step so each output slice is ≤ maxSliceHeight after scale
    const srcStep = Math.max(1, Math.floor(maxSliceHeight / scale));

    const slices: OptimizedImage[] = [];
    let srcY = 0;
    const planned: Array<{ sy: number; sh: number }> = [];
    while (srcY < srcH) {
      const sh = Math.min(srcStep, srcH - srcY);
      planned.push({ sy: srcY, sh });
      srcY += sh;
    }

    for (const part of planned) {
      const outH = Math.max(1, Math.round(part.sh * scale));
      // Guard Safari canvas area (~16.7M px): 1200×2400 is fine; never allocate full strip
      if (outW * outH > 16_000_000) {
        throw new Error('ท่อนภาพใหญ่เกินขีดจำกัดของเบราว์เซอร์');
      }
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('ไม่สามารถประมวลผลรูปได้');
      // Crop in source pixels → draw only this slice (do not paint the full strip)
      ctx.drawImage(img, 0, part.sy, srcW, part.sh, 0, 0, outW, outH);

      const encoded = await encodeCanvasLossy(canvas, quality, maxBytes, MANGA_MIN_QUALITY);
      const dataUrl = await blobToDataUrl(encoded.blob);
      slices.push({
        blob: encoded.blob,
        dataUrl,
        mime: encoded.mime,
        animated: false,
        width: outW,
        height: outH,
      });
    }

    return slices;
  } finally {
    URL.revokeObjectURL(objectUrl);
    img.src = '';
  }
}

/**
 * Accept any image/* upload, then:
 * - animated GIF/WebP → keep animation (store original, capped by size)
 * - static → resize + pick smallest of WebP/JPEG
 */
export async function optimizeImageFile(
  file: File,
  options: OptimizeImageOptions = {},
): Promise<OptimizedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพ (JPEG, PNG, WebP, GIF, …)');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('ไฟล์ใหญ่เกินไป (สูงสุด 12MB)');
  }

  const maxEdge = options.maxEdge ?? 1600;
  const maxBytes = options.maxBytes ?? 900_000;
  const quality = options.quality ?? 0.82;
  const animated = await detectAnimatedImage(file);

  if (animated) {
    // Canvas would flatten frames — keep animated original (already often small as GIF/WebP)
    if (file.size > maxBytes * 2) {
      throw new Error('ภาพเคลื่อนไหวใหญ่เกินไป กรุณาใช้ไฟล์ที่เล็กกว่า');
    }
    const mime = (file.type === 'image/gif' || file.type === 'image/webp'
      ? file.type
      : 'image/gif') as OptimizedImage['mime'];
    const blob = file.slice(0, file.size, mime);
    const dataUrl = await blobToDataUrl(blob);
    let width = 0;
    let height = 0;
    try {
      const bmp = await createImageBitmap(file);
      width = bmp.width;
      height = bmp.height;
      bmp.close();
    } catch {
      /* ignore */
    }
    return { blob, dataUrl, mime, animated: true, width, height };
  }

  const encoded = await encodeStatic(file, maxEdge, quality, maxBytes, options.maxWidth);
  const dataUrl = await blobToDataUrl(encoded.blob);
  return {
    blob: encoded.blob,
    dataUrl,
    mime: encoded.mime,
    animated: false,
    width: encoded.width,
    height: encoded.height,
  };
}

export { blobToDataUrl, sliceFileName };
