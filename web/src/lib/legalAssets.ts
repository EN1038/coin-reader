import { prepareCollectionAsset } from './collectionAssets';
import { getSupabase } from './supabase';

const BUCKET = 'legal-assets';
const MAX_EDGE = 1600;
const MAX_BYTES = 2_000_000;

const EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' };

/** Upload an image for a legal/guide page. Returns its public https URL. Admin only (storage policy). */
export async function uploadLegalImage(file: File): Promise<string> {
  const client = getSupabase();
  if (!client) throw new Error('Supabase client ไม่พร้อม');
  const prepared = await prepareCollectionAsset(file, { maxEdge: MAX_EDGE, maxBytes: MAX_BYTES });
  const ext = EXT[prepared.mime] ?? 'jpg';
  const rand = Math.random().toString(36).slice(2, 10);
  const path = `guide/${Date.now()}-${rand}.${ext}`;
  const { error } = await client.storage.from(BUCKET).upload(path, prepared.blob, {
    contentType: prepared.mime,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw error;
  const { data } = client.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}
