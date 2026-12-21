import { prepareCollectionAsset } from './collectionAssets';
import { firstRichImageSrc, richHtmlToPlainPreview, sanitizeRichHtml } from './richText';
import { getSupabase } from './supabase';

export const LEARN_CATEGORIES = [
  { value: 'start', label: 'เริ่มต้น' },
  { value: 'publish', label: 'การลงผลงาน' },
  { value: 'money', label: 'รายได้และการถอน' },
  { value: 'tips', label: 'เคล็ดลับ' },
  { value: 'update', label: 'อัปเดตระบบ' },
] as const;

export type LearnCategory = (typeof LEARN_CATEGORIES)[number]['value'];

export type CreatorLearnPost = {
  id: string;
  title: string;
  excerpt: string;
  category: LearnCategory;
  cover_url: string;
  body_html: string;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

const TABLE = 'creator_learn_posts';
const BUCKET = 'creator-learn';
const MOCK_KEY = 'stockcomic.creator-learn.mock';
const COLS = 'id,title,excerpt,category,cover_url,body_html,is_published,published_at,created_at,updated_at';
const EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' };

const MOCK_SEED: CreatorLearnPost[] = [
  {
    id: 'learn-mock-start',
    title: 'เริ่มลงผลงานบน Stock Comic',
    excerpt: 'ขั้นตอนแรกสำหรับ Creator ที่เพิ่งได้รับอนุมัติ ตั้งแต่สร้างเรื่องจนเผยแพร่ตอนแรก',
    category: 'start',
    cover_url: '/brand/hero-creator.webp',
    body_html: '<h2>เริ่มจากสร้างเรื่อง</h2><p>เข้าเมนูเนื้อหา แล้วสร้างเรื่องใหม่ กรอกชื่อเรื่อง ประเภท และคำโปรยให้ครบ ก่อนอัปโหลดตอนแรก</p><ul><li>ตั้งชื่อเรื่องและคำโปรยให้นักอ่านรู้ทันทีว่าเรื่องเกี่ยวกับอะไร</li><li>เลือกประเภทให้ตรงกับเนื้อหา</li><li>อัปโหลดตอนแรกแล้วส่งตรวจ ทีมงานจะเปิดให้นักอ่านเห็นหลังผ่านการตรวจ</li></ul><h2>ภาพปกและตัวอย่างหน้า</h2><img class="learn-img learn-img-left" src="/brand/cover-default.webp" alt="ภาพปกตัวอย่าง"><p>ภาพปกที่ชัดช่วยให้นักอ่านหยุดดูเรื่องของคุณ ใช้ภาพแนวตั้ง และอย่าใส่ตัวหนังสือเล็กจนอ่านไม่ออกเมื่อย่อ</p><p>เมื่อพร้อมแล้ว อัปโหลดตอนแรกและส่งตรวจจากหน้าเนื้อหา</p><figure class="learn-img learn-img-pair"><img class="learn-img" src="/brand/mascot.webp" alt="มาสคอต"><img class="learn-img" src="/brand/cover-default.webp" alt="ตัวอย่างปก"></figure>',
    is_published: true,
    published_at: '2026-12-20T03:00:00.000Z',
    created_at: '2026-12-20T03:00:00.000Z',
    updated_at: '2026-12-20T03:00:00.000Z',
  },
  {
    id: 'learn-mock-money',
    title: 'รายได้ ส่วนแบ่ง และการถอนเงิน',
    excerpt: 'อ่านว่าส่วนแบ่งถูกคิดอย่างไร และถอน Diamond ออกเป็นเงินได้อย่างไร',
    category: 'money',
    cover_url: '/brand/hero-banner.webp',
    body_html: '<h2>ส่วนแบ่งรายได้</h2><p>ยอดขายตอนจะถูกแบ่งตามระดับ Creator ของคุณ ดูอัตราปัจจุบันได้ที่เมนูอัตราส่วนแบ่ง ตัวเลขบนแดชบอร์ดเป็นยอดที่ระบบคำนวณให้แล้ว</p><h2>การถอน</h2><img class="learn-img learn-img-right" src="/brand/currency-diamond.png" alt="Diamond"><p>เมื่อยอด Diamond พร้อมถอน ให้ไปที่เมนูถอนเงิน ตั้งค่าข้อมูลรับเงิน และรอแอดมินอนุมัติการยืนยันตัวตนก่อนส่งคำขอ</p><p>กรอกชื่อบัญชีและเลขบัญชีให้ตรงกับข้อมูลที่ยืนยันไว้ เพื่อไม่ให้รายการถูกตีกลับ</p>',
    is_published: true,
    published_at: '2026-12-18T03:00:00.000Z',
    created_at: '2026-12-18T03:00:00.000Z',
    updated_at: '2026-12-18T03:00:00.000Z',
  },
];

export function learnCategoryLabel(category: LearnCategory): string {
  return LEARN_CATEGORIES.find((item) => item.value === category)?.label ?? 'เริ่มต้น';
}

export function learnCoverUrl(post: Pick<CreatorLearnPost, 'cover_url' | 'body_html'>): string {
  return post.cover_url || firstRichImageSrc(post.body_html);
}

export function learnExcerpt(post: Pick<CreatorLearnPost, 'excerpt' | 'body_html'>): string {
  return post.excerpt.trim() || richHtmlToPlainPreview(post.body_html).slice(0, 140);
}

function normalizeCategory(raw: unknown): LearnCategory {
  return LEARN_CATEGORIES.some((item) => item.value === raw) ? raw as LearnCategory : 'start';
}

function normalizeRow(row: Record<string, unknown>): CreatorLearnPost {
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    excerpt: String(row.excerpt ?? ''),
    category: normalizeCategory(row.category),
    cover_url: String(row.cover_url ?? ''),
    body_html: String(row.body_html ?? ''),
    is_published: Boolean(row.is_published),
    published_at: row.published_at != null ? String(row.published_at) : null,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function mockRows(): CreatorLearnPost[] {
  try {
    const raw = localStorage.getItem(MOCK_KEY);
    if (!raw) {
      localStorage.setItem(MOCK_KEY, JSON.stringify(MOCK_SEED));
      return MOCK_SEED.map((row) => ({ ...row }));
    }
    return (JSON.parse(raw) as Record<string, unknown>[]).map(normalizeRow);
  } catch {
    return MOCK_SEED.map((row) => ({ ...row }));
  }
}

function saveMock(rows: CreatorLearnPost[]) {
  localStorage.setItem(MOCK_KEY, JSON.stringify(rows));
}

function publishedOnly(row: CreatorLearnPost, now = new Date().toISOString()) {
  return row.is_published && !!row.published_at && row.published_at <= now;
}

export async function listCreatorLearnPosts(opts: { admin?: boolean } = {}): Promise<CreatorLearnPost[]> {
  const admin = Boolean(opts.admin);
  const client = getSupabase();
  if (!client) {
    return mockRows()
      .filter((row) => admin || publishedOnly(row))
      .sort((a, b) => (b.published_at || b.created_at).localeCompare(a.published_at || a.created_at));
  }
  let query = client.from(TABLE).select(COLS);
  if (!admin) query = query.eq('is_published', true).lte('published_at', new Date().toISOString());
  const { data, error } = await query.order(admin ? 'created_at' : 'published_at', { ascending: false });
  if (error) throw error;
  return ((data || []) as Record<string, unknown>[]).map(normalizeRow);
}

export async function getCreatorLearnPost(id: string, opts: { admin?: boolean } = {}): Promise<CreatorLearnPost | null> {
  const client = getSupabase();
  if (!client) {
    const row = mockRows().find((item) => item.id === id) ?? null;
    if (!row) return null;
    if (!opts.admin && !publishedOnly(row)) return null;
    return row;
  }
  let query = client.from(TABLE).select(COLS).eq('id', id);
  if (!opts.admin) query = query.eq('is_published', true).lte('published_at', new Date().toISOString());
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data ? normalizeRow(data as Record<string, unknown>) : null;
}

export async function saveCreatorLearnPost(input: {
  id?: string;
  title: string;
  excerpt: string;
  category: LearnCategory;
  cover_url: string;
  body_html: string;
  is_published: boolean;
}): Promise<string> {
  const client = getSupabase();
  const now = new Date().toISOString();
  const body = sanitizeRichHtml(input.body_html, { allowImages: true, learnLayout: true });
  const payload = {
    title: input.title.trim(),
    excerpt: input.excerpt.trim().slice(0, 280),
    category: normalizeCategory(input.category),
    cover_url: input.cover_url.trim(),
    body_html: body,
    is_published: input.is_published,
    updated_at: now,
  };
  if (!client) {
    const rows = mockRows();
    const old = rows.find((row) => row.id === input.id);
    const row: CreatorLearnPost = {
      id: input.id || crypto.randomUUID(),
      ...payload,
      published_at: input.is_published ? (old?.published_at || now) : null,
      created_at: old?.created_at || now,
    };
    saveMock([row, ...rows.filter((item) => item.id !== row.id)]);
    return row.id;
  }
  const old = input.id
    ? (await client.from(TABLE).select('published_at').eq('id', input.id).single()).data
    : null;
  const next = {
    ...payload,
    published_at: input.is_published ? (old?.published_at || now) : null,
  };
  if (input.id) {
    const { error } = await client.from(TABLE).update(next).eq('id', input.id);
    if (error) throw error;
    return input.id;
  }
  const { data, error } = await client.from(TABLE).insert(next).select('id').single();
  if (error) throw error;
  return String(data.id);
}

export async function deleteCreatorLearnPost(id: string): Promise<void> {
  const client = getSupabase();
  if (!client) {
    saveMock(mockRows().filter((row) => row.id !== id));
    return;
  }
  const { error } = await client.from(TABLE).delete().eq('id', id);
  if (error) throw error;
}

export async function uploadCreatorLearnImage(file: File): Promise<string> {
  const client = getSupabase();
  if (!client) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('รองรับ JPEG, PNG และ WebP');
    if (file.size > 5 * 1024 * 1024) throw new Error('รูปแต่ละไฟล์ต้องไม่เกิน 5 MB');
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('อ่านรูปไม่สำเร็จ'));
      reader.readAsDataURL(file);
    });
  }
  const prepared = await prepareCollectionAsset(file, { maxEdge: 1600, maxBytes: 2_000_000 });
  const ext = EXT[prepared.mime] ?? 'jpg';
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error } = await client.storage.from(BUCKET).upload(path, prepared.blob, {
    contentType: prepared.mime,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw error;
  return client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export function creatorLearnStoragePath(url: string): string | null {
  const marker = `/${BUCKET}/`;
  const index = url.indexOf(marker);
  if (index < 0) return null;
  const path = decodeURIComponent(url.slice(index + marker.length).split('?')[0] || '');
  return path && !path.includes('..') ? path : null;
}

export async function removeCreatorLearnImages(urls: string[]): Promise<void> {
  const client = getSupabase();
  const paths = urls.map(creatorLearnStoragePath).filter((path): path is string => Boolean(path));
  if (!client || paths.length === 0) return;
  const { error } = await client.storage.from(BUCKET).remove(paths);
  if (error) throw error;
}

export function collectLearnImageUrls(post: Pick<CreatorLearnPost, 'cover_url' | 'body_html'>): string[] {
  const urls = new Set<string>();
  if (post.cover_url) urls.add(post.cover_url);
  const doc = new DOMParser().parseFromString(post.body_html || '', 'text/html');
  doc.body.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src')?.trim();
    if (src) urls.add(src);
  });
  return [...urls];
}
