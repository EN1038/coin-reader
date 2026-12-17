import { getSupabase } from './supabase';

export type AnnouncementAudience = 'creator' | 'reader' | 'both';

export type CreatorAnnouncement = {
  id: string;
  title: string;
  body: string;
  image_paths: string[];
  audience: AnnouncementAudience;
  is_published: boolean;
  published_at: string | null;
  /** When set, popup stops after this instant (ISO). Null = no expiry. */
  ends_at: string | null;
  created_at: string;
  updated_at: string;
};

const TABLE = 'creator_announcements';
const MOCK_KEY = 'stockcomic.creator-announcements.mock';
const COLS = 'id,title,body,image_paths,audience,is_published,published_at,ends_at,created_at,updated_at';

function normalizeAudience(raw: unknown): AnnouncementAudience {
  return raw === 'reader' || raw === 'both' || raw === 'creator' ? raw : 'creator';
}

function normalizeRow(row: Record<string, unknown>): CreatorAnnouncement {
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    image_paths: Array.isArray(row.image_paths) ? row.image_paths.map(String) : [],
    audience: normalizeAudience(row.audience),
    is_published: Boolean(row.is_published),
    published_at: row.published_at != null ? String(row.published_at) : null,
    ends_at: row.ends_at != null ? String(row.ends_at) : null,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function matchesAudience(row: CreatorAnnouncement, audience: AnnouncementAudience) {
  if (audience === 'creator') return row.audience === 'creator' || row.audience === 'both';
  if (audience === 'reader') return row.audience === 'reader' || row.audience === 'both';
  return true;
}

/** Still within publish window for public popup / news list. */
export function isAnnouncementActive(row: CreatorAnnouncement, now = new Date()): boolean {
  if (!row.is_published || !row.published_at) return false;
  if (row.published_at > now.toISOString()) return false;
  if (row.ends_at && row.ends_at < now.toISOString()) return false;
  return true;
}

/** YYYY-MM-DD (Asia/Bangkok calendar day) → end of that day ISO, or null. */
export function endsAtFromDateInput(dateStr: string | null | undefined): string | null {
  const d = (dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  return new Date(`${d}T23:59:59.999+07:00`).toISOString();
}

/** ISO ends_at → YYYY-MM-DD in Asia/Bangkok for <input type="date">. */
export function dateInputFromEndsAt(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

function mockRows(): CreatorAnnouncement[] {
  try {
    return (JSON.parse(localStorage.getItem(MOCK_KEY) || '[]') as Record<string, unknown>[]).map(normalizeRow);
  } catch {
    return [];
  }
}

function saveMock(rows: CreatorAnnouncement[]) {
  localStorage.setItem(MOCK_KEY, JSON.stringify(rows));
}

export async function listCreatorAnnouncements(opts: {
  admin?: boolean;
  audience?: AnnouncementAudience;
} = {}): Promise<CreatorAnnouncement[]> {
  const admin = Boolean(opts.admin);
  const audience = opts.audience;
  const client = getSupabase();
  const nowIso = new Date().toISOString();
  if (!client) {
    return mockRows()
      .filter((r) => admin || isAnnouncementActive(r))
      .filter((r) => !audience || matchesAudience(r, audience))
      .sort((a, b) => (b.published_at || b.created_at).localeCompare(a.published_at || a.created_at));
  }
  let query = client.from(TABLE).select(COLS);
  if (!admin) {
    query = query
      .eq('is_published', true)
      .lte('published_at', nowIso)
      .or(`ends_at.is.null,ends_at.gte."${nowIso}"`);
  }
  if (!admin && audience === 'creator') query = query.in('audience', ['creator', 'both']);
  if (!admin && audience === 'reader') query = query.in('audience', ['reader', 'both']);
  const { data, error } = await query.order('created_at', { ascending: false });
  if (error) throw error;
  return ((data || []) as Record<string, unknown>[]).map(normalizeRow);
}

export async function saveCreatorAnnouncement(input: {
  id?: string;
  title: string;
  body: string;
  image_paths: string[];
  audience: AnnouncementAudience;
  is_published: boolean;
  ends_at?: string | null;
}): Promise<void> {
  const client = getSupabase();
  const now = new Date().toISOString();
  const endsAt = input.ends_at === undefined ? null : input.ends_at;
  if (!client) {
    const rows = mockRows();
    const old = rows.find((r) => r.id === input.id);
    const row: CreatorAnnouncement = {
      id: input.id || crypto.randomUUID(),
      title: input.title.trim(),
      body: input.body.trim(),
      image_paths: input.image_paths,
      audience: input.audience,
      is_published: input.is_published,
      published_at: input.is_published ? (old?.published_at || now) : null,
      ends_at: endsAt,
      created_at: old?.created_at || now,
      updated_at: now,
    };
    saveMock([row, ...rows.filter((r) => r.id !== row.id)]);
    return;
  }
  const old = input.id
    ? (await client.from(TABLE).select('published_at').eq('id', input.id).single()).data
    : null;
  const payload = {
    title: input.title.trim(),
    body: input.body.trim(),
    image_paths: input.image_paths,
    audience: input.audience,
    is_published: input.is_published,
    published_at: input.is_published ? (old?.published_at || now) : null,
    ends_at: endsAt,
    updated_at: now,
  };
  const result = input.id
    ? await client.from(TABLE).update(payload).eq('id', input.id)
    : await client.from(TABLE).insert(payload);
  if (result.error) throw result.error;
}

export async function deleteCreatorAnnouncement(id: string): Promise<void> {
  const client = getSupabase();
  if (!client) {
    saveMock(mockRows().filter((r) => r.id !== id));
    return;
  }
  const { error } = await client.from(TABLE).delete().eq('id', id);
  if (error) throw error;
}

export async function uploadCreatorAnnouncementImages(files: File[]): Promise<string[]> {
  const client = getSupabase();
  if (!client) {
    return Promise.all(files.map((file) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('อ่านรูปไม่สำเร็จ'));
      reader.readAsDataURL(file);
    })));
  }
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
    try {
      return new Set(JSON.parse(localStorage.getItem(`stockcomic.creator-announcement-reads.${userId}`) || '[]') as string[]);
    } catch {
      return new Set();
    }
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
  const { error } = await client.from('creator_announcement_reads').upsert(
    { announcement_id: id, user_id: userId },
    { onConflict: 'announcement_id,user_id', ignoreDuplicates: true },
  );
  if (error) throw error;
}

export function audienceLabel(audience: AnnouncementAudience): string {
  if (audience === 'reader') return 'นักอ่าน';
  if (audience === 'both') return 'Creator + นักอ่าน';
  return 'Creator';
}
