import { optimizeImageFile } from './optimizeImage';
import { api } from './supabase';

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
): Promise<{ blob: Blob; width: number; height: number; mime: string; hasAlpha: boolean }> {
  const sniffed = await validateCollectionAssetFile(file);
  if (file.name.toLowerCase().endsWith('.svg') || sniffed === 'image/svg+xml') {
    throw new Error('ไม่อนุญาตไฟล์ SVG');
  }
  const out = await optimizeImageFile(file, {
    maxEdge: opts.maxEdge,
    maxBytes: opts.maxBytes,
    quality: 0.9,
  });
  const bmp = await createImageBitmap(out.blob);
  const width = bmp.width;
  const height = bmp.height;
  bmp.close();
  const mime = out.blob.type || sniffed;
  return {
    blob: out.blob,
    width,
    height,
    mime,
    hasAlpha: mime === 'image/png' || mime === 'image/webp',
  };
}

/** Register client report → pending_server only (never trusted as accepted). */
export async function registerValidatedCollectionAsset(input: {
  object_path: string;
  purpose?: string;
  mime_declared?: string;
  mime_detected: string;
  byte_size: number;
  width: number;
  height: number;
  has_alpha?: boolean;
  sha256?: string;
}) {
  if (!api.collectionRegisterAssetValidation) {
    throw new Error('ASSET_VALIDATION_RPC_MISSING');
  }
  return api.collectionRegisterAssetValidation({
    ...input,
    decode_ok: true,
  });
}

/**
 * Admin/operator: re-download object from Storage and mark server-accepted.
 * Prefer the Node asset worker for unattended validation.
 */
export async function acceptCollectionAssetFromStorage(objectPath: string, purpose = 'collection_item') {
  const { getSupabase } = await import('./supabase');
  const client = getSupabase();
  if (!client) throw new Error('Supabase client ไม่พร้อม');
  if (!api.collectionServerAcceptAssetValidation) {
    throw new Error('SERVER_ACCEPT_RPC_MISSING');
  }
  const { data, error } = await client.storage.from('collection-assets').download(objectPath);
  if (error || !data) throw error || new Error('DOWNLOAD_FAILED');
  const buf = new Uint8Array(await data.arrayBuffer());
  const sniffed = sniffImageMime(buf);
  if (!sniffed || !ALLOWED.has(sniffed)) throw new Error('MAGIC_REJECTED');
  const bmp = await createImageBitmap(new Blob([buf.buffer as ArrayBuffer], { type: sniffed }));
  const width = bmp.width;
  const height = bmp.height;
  bmp.close();
  if (width < 16 || height < 16 || width * height > 4096 * 4096) {
    throw new Error('DIMENSIONS_INVALID');
  }
  return api.collectionServerAcceptAssetValidation(objectPath, {
    mime_detected: sniffed,
    byte_size: buf.byteLength,
    width,
    height,
    has_alpha: sniffed === 'image/png' || sniffed === 'image/webp',
    decode_ok: true,
    purpose,
  });
}
