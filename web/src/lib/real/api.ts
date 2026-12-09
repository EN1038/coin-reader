Warning: truncated output (original token count: 62347)
Total output lines: 5954

import { ApiError, type ApiErrorCode } from '../types';
import { appErrorFromResponse, extractToken, isCode, toAppError } from '../errors/translate';
import { AppError, appErr } from '../errors/AppError';
import { newLineClientNonce } from '../lineClient';
import { saveGoogleNext } from '../googleLogin';
import type {
  AdminAuthorIdentity,
  AdminEmailStatus,
  CoinReaderApi,
  LineAdminStatus,
  LineSettings,
  AdminPayoutIdentityRow,
  PayoutDocKind,
  PayoutIdentityStatus,
  PayoutPlatformSettings,
  WriterPayoutIdentity,
  WriterPayoutSettingsInput,
} from '../api';
import { getSupabase } from '../supabase';
import type {
  Work, Chapter, ChapterContent, CoinPack, SessionUser,
  UnlockResult, BookshelfItem, ReadingProgress, LedgerEntry, LedgerKind, Category,
  HeroBanner, WriterWork, WriterChapter, WorkOrigin, ReaderComment, UserDevice,
  LegalPageDoc, LegalPageId, CollectionItem, CollectionOwnershipRow,
  CollectionEquipmentInfo, CollectionGrantHistoryRow, CollectionSettingsInfo, QualifiedReadResult,
  CollectionPublicEquipment, AgeRating, MangaPageUrl, AutoUnlockState, FreeCoinLot,
  SiteContactKey, SiteContactLink,
} from '../types';
import { COVER_DEFAULT } from '../brand';
import { normalizeAgeRating } from '../ageRating';
import { getShowAdultCatalog, workIsAdult } from '../adultCatalog';
import { isAdultFromBirthDate, validateSignupBirthDate } from '../age';
import { deviceRegisterPayload, getDeviceKey } from '../device';
import {
  decideAuthRead,
  isTransientAuthFailure,
  sessionUserFromAuthUser,
  TransientAuthError,
} from '../authSession';
import { filterVisibleNotifications } from '../notifications';

function actionLabelTh(action: string): string {
  const map: Record<string, string> = {
    ADMIN_WORK_STATUS: 'เปลี่ยนสถานะเรื่อง',
    ADMIN_AUTHOR_STATUS: 'สถานะ Creator',
    ADMIN_AUTHOR_REVIEW: 'รีวิว Creator',
    ADMIN_GRANT_GOLD: 'เติม Gold',
    ADMIN_REVIEW_REPORT: 'ตรวจรายงาน',
    ADMIN_REVIEW_TAKEDOWN: 'ตรวจ Takedown',
    ADMIN_APPROVE_WORK: 'อนุมัติเรื่อง',
    ADMIN_REJECT_WORK: 'ส่งกลับเรื่อง',
    ADMIN_NOTIFY_WRITER: 'แจ้ง Creator',
    ADMIN_COMMENT_STATUS: 'จัดการคอมเมนต์',
  };
  return map[action] || action.replace(/^ADMIN_/, '').replace(/_/g, ' ');
}

function mapAutoUnlockState(data: unknown): AutoUnlockState {
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    enabled: Boolean(row.enabled),
    limit: row.limit == null ? null : Number(row.limit),
    spent: Number(row.spent ?? 0),
    consent_version: row.consent_version ? String(row.consent_version) : null,
    enabled_at: row.enabled_at ? String(row.enabled_at) : null,
  };
}

const WALLET_KIND_LABEL: Record<string, { kind: LedgerKind; label: string }> = {
  gateway_topup: { kind: 'topup', label: 'เติม Gold' },
  mock_topup: { kind: 'topup', label: 'เติม Gold' },
  soft_mock_topup: { kind: 'topup', label: 'เติม Gold' },
  admin_grant: { kind: 'admin_grant', label: 'แอดมินเติมให้' },
  admin_grant_gold: { kind: 'admin_grant', label: 'แอดมินเติมให้' },
  admin_adjustment: { kind: 'admin_grant', label: 'แอดมินเติมให้' },
  chapter_unlock: { kind: 'unlock', label: 'ใช้ Gold' },
  work_unlock: { kind: 'unlock_work', label: 'ซื้อทั้งเรื่อง' },
  topup_cycle_bonus: { kind: 'topup_cycle_bonus', label: 'โบนัสหลอดเติม' },
  reader_topup_cycle: { kind: 'topup_cycle_bonus', label: 'โบนัสหลอดเติม' },
  checkin: { kind: 'checkin', label: 'เช็คอิน' },
  referral: { kind: 'referral', label: 'แนะนำเพื่อน' },
  tip: { kind: 'tip', label: 'สนับสนุน' },
  promo_code: { kind: 'promo_code', label: 'แลกโค้ด' },
  gold_promo: { kind: 'promo_code', label: 'แลกโค้ด' },
};

function mapWalletLedgerRow(row: Record<string, unknown>, i: number): LedgerEntry {
  const amount = Number(row.amount ?? 0);
  const txKind = String(row.tx_kind || row.kind || '');
  const reason = String(row.reason || '').trim();
  const mapped = WALLET_KIND_LABEL[txKind];
  let kind: LedgerKind = mapped?.kind ?? 'topup';
  let label = mapped?.label ?? (reason || txKind || 'รายการเหรียญ');
  if (row.auto === true && txKind === 'chapter_unlock') label = 'ปลดล็อกอัตโนมัติ';

  // Promo + admin both use ledger kind admin_adjustment — split by reason.
  // "เติม Gold" is reserved for gateway/mock top-ups only.
  if (/แลกโค้ด|promo.?code|gold.?promo/i.test(reason) || txKind === 'promo_code' || txKind === 'gold_promo') {
    kind = 'promo_code';
    // Keep code detail under the type tag when present
    label = /แลกโค้ด/.test(reason) ? reason.replace(/^แลกโค้ดแจก Gold\s*·\s*/i, '').trim() || 'แลกโค้ด' : 'แลกโค้ด';
    if (label.length > 60) label = `${label.slice(0, 57)}…`;
  } else if (
    txKind === 'admin_adjustment'
    || txKind === 'admin_grant'
    || txKind === 'admin_grant_gold'
    || /แอดมิน|admin.?grant|ADMIN_GRANT/i.test(reason)
  ) {
    kind = 'admin_grant';
    label = reason && !/^admin/i.test(reason) ? reason : 'แอดมินเติมให้';
    if (label.length > 60) label = `${label.slice(0, 57)}…`;
  } else if (/โบนัสแพ็ก|โบนัสแพ็ค|pack bonus/i.test(reason)) {
    kind = 'topup_bonus';
    label = 'โบนัสแพ็ก';
  } else if (/โบนัสหลอด|topup.?cycle/i.test(reason)) {
    kind = 'topup_cycle_bonus';
    label = 'โบนัสหลอดเติม';
  } else if (amount < 0 && (kind === 'topup' || !mapped)) {
    kind = 'unlock';
    label = reason || 'ใช้ Gold';
  } else if (mapped && kind === 'topup') {
    label = mapped.label;
  } else if (!mapped && reason) {
    label = reason.length > 80 ? `${reason.slice(0, 77)}…` : reason;
  }

  const charge = row.provider_charge_id ? String(row.provider_charge_id) : null;
  return {
    id: String(row.id ?? i),
    kind,
    amount,
    coins: Math.abs(amount),
    currency: String(row.currency || 'gold') === 'diamond' ? 'diamond' : 'gold',
    label,
    created_at: String(row.created_at ?? new Date().toISOString()),
    transaction_id: String(row.transaction_id ?? ''),
    reference: charge,
  };
}

const FALLBACK_BANNERS: HeroBanner[] = [
  {
    id: 'fallback-hero',
    title: 'Stock Comic',
    alt: 'อ่านคอมิกออนไลน์ อัปเดตตอนใหม่ทุกวัน',
    image_url: '/brand/hero-banner.webp',
    href: '/discover',
    badge: '',
    cta_label: 'เริ่มอ่านเลย',
    sort_order: 1,
    active: true,
  },
  {
    id: 'fallback-hero-creator',
    title: 'สมัครเป็น Creator',
    alt: 'สมัครเป็น Creator — สร้างผลงานการ์ตูน มังงะ และนิยาย เผยแพร่สู่ผู้อ่านทั่วประเทศ',
    image_url: '/brand/hero-creator.webp',
    href: '/writer/register',
    badge: '',
    cta_label: 'สมัคร Creator',
    sort_order: 2,
    active: true,
  },
];

function mapHeroBannerRow(row: Record<string, unknown>): HeroBanner {
  return {
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    alt: String(row.alt ?? ''),
    image_url: String(row.image_url ?? ''),
    href: String(row.href ?? '/discover'),
    badge: String(row.badge ?? ''),
    cta_label: String(row.cta_label ?? ''),
    sort_order: Number(row.sort_order ?? 0),
    active: Boolean(row.active),
  };
}

const COVER_SIGN_TTL = 60 * 60; // 1 hour — refresh on each fetch; never persist
const COLLECTION_SIGN_TTL = 60 * 30;
/** สลิปเติมเงิน: ตรงกับ bucket topup-slips (5 MiB, jpeg/png/webp) */
const TOPUP_SLIP_MAX_BYTES = 5 * 1024 * 1024;
const TOPUP_SLIP_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function withCover(work: Work): Work {
  return { ...work, cover_url: work.cover_url?.trim() || COVER_DEFAULT };
}

function coverPathOf(row: Record<string, unknown>): string | null {
  const path = row.cover_path ? String(row.cover_path).trim() : '';
  return path || null;
}

/** Sign cover_path for display. Path is source of truth — ignore stale DB signed URLs. */
async function signCoverPaths(paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.map((p) => p.trim()).filter(Boolean))];
  const out = new Map<string, string>();
  if (!unique.length) return out;
  const { data, error } = await sb().storage.from('covers').createSignedUrls(unique, COVER_SIGN_TTL);
  if (error || !data) return out;
  for (const row of data) {
    if (row.path && row.signedUrl && !row.error) out.set(row.path, row.signedUrl);
  }
  return out;
}

async function hydrateWorkCover(work: Work, coverPath: string | null): Promise<Work> {
  if (!coverPath) return withCover(work);
  const signed = await signCoverPaths([coverPath]);
  return withCover({ ...work, cover_url: signed.get(coverPath) ?? null });
}

async function hydrateWorkCovers(
  works: Work[],
  paths: Array<string | null>,
): Promise<Work[]> {
  const signed = await signCoverPaths(paths.filter(Boolean) as string[]);
  return works.map((w, i) => {
    const path = paths[i];
    if (!path) return withCover(w);
    return withCover({ ...w, cover_url: signed.get(path) ?? null });
  });
}

async function hydrateWriterWorkCover(work: WriterWork): Promise<WriterWork> {
  if (!work.cover_path) return { ...work, cover_url: work.cover_url || null };
  const signed = await signCoverPaths([work.cover_path]);
  return { ...work, cover_url: signed.get(work.cover_path) ?? null };
}

async function hydrateWriterWorkCovers(works: WriterWork[]): Promise<WriterWork[]> {
  const paths = works.map((w) => w.cover_path).filter(Boolean) as string[];
  const signed = await signCoverPaths(paths);
  return works.map((w) => (
    w.cover_path
      ? { ...w, cover_url: signed.get(w.cover_path) ?? null }
      : { ...w, cover_url: w.cover_url || null }
  ));
}

async function signCollectionAssetPaths(paths: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unique = [...new Set(paths.map((p) => String(p ?? '').trim()).filter(Boolean))];
  const out = new Map<string, string>();
  if (!unique.length) return out;
  const { data, error } = await sb().storage.from('collection-assets').createSignedUrls(unique, COLLECTION_SIGN_TTL);
  if (error || !data) return out;
  for (const row of data) {
    if (row.path && row.signedUrl && !row.error) out.set(row.path, row.signedUrl);
  }
  return out;
}

async function hydrateCollectionItems<T extends {
  preview_object_path?: string | null;
  thumbnail_object_path?: string | null;
  asset_object_path?: string | null;
}>(rows: T[]): Promise<Array<T & { preview_url?: string | null; thumbnail_url?: string | null; asset_url?: string | null }>> {
  const signed = await signCollectionAssetPaths(rows.flatMap((r) => [r.preview_object_path, r.thumbnail_object_path, r.asset_object_path]));
  return rows.map((r) => ({
    ...r,
    preview_url: r.preview_object_path ? (signed.get(r.preview_object_path) ?? null) : null,
    thumbnail_url: r.thumbnail_object_path ? (signed.get(r.thumbnail_object_path) ?? null) : null,
    asset_url: r.asset_object_path ? (signed.get(r.asset_object_path) ?? null) : null,
  }));
}

/** Attach profiles.avatar_url for each work.author_id (authors.user_id → profiles). */
async function hydrateWorkAuthorAvatars(works: Work[]): Promise<Work[]> {
  const authorIds = [...new Set(works.map((w) => w.author_id).filter(Boolean))];
  if (authorIds.length === 0) return works;
  try {
    const { data: rows, error: rpcErr } = await sb().rpc('list_author_avatars', {
      p_author_ids: authorIds,
    });
    if (!rpcErr && Array.isArray(rows) && rows.length) {
      const avatarByAuthor = new Map(
        (rows as Array<{ author_id: string; avatar_url?: string | null }>).map((r) => [
          String(r.author_id),
          r.avatar_url ? String(r.avatar_url) : null,
        ]),
      );
      return works.map((w) => ({
        ...w,
        author_avatar_url: avatarByAuthor.get(w.author_id) ?? w.author_avatar_url ?? null,
      }));
    }

    // Fallback if RPC not migrated yet: direct authors → profiles (needs 0053 grants)
    const { data: authors, error: aErr } = await sb()
      .from('authors')
      .select('id,user_id')
      .in('id', authorIds);
    if (aErr || !authors?.length) return works;
    const userIds = [...new Set(
      (authors as Array<{ id: string; user_id: string | null }>)
        .map((a) => a.user_id)
        .filter((id): id is string => Boolean(id)),
    )];
    if (userIds.length === 0) return works;
    const { data: profiles, error: pErr } = await sb()
      .from('profiles')
      .select('id,avatar_url')
      .in('id', userIds);
    if (pErr) return works;
    const avatarByUser = new Map(
      ((profiles ?? []) as Array<{ id: string; avatar_url?: string | null }>).map((p) => [
        p.id,
        p.avatar_url ?? null,
      ]),
    );
    const avatarByAuthor = new Map(
      (authors as Array<{ id: string; user_id: string | null }>).map((a) => [
        a.id,
        a.user_id ? (avatarByUser.get(a.user_id) ?? null) : null,
      ]),
    );
    return works.map((w) => ({
      ...w,
      author_avatar_url: avatarByAuthor.get(w.author_id) ?? w.author_avatar_url ?? null,
    }));
  } catch {
    return works;
  }
}

/** Map Supabase works row → frontend Work (mock-compatible) */
function mapWork(row: Record<string, unknown>): Work {
  const tags = Array.isArray(row.tags) ? (row.tags as string[]) : [];
  const dbRating = String(row.rating ?? 'general');
  const rawAge = String(row.age_rating ?? '');
  const age_rating: AgeRating = rawAge
    ? normalizeAgeRating(rawAge)
    : (dbRating === '18+' || tags.includes('18+') ? '18' : 'all');
  const rating = age_rating === '18' || dbRating === '18+' || tags.includes('18+') ? '18+' : 'ทั่วไป';
  const completed = Boolean(row.completed) || row.status === 'completed';
  return {
    id: String(row.id),
    slug: String(row.slug ?? ''),
    title: String(row.title ?? ''),
    synopsis: String(row.synopsis ?? ''),
    kind: (row.kind === 'manga' ? 'manga' : 'novel'),
    category: String(row.category ?? ''),
    tags,
    rating,
    age_rating,
    status: completed ? 'completed' : 'published',
    origin: row.origin === 'translation' ? 'translation' : 'original',
    cover_tone: (['default', 'warm', 'teal', 'rose', 'blue'].includes(String(row.cover_tone))
      ? String(row.cover_tone)
      : 'default') as Work['cover_tone'],
    cover_url: null,
    author_id: String(row.author_id ?? ''),
    author_name: String(row.author_name ?? ''),
    author_avatar_url: row.author_avatar_url != null ? String(row.author_avatar_url) : null,
    price_full_work: row.price_full_work == null ? null : Number(row.price_full_work),
    chapter_count: Number(row.chapter_count ?? 0),
    free_episode_count: Number(row.free_episode_count ?? 0),
    views: Number(row.views ?? 0),
    bookmark_count: Number(row.bookmark_count ?? 0),
    score: Number(row.score ?? 0),
    rating_count: Number(row.rating_count ?? 0),
    rank_daily: Number(row.rank_daily ?? 0),
    rank_weekly: Number(row.rank_weekly ?? 0),
    rank_monthly: Number(row.rank_monthly ?? 0),
    latest_at: String(row.latest_at ?? row.published_at ?? new Date().toISOString()),
    is_example_data: true,
    featured: Boolean(row.featured),
    popular: Boolean(row.popular),
    is_new: Boolean(row.is_new),
    require_phone_verify: Boolean(row.require_phone_verify),
    country_access_mode: (['none', 'block', 'allow'].includes(String(row.country_access_mode))
      ? String(row.country_access_mode)
      : 'none') as 'none' | 'block' | 'allow',
    country_codes: Array.isArray(row.country_codes)
      ? (row.country_codes as string[]).map((c) => String(c).toUpperCase())
      : [],
  };
}

function mapChapter(row: Record<string, unknown>): Chapter {
  const statusRaw = String(row.status ?? 'published');
  return {
    id: String(row.id),
    work_id: String(row.work_id),
    number: Number(row.number),
    title: String(row.title ?? ''),
    pricing: row.pricing === 'coin' ? 'coin' : 'free',
    coin_price: Number(row.coin_price ?? 0),
    follow_free: Boolean(row.follow_to_read ?? row.follow_free),
    published_at: String(row.publish_at ?? row.published_at ?? new Date().toISOString()),
    status: (['published', 'draft', 'pending_review', 'suspended', 'takedown'].includes(statusRaw)
      ? statusRaw
      : 'published') as Chapter['status'],
    is_example_data: true,
    description: String(row.description ?? ''),
    reading_format: row.reading_format === 'page' ? 'page' : 'webtoon',
    page_count: Number(row.page_count ?? 0),
    views: Number(row.views ?? 0),
  };
}

function sb() {
  const c = getSupabase();
  if (!c) throw appErr('SYS-001', 500);
  return c;
}

/** ข้อผิดพลาดที่ UI ใช้ตรวจการทำงาน (control flow) ยังโยนเป็น ApiError ตามแผน Phase 3 */
const CONTROL_STATUS: Record<string, number> = {
  EMAIL_PENDING: 401,
  DEVICE_LIMIT: 403,
  DEVICE_REVOKED: 401,
  ACCOUNT_SUSPENDED: 403,
  ACCOUNT_BANNED: 403,
  INSUFFICIENT_COINS: 402,
};

/** แปลข้อผิดพลาดจาก RPC / PostgREST ทั้งก้อน (ห้ามห่อ error.message) */
interface FreeWalletData {
  balance: number;
  nearest_expires_at: string | null;
  lots: FreeCoinLot[];
}

const EMPTY_FREE_WALLET: FreeWalletData = { balance: 0, nearest_expires_at: null, lots: [] };

function parseFreeWallet(data: unknown): FreeWalletData {
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    balance: Number(row.balance ?? 0),
    nearest_expires_at: row.nearest_expires_at ? String(row.nearest_expires_at) : null,
    lots: (Array.isArray(row.lots) ? row.lots as Array<Record<string, unknown>> : []).map((l) => ({
      id: String(l.id),
      source_ref: String(l.source_ref ?? ''),
      amount: Number(l.amount ?? 0),
      remaining: Number(l.remaining ?? 0),
      expired_amount: Number(l.expired_amount ?? 0),
      granted_at: String(l.granted_at ?? ''),
      expires_at: String(l.expires_at ?? ''),
      status: (l.status === 'expired' ? 'expired' : l.status === 'used' ? 'used' : 'active') as FreeCoinLot['status'],
    })),
  };
}

/** ยอดเหรียญฟรี — ถ้ายังไม่ได้รัน migration หรือเรียกไม่ได้ ให้ถือว่าไม่มีเหรียญฟรี (ไม่ทำให้กระเป๋าพัง) */
async function loadFreeWallet(): Promise<FreeWalletData> {
  try {
    const { data, error } = await sb().rpc('my_free_wallet');
    if (error) return EMPTY_FREE_WALLET;
    return parseFreeWallet(data);
  } catch {
    return EMPTY_FREE_WALLET;
  }
}

/** ยอดใช้ได้รวมหลังทำรายการ = เหรียญที่เติมเอง + เหรียญฟรีคงเหลือ */
function spendableBalance(row: Record<string, unknown>): number {
  return Number(row.balance ?? 0) + Number(row.free_balance ?? 0);
}

function adminFreeCoinErr(error: { message?: string }, scope: string): Error {
  const msg = error.message || '';
  if (/schema cache|Could not find|does not exist|PGRST202/i.test(msg)) return appErr('SYS-002', 400);
  return toAppError(error, { scope });
}

function rpcErr(error: unknown, scope?: string): Error {
  const msg = typeof error === 'string' ? error : (error as { message?: string } | null)?.message ?? '';
  const token = extractToken(msg);
  if (token && Object.prototype.hasOwnProperty.call(CONTROL_STATUS, token)) {
    return new ApiError(CONTROL_STATUS[token], token as ApiErrorCode);
  }
  return toAppError(error, { scope });
}

/** เรียก /api/line-login · /api/line-tools (POST JSON + JWT ถ้ามี) — error ถูกแปลงเป็น AppError ตาม catalog */
async function lineApi<T = Record<string, unknown>>(path: string, body: unknown, scope: string): Promise<T> {
  const { data } = await sb().auth.getSession();
  const token = data.session?.access_token;
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw toAppError(e, { scope });
  }
  if (!res.ok) {
    // LINE ปฏิเสธคำสั่ง: แสดงเหตุผลที่ LINE ตอบกลับมา (เช่น property ไหนไม่ผ่าน) แทนข้อความกว้าง ๆ
    let body: Record<string, unknown> = {};
    try { body = (await res.clone().json()) as Record<string, unknown>; } catch { /* ไม่ใช่ JSON */ }
    if (body.error === 'LINE_API_FAILED') {
      throw new AppError('ADM-034', {
        raw: { source: 'http', rawCode: 'LINE_API_FAILED', rawStatus: res.status },
        params: {
          step: String(body.step ?? ''),
          status: Number(body.status ?? 0),
          detail: typeof body.detail === 'string' && body.detail ? body.detail : 'LINE ไม่ได้ส่งรายละเอียดกลับมา',
        },
        scope,
      });
    }
    throw await appErrorFromResponse(res, { scope });
  }
  return (await res.json()) as T;
}

function mapLineSettings(data: unknown): LineSettings {
  const r = (data ?? {}) as Record<string, unknown>;
  const menu = Array.isArray(r.menu) ? r.menu as Array<Record<string, unknown>> : [];
  const replies = Array.isArray(r.auto_replies) ? r.auto_replies as Array<Record<string, unknown>> : [];
  const nodes = Array.isArray(r.flow_nodes) ? r.flow_nodes as Array<Record<string, unknown>> : [];
  return {
    login_enabled: Boolean(r.login_enabled),
    guided_enabled: Boolean(r.guided_enabled),
    flow_nodes: nodes.map((n) => ({
      id: String(n.id ?? ''),
      title: String(n.title ?? ''),
      reply: String(n.reply ?? ''),
      options: (Array.isArray(n.options) ? n.options as Array<Record<string, unknown>> : []).map((o) => ({
        label: String(o.label ?? ''),
        next: String(o.next ?? ''),
      })),
    })),
    webhook_enabled: Boolean(r.webhook_enabled),
    oa_add_friend_url: String(r.oa_add_friend_url ?? ''),
    welcome_message: String(r.welcome_message ?? ''),
    auto_ack_enabled: Boolean(r.auto_ack_enabled),
    ack_message: String(r.ack_message ?? ''),
    inquiry_prompt: String(r.inquiry_prompt ?? ''),
    auto_replies: replies.map((x) => ({
      keywords: Array.isArray(x.keywords) ? (x.keywords as unknown[]).map((k) => String(k)) : [],
      reply: String(x.reply ?? ''),
    })),
    menu: menu.map((b) => ({
      label: String(b.label ?? ''),
      type: (b.type === 'message' ? 'message' : 'uri') as 'uri' | 'message',
      value: String(b.value ?? ''),
      color: String(b.color ?? '#2f6fed'),
      ...(b.icon ? { icon: String(b.icon) } : {}),
      bg_image: b.bg_image ? String(b.bg_image) : null,
      ...(typeof b.show_label === 'boolean' ? { show_label: b.show_label } : {}),
    })),
    menu_chat_bar_text: String(r.menu_chat_bar_text ?? 'เมนู'),
    menu_bg: String(r.menu_bg ?? '#14142b'),
    rich_menu_id: String(r.rich_menu_id ?? ''),
    menu_synced_at: r.menu_synced_at ? String(r.menu_synced_at) : null,
    updated_at: String(r.updated_at ?? ''),
    can_manage: Boolean(r.can_manage),
  };
}

/** PostgREST schema-cache miss — migration not applied yet */
function isMissingRpc(message: string | undefined | null): boolean {
  const msg = message || '';
  return msg.includes('PGRST202') || /Could not find the function/i.test(msg) || /schema cache/i.test(msg);
}

function withTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = globalThis.setTimeout(() => {
      reject(new TransientAuthError(`${label} timeout after ${ms}ms`));
    }, ms);
    Promise.resolve(promise).then(
      (v) => {
        globalThis.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        globalThis.clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function registerCurrentDevice(): Promise<void> {
  const p = deviceRegisterPayload();
  const { error } = await sb().rpc('register_user_device', {
    p_device_key: p.device_key,
    p_label: p.label,
    p_platform: p.platform,
    p_user_agent: p.user_agent,
  });
  if (error) throw rpcErr(error, 'registerCurrentDevice');
}

async function touchCurrentDevice(): Promise<void> {
  // Hard timeout so a hung RPC never stalls background work / logout path.
  const rpc = Promise.resolve(sb().rpc('touch_user_device', { p_device_key: getDeviceKey() }));
  const { data, error } = await withTimeout(rpc, 3000, 'touch_user_device');
  if (error) throw rpcErr(error, 'touchCurrentDevice');
  // Soft miss when unregistered + at limit (0112) — not an error for session restore
  if (data && typeof data === 'object' && (data as { ok?: boolean; reason?: string }).ok === false) {
    const reason = String((data as { reason?: string }).reason || '');
    if (/DEVICE_LIMIT/i.test(reason)) return;
  }
}

async function listDevicesNow(): Promise<UserDevice[]> {
  const { data, error } = await sb().rpc('list_my_devices');
  if (error) throw rpcErr(error, 'listDevicesNow');
  const key = getDeviceKey();
  const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
  return rows.map((r): UserDevice => ({
    id: String(r.id),
    device_key: String(r.device_key ?? ''),
    label: String(r.label ?? 'Browser'),
    platform: String(r.platform ?? 'Unknown'),
    last_seen_at: String(r.last_seen_at ?? ''),
    created_at: String(r.created_at ?? ''),
    is_current: String(r.device_key ?? '') === key,
  }));
}

/** After auth succeeds: register this browser. On DEVICE_LIMIT keep session for picker. */
async function enforceDeviceOrSignOut(): Promise<void> {
  try {
    await registerCurrentDevice();
  } catch (e) {
    if (isCode(e, 'AUTH-014')) {
      // เครื่องที่ 6 เข้าไม่ได้: ออก session ของเบราว์เซอร์นี้ทันที (ไม่มีการเลือกเครื่องเพื่อแทนที่)
      await sb().auth.signOut().catch(() => undefined);
      throw appErr('AUTH-014', 403);
    }
    if (isCode(e, 'AUTH-015')) {
      await sb().auth.signOut().catch(() => undefined);
      throw e;
    }
    // Migration not applied yet — do not block login
    console.warn('register_user_device skipped', e);
  }
}

function mapPayoutIdentity(raw: unknown): WriterPayoutIdentity {
  const r = (raw ?? {}) as Record<string, unknown>;
  const status = String(r.status ?? 'none');
  return {
    complete: Boolean(r.complete),
    status: (['pending', 'approved', 'rejected'].includes(status) ? status : 'none') as PayoutIdentityStatus,
    review_note: r.review_note ? String(r.review_note) : null,
    legal_name: String(r.legal_name ?? ''),
    birth_date: r.birth_date ? String(r.birth_date) : null,
    phone: String(r.phone ?? ''),
    address: String(r.address ?? ''),
    address_line: String(r.address_line ?? ''),
    province: String(r.province ?? ''),
    district: String(r.district ?? ''),
    subdistrict: String(r.subdistrict ?? ''),
    postcode: String(r.postcode ?? ''),
    has_id_card: Boolean(r.has_id_card),
    has_bank_book: Boolean(r.has_bank_book),
    id_card_count: Number(r.id_card_count ?? 0),
    bank_book_count: Number(r.bank_book_count ?? 0),
    submitted_at: r.submitted_at ? String(r.submitted_at) : null,
  };
}

function parseAdminReport(r: Record<string, unknown>) {
  const reason = String(r.reason ?? '');
  const cat = reason.match(/^\[([^\]]+)\]/)?.[1]?.trim() || 'อื่น ๆ';
  const afterCat = reason.replace(/^\[[^\]]+\]\s*/, '');
  const [subjectLine, ...rest] = afterCat.split(/\n+/);
  const emailMatch = reason.match(/email:\s*(\S+)/i);
  return {
    id: String(r.id),
    category: cat,
    subject: (subjectLine || 'รายงาน').trim().slice(0, 120),
    detail: rest.join('\n').replace(/\n*email:\s*\S+/i, '').trim() || reason,
    email: emailMatch?.[1] || String(r.reporter_email || ''),
    reporter_name: String(r.reporter_name || ''),
    status: (String(r.status || 'open') === 'resolved' ? 'reviewed' : String(r.status || 'open')) as
      | 'open' | 'reviewing' | 'resolved' | 'rejected' | 'reviewed',
    created_at: String(r.created_at || ''),
    reason_raw: reason,
  };
}

function commentsQuery() {
  return sb()
    .from('comments')
    .select('id,chapter_id,work_id,user_id,body,created_at')
    .order('created_at', { ascending: false });
}

async function hydrateComments(rows: Array<Record<string, unknown>>): Promise<ReaderComment[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => String(r.id));
  const userIds = [...new Set(rows.map((r) => String(r.user_id)))];
  const me = await mapUser({ allowInactive: true }).catch(() => null);
  const [{ data: profiles }, { data: likes }] = await Promise.all([
    sb().from('profiles').select('id,display_name,avatar_url,profile_frame').in('id', userIds),
    sb().from('comment_likes').select('comment_id,user_id').in('comment_id', ids),
  ]);
  const profileById = new Map(
    ((profiles ?? []) as Array<{
      id: string;
      display_name: string | null;
      avatar_url?: string | null;
      profile_frame?: string | null;
    }>).map((p) => [
      p.id,
      {
        display_name: p.display_name || 'ผู้อ่าน',
        avatar_url: p.avatar_url ?? null,
        comment_frame: p.profile_frame ?? 'none',
      },
    ]),
  );
  const likeRows = (likes ?? []) as Array<{ comment_id: string; user_id: string }>;
  return rows.map((r) => {
    const id = String(r.id);
    const uid = String(r.user_id);
    const profile = profileById.get(uid);
    const mine = likeRows.filter((l) => l.comment_id === id);
    return {
      id,
      chapter_id: r.chapter_id != null ? String(r.chapter_id) : null,
      work_id: r.work_id != null ? String(r.work_id) : null,
      user_id: uid,
      display_name: profile?.display_name ?? 'ผู้อ่าน',
      avatar_url: profile?.avatar_url ?? null,
      comment_frame: profile?.comment_frame ?? 'none',
      body: String(r.body ?? ''),
      created_at: String(r.created_at ?? ''),
      like_count: mine.length,
      liked_by_me: Boolean(me && mine.some((l) => l.user_id === me.id)),
    };
  });
}

async function insertComment(input: {
  chapter_id?: string;
  work_id?: string;
  body: string;
}): Promise<ReaderComment> {
  const u = await mapUser();
  if (!u) throw appErr('AUTH-003', 401);
  const text = input.body.trim();
  if (text.length < 1 || text.length > 1000) {
    throw appErr('VAL-021', 400);
  }
  const payload: Record<string, unknown> = {
    user_id: u.id,
    body: text,
  };
  if (input.chapter_id) payload.chapter_id = input.chapter_id;
  if (input.work_id) payload.work_id = input.work_id;
  const { data, error } = await sb().from('comments').insert(payload).select('id,chapter_id,work_id,user_id,body,created_at').single();
  if (error) {
    const msg = error.message || '';
    // RLS reject when creator blocked this reader
    if (/row-level security|policy|violates/i.test(msg)) {
      throw appErr('PERM-006', 403);
    }
    throw toAppError(error, { scope: 'body' });
  }
  const list = await hydrateComments([data as Record<string, unknown>]);
  return list[0]!;
}

function profileStatusError(status: string | null | undefined): Error | null {
  if (!status || status === 'active') return null;
  if (status === 'suspended') {
    return new ApiError(403, 'ACCOUNT_SUSPENDED', 'บัญชีถูกระงับชั่วคราว — ติดต่อฝ่ายสนับสนุน');
  }
  if (status === 'closed') {
    return new ApiError(403, 'ACCOUNT_BANNED', 'บัญชีถูกแบนหรือปิดใช้งานแล้ว');
  }
  return new ApiError(403, 'ACCOUNT_SUSPENDED', 'บัญชีไม่พร้อมใช้งาน');
}

function mapWriterDealRow(row: Record<string, unknown>) {
  const rawStatus = String(row.status ?? '').toLowerCase();
  const status = (rawStatus === 'suspended' || rawStatus === 'cancelled' || rawStatus === 'active')
    ? rawStatus
    : (row.active === false ? 'suspended' : 'active');
  return {
    code: String(row.code),
    label: String(row.label ?? ''),
    start_tier_id: String(row.start_tier_id),
    lock_months: Number(row.lock_months ?? 0),
    active: status === 'active',
    status: status as 'active' | 'suspended' | 'cancelled',
    note: row.note ? String(row.note) : '',
  };
}

/** Touch this browser after the session is already restored. Revocation still signs out. */
function enforceDeviceInBackground(userId: string): void {
  void touchCurrentDevice().then(undefined, async (e: unknown) => {
    if (!isCode(e, 'AUTH-015')) return;
    const { data } = await sb().auth.getSession().catch(() => ({ data: { session: null } }));
    if (data.session?.user?.id !== userId) return;
    await sb().auth.signOut().catch(() => undefined);
  });
}

/** Last session bootstrap timings (ms) — for profiling hard-nav "กำลังตรวจสอบเซสชัน…". */
export let lastSessionBootstrapTimings: {
  getSessionMs: number;
  getUserMs: number;
  profileMs: number;
  totalMapUserMs: number;
  parallel: boolean;
} | null = null;

async function mapUser(opts?: { allowInactive?: boolean }): Promise<SessionUser | null> {
  const t0 = performance.now();
  const client = sb();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  const getSessionMs = performance.now() - t0;
  const session = sessionData.session;
  if (!session?.access_token) {
    if (sessionError && isTransientAuthFailure(sessionError)) {
      throw new TransientAuthError(sessionError.message);
    }
    lastSessionBootstrapTimings = {
      getSessionMs,
      getUserMs: 0,
      profileMs: 0,
      totalMapUserMs: performance.now() - t0,
      parallel: true,
    };
    return null;
  }

  const sessionUserId = session.user?.id;
  type ProfileRow = {
    display_name?: string;
    watermark_id?: string;
    avatar_url?: string | null;
    is_adult?: boolean;
    birth_date?: string | null;
    status?: string;
    phone?: string | null;
    phone_verified_at?: string | null;
  };

  // Parallel: verify JWT + load profile (device touch stays background-only).
  const tUser0 = performance.now();
  const userP = withTimeout(client.auth.getUser(), 2500, 'getUser').then(
    (res) => ({ ok: true as const, res, ms: performance.now() - tUser0 }),
    (e) => ({ ok: false as const, error: e, ms: performance.now() - tUser0 }),
  );
  const tProf0 = performance.now();
  const profileP = sessionUserId
    ? withTimeout(
      client
        .from('profiles')
        .select('display_name,watermark_id,avatar_url,is_adult,status')
        .eq('id', sessionUserId)
        .maybeSingle()
        .then((r) => r),
      2500,
      'profile',
    ).then(
      (r) => ({ ok: true as const, data: r.data as ProfileRow | null, ms: performance.now() - tProf0 }),
      (e) => ({ ok: false as const, error: e, ms: performance.now() - tProf0 }),
    )
    : Promise.resolve({ ok: false as const, error: new Error('no session user'), ms: 0 });

  const [userOutcome, profileOutcome] = await Promise.all([userP, profileP]);

  let verified: { id: string; email?: string | null; user_metadata?: Record<string, unknown> | null } | null = null;
  let userError: unknown = null;
  if (userOutcome.ok) {
    const u = userOutcome.res.data.user;
    verified = u
      ? {
          id: u.id,
          email: u.email,
          user_metadata: (u.user_metadata ?? null) as Record<string, unknown> | null,
        }
      : null;
    userError = userOutcome.res.error;
  } else {
    userError = userOutcome.error;
  }

  const decision = decideAuthRead({
    hasSession: true,
    hasVerifiedUser: Boolean(verified),
    sessionTransient: false,
    userTransient: isTransientAuthFailure(userError),
  });
  if (decision === 'provisional') {
    if (!session.user?.id) throw new TransientAuthError();
    lastSessionBootstrapTimings = {
      getSessionMs,
      getUserMs: userOutcome.ms,
      profileMs: profileOutcome.ms,
      totalMapUserMs: performance.now() - t0,
      parallel: true,
    };
    return sessionUserFromAuthUser({
      id: session.user.id,
      email: session.user.email,
      user_metadata: (session.user.user_metadata ?? null) as Record<string, unknown> | null,
    });
  }
  if (decision !== 'verified' || !verified) {
    lastSessionBootstrapTimings = {
      getSessionMs,
      getUserMs: userOutcome.ms,
      profileMs: profileOutcome.ms,
      totalMapUserMs: performance.now() - t0,
      parallel: true,
    };
    return null;
  }

  const data = { user: verified };
  const profile = profileOutcome.ok ? profileOutcome.data : null;

  const status = String(profile?.status ?? 'active');
  if (!opts?.allowInactive) {
    const blocked = profileStatusError(status);
    if (blocked) {
      await client.auth.signOut().catch(() => undefined);
      throw blocked;
    }
  }
  const meta = data.user.user_metadata as {
    display_name?: string;
    avatar_url?: string;
    picture?: string;
    birth_date?: string;
  } | undefined;
  const avatar =
    (profile?.avatar_url && String(profile.avatar_url).trim())
    || (meta?.avatar_url && String(meta.avatar_url).trim())
    || (meta?.picture && String(meta.picture).trim())
    || null;
  const birthFromProfile = profile?.birth_date ? String(profile.birth_date).slice(0, 10) : null;
  const birthFromMeta = meta?.birth_date ? String(meta.birth_date).slice(0, 10) : null;
  lastSessionBootstrapTimings = {
    getSessionMs,
    getUserMs: userOutcome.ms,
    profileMs: profileOutcome.ms,
    totalMapUserMs: performance.now() - t0,
    parallel: true,
  };
  if (import.meta.env.DEV) {
    console.info('[session-bootstrap]', lastSessionBootstrapTimings);
  }
  return {
    id: data.user.id,
    email: data.user.email ?? '',
    display_name: (profile?.display_name || meta?.display_name || data.user.email |…42347 tokens truncated…iterDealCode' });
    }
    return mapWriterDealRow(data as Record<string, unknown>);
  },

  async listWriterTierHistory(authorId) {
    let q = sb().from('writer_tier_history').select('*').order('created_at', { ascending: false }).limit(50);
    if (authorId) q = q.eq('author_id', authorId);
    const { data, error } = await q;
    if (error) throw toAppError(error, { scope: 'listWriterTierHistory' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      author_id: String(r.author_id),
      from_tier: String(r.from_tier),
      to_tier: String(r.to_tier),
      reason: String(r.reason),
      month_key: String(r.month_key),
      month_sales: Number(r.month_sales ?? 0),
      note: r.note ? String(r.note) : null,
      created_at: String(r.created_at),
    }));
  },

  async myWriterFinance() {
    const { data, error } = await sb().rpc('my_writer_finance');
    if (error) throw toAppError(error, { scope: 'myWriterFinance' });
    const row = (data ?? {}) as Record<string, unknown>;
    const ach = row.achievement as Record<string, unknown> | null;
    const profile = row.payout_profile as Record<string, unknown> | null;
    return {
      author_id: String(row.author_id ?? ''),
      available: Number(row.available ?? 0),
      diamond_balance: Number(row.diamond_balance ?? 0),
      bank_document_id: row.bank_document_id ? String(row.bank_document_id) : null,
      bank_verified: Boolean(row.bank_verified),
      payout_profile_complete: Boolean(row.payout_profile_complete),
      payout_profile: profile
        ? {
          method: (profile.method === 'crypto' ? 'crypto' : 'bank') as 'bank' | 'crypto',
          currency: (profile.currency === 'USDT' ? 'USDT' : 'THB') as 'THB' | 'USDT',
          bank_name: profile.bank_name ? String(profile.bank_name) : null,
          account_name: String(profile.account_name ?? profile.bank_account_name ?? ''),
          bank_account_name: String(profile.account_name ?? profile.bank_account_name ?? ''),
          bank_account_number: profile.bank_account_number ? String(profile.bank_account_number) : null,
          crypto_network: profile.crypto_network ? String(profile.crypto_network) : null,
          crypto_address: profile.crypto_address ? String(profile.crypto_address) : null,
          terms_accepted_at: profile.terms_accepted_at ? String(profile.terms_accepted_at) : undefined,
          updated_at: profile.updated_at ? String(profile.updated_at) : undefined,
        }
        : null,
      achievement: ach && Object.keys(ach).length
        ? {
          lifetime_sales: Number(ach.lifetime_sales ?? 0),
          month_sales: Number(ach.month_sales ?? 0),
          month_key: String(ach.month_key ?? ''),
          tier_id: String(ach.tier_id ?? 't1'),
          tier_label: String(ach.tier_label ?? 'ระดับ 1'),
          fee_bps: Number(ach.fee_bps),
          maintain_need: Number(ach.maintain_need ?? 0),
          promote_target: ach.promote_target == null ? null : Number(ach.promote_target),
          grace_until_month: ach.grace_until_month ? String(ach.grace_until_month) : null,
          in_grace: Boolean(ach.in_grace),
          tier_locked_until: ach.tier_locked_until ? String(ach.tier_locked_until) : null,
          tier_locked: Boolean(ach.tier_locked),
          payouts_per_month: ach.payouts_per_month == null ? null : Number(ach.payouts_per_month),
          payout_min: Number(ach.payout_min),
          payout_max: Number(ach.payout_max),
          payouts_used_this_month: Number(ach.payouts_used_this_month ?? 0),
          can_promo_banner: Boolean(ach.can_promo_banner),
        }
        : null,
      // ค่าตั้งค่าแพลตฟอร์มมาจากฐานข้อมูลเท่านั้น — ไม่มีค่า = undefined (UI ไม่เดา/ไม่คำนวณ)
      platform_minimum_payout: numOrUndef(row.platform_minimum_payout),
      crypto_minimum_payout: numOrUndef(row.crypto_minimum_payout),
      payout_extra_fee: numOrUndef(row.payout_extra_fee),
      hold_days: numOrUndef(row.hold_days),
      diamond_to_gold_rate: numOrUndef(row.diamond_to_gold_rate),
      diamond_to_baht_rate: numOrUndef(row.diamond_to_baht_rate),
    };
  },

  async adminGetPayoutPlatformSettings() {
    const { data, error } = await sb().rpc('admin_get_payout_platform_settings');
    if (error) throw toAppError(error, { scope: 'adminGetPayoutPlatformSettings' });
    const r = (data ?? {}) as Record<string, unknown>;
    return mapPayoutPlatformSettings(r);
  },

  async adminUpdatePayoutPlatformSettings(input) {
    const { data, error } = await sb().rpc('admin_update_payout_platform_settings', {
      p_minimum_payout: input.minimum_payout ?? null,
      p_payout_extra_fee: input.payout_extra_fee ?? null,
      p_hold_days: input.hold_days ?? null,
      p_diamond_to_gold_rate: input.diamond_to_gold_rate ?? null,
      p_diamond_to_baht_rate: input.diamond_to_baht_rate ?? null,
      p_crypto_minimum_payout: input.crypto_minimum_payout ?? null,
    });
    if (error) throw toAppError(error, { scope: 'adminUpdatePayoutPlatformSettings' });
    return mapPayoutPlatformSettings((data ?? {}) as Record<string, unknown>);
  },

  async requestPayout(amount, bankDocumentId, requestId) {
    const { data, error } = await sb().rpc('request_payout', {
      p_amount: amount,
      p_bank_document: bankDocumentId,
      p_request: requestId,
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('AUTHOR_FUNDS_HELD')) {
        throw appErr('PAY-202', 400);
      }
      if (msg.includes('PAYOUT_PROFILE_REQUIRED')) {
        throw appErr('PAY-201', 400);
      }
      if (msg.includes('PAYOUT_UNAVAILABLE')) {
        throw appErr('PAY-200', 400);
      }
      if (msg.includes('AUTHOR_UNAVAILABLE')) {
        throw appErr('PERM-003', 403);
      }
      if (msg.includes('REAUTH_REQUIRED')) {
        throw appErr('AUTH-017', 401);
      }
      throw toAppError(error, { scope: 'requestPayout' });
    }
    return String(data);
  },

  async upsertBankDocument(storagePath) {
    const { data, error } = await sb().rpc('writer_upsert_bank_document', {
      p_storage_path: storagePath,
    });
    if (error) throw toAppError(error, { scope: 'upsertBankDocument' });
    return String(data);
  },

  async listPayouts(status = 'all') {
    const { data, error } = await sb().rpc('admin_list_payouts', { p_status: status });
    if (error) throw toAppError(error, { scope: 'listPayouts' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      author_id: String(r.author_id),
      author_name: String(r.author_name ?? ''),
      amount: Number(r.amount ?? 0),
      fee_amount: Number(r.fee_amount ?? 0),
      baht_rate: numOrUndef(r.baht_rate) ?? null,
      status: String(r.status),
      // null ต้องคงเป็น null — String(null) กลายเป็น "null" แล้วส่งเข้า RPC (uuid) จนเกิด VAL-001
      bank_document_id: r.bank_document_id ? String(r.bank_document_id) : null,
      bank_verified: Boolean(r.bank_verified),
      created_at: String(r.created_at),
      paid_at: r.paid_at ? String(r.paid_at) : null,
      admin_notes: r.admin_notes ? String(r.admin_notes) : null,
      payout_method: r.payout_method === 'crypto' ? 'crypto' : r.payout_method === 'bank' ? 'bank' : null,
      bank_name: r.bank_name ? String(r.bank_name) : null,
      account_name: r.account_name ? String(r.account_name) : null,
      account_last4: r.account_last4 ? String(r.account_last4) : null,
      crypto_network: r.crypto_network ? String(r.crypto_network) : null,
      has_bank_book: Boolean(r.has_bank_book),
    }));
  },

  async adminRevealPayoutAccount(payoutId) {
    const { data, error } = await sb().rpc('admin_reveal_payout_account', { p_payout: payoutId });
    if (error) throw toAppError(error, { scope: 'adminRevealPayoutAccount' });
    const r = (data ?? {}) as Record<string, unknown>;
    const strOrNull = (v: unknown) => (v ? String(v) : null);
    return {
      payout_method: r.payout_method === 'crypto' ? 'crypto' : r.payout_method === 'bank' ? 'bank' : null,
      bank_name: strOrNull(r.bank_name),
      account_name: strOrNull(r.account_name),
      bank_account_number: strOrNull(r.bank_account_number),
      crypto_network: strOrNull(r.crypto_network),
      crypto_address: strOrNull(r.crypto_address),
      bank_book_paths: Array.isArray(r.bank_book_paths) ? r.bank_book_paths.map(String) : [],
    };
  },

  async reviewPayout(payoutId, status, note) {
    const { error } = await sb().rpc('admin_review_payout', {
      p_payout: payoutId,
      p_status: status,
      p_note: note,
    });
    if (error) throw toAppError(error, { scope: 'reviewPayout' });
  },

  async markPayoutPaid(payoutId, note) {
    const { error } = await sb().rpc('admin_mock_pay_payout', {
      p_payout: payoutId,
      p_note: note,
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('NOTE_REQUIRED')) {
        throw appErr('PAY-206', 400);
      }
      if (msg.includes('FORBIDDEN')) {
        throw appErr('PERM-004', 403);
      }
      if (msg.includes('PAYOUT_UNAVAILABLE')) {
        throw appErr('PAY-204', 400);
      }
      throw toAppError(error, { scope: 'markPayoutPaid' });
    }
  },

  async verifyAuthorBank(documentId, note) {
    const { error } = await sb().rpc('admin_verify_author_bank', {
      p_document: documentId,
      p_note: note,
    });
    if (error) throw toAppError(error, { scope: 'verifyAuthorBank' });
  },

  async listMyPayouts() {
    const author = await this.getMyAuthor();
    if (!author) return [];
    const { data, error } = await sb()
      .from('payout_requests')
      .select('id,author_id,amount,fee_amount,baht_rate,status,bank_document_id,created_at,paid_at,admin_notes')
      .eq('author_id', author.id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw toAppError(error, { scope: 'listMyPayouts' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      author_id: String(r.author_id),
      author_name: author.display_name,
      amount: Number(r.amount ?? 0),
      fee_amount: Number(r.fee_amount ?? 0),
      baht_rate: numOrUndef(r.baht_rate) ?? null,
      status: String(r.status),
      bank_document_id: String(r.bank_document_id ?? ''),
      bank_verified: false,
      created_at: String(r.created_at),
      paid_at: r.paid_at ? String(r.paid_at) : null,
      admin_notes: r.admin_notes ? String(r.admin_notes) : null,
    }));
  },

  async writerSalesHistory(opts) {
    const { data, error } = await sb().rpc('writer_sales_history', {
      p_from: opts?.from ?? null,
      p_to: opts?.to ?? null,
      p_limit: opts?.limit ?? 100,
    });
    if (error) {
      if (isMissingRpc(error.message)) return [];
      throw rpcErr(error, 'writerSalesHistory');
    }
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => ({
      id: String(r.id ?? ''),
      created_at: String(r.created_at ?? ''),
      buyer_id: String(r.buyer_id ?? ''),
      buyer_name: String(r.buyer_name ?? 'ผู้อ่าน'),
      work_id: String(r.work_id ?? ''),
      work_title: String(r.work_title ?? ''),
      work_slug: String(r.work_slug ?? ''),
      chapter_id: String(r.chapter_id ?? ''),
      chapter_number: Number(r.chapter_number ?? 0),
      chapter_title: String(r.chapter_title ?? ''),
      writer_amount: Number(r.writer_amount ?? 0),
      sale_amount: Number(r.sale_amount ?? 0),
    }));
  },

  async writerSalesDaily(opts) {
    const { data, error } = await sb().rpc('writer_sales_daily', {
      p_from: opts?.from ?? null,
      p_to: opts?.to ?? null,
    });
    if (error) {
      if (isMissingRpc(error.message)) return [];
      throw rpcErr(error, 'writerSalesDaily');
    }
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => ({
      day: String(r.day ?? ''),
      sales_count: Number(r.sales_count ?? 0),
      writer_amount: Number(r.writer_amount ?? 0),
    }));
  },

  async writerListReports(limit = 100) {
    const { data, error } = await sb().rpc('writer_list_reports', { p_limit: limit });
    if (error) {
      if (isMissingRpc(error.message)) return [];
      throw rpcErr(error, 'writerListReports');
    }
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => ({
      id: String(r.id ?? ''),
      reason: String(r.reason ?? ''),
      status: String(r.status ?? 'open'),
      created_at: String(r.created_at ?? ''),
      work_id: r.work_id ? String(r.work_id) : null,
      work_title: r.work_title ? String(r.work_title) : null,
      work_slug: r.work_slug ? String(r.work_slug) : null,
      chapter_id: r.chapter_id ? String(r.chapter_id) : null,
      chapter_number: r.chapter_number == null ? null : Number(r.chapter_number),
      reporter_name: String(r.reporter_name ?? 'ผู้อ่าน'),
    }));
  },

  async writerListComments(opts) {
    const { data, error } = await sb().rpc('writer_list_comments', {
      p_status: opts?.status ?? 'visible',
      p_include_deleted: opts?.includeDeleted ?? false,
      p_limit: opts?.limit ?? 100,
    });
    if (error) {
      if (isMissingRpc(error.message)) return [];
      throw rpcErr(error, 'writerListComments');
    }
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => {
      const st = String(r.status ?? 'visible');
      return {
        id: String(r.id ?? ''),
        body: String(r.body ?? ''),
        status: (['visible', 'hidden', 'deleted'].includes(st)
          ? st
          : 'visible') as 'visible' | 'hidden' | 'deleted',
        created_at: String(r.created_at ?? ''),
        user_id: String(r.user_id ?? ''),
        display_name: String(r.display_name ?? 'ผู้อ่าน'),
        avatar_url: r.avatar_url ? String(r.avatar_url) : null,
        work_id: r.work_id ? String(r.work_id) : null,
        work_title: r.work_title ? String(r.work_title) : null,
        work_slug: r.work_slug ? String(r.work_slug) : null,
        chapter_id: r.chapter_id ? String(r.chapter_id) : null,
        chapter_number: r.chapter_number == null ? null : Number(r.chapter_number),
      };
    });
  },

  async writerSetCommentStatus(commentId, status, note) {
    const { data, error } = await sb().rpc('writer_set_comment_status', {
      p_comment: commentId,
      p_status: status,
      p_note: note ?? null,
    });
    if (error) {
      if (isMissingRpc(error.message)) {
        throw appErr('SYS-002', 503);
      }
      throw rpcErr(error, 'writerSetCommentStatus');
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return { id: String(row.id ?? commentId), status: String(row.status ?? status) };
  },

  async writerListBlocks(limit = 200) {
    const { data, error } = await sb().rpc('writer_list_blocks', {
      p_limit: Math.min(Math.max(limit, 1), 500),
    });
    if (error) {
      if (isMissingRpc(error.message)) return [];
      throw rpcErr(error, 'writerListBlocks');
    }
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => ({
      user_id: String(r.user_id ?? ''),
      display_name: String(r.display_name ?? 'ผู้อ่าน'),
      avatar_url: r.avatar_url ? String(r.avatar_url) : null,
      note: r.note != null ? String(r.note) : null,
      created_at: String(r.created_at ?? ''),
    }));
  },

  async writerBlockUser(userId, note) {
    const { data, error } = await sb().rpc('writer_block_user', {
      p_user: userId,
      p_note: note ?? null,
    });
    if (error) {
      const msg = error.message || '';
      if (isMissingRpc(msg)) {
        throw appErr('SYS-002', 503);
      }
      if (/CANNOT_BLOCK_SELF/i.test(msg)) {
        throw appErr('WRT-009', 400);
      }
      if (/USER_NOT_FOUND/i.test(msg)) {
        throw appErr('CNT-007', 404);
      }
      throw rpcErr(error, 'writerBlockUser');
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return { user_id: String(row.user_id ?? userId), blocked: Boolean(row.blocked ?? true) };
  },

  async writerUnblockUser(userId) {
    const { data, error } = await sb().rpc('writer_unblock_user', { p_user: userId });
    if (error) {
      const msg = error.message || '';
      if (isMissingRpc(msg)) {
        throw appErr('SYS-002', 503);
      }
      if (/NOT_FOUND/i.test(msg)) {
        throw appErr('CNT-001', 404);
      }
      throw rpcErr(error, 'writerUnblockUser');
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return { user_id: String(row.user_id ?? userId), blocked: Boolean(row.blocked ?? false) };
  },
};

async function listWriterChaptersByWorkIdsImpl(workIds: string[]): Promise<Record<string, WriterChapter[]>> {
  const ids = [...new Set(workIds.map(String).filter(Boolean))];
  if (!ids.length) return {};
  const client = sb();
  const { data, error } = await client
    .from('chapters')
    .select('id,work_id,number,title,description,pricing,coin_price,follow_to_read,status,reading_format,page_count,views,publish_at,created_at')
    .in('work_id', ids)
    .order('number');
  if (error) throw toAppError(error, { scope: 'listWriterChaptersByWorkIdsImpl' });
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const chapterIds = rows.map((r) => String(r.id));
  const commentCount = new Map<string, number>();
  if (chapterIds.length) {
    const { data: comments } = await client
      .from('comments')
      .select('chapter_id')
      .in('chapter_id', chapterIds);
    for (const row of comments ?? []) {
      const cid = String((row as { chapter_id: string }).chapter_id);
      commentCount.set(cid, (commentCount.get(cid) ?? 0) + 1);
    }
  }
  const out: Record<string, WriterChapter[]> = {};
  for (const id of ids) out[id] = [];
  for (const row of rows) {
    const wid = String(row.work_id);
    if (!out[wid]) out[wid] = [];
    out[wid].push(mapWriterChapterLite(row, commentCount.get(String(row.id)) ?? 0));
  }
  return out;
}

function mapWriterChapterLite(row: Record<string, unknown>, commentCount = 0): WriterChapter {
  const statusRaw = String(row.status ?? 'draft');
  return {
    id: String(row.id),
    work_id: String(row.work_id),
    number: Number(row.number),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    pricing: (row.pricing === 'coin' ? 'coin' : 'free') as 'free' | 'coin',
    coin_price: Number(row.coin_price ?? 0),
    follow_free: Boolean(row.follow_to_read ?? row.follow_free),
    status: (['draft', 'pending_review', 'published', 'suspended', 'takedown'].includes(statusRaw)
      ? statusRaw
      : 'draft') as 'draft' | 'pending_review' | 'published' | 'suspended' | 'takedown',
    reading_format: (row.reading_format === 'page' ? 'page' : 'webtoon') as 'webtoon' | 'page',
    page_count: Number(row.page_count ?? 0),
    views: Number(row.views ?? 0),
    publish_at: row.publish_at ? String(row.publish_at) : null,
    created_at: String(row.created_at ?? new Date().toISOString()),
    pages: [],
    comment_count: commentCount,
  };
}

async function hydrateWriterChapter(row: Record<string, unknown>): Promise<WriterChapter> {
  const id = String(row.id);
  const client = sb();
  const [pagesRes, commentsRes] = await Promise.all([
    client
      .from('chapter_pages')
      .select('page_number,storage_path')
      .eq('chapter_id', id)
      .order('page_number'),
    client
      .from('comments')
      .select('id', { count: 'exact', head: true })
      .eq('chapter_id', id),
  ]);

  const pageRows = pagesRes.data ?? [];
  const paths = pageRows.map((p) => String(p.storage_path));
  const signedByPath = new Map<string, string | null>();
  if (paths.length) {
    try {
      const { data: signed } = await client.storage.from('manga-pages').createSignedUrls(paths, 60 * 60);
      for (const item of signed ?? []) {
        if (item.path) signedByPath.set(String(item.path), item.signedUrl ?? null);
      }
    } catch {
      /* preview optional */
    }
  }

  const hydrated = pageRows.map((p) => {
    const path = String(p.storage_path);
    return {
      page_number: Number(p.page_number),
      storage_path: path,
      preview_url: signedByPath.get(path) ?? null,
    };
  });

  const base = mapWriterChapterLite(row, Number(commentsRes.count ?? 0));
  return {
    ...base,
    page_count: Number(row.page_count ?? hydrated.length),
    pages: hydrated,
  };
}

function mapCategory(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    slug: String(row.slug ?? ''),
    icon_key: row.icon_key as Category['icon_key'],
    sort_order: Number(row.sort_order ?? 0),
    active: Boolean(row.active),
    requires_adult: Boolean(row.requires_adult),
  };
}

function mapWorkType(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    slug: String(row.slug ?? ''),
    maps_to_kind: row.maps_to_kind === 'manga' || row.maps_to_kind === 'novel'
      ? (row.maps_to_kind as 'novel' | 'manga')
      : null,
    sort_order: Number(row.sort_order ?? 0),
    active: Boolean(row.active),
  };
}

function mapAuthor(row: Record<string, unknown>) {
  const content_types = Array.isArray(row.content_types)
    ? (row.content_types as string[]).map(String)
    : [];
  const preferred_genres = Array.isArray(row.preferred_genres)
    ? (row.preferred_genres as string[]).map(String)
    : [];
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    display_name: String(row.display_name ?? ''),
    bio: String(row.bio ?? ''),
    content_types,
    preferred_genres,
    portfolio_url: row.portfolio_url ? String(row.portfolio_url) : undefined,
    marketing_code: row.marketing_code ? String(row.marketing_code) : undefined,
    banner_url: row.banner_url != null ? String(row.banner_url) : null,
    banner_path: row.banner_path != null ? String(row.banner_path) : null,
    status: (row.status as 'pending' | 'approved' | 'rejected' | 'suspended') || 'pending',
    created_at: String(row.created_at ?? new Date().toISOString()),
    approved_at: row.approved_at ? String(row.approved_at) : undefined,
    reject_reason: row.reject_reason ? String(row.reject_reason) : undefined,
  };
}

function mapWriterWork(row: Record<string, unknown>, cats: { id: string; name: string }[]): WriterWork {
  const categoryIds = Array.isArray(row.category_ids)
    ? (row.category_ids as string[])
    : [];
  const category = String(row.category ?? '');
  const resolvedIds = categoryIds.length
    ? categoryIds
    : cats.filter((c) => c.name === category).map((c) => c.id);
  const coverPath = row.cover_path ? String(row.cover_path) : null;
  const origin: WorkOrigin = row.origin === 'translation' ? 'translation' : 'original';
  return {
    id: String(row.id),
    author_id: String(row.author_id),
    slug: String(row.slug ?? ''),
    title: String(row.title ?? ''),
    original_title: String(row.original_title ?? row.title ?? ''),
    short_synopsis: String(row.short_synopsis ?? ''),
    synopsis: String(row.synopsis ?? ''),
    kind: (row.kind === 'manga' ? 'manga' : 'novel') as 'novel' | 'manga',
    category,
    category_ids: resolvedIds,
    age_rating: (() => {
      const raw = String(row.age_rating ?? '');
      if (raw === '15') return '17' as const;
      if (['all', '7', '13', '17', '18'].includes(raw)) return raw as 'all' | '7' | '13' | '17' | '18';
      return (String(row.rating) === '18+' ? '18' : 'all') as 'all' | '7' | '13' | '17' | '18';
    })(),
    language: (row.language === 'en' ? 'en' : 'th') as 'th' | 'en',
    series_status: (row.series_status === 'completed' || row.completed
      ? 'completed'
      : 'ongoing') as 'ongoing' | 'completed',
    status: (['draft', 'pending_review', 'published', 'suspended', 'takedown'].includes(String(row.status))
      ? String(row.status)
      : 'draft') as 'draft' | 'pending_review' | 'published' | 'suspended' | 'takedown',
    origin,
    rights_attested_at: row.rights_attested_at ? String(row.rights_attested_at) : null,
    canvas_approved_at: row.canvas_approved_at ? String(row.canvas_approved_at) : null,
    price_full_work: row.price_full_work == null ? null : Number(row.price_full_work),
    free_episode_count: Number(row.free_episode_count ?? 0),
    cover_tone: (['default', 'warm', 'teal', 'rose', 'blue'].includes(String(row.cover_tone))
      ? String(row.cover_tone)
      : 'default') as 'default' | 'warm' | 'teal' | 'rose' | 'blue',
    cover_url: null,
    cover_path: coverPath,
    created_at: String(row.created_at ?? new Date().toISOString()),
    updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    chapter_count: Number(row.chapter_count ?? 0),
    require_phone_verify: Boolean(row.require_phone_verify),
    country_access_mode: (['none', 'block', 'allow'].includes(String(row.country_access_mode))
      ? String(row.country_access_mode)
      : 'none') as 'none' | 'block' | 'allow',
    country_codes: Array.isArray(row.country_codes)
      ? (row.country_codes as string[]).map((c) => String(c).toUpperCase())
      : [],
  };
}

async function publishChapterRpc(chapterId: string, publishAt?: string | null) {
  const { error } = await sb().rpc('publish_chapter', {
    p_chapter: chapterId,
    p_publish_at: publishAt || null,
  });
  if (error) {
    const msg = error.message || '';
    if (msg.includes('NO_PAGES')) throw appErr('WRT-001', 400);
    if (msg.includes('NO_CONTENT')) throw appErr('WRT-002', 400);
    if (msg.includes('REVIEW_REQUIRED')) throw appErr('WRT-003', 400);
    if (msg.includes('FORBIDDEN')) throw appErr('PERM-001', 403);
    throw toAppError(error, { scope: 'publishChapterRpc' });
  }
  const { data, error: getErr } = await sb().from('chapters').select('*').eq('id', chapterId).maybeSingle();
  if (getErr) throw toAppError(getErr, { scope: 'publishChapterRpc' });
  if (!data) throw appErr('CNT-001', 404);
  return hydrateWriterChapter(data as Record<string, unknown>);
}

async function submitChapterForReviewRpc(chapterId: string, publishAt?: string | null) {
  const { error } = await sb().rpc('submit_chapter_for_review', {
    p_chapter: chapterId,
    p_publish_at: publishAt || null,
  });
  if (error) {
    const msg = error.message || '';
    if (msg.includes('NO_PAGES')) throw appErr('WRT-001', 400);
    if (msg.includes('NO_CONTENT')) throw appErr('WRT-002', 400);
    if (msg.includes('RIGHTS_REQUIRED')) throw appErr('WRT-004', 400);
    if (msg.includes('FORBIDDEN')) throw appErr('PERM-001', 403);
    throw toAppError(error, { scope: 'submitChapterForReviewRpc' });
  }
  const { data, error: getErr } = await sb().from('chapters').select('*').eq('id', chapterId).maybeSingle();
  if (getErr) throw toAppError(getErr, { scope: 'submitChapterForReviewRpc' });
  if (!data) throw appErr('CNT-001', 404);
  return hydrateWriterChapter(data as Record<string, unknown>);
}

function mapCoinPack(row: Record<string, unknown>): CoinPack {
  const limit = Number(row.bonus_claim_limit ?? 0);
  const used = row.bonus_claims_used == null ? undefined : Number(row.bonus_claims_used);
  const eligible = row.bonus_eligible == null
    ? undefined
    : Boolean(row.bonus_eligible);
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    coins: Number(row.coins ?? 0),
    bonus_coins: Number(row.bonus_coins ?? 0),
    bonus_claim_limit: limit,
    bonus_claims_used: used,
    bonus_eligible: eligible,
    amount_thb: Number(row.amount_thb ?? 0),
    active: Boolean(row.active),
    is_example_data: Boolean(row.is_example_data),
  };
}

function mapGoldPromoCode(row: Record<string, unknown>) {
  const per = Number(row.gold_per_redeem ?? 0);
  const limit = Number(row.total_gold_limit ?? 0);
  const redeemed = Number(row.gold_redeemed ?? 0);
  const maxUsers = row.max_users == null || row.max_users === '' ? null : Number(row.max_users);
  const emailsRaw = row.allowed_emails;
  const allowed_emails = Array.isArray(emailsRaw)
    ? emailsRaw.map((e) => String(e).trim().toLowerCase()).filter(Boolean)
    : [];
  const poolMax = per > 0 ? Math.floor(limit / per) : 0;
  return {
    id: String(row.id ?? ''),
    code: String(row.code ?? ''),
    label: String(row.label ?? ''),
    gold_per_redeem: per,
    total_gold_limit: limit,
    gold_redeemed: redeemed,
    redeem_count: Number(row.redeem_count ?? (per > 0 ? Math.floor(redeemed / per) : 0)),
    max_redeems: Number(
      row.max_redeems
        ?? (maxUsers == null ? poolMax : Math.min(poolMax, maxUsers)),
    ),
    max_users: Number.isFinite(maxUsers as number) ? maxUsers : null,
    allowed_emails,
    active: Boolean(row.active),
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapAdminLedgerRow(row: Record<string, unknown>) {
  return {
    id: String(row.id ?? ''),
    transaction_id: String(row.transaction_id ?? ''),
    account: String(row.account ?? ''),
    amount: Number(row.amount ?? 0),
    currency: String(row.currency ?? 'gold'),
    kind: String(row.kind ?? ''),
    label: String(row.label ?? row.kind ?? 'รายการ'),
    created_at: String(row.created_at ?? ''),
    user_id: row.user_id ? String(row.user_id) : null,
    author_id: row.author_id ? String(row.author_id) : null,
    email: String(row.email ?? ''),
    display_name: String(row.display_name ?? ''),
    author_name: String(row.author_name ?? ''),
  };
}

function mapLegalPage(row: Record<string, unknown>): LegalPageDoc {
  const idRaw = String(row.id ?? 'tos');
  const id: LegalPageId =
    idRaw === 'privacy' || idRaw === 'coins' || idRaw === 'tos' || idRaw === 'writer' || idRaw === 'guide'
      ? idRaw
      : 'tos';
  return {
    id,
    title: String(row.title ?? ''),
    version: String(row.version ?? ''),
    effective_label: String(row.effective_label ?? ''),
    body_html: String(row.body_html ?? ''),
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function numOrUndef(v: unknown): number | undefined {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/** ตั้งค่าถอนของแพลตฟอร์ม: ค่าทั้งหมดมาจากฐานข้อมูล (ไม่ใส่ค่าสำรองฝังในโค้ด) */
function mapPayoutPlatformSettings(r: Record<string, unknown>): PayoutPlatformSettings {
  return {
    minimum_payout: Number(r.minimum_payout),
    crypto_minimum_payout: Number(r.crypto_minimum_payout),
    payout_extra_fee: Number(r.payout_extra_fee),
    hold_days: Number(r.hold_days),
    diamond_to_gold_rate: Number(r.diamond_to_gold_rate),
    diamond_to_baht_rate: Number(r.diamond_to_baht_rate),
  };
}

function mapContactLinks(data: unknown): SiteContactLink[] {
  const keys: SiteContactKey[] = ['facebook', 'line', 'x'];
  const out: SiteContactLink[] = [];
  for (const row of Array.isArray(data) ? data as Array<Record<string, unknown>> : []) {
    const key = String(row.key ?? '') as SiteContactKey;
    if (keys.includes(key)) out.push({ key, url: typeof row.url === 'string' ? row.url.trim() : '' });
  }
  return out;
}

function mapCollectionItem(row: Record<string, unknown>): CollectionItem {
  return {
    id: String(row.id ?? ''),
    slug: String(row.slug ?? ''),
    name: String(row.name ?? ''),
    description: String(row.description ?? ''),
    item_type: String(row.item_type ?? 'profile_frame') as CollectionItem['item_type'],
    rarity: String(row.rarity ?? 'common') as CollectionItem['rarity'],
    is_limited: Boolean(row.is_limited),
    source_kind: String(row.source_kind ?? 'admin'),
    creator_user_id: row.creator_user_id ? String(row.creator_user_id) : null,
    related_work_id: row.related_work_id ? String(row.related_work_id) : null,
    related_category_slugs: Array.isArray(row.related_category_slugs) ? row.related_category_slugs.map(String) : [],
    preview_object_path: row.preview_object_path ? String(row.preview_object_path) : null,
    thumbnail_object_path: row.thumbnail_object_path ? String(row.thumbnail_object_path) : null,
    asset_object_path: row.asset_object_path ? String(row.asset_object_path) : null,
    visibility: String(row.visibility ?? 'public') as CollectionItem['visibility'],
    review_status: String(row.review_status ?? 'approved') as CollectionItem['review_status'],
    distribution_status: String(row.distribution_status ?? 'distributing') as CollectionItem['distribution_status'],
    asset_status: String(row.asset_status ?? 'equippable') as CollectionItem['asset_status'],
    metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata as Record<string, unknown> : {},
    suspended_reason: row.suspended_reason ? String(row.suspended_reason) : null,
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapCollectionOwnershipRow(row: Record<string, unknown>): CollectionOwnershipRow {
  return {
    ...mapCollectionItem(row),
    ownership_id: String(row.ownership_id ?? row.id ?? ''),
    item_id: String(row.item_id ?? row.id ?? ''),
    ownership_status: String(row.ownership_status ?? 'active') as CollectionOwnershipRow['ownership_status'],
    active_grant_count: Number(row.active_grant_count ?? 0),
    is_private_legacy: Boolean(row.is_private_legacy),
    acquired_at: String(row.acquired_at ?? row.created_at ?? ''),
    last_granted_at: String(row.last_granted_at ?? row.updated_at ?? row.created_at ?? ''),
    equipped_slot: row.equipped_slot ? String(row.equipped_slot) as CollectionOwnershipRow['equipped_slot'] : null,
  };
}

function mapCollectionEquipment(row: Record<string, unknown>): CollectionEquipmentInfo {
  return {
    user_id: String(row.user_id ?? ''),
    frame_item_id: row.frame_item_id ? String(row.frame_item_id) : null,
    background_item_id: row.background_item_id ? String(row.background_item_id) : null,
    badge_item_id: row.badge_item_id ? String(row.badge_item_id) : null,
    title_item_id: row.title_item_id ? String(row.title_item_id) : null,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapCollectionPublicEquipment(row: Record<string, unknown>): CollectionPublicEquipment {
  return {
    user_id: String(row.user_id ?? ''),
    frame_item_id: row.frame_item_id ? String(row.frame_item_id) : null,
    background_item_id: row.background_item_id ? String(row.background_item_id) : null,
    frame_preview_path: row.frame_preview_path ? String(row.frame_preview_path) : null,
    background_preview_path: row.background_preview_path ? String(row.background_preview_path) : null,
  };
}

async function hydrateCollectionPublicEquipment(row: CollectionPublicEquipment): Promise<CollectionPublicEquipment> {
  const signed = await signCollectionAssetPaths([row.frame_preview_path, row.background_preview_path]);
  return {
    ...row,
    frame_preview_url: row.frame_preview_path ? (signed.get(row.frame_preview_path) ?? null) : null,
    background_preview_url: row.background_preview_path ? (signed.get(row.background_preview_path) ?? null) : null,
  };
}

function mapCollectionGrantHistoryRow(row: Record<string, unknown>): CollectionGrantHistoryRow {
  return {
    grant_id: String(row.grant_id ?? ''),
    user_id: String(row.user_id ?? ''),
    item_id: String(row.item_id ?? ''),
    item_name: String(row.item_name ?? ''),
    item_slug: String(row.item_slug ?? ''),
    source_kind: String(row.source_kind ?? 'admin_manual'),
    source_ref: row.source_ref ? String(row.source_ref) : null,
    actor_id: row.actor_id ? String(row.actor_id) : null,
    reason: row.reason ? String(row.reason) : null,
    granted_at: String(row.granted_at ?? ''),
    revoked_at: row.revoked_at ? String(row.revoked_at) : null,
    revoke_reason: row.revoke_reason ? String(row.revoke_reason) : null,
  };
}

function mapCollectionSettings(row: Record<string, unknown>): CollectionSettingsInfo {
  return {
    collection_enabled: Boolean(row.collection_enabled),
    profile_collection_picker_enabled: Boolean(row.profile_collection_picker_enabled),
    qualified_reads_enabled: Boolean(row.qualified_reads_enabled),
    max_asset_bytes: Number(row.max_asset_bytes ?? 0),
    frame_max_width: Number(row.frame_max_width ?? 0),
    frame_max_height: Number(row.frame_max_height ?? 0),
    background_max_width: Number(row.background_max_width ?? 0),
    background_max_height: Number(row.background_max_height ?? 0),
    manga_threshold: Number(row.manga_threshold ?? 0),
    novel_threshold: Number(row.novel_threshold ?? 0),
    short_novel_chars: Number(row.short_novel_chars ?? 0),
    short_manga_pages: Number(row.short_manga_pages ?? 0),
    min_session_seconds_manga: Number(row.min_session_seconds_manga ?? 0),
    min_session_seconds_novel: Number(row.min_session_seconds_novel ?? 0),
    min_session_seconds_short: Number(row.min_session_seconds_short ?? 0),
    qualification_rule_version: Number(row.qualification_rule_version ?? 1),
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapQualifiedReadResult(row: Record<string, unknown>): QualifiedReadResult {
  return {
    accepted: Boolean(row.accepted),
    qualified: Boolean(row.qualified),
    reason: row.reason ? String(row.reason) : undefined,
    chapter_id: row.chapter_id ? String(row.chapter_id) : undefined,
    work_id: row.work_id ? String(row.work_id) : undefined,
    content_type: row.content_type === 'manga' ? 'manga' : row.content_type === 'novel' ? 'novel' : undefined,
    work_origin: row.work_origin === 'translation' ? 'translation' : row.work_origin === 'original' ? 'original' : undefined,
    rule_version: row.rule_version != null ? Number(row.rule_version) : undefined,
    max_progress: row.max_progress != null ? Number(row.max_progress) : undefined,
    elapsed_seconds: row.elapsed_seconds != null ? Number(row.elapsed_seconds) : undefined,
    required_seconds: row.required_seconds != null ? Number(row.required_seconds) : undefined,
    threshold: row.threshold != null ? Number(row.threshold) : undefined,
    short_threshold: row.short_threshold != null ? Number(row.short_threshold) : undefined,
    progress_row: row.progress_row != null ? Number(row.progress_row) : undefined,
    session_progress: row.session_progress != null ? Number(row.session_progress) : undefined,
  };
}

