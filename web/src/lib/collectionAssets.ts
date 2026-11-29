import { optimizeImageFile } from './optimizeImage';

const ALLOWED = new Set(['image/png', 'image/webp', 'image/jpeg']);

function sniffImageMime(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
  ) return 'image/png';
  if (
    bytes.length >= 12
    && bytes[0] === 0xff
    && bytes[1] === 0xd8
    && bytes[2] === 0xff
  ) return 'image/jpeg';
  if (
    bytes.length >= 12
    && bytes[0] === 0x52
    && bytes[1] === 0x49
    && bytes[2] === 0x46
    && bytes[3] === 0x46
    && bytes[8] === 0x57
    && bytes[9] === 0x45
    && bytes[10] === 0x42
    && bytes[11] === 0x50
  ) return 'image/webp';
  return null;
}

export async function validateCollectionAssetFile(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const sniffed = sniffImageMime(bytes);
  if (!sniffed || !ALLOWED.has(sniffed)) {
    throw new Error('รองรับเฉพาะ PNG, JPEG หรือ WebP');
  }
  return sniffed;
}

export async function prepareCollectionAsset(
  file: File,
  opts: { maxEdge: number; maxBytes: number },
): Promise<{ blob: Blob; width: number; height: number; mime: string }> {
  const sniffed = await validateCollectionAssetFile(file);
  const out = await optimizeImageFile(file, {
    maxEdge: opts.maxEdge,
    maxBytes: opts.maxBytes,
    quality: 0.9,
  });
  const bmp = await createImageBitmap(out.blob);
  const width = bmp.width;
  const height = bmp.height;
  bmp.close();
  return {
    blob: out.blob,
    width,
    height,
    mime: out.blob.type || sniffed,
  };
}
