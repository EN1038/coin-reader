import { getSupabase } from './supabase';

export type CreatorAnnouncement = {
  id: string;
  title: string;
  body: string;
  image_paths: string[];
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

const TABLE = 'creator_announcements';
const MOCK_KEY = 'stockcomic.creator-announcements.mock';

function mockRows(): CreatorAnnouncement[] {
  try { return JSON.parse(localStorage.getItem(MOCK_KEY) || '[]') as CreatorAnnouncement[]; }
  catch { return []; }
}

function saveMock(rows: CreatorAnnouncement[]) { localStorage.setItem(MOCK_KEY, JSON.stringify(rows)); }

export async function listCreatorAnnouncements(admin = false): Promise<CreatorAnnouncement[]> {
  const client = getSupabase();
  if (!client) {
    return mockRows().filter((r) => admin || (r.is_published && !!r.published_at && r.published_at <= new Date().toISOString()))
      .sort((a, b) => (b.published_at || b.created_at).localeCompare(a.published_at || a.created_at));
  }
  let query = client.from(TABLE).select('id,title,body,image_paths,is_published,published_at,created_at,updated_at');
  if (!admin) query = query.eq('is_published', true).lte('published_at', new Date().toISOString());
  const { data, error } = await query.order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []) as CreatorAnnouncement[];
}

export async function saveCreatorAnnouncement(input: {
  id?: string; title: string; body: string; image_paths: string[]; is_published: boolean;
}): Promise<void> {
  const client = getSupabase();
  const now = new Date().toISOString();
  if (!client) {
    const rows = mockRows();
    const old = rows.find((r) => r.id === input.id);
    const row: CreatorAnnouncement = {
      id: input.id || crypto.randomUUID(), title: input.title.trim(), body: input.body.trim(),
      image_paths: input.image_paths, is_published: input.is_published,
      published_at: input.is_published ? (old?.published_at || now) : null,
      created_at: old?.created_at || now, updated_at: now,
    };
    saveMock([row, ...rows.filter((r) => r.id !== row.id)]);
    return;
  }
  const old = input.id
    ? (await client.from(TABLE).select('published_at').eq('id', input.id).single()).data
    : null;
  const payload = {
    title: input.title.trim(), body: input.body.trim(), image_paths: input.image_paths,
    is_published: input.is_published,
    published_at: input.is_published ? (old?.published_at || now) : null,
    updated_at: now,
  };
  const result = input.id
    ? await client.from(TABLE).update(payload).eq('id', input.id)
    : await client.from(TABLE).insert(payload);
  if (result.error) throw result.error;
}

export async function deleteCreatorAnnouncement(id: string): Promise<void> {
  const client = getSupabase();
  if (!client) { saveMock(mockRows().filter((r) => r.id !== id)); return; }
  const { error } = await client.from(TABLE).delete().eq('id', id);
  if (error) throw error;
}

export async function uploadCreatorAnnouncementImages(files: File[]): Promise<string[]> {
  const client = getSupabase();
  if (!client) return Promise.all(files.map((file) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('อ่านรูปไม่สำเร็จ'));
    reader.readAsDataURL(file);
  })));
  const paths: string[] = [];
  try {
    for (const file of files) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('รองรับ JPEG, PNG และ WebP');
      if (file.size > 5 * 1024 * 1024) throw new Error('รูปแต่ละไฟล์ต้องไม่เกิน 5 MB');
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${crypto.randomUUID()}.${ext}`;
      const { error } = await client.storage.from('creator-announcements').upload(path, file, { contentType: file.type });
      if (error) throw error;
      paths.push(path);
    }
    return paths;
  } catch (error) {
    if (paths.length) await client.storage.from('creator-announcements').remove(paths);
    throw error;
  }
}

export async function removeCreatorAnnouncementImages(paths: string[]): Promise<void> {
  const client = getSupabase();
  if (!client || paths.length === 0) return;
  const { error } = await client.storage.from('creator-announcements').remove(paths);
  if (error) throw error;
}

export function creatorAnnouncementImageUrl(path: string): string {
  const client = getSupabase();
  return client ? client.storage.from('creator-announcements').getPublicUrl(path).data.publicUrl : path;
}

export async function listReadCreatorAnnouncementIds(userId: string): Promise<Set<string>> {
  const client = getSupabase();
  if (!client) {
    try { return new Set(JSON.parse(localStorage.getItem(`stockcomic.creator-announcement-reads.${userId}`) || '[]') as string[]); }
    catch { return new Set(); }
  }
  const { data, error } = await client.from('creator_announcement_reads').select('announcement_id').eq('user_id', userId);
  if (error) throw error;
  return new Set((data || []).map((r) => r.announcement_id as string));
}

export async function markCreatorAnnouncementRead(id: string, userId: string): Promise<void> {
  const client = getSupabase();
  if (!client) {
    const key = `stockcomic.creator-announcement-reads.${userId}`;
    const ids = await listReadCreatorAnnouncementIds(userId);
    ids.add(id);
    localStorage.setItem(key, JSON.stringify([...ids]));
    return;
  }
  const { error } = await client.from('creator_announcement_reads').upsert({ announcement_id: id, user_id: userId }, { onConflict: 'announcement_id,user_id', ignoreDuplicates: true });
  if (error) throw error;
}
