import { ApiError, type ApiErrorCode } from '../types';
import { appErrorFromResponse, extractToken, isCode, toAppError } from '../errors/translate';
import { AppError, appErr } from '../errors/AppError';
import { newLineClientNonce } from '../lineClient';
import { normalizePenName } from '../penName';
import { getCaptchaToken } from '../captcha';
import { isDisposableEmail } from '../disposableEmail';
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
  ProfilePostStatus,
  LegalPageDoc, LegalPageId, CollectionItem, CollectionOwnershipRow,
  CollectionEquipmentInfo, CollectionGrantHistoryRow, CollectionSettingsInfo, QualifiedReadResult,
  CollectionPublicEquipment, AgeRating, MangaPageUrl, AutoUnlockState, FreeCoinLot,
  SiteContactKey, SiteContactLink,
} from '../types';
import { COVER_DEFAULT } from '../brand';
import { normalizeAgeRating } from '../ageRating';
import { getShowAdultCatalog, workIsAdult } from '../adultCatalog';
import { publicCoverUrl } from '../publicCoverUrl';
import { mediaEnabled } from '../mediaUrls';
import { isAdultFromBirthDate, validateSignupBirthDate } from '../age';
import { deferDeviceRevokeCheck, deviceRegisterPayload, getDeviceKey } from '../device';
import {
  decideAuthRead,
  isTransientAuthFailure,
  sessionUserFromAuthUser,
  TransientAuthError,
} from '../authSession';
import { filterVisibleNotifications } from '../notifications';
import {
  PROFILE_POST_BUCKET,
  PROFILE_POST_BODY_MAX,
  PROFILE_POST_COMMENT_MAX,
  PROFILE_POST_IMAGE_MAX,
  mapProfilePost,
  mapProfilePostComment,
  profilePostImageExt,
} from '../profilePosts';
import { optimizeImageFile } from '../optimizeImage';
import {
  coverSignInflightKey,
  getCoverSignInflight,
  readCoverSignCache,
  setCoverSignInflight,
  writeCoverSignCache,
} from '../coverSignCache';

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
    alt: 'อ่านคอมมิคออนไลน์ อัปเดตตอนใหม่ทุกวัน',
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
    alt: 'สมัครเป็น Creator — สร้างผลงานคอมมิค เผยแพร่สู่ผู้อ่านทั่วประเทศ',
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

const COVER_SIGN_TTL = 60 * 60; // 1 hour — reused via coverSignCache until near expiry
const COLLECTION_SIGN_TTL = 60 * 30;
const LIST_WORKS_TTL_MS = 45_000;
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

/** Sign cover_path for display. Reuse tokens until near expiry so CDN can HIT. */
async function signCoverPaths(paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.map((p) => p.trim()).filter(Boolean))];
  const out = new Map<string, string>();
  if (!unique.length) return out;

  const cached = readCoverSignCache();
  const missing: string[] = [];
  for (const path of unique) {
    const hit = cached.get(path);
    if (hit) out.set(path, hit.url);
    else missing.push(path);
  }
  if (!missing.length) return out;

  const key = coverSignInflightKey(missing);
  const existing = getCoverSignInflight(key);
  const signPromise = existing ?? (async () => {
    const signed = new Map<string, string>();
    const { data, error } = await sb().storage.from('covers').createSignedUrls(missing, COVER_SIGN_TTL);
    if (error || !data) return signed;
    const expiresAt = Date.now() + COVER_SIGN_TTL * 1000;
    const toStore: Array<[string, { url: string; expiresAt: number }]> = [];
    for (const row of data) {
      if (row.path && row.signedUrl && !row.error) {
        signed.set(row.path, row.signedUrl);
        toStore.push([row.path, { url: row.signedUrl, expiresAt }]);
      }
    }
    if (toStore.length) writeCoverSignCache(toStore);
    return signed;
  })();
  if (!existing) setCoverSignInflight(key, signPromise);

  const signed = await signPromise;
  for (const [path, url] of signed) out.set(path, url);
  return out;
}

type ListWorksCacheEntry = { at: number; value: Work[] };
const listWorksCache = new Map<string, ListWorksCacheEntry>();
const listWorksInflight = new Map<string, Promise<Work[]>>();

function listWorksCacheKey(params: Parameters<CoinReaderApi['listWorks']>[0]): string {
  return JSON.stringify({
    kind: params?.kind ?? null,
    category: params?.category ?? null,
    q: params?.q ?? null,
    featured: params?.featured ?? null,
    popular: params?.popular ?? null,
    isNew: params?.isNew ?? null,
    status: params?.status ?? null,
    sort: params?.sort ?? null,
    adult: getShowAdultCatalog(),
  });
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
  // Published general-audience listings share one stable CDN URL per cover version.
  // Adult covers and creator/admin previews continue through the private bucket.
  const signed = await signCoverPaths(works.flatMap((w, i) =>
    workIsAdult(w.rating) && paths[i] ? [paths[i]!] : [],
  ));
  return works.map((w, i) => {
    const path = paths[i];
    if (!path) return withCover(w);
    const url = publicCoverUrl(w, path) ?? signed.get(path) ?? null;
    return withCover({ ...w, cover_url: url });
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
    published_at: String(row.publish_at ?? row.published_at ?? row.created_at ?? ''),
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
  const rpc = Promise.resolve(sb().rpc('register_user_device', {
    p_device_key: p.device_key,
    p_label: p.label,
    p_platform: p.platform,
    p_user_agent: p.user_agent,
  }));
  // Cap wait so a hung RPC cannot leave the login button spinning.
  const { error } = await withTimeout(rpc, 2500, 'register_user_device');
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

/**
 * Bumped when a fresh login registers this browser. A restore-time DEVICE_REVOKED
 * that was already in flight must not sign out a session this register just reactivated.
 */
let deviceRegisterEpoch = 0;

/** After auth succeeds: register this browser. Reactivates a key revoked by a previous logout. */
async function enforceDeviceOrSignOut(): Promise<void> {
  deviceRegisterEpoch += 1;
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
    return;
  }
  deviceRegisterEpoch += 1;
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
    sb().from('profiles').select('id,display_name,avatar_url,banner_url,profile_frame').in('id', userIds),
    sb().from('comment_likes').select('comment_id,user_id').in('comment_id', ids),
  ]);
  const profileById = new Map(
    ((profiles ?? []) as Array<{
      id: string;
      display_name: string | null;
      avatar_url?: string | null;
      banner_url?: string | null;
      profile_frame?: string | null;
    }>).map((p) => [
      p.id,
      {
        display_name: p.display_name
          ? (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.display_name) ? p.display_name.split('@')[0] : p.display_name)
          : 'ผู้อ่าน',
        avatar_url: p.avatar_url ?? null,
        banner_url: p.banner_url ?? null,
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
      banner_url: profile?.banner_url ?? null,
      profile_available: Boolean(profile),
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
  const epochAtProbe = deviceRegisterEpoch;
  void touchCurrentDevice().then(undefined, async (e: unknown) => {
    if (!isCode(e, 'AUTH-015')) return;
    // A login register started or finished after this probe. That register reactivates
    // a key revoked by logout; signing out here would undo the login.
    if (deviceRegisterEpoch !== epochAtProbe) return;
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

type ProfileRow = {
  display_name?: string;
  bio?: string | null;
  watermark_id?: string;
  avatar_url?: string | null;
  banner_url?: string | null;
  is_adult?: boolean;
  birth_date?: string | null;
  status?: string;
  phone?: string | null;
  phone_verified_at?: string | null;
};

type AuthUserLite = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

async function fetchProfileRow(userId: string): Promise<ProfileRow | null> {
  // Do not select dropped columns (phone_verified_at was removed in 20261203130000).
  // A bad select makes PostgREST error → null profile → false "needs birth date" gate.
  const { data, error } = await withTimeout(
    sb()
      .from('profiles')
      .select('display_name,watermark_id,avatar_url,banner_url,bio,is_adult,birth_date,status,phone')
      .eq('id', userId)
      .maybeSingle()
      .then((r) => r),
    2500,
    'profile',
  );
  if (error) throw error;
  return (data as ProfileRow | null) ?? null;
}

function sessionUserFromAuthAndProfile(user: AuthUserLite, profile: ProfileRow | null): SessionUser {
  const meta = user.user_metadata as {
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
  return {
    id: user.id,
    email: user.email ?? '',
    display_name: (profile?.display_name || meta?.display_name || user.email || 'ผู้ใช้') as string,
    watermark_id: profile?.watermark_id ?? user.id.slice(0, 8),
    avatar_url: avatar,
    banner_url: profile?.banner_url ?? null,
    bio: profile?.bio ?? null,
    is_adult: Boolean(profile?.is_adult),
    birth_date: birthFromProfile || birthFromMeta,
    phone: profile?.phone ?? null,
    phone_verified_at: profile?.phone_verified_at ? String(profile.phone_verified_at) : null,
  };
}

/**
 * After a fresh sign-in/sign-up/OTP: skip Auth `getUser()` round-trip and run
 * device registration in parallel with the profile read.
 */
async function finishFreshAuth(sessionUser: AuthUserLite): Promise<SessionUser> {
  const t0 = performance.now();
  const [profile] = await Promise.all([
    fetchProfileRow(sessionUser.id).catch(() => null),
    enforceDeviceOrSignOut(),
  ]);
  const blocked = profileStatusError(profile?.status);
  if (blocked) {
    await sb().auth.signOut().catch(() => undefined);
    throw blocked;
  }
  if (import.meta.env.DEV) {
    console.info('[session-bootstrap] fresh-auth', { ms: Math.round(performance.now() - t0) });
  }
  return sessionUserFromAuthAndProfile(sessionUser, profile);
}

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

  // Parallel: verify JWT + load profile (device touch stays background-only).
  const tUser0 = performance.now();
  const userP = withTimeout(client.auth.getUser(), 2500, 'getUser').then(
    (res) => ({ ok: true as const, res, ms: performance.now() - tUser0 }),
    (e) => ({ ok: false as const, error: e, ms: performance.now() - tUser0 }),
  );
  const tProf0 = performance.now();
  const profileP = sessionUserId
    ? fetchProfileRow(sessionUserId).then(
      (data) => ({ ok: true as const, data, ms: performance.now() - tProf0 }),
      (e) => ({ ok: false as const, error: e, ms: performance.now() - tProf0 }),
    )
    : Promise.resolve({ ok: false as const, error: new Error('no session user'), ms: 0 });

  const [userOutcome, profileOutcome] = await Promise.all([userP, profileP]);

  let verified: AuthUserLite | null = null;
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

  const profile = profileOutcome.ok ? profileOutcome.data : null;

  const status = String(profile?.status ?? 'active');
  if (!opts?.allowInactive) {
    const blocked = profileStatusError(status);
    if (blocked) {
      await client.auth.signOut().catch(() => undefined);
      throw blocked;
    }
  }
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
  return sessionUserFromAuthAndProfile(verified, profile);
}

/** Positive unlock memo so read path does not call can_read_chapter twice in a row. */
const unlockTrueCache = new Map<string, { until: number }>();

export const realApi: CoinReaderApi = {
  isMock: false,

  async getPublicReaderProfile(slug) {
    const { data, error } = await sb().rpc('get_public_reader_profile', { p_slug: slug });
    if (error) throw rpcErr(error, 'getPublicReaderProfile');
    if (!data) return null;
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      slug: String(row.slug ?? ''),
      display_name: String(row.display_name ?? 'นักอ่าน'),
      avatar_url: row.avatar_url ? String(row.avatar_url) : null,
      banner_url: row.banner_url ? String(row.banner_url) : null,
      bio: row.bio ? String(row.bio) : null,
      author_id: row.author_id ? String(row.author_id) : null,
    };
  },

  async getSession() {
    const read = async () => {
      try {
        const u = await mapUser();
        // Device check must not block restore. DEVICE_REVOKED still signs out;
        // DEVICE_LIMIT and a missing migration leave the session in place.
        // OAuth callback must register first. touch_user_device would see the key
        // revoked by the previous logout and sign the new session out.
        if (u && !deferDeviceRevokeCheck(typeof window !== 'undefined' ? window.location.pathname : '')) {
          enforceDeviceInBackground(u.id);
        }
        return u;
      } catch (e) {
        if (isCode(e, 'AUTH-012') || isCode(e, 'AUTH-013')) {
          return null;
        }
        throw e;
      }
    };
    try {
      return await read();
    } catch (e) {
      if (!isTransientAuthFailure(e)) throw e;
      await new Promise((resolve) => setTimeout(resolve, 400));
      return await read();
    }
  },

  async login(email, password) {
    const { data, error } = await sb().auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: await getCaptchaToken('login') },
    });
    if (error) {
      const authErr = toAppError(error, { scope: 'login' });
      if (authErr.code === 'AUTH-002') {
        throw new ApiError(401, 'EMAIL_PENDING', email.trim(), { email: email.trim() });
      }
      throw authErr;
    }
    const authUser = data.user ?? data.session?.user;
    if (!authUser?.id) throw appErr('AUTH-003', 401);
    try {
      return await finishFreshAuth({
        id: authUser.id,
        email: authUser.email,
        user_metadata: (authUser.user_metadata ?? null) as Record<string, unknown> | null,
      });
    } catch (e) {
      if (isCode(e, 'AUTH-012') || isCode(e, 'AUTH-013')) {
        await sb().auth.signOut().catch(() => undefined);
      }
      throw e;
    }
  },

  async signup(email, password, displayName, birthDate?: string) {
    let isAdult = false;
    let birth: string | null = null;
    if (birthDate) {
      const errMsg = validateSignupBirthDate(birthDate);
      if (errMsg) throw appErr(errMsg, 400);
      birth = birthDate.trim();
      isAdult = isAdultFromBirthDate(birth);
    }
    const normalized = email.trim();
    if (isDisposableEmail(normalized)) throw appErr('VAL-211', 400);
    const captchaToken = await getCaptchaToken('signup');
    const { data, error } = await sb().auth.signUp({
      email: normalized,
      password,
      options: { data: { display_name: displayName, is_adult: isAdult, birth_date: birth }, captchaToken },
    });
    if (error) throw toAppError(error, { scope: 'signup' });
    if (data.user) {
      const name = displayName.trim().slice(0, 80);
      const patch: { display_name?: string; is_adult: boolean; birth_date?: string | null } = {
        is_adult: isAdult,
        birth_date: birth,
      };
      if (name) patch.display_name = name;
      const { error: patchErr } = await sb().from('profiles').update(patch).eq('id', data.user.id);
      if (patchErr && /birth_date/i.test(patchErr.message)) {
        // migration 0069 not applied yet — still set is_adult
        await sb().from('profiles').update({
          is_adult: isAdult,
          ...(name ? { display_name: name } : {}),
        }).eq('id', data.user.id);
      }
    }
    const authUser = data.user ?? data.session?.user;
    if (!authUser?.id || !data.session) {
      // Confirm-email enabled: account created, wait for OTP on /auth/verify
      throw new ApiError(401, 'EMAIL_PENDING', normalized, { email: normalized });
    }
    return finishFreshAuth({
      id: authUser.id,
      email: authUser.email,
      user_metadata: (authUser.user_metadata ?? null) as Record<string, unknown> | null,
    });
  },

  async requestEmailOtp(email) {
    const normalized = email.trim();
    if (!normalized) throw appErr('VAL-004', 400);
    const { error } = await sb().auth.signInWithOtp({
      email: normalized,
      options: { shouldCreateUser: false, captchaToken: await getCaptchaToken('otp') },
    });
    if (error) throw toAppError(error, { scope: 'otp' });
  },

  async verifyEmailOtp(email, token) {
    const normalized = email.trim();
    const code = token.trim();
    if (!normalized) throw appErr('VAL-004', 400);
    if (!/^\d{6}$/.test(code)) throw appErr('VAL-005', 400);

    let { error } = await sb().auth.verifyOtp({
      email: normalized,
      token: code,
      type: 'email',
    });
    // Signup confirmation emails use type "signup"
    if (error) {
      ({ error } = await sb().auth.verifyOtp({
        email: normalized,
        token: code,
        type: 'signup',
      }));
    }
    if (error) throw toAppError(error, { scope: 'verify_otp' });

    const { data: sessionData } = await sb().auth.getSession();
    const authUser = sessionData.session?.user;
    if (!authUser?.id) throw appErr('AUTH-021', 401);
    return finishFreshAuth({
      id: authUser.id,
      email: authUser.email,
      user_metadata: (authUser.user_metadata ?? null) as Record<string, unknown> | null,
    });
  },

  async logout() {
    try {
      await sb().rpc('revoke_current_user_device', { p_device_key: getDeviceKey() });
    } catch {
      // ignore — still sign out locally
    }
    await sb().auth.signOut();
  },

  async listDevices() {
    return listDevicesNow();
  },

  async deviceResetStatus() {
    const { data, error } = await sb().rpc('my_device_reset_status');
    if (error) throw rpcErr(error, 'deviceResetStatus');
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      can_reset: Boolean(r.can_reset),
      reset_available_at: r.reset_available_at ? String(r.reset_available_at) : null,
    };
  },

  /** รีเซ็ต: ออกจากทุกเครื่องอื่น (ทำได้จากเครื่องในรายการ 5 เครื่อง และทุก 90 วันครั้งเดียว) */
  async revokeOtherDevices() {
    const { data, error } = await sb().rpc('revoke_other_user_devices', {
      p_keep_device_key: getDeviceKey(),
    });
    if (error) throw rpcErr(error, 'revokeOtherDevices');
    const r = (data ?? {}) as Record<string, unknown>;
    const count = Number(r.revoked_count ?? 0);
    return {
      revoked_count: Number.isFinite(count) ? count : 0,
      reset_available_at: r.reset_available_at ? String(r.reset_available_at) : null,
    };
  },

  async updateProfile(input) {
    const client = sb();
    const { data: sessionData } = await client.auth.getSession();
    const session = sessionData.session;
    if (!session?.user) throw appErr('AUTH-003', 401);
    const userId = session.user.id;

    const name = input.display_name.trim();
    if (!name || name.length > 80) {
      throw appErr('VAL-011', 400);
    }

    const patch: { display_name: string; avatar_url?: string | null; banner_url?: string | null; bio?: string | null } = { display_name: name };
    if (input.bio !== undefined) patch.bio = input.bio?.trim() || null;
    const path = `${userId}/avatar.jpg`;

    if (input.clear_avatar) {
      patch.avatar_url = null;
      await client.storage.from('avatars').remove([path]);
    } else if (input.avatar_blob) {
      // Prefer replace: remove then insert (avoids upsert RLS edge cases)
      await client.storage.from('avatars').remove([path]);
      const { error: upErr } = await client.storage.from('avatars').upload(path, input.avatar_blob, {
        upsert: false,
        contentType: 'image/jpeg',
        cacheControl: '3600',
      });
      if (upErr) {
        // Fallback: keep photo inline if storage policy still blocks
        try {
          const { blobToDataUrl } = await import('../avatar');
          patch.avatar_url = await blobToDataUrl(input.avatar_blob);
        } catch {
          throw toAppError(upErr, { scope: 'upload:avatar' });
        }
      } else {
        const { data: pub } = client.storage.from('avatars').getPublicUrl(path);
        patch.avatar_url = `${pub.publicUrl}?v=${Date.now()}`;
      }
    }

    const bannerPath = `${userId}/profile-banner.webp`;
    if (input.clear_banner) {
      patch.banner_url = null;
      const { error: removeErr } = await client.storage.from('avatars').remove([bannerPath]);
      if (removeErr) throw toAppError(removeErr, { scope: 'delete:profileBanner' });
    } else if (input.banner_blob) {
      const { error: uploadErr } = await client.storage.from('avatars').upload(bannerPath, input.banner_blob, {
        upsert: true,
        contentType: input.banner_blob.type || 'image/webp',
        cacheControl: '3600',
      });
      if (uploadErr) throw toAppError(uploadErr, { scope: 'upload:profileBanner' });
      const { data: publicBanner } = client.storage.from('avatars').getPublicUrl(bannerPath);
      patch.banner_url = `${publicBanner.publicUrl}?v=${Date.now()}`;
    }

    const { error } = await client.from('profiles').update(patch).eq('id', userId);
    if (error) throw toAppError(error, { scope: 'updateProfile' });
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    return u;
  },

  async confirmAdult() {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const { error } = await client
      .from('profiles')
      .update({ is_adult: true })
      .eq('id', auth.user.id);
    if (error) throw toAppError(error, { scope: 'confirmAdult' });
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    return u;
  },

  async listWorks(params) {
    const key = listWorksCacheKey(params);
    const cached = listWorksCache.get(key);
    if (cached && Date.now() - cached.at < LIST_WORKS_TTL_MS) return cached.value;

    const pending = listWorksInflight.get(key);
    if (pending) return pending;

    const run = (async () => {
      try {
        // Published works appear even before their first episode is released.
        // The public view supplies counts and dates for released episodes only.
        let q = sb().from('public_catalog_works').select('*').eq('status', 'published');
        if (params?.kind) q = q.eq('kind', params.kind);
        if (params?.category && params.category !== 'ทั้งหมด') q = q.eq('category', params.category);
        if (params?.q) q = q.ilike('title', `%${params.q}%`);
        if (params?.featured) q = q.eq('featured', true);
        if (params?.popular) q = q.eq('popular', true);
        if (params?.isNew) q = q.eq('is_new', true);
        const { data, error } = await q;
        if (error) throw toAppError(error, { scope: 'listWorks' });
        const rows = (data as Record<string, unknown>[] ?? []);
        let list = rows.map((row) => mapWork({
          ...row,
          chapter_count: row.public_chapter_count,
          latest_at: row.public_latest_at,
        }));
        if (params?.status) list = list.filter((w) => w.status === params.status);
        switch (params?.sort) {
          case 'views':
          case 'daily':
          case 'weekly':
          case 'monthly':
            // Popularity boards: sort by lifetime chapter-read views (period tabs share
            // the same counter until day/week/month view windows exist).
            list = list.sort(
              (a, b) => b.views - a.views || +new Date(b.latest_at) - +new Date(a.latest_at),
            );
            break;
          case 'rating':
            list = list.sort((a, b) => b.score - a.score);
            break;
          case 'new':
            list = list.sort((a, b) => +new Date(b.latest_at) - +new Date(a.latest_at));
            break;
          case 'updated':
          default:
            list = list.sort((a, b) => +new Date(b.latest_at) - +new Date(a.latest_at));
        }
        const pathById = new Map(rows.map((r) => [String(r.id), coverPathOf(r)]));
        const withCovers = await hydrateWorkCovers(list, list.map((w) => pathById.get(w.id) ?? null));
        const withAvatars = await hydrateWorkAuthorAvatars(withCovers);
        const result = getShowAdultCatalog()
          ? withAvatars
          : withAvatars.filter((w) => !workIsAdult(w.rating));
        listWorksCache.set(key, { at: Date.now(), value: result });
        return result;
      } catch (e) {
        if (e instanceof ApiError) throw e;
        throw toAppError(e, { scope: 'listWorks' });
      } finally {
        listWorksInflight.delete(key);
      }
    })();

    listWorksInflight.set(key, run);
    return run;
  },

  async getWorkBySlug(slug) {
    const key = slug.trim();
    const looksLikeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
    let q = sb().from('works').select('*');
    q = looksLikeId ? q.or(`slug.eq.${key},id.eq.${key}`) : q.eq('slug', key);
    const { data, error } = await q.maybeSingle();
    if (error) throw toAppError(error, { scope: 'getWorkBySlug' });
    if (!data) throw appErr('CNT-001', 404);
    const row = data as Record<string, unknown>;
    const covered = await hydrateWorkCover(mapWork(row), coverPathOf(row));
    const [withAvatar] = await hydrateWorkAuthorAvatars([covered]);
    return withAvatar;
  },

  async getWork(id, opts) {
    const { data, error } = await sb().from('works').select('*').eq('id', id).maybeSingle();
    if (error) throw toAppError(error, { scope: 'getWork' });
    if (!data) throw appErr('CNT-001', 404);
    const row = data as Record<string, unknown>;
    const mapped = mapWork(row);
    // Reader path skips author avatars — they are not on the strip LCP path.
    if (opts?.skipAuthorAvatar) {
      return hydrateWorkCover(mapped, coverPathOf(row));
    }
    const [covered, withAvatars] = await Promise.all([
      hydrateWorkCover(mapped, coverPathOf(row)),
      hydrateWorkAuthorAvatars([mapped]),
    ]);
    return { ...withAvatars[0], cover_url: covered.cover_url };
  },

  async listChapters(workId) {
    // Admins may preview drafts / suspended / scheduled episodes; RLS already allows it.
    // Everyone else only sees released published chapters.
    const admin = await this.isAdmin().catch(() => false);
    let q = sb().from('chapters').select('*').eq('work_id', workId).order('number');
    if (!admin) {
      q = q.eq('status', 'published').lte('publish_at', new Date().toISOString());
    }
    const { data, error } = await q;
    if (error) throw toAppError(error, { scope: 'listChapters' });
    return (data as Record<string, unknown>[] ?? []).map(mapChapter);
  },

  async getChapter(chapterId) {
    const { data, error } = await sb().from('chapters').select('*').eq('id', chapterId).maybeSingle();
    if (error) throw toAppError(error, { scope: 'getChapter' });
    if (!data) throw appErr('CNT-001', 404);
    return mapChapter(data as Record<string, unknown>);
  },

  async getChapterContent(chapterId) {
    const allowed = await this.isChapterUnlocked(chapterId);
    if (!allowed) throw appErr('PERM-011', 403);
    const { data, error } = await sb().from('chapter_contents').select('*').eq('chapter_id', chapterId).maybeSingle();
    if (error) throw toAppError(error, { scope: 'getChapterContent' });
    if (!data) throw appErr('CNT-001', 404);
    return data as ChapterContent;
  },

  async listPacks() {
    const { data, error } = await sb().rpc('list_active_coin_packs');
    if (!error && data != null) {
      return ((data ?? []) as Array<Record<string, unknown>>).map(mapCoinPack);
    }
    // Fallback if RPC not applied yet
    const { data: rows, error: e2 } = await sb()
      .from('coin_packs')
      .select('*')
      .eq('active', true)
      .order('amount_thb', { ascending: true });
    if (e2) throw toAppError(e2, { scope: 'listCoinPacks' });
    return (rows ?? []).map(mapCoinPack);
  },

  async readerTopupPricing() {
    const { data, error } = await sb().rpc('reader_topup_pricing');
    if (error) throw toAppError(error, { scope: 'readerTopupPricing' });
    return data as import('../api').ReaderTopupPricingSettings;
  },

  async adminGetReaderTopupPricing() {
    const { data, error } = await sb().rpc('admin_get_reader_topup_pricing');
    if (error) {
      if ((error.message || '').includes('FORBIDDEN')) throw appErr('PERM-001', 403);
      throw toAppError(error, { scope: 'adminGetReaderTopupPricing' });
    }
    return data as import('../api').ReaderTopupPricingSettings;
  },

  async adminUpdateReaderTopupPricing(input) {
    const { data, error } = await sb().rpc('admin_update_reader_topup_pricing', { p_patch: input });
    if (error) {
      if ((error.message || '').includes('FORBIDDEN')) throw appErr('PERM-001', 403);
      throw toAppError(error, { scope: 'adminUpdateReaderTopupPricing' });
    }
    return data as import('../api').ReaderTopupPricingSettings;
  },

  async adminListCoinPacks() {
    const { data, error } = await sb().rpc('admin_list_coin_packs');
    if (error) {
      const msg = error.message || '';
      if (msg.includes('FORBIDDEN')) throw appErr('PERM-001', 403);
      throw toAppError(error, { scope: 'adminListCoinPacks' });
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapCoinPack);
  },

  async adminUpsertCoinPack(input) {
    const { data, error } = await sb().rpc('admin_upsert_coin_pack', {
      p_id: input.id || null,
      p_name: input.name,
      p_coins: input.coins,
      p_bonus_coins: input.bonus_coins,
      p_amount_thb: input.amount_thb,
      p_active: input.active ?? true,
      p_bonus_claim_limit: input.bonus_claim_limit ?? 0,
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('FORBIDDEN')) throw appErr('PERM-005', 403);
      if (msg.includes('INVALID_NAME')) throw appErr('PAY-308', 400);
      if (msg.includes('INVALID_COINS')) throw appErr('PAY-308', 400);
      if (msg.includes('INVALID_BONUS')) throw appErr('PAY-308', 400);
      if (msg.includes('INVALID_BONUS_LIMIT')) throw appErr('PAY-308', 400);
      if (msg.includes('INVALID_AMOUNT')) throw appErr('PAY-308', 400);
      if (msg.includes('NOT_FOUND')) throw appErr('PAY-100', 404);
      throw toAppError(error, { scope: 'adminUpsertCoinPack' });
    }
    return mapCoinPack(data as Record<string, unknown>);
  },

  async myWallet() {
    // Parallel RPCs — serial calls stacked ~3 round-trips on mobile login.
    const [walletRes, finRes, free] = await Promise.all([
      sb().rpc('my_wallet'),
      sb().rpc('my_writer_finance').then((r) => r, () => ({ data: null, error: null })),
      loadFreeWallet(),
    ]);
    if (walletRes.error) throw toAppError(walletRes.error, { scope: 'myWallet' });
    const balance = typeof walletRes.data === 'number'
      ? walletRes.data
      : (walletRes.data as { balance?: number })?.balance ?? 0;
    const row = finRes.data as { diamond_balance?: number } | null;
    const diamond = Number(row?.diamond_balance ?? 0);
    const total = Number(balance) + free.balance;
    return {
      gold: total,
      diamond,
      balance: total,
      free_gold: free.balance,
      free_expires_at: free.nearest_expires_at,
    };
  },

  async myFreeCoins() {
    const { data, error } = await sb().rpc('my_free_wallet');
    if (error) throw toAppError(error, { scope: 'myFreeCoins' });
    return parseFreeWallet(data);
  },

  async adminFreeCoinSummary() {
    const { data, error } = await sb().rpc('admin_free_coin_summary');
    if (error) throw adminFreeCoinErr(error, 'adminFreeCoinSummary');
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      expiry_days: Number(r.expiry_days ?? 7),
      granted_total: Number(r.granted_total ?? 0),
      granted_lots: Number(r.granted_lots ?? 0),
      granted_users: Number(r.granted_users ?? 0),
      spent_total: Number(r.spent_total ?? 0),
      spent_count: Number(r.spent_count ?? 0),
      spent_users: Number(r.spent_users ?? 0),
      expired_total: Number(r.expired_total ?? 0),
      outstanding_total: Number(r.outstanding_total ?? 0),
      fee_not_counted_total: Number(r.fee_not_counted_total ?? 0),
      creator_cost_total: Number(r.creator_cost_total ?? 0),
      platform_revenue_total: Number(r.platform_revenue_total ?? 0),
      profit_after_free_cost: Number(r.profit_after_free_cost ?? 0),
    };
  },

  async adminListFreeCoinSpends(input) {
    const { data, error } = await sb().rpc('admin_list_free_coin_spends', {
      p_limit: Math.min(Math.max(input?.limit ?? 100, 1), 500),
      p_search: input?.search?.trim() || null,
    });
    if (error) throw adminFreeCoinErr(error, 'adminListFreeCoinSpends');
    return (Array.isArray(data) ? data as Array<Record<string, unknown>> : []).map((r) => ({
      id: String(r.id),
      user_id: String(r.user_id ?? ''),
      email: String(r.email ?? ''),
      display_name: String(r.display_name ?? ''),
      kind: (r.kind === 'work' ? 'work' : r.kind === 'auto' ? 'auto' : 'chapter') as 'chapter' | 'work' | 'auto',
      price: Number(r.price ?? 0),
      free_used: Number(r.free_used ?? 0),
      paid_used: Number(r.paid_used ?? 0),
      writer_amount: Number(r.writer_amount ?? 0),
      fee_amount: Number(r.fee_amount ?? 0),
      author_name: String(r.author_name ?? ''),
      work_title: String(r.work_title ?? ''),
      chapter_title: String(r.chapter_title ?? ''),
      chapter_number: r.chapter_number == null ? null : Number(r.chapter_number),
      allocations: (Array.isArray(r.allocations) ? r.allocations as Array<Record<string, unknown>> : []).map((a) => ({
        lot_id: String(a.lot_id ?? ''),
        source_ref: String(a.source_ref ?? ''),
        amount: Number(a.amount ?? 0),
      })),
      created_at: String(r.created_at ?? ''),
    }));
  },

  async adminListFreeCoinLots(input) {
    const { data, error } = await sb().rpc('admin_list_free_coin_lots', {
      p_status: input?.status || null,
      p_limit: Math.min(Math.max(input?.limit ?? 100, 1), 500),
    });
    if (error) throw adminFreeCoinErr(error, 'adminListFreeCoinLots');
    return (Array.isArray(data) ? data as Array<Record<string, unknown>> : []).map((r) => ({
      id: String(r.id),
      user_id: String(r.user_id ?? ''),
      email: String(r.email ?? ''),
      display_name: String(r.display_name ?? ''),
      source_ref: String(r.source_ref ?? ''),
      amount: Number(r.amount ?? 0),
      remaining: Number(r.remaining ?? 0),
      expired_amount: Number(r.expired_amount ?? 0),
      spent_amount: Number(r.spent_amount ?? 0),
      expiry_days: Number(r.expiry_days ?? 0),
      granted_at: String(r.granted_at ?? ''),
      expires_at: String(r.expires_at ?? ''),
      status: (r.status === 'expired' ? 'expired' : r.status === 'used' ? 'used' : 'active') as 'active' | 'used' | 'expired',
    }));
  },

  async adminSetFreeCoinExpiryDays(days) {
    const { data, error } = await sb().rpc('admin_set_free_coin_expiry_days', { p_days: days });
    if (error) throw adminFreeCoinErr(error, 'adminSetFreeCoinExpiryDays');
    return Number(data ?? days);
  },

  async adminExpireFreeCoins() {
    const { data, error } = await sb().rpc('admin_expire_free_coins');
    if (error) throw adminFreeCoinErr(error, 'adminExpireFreeCoins');
    return Number(data ?? 0);
  },

  async adminEmailSummary(range) {
    const { data, error } = await sb().rpc('admin_email_summary', {
      p_from: range?.from || null,
      p_to: range?.to || null,
    });
    if (error) throw adminFreeCoinErr(error, 'adminEmailSummary');
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      total: Number(r.total ?? 0),
      sent: Number(r.sent ?? 0),
      failed: Number(r.failed ?? 0),
      queued: Number(r.queued ?? 0),
      skipped: Number(r.skipped ?? 0),
      unique_recipients: Number(r.unique_recipients ?? 0),
      by_type: (Array.isArray(r.by_type) ? r.by_type as Array<Record<string, unknown>> : []).map((t) => ({
        type_key: String(t.type_key ?? ''),
        label: String(t.label ?? ''),
        total: Number(t.total ?? 0),
        sent: Number(t.sent ?? 0),
        failed: Number(t.failed ?? 0),
        skipped: Number(t.skipped ?? 0),
      })),
    };
  },

  async adminListEmailLog(filter) {
    const { data, error } = await sb().rpc('admin_list_email_log', {
      p_from: filter?.from || null,
      p_to: filter?.to || null,
      p_type: filter?.type || null,
      p_status: filter?.status || null,
      p_search: filter?.search?.trim() || null,
      p_limit: Math.min(Math.max(filter?.limit ?? 50, 1), 200),
      p_offset: Math.max(filter?.offset ?? 0, 0),
    });
    if (error) throw adminFreeCoinErr(error, 'adminListEmailLog');
    const r = (data ?? {}) as Record<string, unknown>;
    const rows = Array.isArray(r.rows) ? r.rows as Array<Record<string, unknown>> : [];
    return {
      total: Number(r.total ?? 0),
      rows: rows.map((x) => ({
        id: String(x.id),
        type_key: String(x.type_key ?? ''),
        type_label: String(x.type_label ?? ''),
        user_id: String(x.user_id ?? ''),
        recipient_email: String(x.recipient_email ?? ''),
        recipient_name: String(x.recipient_name ?? ''),
        subject: String(x.subject ?? ''),
        status: (['queued', 'sending', 'sent', 'failed', 'skipped'].includes(String(x.status))
          ? x.status
          : 'queued') as AdminEmailStatus,
        attempts: Number(x.attempts ?? 0),
        last_error: String(x.last_error ?? ''),
        created_at: String(x.created_at ?? ''),
        sent_at: x.sent_at ? String(x.sent_at) : null,
      })),
    };
  },

  async adminListEmailTypes() {
    const { data, error } = await sb().rpc('admin_list_email_types');
    if (error) throw adminFreeCoinErr(error, 'adminListEmailTypes');
    return (Array.isArray(data) ? data as Array<Record<string, unknown>> : []).map((t) => ({
      key: String(t.key),
      label: String(t.label ?? ''),
      description: String(t.description ?? ''),
      category: String(t.category ?? ''),
      enabled: Boolean(t.enabled),
      locked: Boolean(t.locked),
      sort: Number(t.sort ?? 0),
      updated_at: String(t.updated_at ?? ''),
    }));
  },

  async adminSetEmailTypeEnabled(key, enabled) {
    const { error } = await sb().rpc('admin_set_email_type_enabled', { p_key: key, p_enabled: enabled });
    if (error) throw adminFreeCoinErr(error, 'adminSetEmailTypeEnabled');
  },

  async adminRetryEmail(id) {
    const { error } = await sb().rpc('admin_retry_email', { p_id: id });
    if (error) {
      if (/NOT_FOUND/.test(error.message || '')) throw appErr('ADM-028', 400);
      throw adminFreeCoinErr(error, 'adminRetryEmail');
    }
  },

  // ── LINE ──────────────────────────────────────────────────────────────────
  async linePublicConfig() {
    const { data, error } = await sb().rpc('line_public_config');
    if (error) throw adminFreeCoinErr(error, 'linePublicConfig');
    const r = (data ?? {}) as Record<string, unknown>;
    return { login_enabled: Boolean(r.login_enabled), add_friend_url: String(r.add_friend_url ?? '') };
  },

  async lineLoginStart(opts) {
    const r = await lineApi<{ url?: string }>(
      '/api/line-login',
      { mode: opts.mode, next: opts.next, client_nonce: newLineClientNonce() },
      'lineLoginStart',
    );
    if (!r.url) throw appErr('AUTH-024', 502);
    return r.url;
  },

  async lineLoginFinish(tokenHash) {
    const { error } = await sb().auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
    if (error) {
      console.warn('[line-login] verifyOtp failed', error.message);
      throw appErr('AUTH-024', 401, error);
    }
    try {
      await enforceDeviceOrSignOut();
      const u = await mapUser();
      if (!u) throw appErr('AUTH-003', 401);
      return u;
    } catch (e) {
      if (isCode(e, 'AUTH-012') || isCode(e, 'AUTH-013')) {
        await sb().auth.signOut().catch(() => undefined);
      }
      throw e;
    }
  },

  async myLineIdentity() {
    const { data, error } = await sb().rpc('my_line_identity');
    if (error) throw adminFreeCoinErr(error, 'myLineIdentity');
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      linked: Boolean(r.linked),
      display_name: String(r.display_name ?? ''),
      linked_at: r.linked_at ? String(r.linked_at) : null,
      has_real_email: Boolean(r.has_real_email),
    };
  },

  async unlinkMyLine() {
    const { error } = await sb().rpc('unlink_my_line');
    if (error) throw adminFreeCoinErr(error, 'unlinkMyLine');
  },

  async googleLoginStart(next) {
    saveGoogleNext(next);
    const { error } = await sb().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/google/callback`,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) throw toAppError(error, { scope: 'googleLoginStart' });
  },

  async googleLoginFinish() {
    const { data, error } = await sb().auth.getSession();
    if (error) throw toAppError(error, { scope: 'googleLoginFinish' });
    if (!data.session) throw appErr('AUTH-034', 401);
    try {
      await enforceDeviceOrSignOut();
      const u = await mapUser();
      if (!u) throw appErr('AUTH-003', 401);
      return u;
    } catch (e) {
      if (isCode(e, 'AUTH-012') || isCode(e, 'AUTH-013')) {
        await sb().auth.signOut().catch(() => undefined);
      }
      throw e;
    }
  },

  async completeLineProfile(input) {
    const { data: auth } = await sb().auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const name = input.display_name.trim();
    if (!name || name.length > 80) throw appErr('VAL-011', 400);

    const birth = input.birth_date?.trim() ?? '';
    if (!birth) throw appErr('VAL-008', 400);
    const errMsg = validateSignupBirthDate(birth);
    if (errMsg) throw appErr(errMsg, 400);

    const patch = {
      display_name: name,
      birth_date: birth,
      is_adult: isAdultFromBirthDate(birth),
    };
    const { error } = await sb().from('profiles').update(patch).eq('id', auth.user.id);
    if (error) throw toAppError(error, { scope: 'updateProfile' });
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    return u;
  },

  async requestEmailBind(email) {
    const normalized = email.trim();
    if (!normalized) throw appErr('VAL-004', 400);
    await lineApi('/api/line-tools', { action: 'bind_email_request', email: normalized }, 'requestEmailBind');
  },

  async verifyEmailBind(code) {
    const token = code.trim();
    if (!/^\d{6}$/.test(token)) throw appErr('VAL-005', 400);
    await lineApi('/api/line-tools', { action: 'bind_email_verify', code: token }, 'verifyEmailBind');
    // JWT เดิมยังมีอีเมลสำรองอยู่ — ขอใหม่ให้ claim ตรงกับบัญชี
    await sb().auth.refreshSession().catch(() => undefined);
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    return u;
  },

  async requestWithdrawOtp() {
    await lineApi('/api/line-tools', { action: 'payout_otp_request' }, 'requestWithdrawOtp');
  },

  async verifyWithdrawOtp(code) {
    const token = code.trim();
    if (!/^\d{6}$/.test(token)) throw appErr('VAL-005', 400);
    await lineApi('/api/line-tools', { action: 'payout_otp_verify', code: token }, 'verifyWithdrawOtp');
  },

  async adminLineSettings() {
    const { data, error } = await sb().rpc('admin_line_get_settings');
    if (error) throw adminFreeCoinErr(error, 'adminLineSettings');
    return mapLineSettings(data);
  },

  async adminLineSaveSettings(patch) {
    const { data, error } = await sb().rpc('admin_line_save_settings', { p_patch: patch });
    if (error) throw adminFreeCoinErr(error, 'adminLineSaveSettings');
    // ผลตอบกลับของ save ไม่มี can_manage — ผู้เรียกผ่านสิทธิ์ superadmin มาแล้ว
    return mapLineSettings({ ...(data as Record<string, unknown>), can_manage: true });
  },

  async adminLineSummary() {
    const { data, error } = await sb().rpc('admin_line_summary');
    if (error) throw adminFreeCoinErr(error, 'adminLineSummary');
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      new_messages: Number(r.new_messages ?? 0),
      total_messages: Number(r.total_messages ?? 0),
      contacts: Number(r.contacts ?? 0),
      linked_accounts: Number(r.linked_accounts ?? 0),
    };
  },

  async adminLineStatus() {
    return lineApi<LineAdminStatus>('/api/line-tools', { action: 'admin_status' }, 'adminLineStatus');
  },

  async adminLineListMessages(filter) {
    const { data, error } = await sb().rpc('admin_line_list_messages', {
      p_status: filter?.status || null,
      p_search: filter?.search?.trim() || null,
      p_limit: Math.min(Math.max(filter?.limit ?? 30, 1), 100),
      p_offset: Math.max(filter?.offset ?? 0, 0),
    });
    if (error) throw adminFreeCoinErr(error, 'adminLineListMessages');
    const r = (data ?? {}) as Record<string, unknown>;
    const rows = Array.isArray(r.rows) ? r.rows as Array<Record<string, unknown>> : [];
    return {
      total: Number(r.total ?? 0),
      rows: rows.map((x) => ({
        id: String(x.id),
        kind: String(x.kind ?? 'text'),
        body: String(x.body ?? ''),
        status: (x.status === 'handled' ? 'handled' : 'new') as 'new' | 'handled',
        auto_replied: Boolean(x.auto_replied),
        handled_at: x.handled_at ? String(x.handled_at) : null,
        created_at: String(x.created_at ?? ''),
        line_user_id: String(x.line_user_id ?? ''),
        line_name: String(x.line_name ?? ''),
        picture_url: String(x.picture_url ?? ''),
        followed: Boolean(x.followed),
        user_id: x.user_id ? String(x.user_id) : null,
        site_name: x.site_name ? String(x.site_name) : null,
      })),
    };
  },

  async adminLineSetMessagesStatus(ids, status) {
    const { data, error } = await sb().rpc('admin_line_set_messages_status', { p_ids: ids, p_status: status });
    if (error) throw adminFreeCoinErr(error, 'adminLineSetMessagesStatus');
    return Number(data ?? 0);
  },

  async adminLineUploadMenuImage(blob) {
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `btn/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
    const { error } = await sb().storage.from('line-menu').upload(path, blob, {
      contentType: blob.type,
      upsert: false,
    });
    if (error) throw appErr('ADM-033', 400, error);
    return path;
  },

  async adminLineMenuImageBlob(path) {
    const { data, error } = await sb().storage.from('line-menu').download(path);
    if (error || !data) throw appErr('ADM-033', 400, error);
    return data;
  },

  async adminLineRemoveMenuImages(paths) {
    if (paths.length === 0) return;
    const { error } = await sb().storage.from('line-menu').remove(paths);
    if (error) throw appErr('ADM-033', 400, error);
  },

  async adminLineSyncMenu(imageBase64) {
    const r = await lineApi<{ rich_menu_id?: string }>(
      '/api/line-tools',
      { action: 'admin_sync_menu', image_base64: imageBase64 },
      'adminLineSyncMenu',
    );
    return { rich_menu_id: String(r.rich_menu_id ?? '') };
  },

  async adminLineDeleteMenu() {
    await lineApi('/api/line-tools', { action: 'admin_delete_menu' }, 'adminLineDeleteMenu');
  },

  async listLedger() {
    const { data: auth } = await sb().auth.getUser();
    const uid = auth.user?.id;
    if (!uid) throw appErr('AUTH-003', 401);

    const viaRpc = await sb().rpc('my_wallet_ledger', { p_limit: 50 });
    if (!viaRpc.error && Array.isArray(viaRpc.data)) {
      return (viaRpc.data as Array<Record<string, unknown>>).map((row, i) =>
        mapWalletLedgerRow(row, i),
      );
    }

    // Fallback: join kind/reason when RPC missing (still better than hardcoding topup)
    const { data, error } = await sb()
      .from('coin_ledger')
      .select('id,transaction_id,account,amount,created_at,user_id,ledger_transactions(kind,reason,created_at)')
      .eq('account', 'wallet')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw toAppError(error, { scope: 'listLedger' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((row, i) => {
      const lt = row.ledger_transactions as { kind?: string; reason?: string; created_at?: string } | null;
      return mapWalletLedgerRow({
        id: row.id,
        transaction_id: row.transaction_id,
        amount: row.amount,
        currency: 'gold',
        tx_kind: lt?.kind,
        reason: lt?.reason,
        created_at: lt?.created_at || row.created_at,
      }, i);
    });
  },

  async adminListLedger(limit = 100) {
    const { data, error } = await sb().rpc('admin_list_ledger', {
      p_limit: Math.min(Math.max(limit, 1), 500),
    });
    if (error) {
      const msg = error.message || '';
      if (/schema cache|Could not find|does not exist|PGRST202/i.test(msg)) {
        throw appErr('SYS-002', 400);
      }
      throw toAppError(error, { scope: 'adminListLedger' });
    }
    return (Array.isArray(data) ? data as Array<Record<string, unknown>> : []).map(mapAdminLedgerRow);
  },

  async adminListPayments(limit = 100) {
    const { data, error } = await sb().rpc('admin_list_payments', {
      p_limit: Math.min(Math.max(limit, 1), 500),
    });
    if (error) {
      const msg = error.message || '';
      if (/schema cache|Could not find|does not exist|PGRST202/i.test(msg)) {
        throw appErr('SYS-002', 400);
      }
      throw toAppError(error, { scope: 'adminListPayments' });
    }
    return (Array.isArray(data) ? data as Array<Record<string, unknown>> : []).map((r) => ({
      id: String(r.id),
      user_id: String(r.user_id ?? ''),
      email: String(r.email ?? ''),
      display_name: String(r.display_name ?? ''),
      pack_id: r.pack_id ? String(r.pack_id) : null,
      pack_name: String(r.pack_name ?? ''),
      provider: String(r.provider ?? 'mock'),
      provider_ref: r.provider_ref ? String(r.provider_ref) : null,
      status: String(r.status ?? ''),
      coins: Number(r.coins ?? 0),
      amount_thb: Number(r.amount_thb ?? 0),
      transaction_id: r.transaction_id ? String(r.transaction_id) : null,
      created_at: String(r.created_at ?? ''),
    }));
  },

  async submitTopupSlip(input) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const ext = TOPUP_SLIP_EXT[input.file.type];
    if (!ext) throw appErr('UPL-002', 400);
    if (input.file.size <= 0) throw appErr('UPL-003', 400);
    if (input.file.size > TOPUP_SLIP_MAX_BYTES) throw appErr('UPL-001', 400);

    const path = `${auth.user.id}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await client.storage.from('topup-slips').upload(path, input.file, {
      upsert: false,
      contentType: input.file.type,
      cacheControl: '3600',
    });
    if (upErr) throw toAppError(upErr, { scope: 'upload:topupSlip' });

    const { data, error } = await client.rpc('submit_topup_slip', {
      p_payment: input.payment_id,
      p_path: path,
      p_note: (input.note ?? '').trim().slice(0, 500),
    });
    if (error) {
      // ลบไฟล์ที่ผูกไม่สำเร็จ (best effort) เพื่อไม่ให้ค้างใน bucket
      await client.storage.from('topup-slips').remove([path]).catch(() => undefined);
      const msg = error.message || '';
      if (msg.includes('PAYMENT_NOT_FOUND')) throw appErr('PAY-118', 404);
      if (msg.includes('UPLOAD_MISSING')) throw appErr('UPL-003', 400);
      if (msg.includes('TOO_MANY_SLIPS')) throw appErr('RATE-001', 429);
      throw toAppError(error, { scope: 'submitTopupSlip' });
    }
    return String(data);
  },

  async adminListTopupSlips(input) {
    const { data, error } = await sb().rpc('admin_list_topup_slips', {
      p_status: input?.status || null,
      p_limit: Math.min(Math.max(input?.limit ?? 100, 1), 500),
    });
    if (error) {
      const msg = error.message || '';
      if (/schema cache|Could not find|does not exist|PGRST202/i.test(msg)) {
        throw appErr('SYS-002', 400);
      }
      throw toAppError(error, { scope: 'adminListTopupSlips' });
    }
    return (Array.isArray(data) ? data as Array<Record<string, unknown>> : []).map((r) => ({
      id: String(r.id),
      user_id: String(r.user_id ?? ''),
      email: String(r.email ?? ''),
      display_name: String(r.display_name ?? ''),
      payment_id: r.payment_id ? String(r.payment_id) : null,
      charge_id: String(r.charge_id ?? ''),
      payment_status: String(r.payment_status ?? ''),
      amount_thb: Number(r.amount_thb ?? 0),
      coins: Number(r.coins ?? 0),
      pack_name: String(r.pack_name ?? ''),
      storage_path: String(r.storage_path ?? ''),
      note: String(r.note ?? ''),
      status: r.status === 'reviewed' ? 'reviewed' as const : 'new' as const,
      created_at: String(r.created_at ?? ''),
      reviewed_at: r.reviewed_at ? String(r.reviewed_at) : null,
    }));
  },

  async adminReviewTopupSlip(id) {
    const { error } = await sb().rpc('admin_review_topup_slip', { p_id: id });
    if (error) throw toAppError(error, { scope: 'adminReviewTopupSlip' });
  },

  async adminTopupSlipUrl(storagePath) {
    const { data, error } = await sb().storage.from('topup-slips').createSignedUrl(storagePath, 10 * 60);
    if (error || !data?.signedUrl) throw toAppError(error ?? new Error('SIGN_FAILED'), { scope: 'adminTopupSlipUrl' });
    return data.signedUrl;
  },

  async getLegalPage(id) {
    const { data, error } = await sb().rpc('get_legal_page', { p_id: id });
    if (error) {
      const msg = error.message || '';
      if (/schema cache|Could not find|does not exist|PGRST202/i.test(msg)) return null;
      throw toAppError(error, { scope: 'getLegalPage' });
    }
    if (!data) return null;
    return mapLegalPage(data as Record<string, unknown>);
  },

  async adminListLegalPages() {
    const { data, error } = await sb().rpc('admin_list_legal_pages');
    if (error) {
      const msg = error.message || '';
      if (/schema cache|Could not find|does not exist|PGRST202/i.test(msg)) {
        throw appErr('SYS-002', 400);
      }
      throw toAppError(error, { scope: 'adminListLegalPages' });
    }
    return (Array.isArray(data) ? data as Array<Record<string, unknown>> : []).map(mapLegalPage);
  },

  async adminUpsertLegalPage(input) {
    const { data, error } = await sb().rpc('admin_upsert_legal_page', {
      p_id: input.id,
      p_title: input.title,
      p_version: input.version,
      p_effective_label: input.effective_label,
      p_body_html: input.body_html,
    });
    if (error) throw toAppError(error, { scope: 'adminUpsertLegalPage' });
    return mapLegalPage((data ?? {}) as Record<string, unknown>);
  },

  async getSiteContactLinks() {
    const { data, error } = await sb().rpc('get_site_contact_links');
    if (error) {
      // ยังไม่ได้รัน migration → ท้ายเว็บแค่ไม่แสดงโลโก้ (ไม่ใช่ error สำหรับผู้เยี่ยมชม)
      if (/schema cache|Could not find|does not exist|PGRST202/i.test(error.message || '')) return [];
      throw toAppError(error, { scope: 'getSiteContactLinks' });
    }
    return mapContactLinks(data);
  },

  async adminSaveSiteContactLinks(links) {
    const { data, error } = await sb().rpc('admin_save_site_contact_links', { p_links: links });
    if (error) throw toAppError(error, { scope: 'adminSaveSiteContactLinks' });
    return mapContactLinks(data);
  },

  async getCopyrightContact() {
    const { data, error } = await sb().rpc('get_copyright_contact');
    if (error) {
      const msg = error.message || '';
      if (/schema cache|Could not find|does not exist|PGRST202/i.test(msg)) {
        const { COPYRIGHT_CONTACT_PLACEHOLDER } = await import('../copyrightContact');
        return { ...COPYRIGHT_CONTACT_PLACEHOLDER };
      }
      throw toAppError(error, { scope: 'getCopyrightContact' });
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      agent_name: String(row.agent_name ?? ''),
      address: String(row.address ?? ''),
      phone: String(row.phone ?? ''),
      email: String(row.email ?? ''),
      updated_at: row.updated_at ? String(row.updated_at) : undefined,
    };
  },

  async adminUpsertCopyrightContact(input) {
    const { data, error } = await sb().rpc('admin_upsert_copyright_contact', {
      p_agent_name: input.agent_name.trim(),
      p_address: input.address.trim(),
      p_phone: input.phone.trim(),
      p_email: input.email.trim(),
    });
    if (error) throw rpcErr(error, 'adminUpsertCopyrightContact');
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      agent_name: String(row.agent_name ?? ''),
      address: String(row.address ?? ''),
      phone: String(row.phone ?? ''),
      email: String(row.email ?? ''),
      updated_at: row.updated_at ? String(row.updated_at) : undefined,
    };
  },

  async collectionListDiscoverable(input = {}) {
    const { data, error } = await sb().rpc('collection_list_discoverable', {
      p_query: input.q?.trim() || null,
      p_item_type: input.item_type || null,
      p_rarity: input.rarity || null,
      p_limit: Math.min(Math.max(input.limit ?? 100, 1), 200),
      p_offset: Math.max(input.offset ?? 0, 0),
    });
    if (error) throw rpcErr(error, 'collectionListDiscoverable');
    const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
    return hydrateCollectionItems(rows.map(mapCollectionItem));
  },

  async collectionListOwned(userId) {
    // Omit p_user so Postgres DEFAULT auth.uid() applies; explicit null overrides DEFAULT.
    const { data, error } = await sb().rpc(
      'collection_list_owned',
      userId ? { p_user: userId } : {},
    );
    if (error) throw rpcErr(error, 'collectionListOwned');
    const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
    return hydrateCollectionItems(rows.map(mapCollectionOwnershipRow));
  },

  async collectionGetEquipment(userId) {
    const { data, error } = await sb().rpc(
      'collection_get_equipment',
      userId ? { p_user: userId } : {},
    );
    if (error) throw rpcErr(error, 'collectionGetEquipment');
    return mapCollectionEquipment((data ?? {}) as Record<string, unknown>);
  },

  async collectionGetPublicEquipment(userId) {
    const { data, error } = await sb().rpc('collection_get_public_equipment', {
      p_user: userId,
    });
    if (error) throw rpcErr(error, 'collectionGetPublicEquipment');
    return hydrateCollectionPublicEquipment(mapCollectionPublicEquipment((data ?? {}) as Record<string, unknown>));
  },

  async collectionEquipItem(itemId) {
    const { data, error } = await sb().rpc('collection_equip_item', {
      p_item: itemId,
    });
    if (error) throw rpcErr(error, 'collectionEquipItem');
    return mapCollectionEquipment((data ?? {}) as Record<string, unknown>);
  },

  async collectionUnequipSlot(slot) {
    const { data, error } = await sb().rpc('collection_unequip_slot', {
      p_slot: slot,
    });
    if (error) throw rpcErr(error, 'collectionUnequipSlot');
    return mapCollectionEquipment((data ?? {}) as Record<string, unknown>);
  },

  async reportQualifiedReadProgress(chapterId, progress, signal = 'progress') {
    const { data, error } = await sb().rpc('report_qualified_read_progress', {
      p_chapter: chapterId,
      p_progress: progress,
      p_signal: signal,
    });
    if (error) throw rpcErr(error, 'reportQualifiedReadProgress');
    return mapQualifiedReadResult((data ?? {}) as Record<string, unknown>);
  },

  async mockTopup(packId, _idempotencyKey) {
    // Soft-launch: no payment gateway — superadmin can mock an active CMS pack
    if (!this.softMockTopupPack) {
      throw appErr('PAY-102', 403);
    }
    const r = await this.softMockTopupPack(packId);
    return {
      transaction_id: r.transaction_id,
      balance: r.balance,
      gold: r.balance,
      coins_added: r.coins_added,
      bonus_added: r.pack_bonus + r.cycle_bonus,
      replayed: r.replayed,
    };
  },

  async softMockTopupPack(packId, userId) {
    const { data, error } = await sb().rpc('soft_mock_topup_pack', {
      p_pack: packId,
      p_user: userId ?? null,
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('FORBIDDEN')) {
        throw appErr('PERM-005', 403);
      }
      if (msg.includes('PACK_NOT_FOUND')) {
        throw appErr('PAY-100', 404);
      }
      throw toAppError(error, { scope: 'softMockTopupPack' });
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      transaction_id: String(row.transaction_id ?? ''),
      balance: Number(row.balance ?? 0),
      coins_added: Number(row.coins_added ?? 0),
      paid_coins: Number(row.paid_coins ?? 0),
      pack_bonus: Number(row.pack_bonus ?? 0),
      cycle_bonus: Number(row.cycle_bonus ?? 0),
      replayed: Boolean(row.replayed),
    };
  },

  async unlockChapter(input) {
    if (input.work_id && !input.chapter_id) {
      const { data, error } = await sb().rpc('unlock_work', {
        p_work: input.work_id,
        p_expected_price: input.expected_price,
      });
      if (error) {
        const msg = error.message || '';
        if (msg.includes('INSUFFICIENT_COINS')) throw new ApiError(402, 'INSUFFICIENT_COINS', 'Gold ไม่พอ');
        if (msg.includes('PRICE_CHANGED')) throw appErr('PAY-002', 409);
        if (msg.includes('LOGIN_REQUIRED')) throw appErr('AUTH-003', 401);
        throw toAppError(error, { scope: 'unlockChapter' });
      }
      const row = (data ?? {}) as Record<string, unknown>;
      return {
        free: Boolean(row.free),
        already: Boolean(row.replayed),
        transaction_id: row.transaction_id ? String(row.transaction_id) : undefined,
        balance: spendableBalance(row),
        gold: spendableBalance(row),
        work_id: input.work_id,
      } satisfies UnlockResult;
    }
    if (!input.chapter_id) throw appErr('VAL-001', 400);
    const { data, error } = await sb().rpc('unlock_chapter', {
      p_chapter: input.chapter_id,
      p_expected_price: input.expected_price,
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('INSUFFICIENT_COINS')) throw new ApiError(402, 'INSUFFICIENT_COINS', 'Gold ไม่พอ');
      if (msg.includes('PRICE_CHANGED')) throw appErr('PAY-002', 409);
      if (msg.includes('LOGIN_REQUIRED')) throw appErr('AUTH-003', 401);
      throw toAppError(error, { scope: 'unlockChapter' });
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      free: Boolean(row.free),
      already: Boolean(row.replayed),
      transaction_id: row.transaction_id ? String(row.transaction_id) : undefined,
      balance: spendableBalance(row),
      gold: spendableBalance(row),
      chapter_id: input.chapter_id,
    } satisfies UnlockResult;
  },

  async getMangaPageUrl(chapterId, pageNumber) {
    const pages = await this.getMangaPageUrls(chapterId);
    const hit = pages.find((p) => p.page_number === pageNumber);
    if (!hit) throw appErr('CNT-001', 404);
    return hit;
  },

  async getMangaPageUrls(chapterId, opts) {
    const allowed = opts?.alreadyUnlocked === true
      ? true
      : await this.isChapterUnlocked(chapterId);
    if (!allowed) throw appErr('PERM-011', 403);

    // Prefer R2 media Worker (signed server-side) to cut Supabase storage egress.
    if (mediaEnabled()) {
      const client = sb();
      const { data: sessionData } = await client.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw appErr('AUTH-003', 401);
      const res = await fetch('/api/media-sign-pages', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ chapter_id: chapterId }),
      });
      if (res.status === 401) throw appErr('AUTH-003', 401);
      if (res.status === 403) throw appErr('PERM-011', 403);
      if (res.status === 404) throw appErr('CNT-001', 404);
      if (!res.ok) throw appErr('UPL-013', 500);
      const payload = (await res.json()) as { pages?: MangaPageUrl[] };
      if (!payload.pages?.length) throw appErr('CNT-001', 404);
      return payload.pages;
    }

    const { data: pageRows, error } = await sb()
      .from('chapter_pages')
      .select('storage_path,page_number')
      .eq('chapter_id', chapterId)
      .order('page_number', { ascending: true });
    if (error) throw toAppError(error, { scope: 'getMangaPageUrls' });
    if (!pageRows?.length) throw appErr('CNT-001', 404);

    const SIGN_TTL = 300;
    const CHUNK = 100;
    const signedByPath = new Map<string, string>();
    const paths = pageRows.map((p) => String(p.storage_path)).filter(Boolean);

    for (let i = 0; i < paths.length; i += CHUNK) {
      const chunk = paths.slice(i, i + CHUNK);
      const { data: signed, error: signErr } = await sb()
        .storage.from('manga-pages')
        .createSignedUrls(chunk, SIGN_TTL);
      if (signErr) {
        throw appErr('UPL-013', 500, signErr);
      }
      for (const row of signed ?? []) {
        if (row.path && row.signedUrl && !row.error) {
          signedByPath.set(String(row.path), row.signedUrl);
        }
      }
    }

    const out: MangaPageUrl[] = [];
    for (const row of pageRows) {
      const path = String(row.storage_path);
      const url = signedByPath.get(path);
      if (!url) {
        throw appErr('UPL-013', 500);
      }
      out.push({
        page_number: Number(row.page_number),
        url,
        expires_in: SIGN_TTL,
        watermarked: false,
      });
    }
    return out;
  },

  async listBookshelf() {
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    const { data, error } = await sb().from('bookshelf').select('*').eq('user_id', u.id);
    if (error) throw toAppError(error, { scope: 'listBookshelf' });
    return (data ?? []) as BookshelfItem[];
  },

  async toggleBookshelf(workId) {
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    const { data: existing } = await sb().from('bookshelf').select('*').eq('user_id', u.id).eq('work_id', workId).maybeSingle();
    if (existing) {
      await sb().from('bookshelf').delete().eq('user_id', u.id).eq('work_id', workId);
      return false;
    }
    await sb().from('bookshelf').insert({ user_id: u.id, work_id: workId });
    return true;
  },

  async inBookshelf(workId) {
    const u = await mapUser();
    if (!u) return false;
    const { data } = await sb().from('bookshelf').select('work_id').eq('user_id', u.id).eq('work_id', workId).maybeSingle();
    return !!data;
  },

  async listHistory() {
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    const { data, error } = await sb()
      .from('reading_progress')
      .select('*')
      .eq('user_id', u.id)
      .order('updated_at', { ascending: false });
    if (error) throw toAppError(error, { scope: 'listHistory' });
    return (data ?? []) as ReadingProgress[];
  },

  async saveProgress(workId, chapterId, position) {
    const u = await mapUser();
    if (!u) return;
    await sb().from('reading_progress').upsert({
      user_id: u.id,
      work_id: workId,
      chapter_id: chapterId,
      position,
      updated_at: new Date().toISOString(),
    });
  },

  async isChapterUnlocked(chapterId) {
    // ReadMangaPage checks unlock, then getMangaPageUrls checks again — reuse a short positive cache.
    const hit = unlockTrueCache.get(chapterId);
    if (hit && hit.until > Date.now()) return true;

    // Single source of truth with DB: free / unlock / follow / owner / admin (no Gold spend)
    const { data, error } = await sb().rpc('can_read_chapter', { p_chapter: chapterId });
    if (error) return false;
    const ok = Boolean(data);
    // Only cache true — a false right before auto-unlock must not stick.
    if (ok) unlockTrueCache.set(chapterId, { until: Date.now() + 8_000 });
    return ok;
  },

  async autoUnlockState() {
    const { data, error } = await sb().rpc('my_auto_unlock_state');
    if (error) throw toAppError(error, { scope: 'autoUnlockState' });
    return mapAutoUnlockState(data);
  },

  async setAutoUnlock(input) {
    const { data, error } = await sb().rpc('set_auto_unlock', {
      p_enabled: input.enabled,
      p_limit: input.enabled ? (input.limit ?? null) : null,
      p_consent_version: input.enabled ? (input.consent_version ?? null) : null,
    });
    if (error) throw rpcErr(error, 'autoUnlock');
    return mapAutoUnlockState(data);
  },

  async autoUnlockChapter(input) {
    const { data, error } = await sb().rpc('auto_unlock_chapter', {
      p_chapter: input.chapter_id,
      p_expected_price: input.expected_price,
    });
    if (error) throw rpcErr(error, 'autoUnlockChapter');
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      free: Boolean(row.free),
      already: Boolean(row.replayed),
      transaction_id: row.transaction_id ? String(row.transaction_id) : undefined,
      balance: spendableBalance(row),
      gold: spendableBalance(row),
      chapter_id: input.chapter_id,
    } satisfies UnlockResult;
  },

  async listRecentUpdates(limit = 8, works?: Work[]) {
    // Prefer caller-supplied catalog (Home already loaded it) to avoid a second sign/catalog pass.
    const source = works ?? await this.listWorks({ kind: 'manga', sort: 'updated' });
    const selected = (works
      ? [...source].sort((a, b) => +new Date(b.latest_at) - +new Date(a.latest_at))
      : source
    ).slice(0, limit);
    if (!selected.length) return [];

    // One chapters query for the whole shelf instead of N sequential round-trips.
    const ids = selected.map((w) => w.id);
    // The home feed is public for every viewer, including admins. Drafts have no
    // publish_at and must never appear as a fresh update or override the real episode.
    const q = sb().from('chapters').select('*').in('work_id', ids)
      .eq('status', 'published').lte('publish_at', new Date().toISOString())
      .order('number', { ascending: false });
    const { data, error } = await q;
    if (error) throw toAppError(error, { scope: 'listRecentUpdates' });
    const byWork = new Map<string, ReturnType<typeof mapChapter>[]>();
    for (const row of (data as Record<string, unknown>[] ?? [])) {
      const ch = mapChapter(row);
      const list = byWork.get(ch.work_id) ?? [];
      list.push(ch);
      byWork.set(ch.work_id, list);
    }
    return selected.map((work) => {
      const episodes = (byWork.get(work.id) ?? [])
        .slice(0, 2)
        .map((c) => ({
          id: c.id,
          number: c.number,
          title: c.title,
          published_at: c.published_at,
        }));
      return { work, episodes };
    });
  },
  async checkInCalendar() {
    const { data, error } = await sb().rpc('check_in_calendar');
    if (error) throw rpcErr(error, 'checkInCalendar');
    const row = data as Record<string, unknown>;
    return {
      month: String(row.month ?? ''),
      today: String(row.today ?? ''),
      claimed: Array.isArray(row.claimed) ? row.claimed.map(String) : [],
      claimed_today: Boolean(row.claimed_today),
      daily_coins: Number(row.daily_coins ?? 0),
      month_end_coins: Number(row.month_end_coins ?? 0),
      days_in_month: Number(row.days_in_month ?? 30),
    };
  },

  async claimCheckIn() {
    const { data, error } = await sb().rpc('claim_check_in');
    if (error) {
      const msg = error.message || '';
      if (msg.includes('CHECKIN_RETIRED')) throw appErr('SYS-006', 400);
      throw rpcErr(error, 'claimCheckIn');
    }
    const row = data as Record<string, unknown>;
    return {
      already: Boolean(row.already),
      coins: Number(row.coins ?? 0),
      balance: Number(row.balance ?? 0),
      month_end: Boolean(row.month_end),
      today: String(row.today ?? ''),
    };
  },

  async listComments(chapterId) {
    const { data, error } = await commentsQuery().eq('chapter_id', chapterId);
    if (error) throw toAppError(error, { scope: 'listComments' });
    return hydrateComments((data ?? []) as Array<Record<string, unknown>>);
  },

  async addComment(chapterId, body) {
    return insertComment({ chapter_id: chapterId, body });
  },

  async listWorkComments(workId) {
    const chapterIds = (
      await sb().from('chapters').select('id').eq('work_id', workId)
    ).data?.map((r) => String((r as { id: string }).id)) ?? [];
    const workRes = await commentsQuery().eq('work_id', workId);
    if (workRes.error) throw toAppError(workRes.error, { scope: 'listWorkComments' });
    const chapterRes = chapterIds.length
      ? await commentsQuery().in('chapter_id', chapterIds)
      : { data: [] as unknown[], error: null };
    if (chapterRes.error) throw toAppError(chapterRes.error, { scope: 'listWorkComments' });
    const byId = new Map<string, Record<string, unknown>>();
    for (const row of [...(workRes.data ?? []), ...(chapterRes.data ?? [])]) {
      byId.set(String((row as { id: string }).id), row as Record<string, unknown>);
    }
    return hydrateComments([...byId.values()]);
  },

  async addWorkComment(workId, body) {
    return insertComment({ work_id: workId, body });
  },

  async listProfilePosts(profileId, opts) {
    const { data, error } = await sb().rpc('list_profile_posts', {
      p_profile: profileId,
      p_limit: opts?.limit ?? 20,
      p_before: opts?.before ?? null,
    });
    if (error) throw rpcErr(error, 'listProfilePosts');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    const urlFor = (path: string) => sb().storage.from(PROFILE_POST_BUCKET).getPublicUrl(path).data.publicUrl;
    return rows.map((row) => mapProfilePost(row, urlFor));
  },

  async getProfilePost(postId) {
    const { data, error } = await sb().rpc('get_profile_post', { p_post: postId });
    if (error) throw rpcErr(error, 'getProfilePost');
    const urlFor = (path: string) => sb().storage.from(PROFILE_POST_BUCKET).getPublicUrl(path).data.publicUrl;
    return mapProfilePost((data ?? {}) as Record<string, unknown>, urlFor);
  },

  async createProfilePost(input) {
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    const body = input.body.trim();
    const images = input.images ?? [];
    if (body.length > PROFILE_POST_BODY_MAX) throw appErr('VAL-013', 400);
    if (!body && images.length === 0) throw appErr('VAL-014', 400);
    if (images.length > PROFILE_POST_IMAGE_MAX) throw appErr('VAL-015', 400);

    const { data, error } = await sb().rpc('create_profile_post', { p_body: body });
    if (error) throw rpcErr(error, 'createProfilePost');
    const urlFor = (path: string) => sb().storage.from(PROFILE_POST_BUCKET).getPublicUrl(path).data.publicUrl;
    let post = mapProfilePost((data ?? {}) as Record<string, unknown>, urlFor);
    if (!images.length) return post;

    const paths: string[] = [];
    try {
      for (let i = 0; i < images.length; i += 1) {
        const optimized = await optimizeImageFile(images[i], { maxEdge: 1600, maxBytes: 900_000 });
        if (optimized.mime === 'image/gif') throw appErr('VAL-032', 400);
        const ext = profilePostImageExt(optimized.mime);
        const path = `${u.id}/${post.id}/${i}.${ext}`;
        const { error: upErr } = await sb().storage.from(PROFILE_POST_BUCKET).upload(path, optimized.blob, {
          contentType: optimized.mime,
          upsert: false,
        });
        if (upErr) throw toAppError(upErr, { scope: 'createProfilePost' });
        paths.push(path);
      }
      const attached = await sb().rpc('attach_profile_post_images', { p_post: post.id, p_paths: paths });
      if (attached.error) throw rpcErr(attached.error, 'createProfilePost');
      post = mapProfilePost((attached.data ?? {}) as Record<string, unknown>, urlFor);
      return post;
    } catch (err) {
      await sb().rpc('delete_profile_post', { p_post: post.id });
      if (paths.length) await sb().storage.from(PROFILE_POST_BUCKET).remove(paths).catch(() => undefined);
      throw err;
    }
  },

  async updateProfilePost(postId, body) {
    const text = body.trim();
    if (text.length > PROFILE_POST_BODY_MAX) throw appErr('VAL-013', 400);
    const { data, error } = await sb().rpc('update_profile_post', { p_post: postId, p_body: text });
    if (error) throw rpcErr(error, 'updateProfilePost');
    const urlFor = (path: string) => sb().storage.from(PROFILE_POST_BUCKET).getPublicUrl(path).data.publicUrl;
    return mapProfilePost((data ?? {}) as Record<string, unknown>, urlFor);
  },

  async deleteProfilePost(postId) {
    const { data, error } = await sb().rpc('delete_profile_post', { p_post: postId });
    if (error) throw rpcErr(error, 'deleteProfilePost');
    const paths = Array.isArray((data as { paths?: unknown } | null)?.paths)
      ? ((data as { paths: unknown[] }).paths.map(String))
      : [];
    if (paths.length) await sb().storage.from(PROFILE_POST_BUCKET).remove(paths).catch(() => undefined);
  },

  async toggleProfilePostLike(postId) {
    const { data, error } = await sb().rpc('toggle_profile_post_like', { p_post: postId });
    if (error) throw rpcErr(error, 'toggleProfilePostLike');
    const urlFor = (path: string) => sb().storage.from(PROFILE_POST_BUCKET).getPublicUrl(path).data.publicUrl;
    return mapProfilePost((data ?? {}) as Record<string, unknown>, urlFor);
  },

  async listProfilePostComments(postId) {
    const { data, error } = await sb().rpc('list_profile_post_comments', { p_post: postId });
    if (error) throw rpcErr(error, 'listProfilePostComments');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map(mapProfilePostComment);
  },

  async addProfilePostComment(postId, body, parentId) {
    const text = body.trim();
    if (text.length < 1 || text.length > PROFILE_POST_COMMENT_MAX) throw appErr('VAL-021', 400);
    const { data, error } = await sb().rpc('add_profile_post_comment', {
      p_post: postId,
      p_body: text,
      p_parent: parentId ?? null,
    });
    if (error) throw rpcErr(error, 'addProfilePostComment');
    return mapProfilePostComment((data ?? {}) as Record<string, unknown>);
  },

  async deleteProfilePostComment(commentId) {
    const { error } = await sb().rpc('delete_profile_post_comment', { p_comment: commentId });
    if (error) throw rpcErr(error, 'deleteProfilePostComment');
  },

  async reportProfilePost(input) {
    const reason = input.reason.trim();
    if (!reason) throw appErr('VAL-027', 400);
    const { error } = await sb().rpc('report_profile_post', {
      p_reason: reason,
      p_post: input.postId ?? null,
      p_comment: input.commentId ?? null,
    });
    if (error) throw rpcErr(error, 'reportProfilePost');
  },

  async toggleCommentLike(commentId) {
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    const { data: existing } = await sb()
      .from('comment_likes')
      .select('comment_id')
      .eq('comment_id', commentId)
      .eq('user_id', u.id)
      .maybeSingle();
    if (existing) {
      await sb().from('comment_likes').delete().eq('comment_id', commentId).eq('user_id', u.id);
    } else {
      const { error } = await sb().from('comment_likes').insert({ comment_id: commentId, user_id: u.id });
      if (error) throw toAppError(error, { scope: 'toggleCommentLike' });
    }
    const { data, error } = await commentsQuery().eq('id', commentId);
    if (error) throw toAppError(error, { scope: 'toggleCommentLike' });
    const list = await hydrateComments((data ?? []) as Array<Record<string, unknown>>);
    if (!list[0]) throw appErr('CNT-001', 404);
    return list[0];
  },

  async rateWork(workId, stars) {
    const { data, error } = await sb().rpc('rate_work', { p_work: workId, p_stars: stars });
    if (error) throw rpcErr(error, 'rateWork');
    const row = data as Record<string, unknown>;
    return {
      score: Number(row.score ?? 0),
      rating_count: Number(row.rating_count ?? 0),
      mine: Number(row.mine ?? stars),
    };
  },

  async myRating(workId) {
    const u = await mapUser();
    if (!u) return null;
    const { data } = await sb()
      .from('work_ratings')
      .select('stars')
      .eq('work_id', workId)
      .eq('user_id', u.id)
      .maybeSingle();
    return data ? Number((data as { stars: number }).stars) : null;
  },

  async tipWriter(workId, coins) {
    const { data, error } = await sb().rpc('tip_writer', { p_work: workId, p_amount: coins });
    if (error) {
      // ทิปตัดเฉพาะเหรียญที่เติมเอง — ถ้ามีเหรียญฟรีอยู่ ให้บอกชัดว่าใช้ทิปไม่ได้ แทนที่จะบอกแค่ "Gold ไม่พอ"
      if ((error.message || '').includes('INSUFFICIENT_COINS') && (await loadFreeWallet()).balance > 0) {
        throw appErr('PAY-311', 402);
      }
      throw rpcErr(error, 'tipWriter');
    }
    const row = data as Record<string, unknown>;
    // tip_writer ตัดเฉพาะเหรียญที่เติมเอง — ยอดที่ UI แสดงต้องรวมเหรียญฟรีที่ยังเหลือ
    const free = await loadFreeWallet();
    return {
      balance: Number(row.balance ?? 0) + free.balance,
      transaction_id: String(row.transaction_id ?? ''),
    };
  },

  async getAuthorPublic(authorId) {
    const { data, error } = await sb().rpc('author_public_card', { p_author: authorId });
    if (error) throw rpcErr(error, 'getAuthorPublic');
    const row = data as Record<string, unknown>;
    return {
      id: String(row.id),
      display_name: String(row.display_name ?? ''),
      bio: row.bio != null ? String(row.bio) : null,
      avatar_url: row.avatar_url != null ? String(row.avatar_url) : null,
      banner_url: row.banner_url != null ? String(row.banner_url) : null,
      user_id: row.user_id != null ? String(row.user_id) : null,
      portfolio_url: row.portfolio_url != null ? String(row.portfolio_url) : null,
      profile_display_name: row.profile_display_name != null ? String(row.profile_display_name) : null,
      profile_email: row.profile_email != null ? String(row.profile_email) : null,
      follower_count: Number(row.follower_count ?? 0),
      following: Boolean(row.following),
    };
  },

  async updateAuthorBanner(input) {
    const client = sb();
    const { data: sessionData } = await client.auth.getSession();
    const session = sessionData.session;
    if (!session?.user) throw appErr('AUTH-003', 401);
    const userId = session.user.id;
    const path = `${userId}/author-banner.webp`;

    let bannerUrl: string | null = null;
    let bannerPath: string | null = null;

    if (input.clear_banner) {
      await client.storage.from('avatars').remove([path]).catch(() => undefined);
    } else if (input.banner_blob) {
      await client.storage.from('avatars').remove([path]).catch(() => undefined);
      const { error: upErr } = await client.storage.from('avatars').upload(path, input.banner_blob, {
        upsert: false,
        contentType: input.banner_blob.type || 'image/webp',
        cacheControl: '3600',
      });
      if (upErr) {
        try {
          const { blobToDataUrl } = await import('../avatar');
          bannerUrl = await blobToDataUrl(input.banner_blob);
          bannerPath = null;
        } catch {
          throw toAppError(upErr, { scope: 'upload:banner' });
        }
      } else {
        const { data: pub } = client.storage.from('avatars').getPublicUrl(path);
        bannerUrl = `${pub.publicUrl}?v=${Date.now()}`;
        bannerPath = path;
      }
    } else {
      throw appErr('UPL-023', 400);
    }

    const { data, error } = await client.rpc('author_set_banner', {
      p_url: bannerUrl,
      p_path: bannerPath,
    });
    if (error) throw rpcErr(error, 'updateAuthorBanner');
    const row = data as Record<string, unknown>;
    const me = await this.getMyAuthor();
    if (!me) throw appErr('PERM-003', 403);
    return {
      id: me.id,
      display_name: me.display_name,
      bio: me.bio,
      avatar_url: null,
      banner_url: row.banner_url != null ? String(row.banner_url) : bannerUrl,
      follower_count: 0,
      following: false,
    };
  },

  async updateAuthorProfile(input) {
    const client = sb();
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session?.user) throw appErr('AUTH-003', 401);

    const payload: Record<string, unknown> = {};
    if (Object.prototype.hasOwnProperty.call(input, 'bio')) {
      payload.p_bio = input.bio ?? '';
    }
    if (Object.prototype.hasOwnProperty.call(input, 'display_name')) {
      payload.p_display_name = input.display_name ?? '';
    }
    if (!Object.keys(payload).length) {
      throw appErr('VAL-018', 400);
    }

    const { error } = await client.rpc('author_set_profile', payload);
    if (error) throw rpcErr(error, 'updateAuthorProfile');
    const me = await this.getMyAuthor();
    if (!me) throw appErr('PERM-003', 403);
    return me;
  },

  async followAuthor(authorId) {
    const { data, error } = await sb().rpc('author_follow_toggle', { p_author: authorId });
    if (error) throw rpcErr(error, 'followAuthor');
    const row = data as Record<string, unknown>;
    return {
      following: Boolean(row.following),
      follower_count: Number(row.follower_count ?? 0),
    };
  },

  async requestPasswordReset(email) {
    const redirectTo = `${window.location.origin}/auth/reset`;
    const { error } = await sb().auth.resetPasswordForEmail(email.trim(), {
      redirectTo,
      captchaToken: await getCaptchaToken('reset'),
    });
    if (error) throw toAppError(error, { scope: 'reset' });
  },

  async updatePassword(newPassword, currentPassword) {
    if (currentPassword) {
      const u = await mapUser();
      if (!u?.email) throw appErr('AUTH-003', 401);
      const { error: authErr } = await sb().auth.signInWithPassword({
        email: u.email,
        password: currentPassword,
        options: { captchaToken: await getCaptchaToken('reauth') },
      });
      if (authErr) throw toAppError(authErr, { scope: 'change_password' });
    }
    const { error } = await sb().auth.updateUser({ password: newPassword });
    if (error) throw toAppError(error, { scope: 'change_password' });
  },

  async submitTakedown(input) {
    const { data, error } = await sb().rpc('submit_takedown', {
      p_work_url: input.work_url.trim(),
      p_claim: input.detail.trim(),
      p_evidence: (input.evidence ?? '').trim(),
      p_reporter_name: input.reporter_name.trim(),
      p_reporter_email: input.reporter_email.trim(),
      p_reporter_phone: input.reporter_phone?.trim() || null,
      p_good_faith: true,
    });
    if (error) throw rpcErr(error, 'submitTakedown');
    const row = data as Record<string, unknown>;
    return { id: String(row.id), status: String(row.status ?? 'open') };
  },

  async listAdminReports(status) {
    const { data, error } = await sb().rpc('admin_list_reports', {
      p_status: status && status !== 'all' ? status : null,
    });
    if (error) throw rpcErr(error, 'listAdminReports');
    const rows = Array.isArray(data) ? data as Array<Record<string, unknown>> : [];
    return rows.map(parseAdminReport);
  },

  async reviewAdminReport(id, status, note) {
    const mapped = status === 'reviewed' ? 'resolved' : status;
    const { error } = await sb().rpc('admin_review_report', {
      p_id: id,
      p_status: mapped,
      p_note: note ?? null,
    });
    if (error) throw rpcErr(error, 'reviewAdminReport');
  },

  async listAdminTakedowns(status) {
    const { data, error } = await sb().rpc('admin_list_takedowns', {
      p_status: status && status !== 'all' ? status : null,
    });
    if (error) throw rpcErr(error, 'listAdminTakedowns');
    const rows = Array.isArray(data) ? data as Array<Record<string, unknown>> : [];
    return rows.map((r) => ({
      id: String(r.id),
      reporter_name: String(r.reporter_name || 'ผู้แจ้ง'),
      reporter_email: String(r.reporter_email || ''),
      work_url: String(r.work_url || r.work_slug || ''),
      work_title: r.work_title != null ? String(r.work_title) : null,
      work_id: r.work_id != null ? String(r.work_id) : null,
      detail: String(r.claim || ''),
      status: String(r.status || 'received') as 'received' | 'reviewing' | 'resolved' | 'rejected' | 'open',
      admin_notes: r.admin_notes != null ? String(r.admin_notes) : null,
      created_at: String(r.created_at || ''),
    }));
  },

  async reviewAdminTakedown(id, status, note) {
    const { error } = await sb().rpc('admin_review_takedown', {
      p_id: id,
      p_status: status,
      p_note: note ?? null,
    });
    if (error) throw rpcErr(error, 'reviewAdminTakedown');
  },

  async adminModerationCounts() {
    const { data, error } = await sb().rpc('admin_moderation_counts');
    if (error) throw rpcErr(error, 'adminModerationCounts');
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      reports_open: Number(row.reports_open ?? 0),
      takedowns_open: Number(row.takedowns_open ?? 0),
    };
  },

  async closeAccount(password) {
    const u = await mapUser();
    if (!u?.email) throw appErr('AUTH-003', 401);
    const { error: authErr } = await sb().auth.signInWithPassword({
      email: u.email,
      password,
      options: { captchaToken: await getCaptchaToken('reauth') },
    });
    if (authErr) throw toAppError(authErr, { scope: 'close_account' });
    const { error } = await sb().rpc('close_my_account');
    if (error) throw rpcErr(error, 'closeAccount');
    await sb().auth.signOut();
  },

  async submitHelpReport(input) {
    const u = await mapUser();
    if (!u) throw appErr('AUTH-003', 401);
    const reason = `[${input.category}] ${input.subject.trim()}\n${input.detail.trim()}\nemail: ${input.email.trim()}`;
    if (reason.length < 10) throw appErr('VAL-014', 400);
    const { data, error } = await sb().from('reports').insert({
      reporter_id: u.id,
      target_user_id: u.id,
      reason: reason.slice(0, 2000),
      status: 'open',
    }).select('id').single();
    if (error) throw toAppError(error, { scope: 'submitHelpReport' });
    return { id: String((data as { id: string }).id) };
  },

  async listCategories(activeOnly = true) {
    try {
      let q = sb()
        .from('categories')
        .select('id,name,slug,icon_key,sort_order,active,requires_adult')
        .order('sort_order');
      if (activeOnly) q = q.eq('active', true);
      const { data, error } = await q;
      if (error) {
        // Guest catalog must not hard-fail the home page
        console.warn('listCategories', error.message);
        return [];
      }
      const me = await mapUser();
      const adultOk = Boolean(me?.is_adult) && getShowAdultCatalog();
      return ((data ?? []) as Array<Record<string, unknown>>)
        .map((row) => ({
          id: String(row.id),
          name: String(row.name ?? ''),
          slug: String(row.slug ?? ''),
          icon_key: row.icon_key as Category['icon_key'],
          sort_order: Number(row.sort_order ?? 0),
          active: Boolean(row.active),
          requires_adult: Boolean(row.requires_adult),
        }))
        .filter((c) => (activeOnly && c.requires_adult ? adultOk : true));
    } catch (e) {
      console.warn('listCategories', e);
      return [];
    }
  },

  async upsertCategory(input) {
    const client = sb();
    const payload = {
      name: input.name.trim(),
      slug: input.slug.trim().toLowerCase(),
      icon_key: input.icon_key,
      sort_order: input.sort_order,
      active: input.active,
      requires_adult: Boolean(input.requires_adult),
      updated_at: new Date().toISOString(),
    };
    if (input.id) {
      const { data, error } = await client.from('categories').update(payload).eq('id', input.id).select('*').single();
      if (error) throw toAppError(error, { scope: 'upsertCategory' });
      return mapCategory(data as Record<string, unknown>);
    }
    const { data, error } = await client.from('categories').insert(payload).select('*').single();
    if (error) throw toAppError(error, { scope: 'upsertCategory' });
    return mapCategory(data as Record<string, unknown>);
  },

  async deleteCategory(id) {
    const { error } = await sb().from('categories').delete().eq('id', id);
    if (error) throw toAppError(error, { scope: 'deleteCategory' });
  },

  async listWorkTypes(activeOnly = true) {
    let q = sb().from('work_types').select('id,name,slug,maps_to_kind,sort_order,active').order('sort_order');
    if (activeOnly) q = q.eq('active', true);
    const { data, error } = await q;
    if (error) throw toAppError(error, { scope: 'listWorkTypes' });
    return (data ?? []).map((row) => mapWorkType(row as Record<string, unknown>));
  },

  async upsertWorkType(input) {
    const client = sb();
    const payload = {
      name: input.name.trim(),
      slug: input.slug.trim().toLowerCase(),
      maps_to_kind: input.maps_to_kind ?? null,
      sort_order: input.sort_order,
      active: input.active,
      updated_at: new Date().toISOString(),
    };
    if (input.id) {
      const { data, error } = await client.from('work_types').update(payload).eq('id', input.id).select('*').single();
      if (error) throw toAppError(error, { scope: 'upsertWorkType' });
      return mapWorkType(data as Record<string, unknown>);
    }
    const { data, error } = await client.from('work_types').insert(payload).select('*').single();
    if (error) throw toAppError(error, { scope: 'upsertWorkType' });
    return mapWorkType(data as Record<string, unknown>);
  },

  async deleteWorkType(id) {
    const { error } = await sb().from('work_types').delete().eq('id', id);
    if (error) throw toAppError(error, { scope: 'deleteWorkType' });
  },

  async listBanners(activeOnly = true) {
    try {
      const client = sb();
      let q = client.from('hero_banners')
        .select('id,title,alt,image_url,href,badge,cta_label,sort_order,active')
        .order('sort_order');
      if (activeOnly) q = q.eq('active', true);
      let { data, error } = await q;
      // Pre-migration DBs may lack badge/cta_label — retry without them.
      if (error) {
        let q2 = client.from('hero_banners')
          .select('id,title,alt,image_url,href,sort_order,active')
          .order('sort_order');
        if (activeOnly) q2 = q2.eq('active', true);
        const retry = await q2;
        data = (retry.data ?? []).map((row) => ({ ...row, badge: '', cta_label: '' }));
        error = retry.error;
      }
      if (error || !data?.length) return FALLBACK_BANNERS;
      return data.map((row) => mapHeroBannerRow(row as Record<string, unknown>));
    } catch {
      return FALLBACK_BANNERS;
    }
  },

  async upsertBanner(input) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const payload = {
      title: input.title.trim(),
      alt: input.alt.trim(),
      image_url: input.image_url.trim(),
      href: input.href.trim() || '/discover',
      badge: (input.badge ?? '').trim(),
      cta_label: (input.cta_label ?? '').trim(),
      sort_order: input.sort_order,
      active: input.active,
    };
    if (!payload.image_url) throw appErr('UPL-023', 400);
    // A picked image arrives as a data: URI; store the file in the public `banners` bucket
    // and keep only its URL in the row (the row is sent to every visitor of the home page).
    if (payload.image_url.startsWith('data:')) {
      const blob = await (await fetch(payload.image_url)).blob();
      const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/jpeg' ? 'jpg' : 'webp';
      const path = `hero/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await client.storage.from('banners').upload(path, blob, {
        upsert: false,
        contentType: blob.type || 'image/webp',
        cacheControl: '31536000',
      });
      if (upErr) throw toAppError(upErr, { scope: 'upsertBanner.upload' });
      payload.image_url = client.storage.from('banners').getPublicUrl(path).data.publicUrl;
    }

    if (input.id && input.id !== 'fallback-hero') {
      const { data, error } = await client.from('hero_banners').update(payload).eq('id', input.id).select('*').maybeSingle();
      if (error) throw toAppError(error, { scope: 'upsertBanner' });
      if (!data) throw appErr('CNT-001', 404);
      return mapHeroBannerRow(data as Record<string, unknown>);
    }

    const { data, error } = await client.from('hero_banners').insert(payload).select('*').single();
    if (error) throw toAppError(error, { scope: 'upsertBanner' });
    return mapHeroBannerRow(data as Record<string, unknown>);
  },

  async deleteBanner(id) {
    if (id === 'fallback-hero') throw appErr('PERM-001', 400);
    const { error } = await sb().from('hero_banners').delete().eq('id', id);
    if (error) throw toAppError(error, { scope: 'deleteBanner' });
  },

  async getSiteAssets() {
    const { mergeSiteAssets, SITE_ASSET_DEFAULTS } = await import('../siteAssets');
    try {
      const { data, error } = await sb().from('site_assets').select('key,image_url');
      if (error || !data?.length) return { ...SITE_ASSET_DEFAULTS };
      const partial: Record<string, string> = {};
      for (const row of data) {
        if (row.key && row.image_url) partial[String(row.key)] = String(row.image_url);
      }
      return mergeSiteAssets(partial);
    } catch {
      return { ...SITE_ASSET_DEFAULTS };
    }
  },

  async updateSiteAsset(key, imageUrl) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const url = imageUrl.trim();
    if (!url) throw appErr('VAL-001', 400);
    const { error } = await client.from('site_assets').upsert({
      key,
      image_url: url,
      updated_at: new Date().toISOString(),
    });
    if (error) throw toAppError(error, { scope: 'updateSiteAsset' });
    return this.getSiteAssets();
  },

  async resetSiteAsset(key) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const { SITE_ASSET_DEFAULTS } = await import('../siteAssets');
    const fallback = SITE_ASSET_DEFAULTS[key];
    if (!fallback) throw appErr('VAL-001', 400);
    const { error } = await client.from('site_assets').upsert({
      key,
      image_url: fallback,
      updated_at: new Date().toISOString(),
    });
    if (error) throw toAppError(error, { scope: 'resetSiteAsset' });
    return this.getSiteAssets();
  },

  async isAdmin() {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return false;
    const { data, error } = await client.rpc('is_admin');
    if (error) {
      const { data: row } = await client.from('app_admins').select('user_id').eq('user_id', auth.user.id).maybeSingle();
      return Boolean(row);
    }
    return Boolean(data);
  },

  async getMyAuthor() {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) return null;
    const { data, error } = await client.from('authors').select('*').eq('user_id', auth.user.id).maybeSingle();
    if (error) throw toAppError(error, { scope: 'getMyAuthor' });
    return data ? mapAuthor(data as Record<string, unknown>) : null;
  },

  async applyAuthor(input) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const display_name = input.display_name.trim();
    const bio = (input.bio || '').trim();
    const content_types = [...new Set((input.content_types ?? []).map((x) => String(x).trim()).filter(Boolean))];
    const preferred_genres = [...new Set((input.preferred_genres ?? []).map((g) => g.trim()).filter(Boolean))];
    const portfolio_url = (input.portfolio_url || '').trim();
    const marketing_code = (input.marketing_code || '').trim().toUpperCase();
    if (!display_name) throw appErr('WRT-006', 400);
    if (!input.accept_terms) throw appErr('WRT-006', 400);
    if (!marketing_code) throw appErr('WRT-006', 400);
    if (!portfolio_url) throw appErr('WRT-006', 400);

    const { data: deal, error: dealErr } = await client.rpc('lookup_writer_deal', { p_code: marketing_code });
    if (dealErr) throw toAppError(dealErr, { scope: 'applyAuthor' });
    if (!deal) {
      throw appErr('WRT-007', 400);
    }

    const existing = await this.getMyAuthor();
    if (existing && existing.status !== 'rejected') {
      throw appErr('WRT-008', 409);
    }

    const payload = {
        display_name,
        bio,
      content_types,
      preferred_genres,
      portfolio_url,
      marketing_code,
      contract_version: 'writer-tos-v1',
      contract_accepted_at: new Date().toISOString(),
    };

    if (existing?.status === 'rejected') {
      const { data, error } = await client.from('authors').update({
        ...payload,
        status: 'pending',
        approved_at: null,
        reject_reason: null,
      }).eq('id', existing.id).select('*').single();
      if (error) throw toAppError(error, { scope: 'applyAuthor' });
      return mapAuthor(data as Record<string, unknown>);
    }

    const { data, error } = await client.from('authors').insert({
      user_id: auth.user.id,
      ...payload,
    }).select('*').single();
    if (error) throw toAppError(error, { scope: 'applyAuthor' });
    return mapAuthor(data as Record<string, unknown>);
  },

  async myPayoutIdentity() {
    const { data, error } = await sb().rpc('writer_get_payout_identity');
    if (error) throw toAppError(error, { scope: 'myPayoutIdentity' });
    return mapPayoutIdentity(data);
  },

  async uploadPayoutDocument(kind: PayoutDocKind, file: Blob) {
    const { data: auth } = await sb().auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const rand = Math.random().toString(36).slice(2, 10);
    // โฟลเดอร์แรกต้องเป็น uid ของผู้ใช้ (ตรวจด้วย storage policy และ RPC)
    const path = `${auth.user.id}/${kind}-${Date.now()}-${rand}.${ext}`;
    const { error } = await sb().storage.from('author-kyc').upload(path, file, {
      contentType: file.type || 'image/jpeg',
      upsert: false,
    });
    if (error) throw appErr('PAY-209', 400, error);
    return path;
  },

  async saveWriterPayoutSettings(input: WriterPayoutSettingsInput) {
    const pr = input.profile;
    const { data, error } = await sb().rpc('writer_save_payout_settings', {
      p_method: pr.method,
      p_currency: pr.currency,
      p_bank_name: pr.bank_name,
      p_account_name: pr.account_name,
      p_bank_account_number: pr.bank_account_number,
      p_crypto_network: pr.crypto_network || null,
      p_crypto_address: pr.crypto_address,
      p_accept_terms: Boolean(pr.accept_terms),
      p_legal_name: input.legal_name,
      p_birth_date: input.birth_date,
      p_phone: input.phone,
      p_address_line: input.address_line,
      p_province: input.province,
      p_district: input.district,
      p_subdistrict: input.subdistrict,
      p_postcode: input.postcode,
      p_id_card_paths: input.id_card_paths ?? null,
      p_bank_book_paths: input.bank_book_paths ?? null,
    });
    if (error) throw toAppError(error, { scope: 'saveWriterPayoutSettings' });
    return mapPayoutIdentity(data);
  },

  async adminAuthorIdentity(authorId: string) {
    const { data, error } = await sb().rpc('admin_author_identity', { p_author: authorId });
    if (error) throw toAppError(error, { scope: 'adminAuthorIdentity' });
    return (data ?? { found: false }) as AdminAuthorIdentity;
  },

  async adminReviewPayoutIdentity(authorId: string, decision: 'approved' | 'rejected', note?: string) {
    const { error } = await sb().rpc('admin_review_payout_identity', {
      p_author: authorId,
      p_decision: decision,
      p_note: note?.trim() || null,
    });
    if (error) throw toAppError(error, { scope: 'adminReviewPayoutIdentity' });
  },

  async adminListPayoutIdentities(status: PayoutIdentityStatus | 'all' = 'pending') {
    const { data, error } = await sb().rpc('admin_list_payout_identities', { p_status: status });
    if (error) throw toAppError(error, { scope: 'adminListPayoutIdentities' });
    return ((data ?? []) as AdminPayoutIdentityRow[]);
  },

  async adminPayoutDocUrl(path: string) {
    const { data, error } = await sb().storage.from('author-kyc').createSignedUrl(path, 300);
    if (error || !data?.signedUrl) throw appErr('PAY-209', 400, error);
    return data.signedUrl;
  },

  async upsertPayoutProfile(input) {
    const { data, error } = await sb().rpc('writer_upsert_payout_profile', {
      p_method: input.method,
      p_currency: input.currency,
      p_bank_name: input.bank_name,
      p_account_name: input.account_name,
      p_bank_account_number: input.bank_account_number,
      p_crypto_network: input.crypto_network || null,
      p_crypto_address: input.crypto_address,
      p_accept_terms: Boolean(input.accept_terms),
    });
    if (error) throw toAppError(error, { scope: 'upsertPayoutProfile' });
    const row = (data ?? {}) as Record<string, unknown>;
    const accountName = String(row.account_name ?? row.bank_account_name ?? '');
    return {
      method: (row.method === 'crypto' ? 'crypto' : 'bank') as 'bank' | 'crypto',
      currency: (row.currency === 'USDT' ? 'USDT' : 'THB') as 'THB' | 'USDT',
      bank_name: row.bank_name ? String(row.bank_name) : null,
      account_name: accountName,
      bank_account_name: accountName,
      bank_account_number: row.bank_account_number ? String(row.bank_account_number) : null,
      crypto_network: row.crypto_network ? String(row.crypto_network) : null,
      crypto_address: row.crypto_address ? String(row.crypto_address) : null,
      terms_accepted_at: row.terms_accepted_at ? String(row.terms_accepted_at) : undefined,
      updated_at: row.updated_at ? String(row.updated_at) : undefined,
    };
  },

  async listAuthors(status = 'all') {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    let q = client.from('authors').select('*').order('created_at', { ascending: false });
    if (status && status !== 'all') q = q.eq('status', status);
    const { data, error } = await q;
    if (error) throw toAppError(error, { scope: 'listAuthors' });
    return (data ?? []).map((row) => mapAuthor(row as Record<string, unknown>));
  },

  async reviewAuthor(authorId, decision, reason) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const why = reason.trim() || (decision === 'approved' ? 'อนุมัติโดยแอดมิน' : 'ไม่อนุมัติ');
    // RPC requires reason length 10–1000
    const padded = why.length >= 10 ? why : `${why} · ตรวจโดยแอดมิน`;
    const { data, error } = await client.rpc('admin_review_author', {
      p_author: authorId,
      p_decision: decision,
      p_reason: padded.slice(0, 1000),
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('FORBIDDEN')) throw appErr('PERM-001', 403);
      if (msg.includes('AUTHOR_NOT_FOUND')) throw appErr('CNT-001', 404);
      if (msg.includes('AUTHOR_REVIEW_CONFLICT')) throw appErr('ADM-002', 409);
      if (msg.includes('UNKNOWN_DEAL_CODE')) {
        throw appErr('WRT-007', 400);
      }
      throw toAppError(error, { scope: 'reviewAuthor' });
    }
    const { data: row, error: readErr } = await client.from('authors').select('*').eq('id', authorId).single();
    if (readErr || !row) throw appErr('CNT-001', 404);
    void data;
    return mapAuthor(row as Record<string, unknown>);
  },

  async setAuthorStatus(authorId, status, reason) {
    const why = (reason || '').trim();
    const { error } = await sb().rpc('admin_set_author_status', {
      p_author: authorId,
      p_status: status,
      p_reason: why.length >= 10 ? why : null,
    });
    if (error) throw rpcErr(error, 'setAuthorStatus');
    const { data: row, error: readErr } = await sb().from('authors').select('*').eq('id', authorId).single();
    if (readErr || !row) throw appErr('CNT-001', 404);
    return mapAuthor(row as Record<string, unknown>);
  },

  async revokeCreator(authorId, reason) {
    const why = (reason || '').trim();
    const { error } = await sb().rpc('admin_revoke_creator', {
      p_author: authorId,
      p_reason: why.length >= 10 ? why : null,
    });
    if (error) throw rpcErr(error, 'revokeCreator');
    const { data: row, error: readErr } = await sb().from('authors').select('*').eq('id', authorId).single();
    if (readErr || !row) throw appErr('CNT-001', 404);
    return mapAuthor(row as Record<string, unknown>);
  },

  async adminSetAuthorPenName(authorId, displayName) {
    const { error } = await sb().rpc('admin_set_author_pen_name', {
      p_author: authorId,
      p_display_name: normalizePenName(displayName),
    });
    if (error) throw rpcErr(error, 'adminSetAuthorPenName');
    const { data: row, error: readErr } = await sb().from('authors').select('*').eq('id', authorId).single();
    if (readErr || !row) throw appErr('CNT-001', 404);
    return mapAuthor(row as Record<string, unknown>);
  },

  async listAuthorWorksForAdmin(authorId) {
    const cats = await this.listCategories(false).catch(() => [] as Category[]);
    const { data, error } = await sb().rpc('admin_list_author_works', { p_author: authorId });
    if (error) throw rpcErr(error, 'listAuthorWorksForAdmin');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    // admin_list_author_works does not return cover columns; admins can read works (RLS works_read).
    const ids = rows.map((r) => String(r.id));
    const covers = new Map<string, { cover_path: string | null; cover_url: string | null }>();
    if (ids.length) {
      const { data: coverRows } = await sb().from('works').select('id,cover_path,cover_url').in('id', ids);
      for (const c of (coverRows ?? []) as Array<Record<string, unknown>>) {
        covers.set(String(c.id), {
          cover_path: c.cover_path ? String(c.cover_path) : null,
          cover_url: c.cover_url ? String(c.cover_url) : null,
        });
      }
    }
    const mapped = rows.map((row) => mapWriterWork({
      ...row,
      ...(covers.get(String(row.id)) ?? {}),
      author_id: authorId,
      chapter_count: Number(row.chapter_count ?? 0),
    }, cats));
    return hydrateWriterWorkCovers(mapped);
  },

  async setWorkStatus(workId, status, note) {
    const { data, error } = await sb().rpc('admin_set_work_status', {
      p_work: workId,
      p_status: status,
      p_note: note ?? null,
    });
    if (error) throw rpcErr(error, 'setWorkStatus');
    const row = (data ?? {}) as Record<string, unknown>;
    return { id: String(row.id ?? workId), status: String(row.status ?? status) };
  },

  async listAdminActivity(opts) {
    const { data, error } = await sb().rpc('admin_list_activity', {
      p_q: opts?.q ?? null,
      p_action: opts?.action && opts.action !== 'all' ? opts.action : null,
      p_limit: opts?.limit ?? 100,
    });
    if (error) throw rpcErr(error, 'listAdminActivity');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => {
      const action = String(r.action ?? '');
      const after = (r.after_data && typeof r.after_data === 'object')
        ? r.after_data as Record<string, unknown>
        : {};
      const title = after.title || after.display_name || after.status || r.target_id || '';
      return {
        id: String(r.id),
        action,
        summary: `${actionLabelTh(action)}${title ? ` · ${title}` : ''}`,
        actor_name: String(r.actor_name || 'ระบบ'),
        target_table: String(r.target_table || ''),
        target_id: r.target_id != null ? String(r.target_id) : null,
        created_at: String(r.created_at || ''),
        work_id: r.target_table === 'works' && r.target_id ? String(r.target_id) : null,
      };
    });
  },

  async adminDashboardStats() {
    const { data, error } = await sb().rpc('admin_dashboard_stats');
    if (error) throw rpcErr(error, 'adminDashboardStats');
    const row = (data ?? {}) as Record<string, unknown>;
    const recent = Array.isArray(row.recent) ? row.recent as Array<Record<string, unknown>> : [];
    const top = Array.isArray(row.top_works) ? row.top_works as Array<Record<string, unknown>> : [];
    const series = Array.isArray(row.series_30d) ? row.series_30d as Array<Record<string, unknown>> : [];
    const series90 = Array.isArray(row.series_90d) ? row.series_90d as Array<Record<string, unknown>> : [];
    const series12 = Array.isArray(row.series_12m) ? row.series_12m as Array<Record<string, unknown>> : [];
    const gold = Number(row.gold_in_circulation ?? row.gold_liability ?? 0);
    const diamond = Number(row.diamond_in_circulation ?? row.diamond_outstanding ?? 0);
    const spend = Number(row.commission_spend ?? 0);
    const payoutFees = Number(row.commission_payout_fees ?? 0);
    const mapDay = (s: Record<string, unknown>) => {
      const commission = Number(s.commission ?? 0);
      const fee = Number(s.payout_fees ?? 0);
      return {
        day: String(s.day ?? '').slice(0, 10),
        topup: Number(s.topup ?? 0),
        gmv: Number(s.gmv ?? 0),
        unlocks: Number(s.unlocks ?? 0),
        paid_thb: Number(s.paid_thb ?? 0),
        commission,
        payout_fees: fee,
        commission_total: Number(s.commission_total ?? commission + fee),
      };
    };
    const mapMonth = (s: Record<string, unknown>) => {
      const commission = Number(s.commission ?? 0);
      const fee = Number(s.payout_fees ?? 0);
      return {
        month: String(s.month ?? '').slice(0, 7),
        topup: Number(s.topup ?? 0),
        gmv: Number(s.gmv ?? 0),
        unlocks: Number(s.unlocks ?? 0),
        paid_thb: Number(s.paid_thb ?? 0),
        commission,
        payout_fees: fee,
        commission_total: Number(s.commission_total ?? commission + fee),
      };
    };
    return {
      gold_liability: gold,
      diamond_outstanding: diamond,
      gold_in_circulation: gold,
      diamond_in_circulation: diamond,
      platform_revenue_total: Number(row.platform_revenue_total ?? spend),
      commission_spend: spend,
      commission_payout_fees: payoutFees,
      commission_withdraw_side: Number(row.commission_withdraw_side ?? spend + payoutFees),
      lifetime_gmv: Number(row.lifetime_gmv ?? 0),
      topup_cycles_completed: Number(row.topup_cycles_completed ?? 0),
      topup_margin_assumed_thb: Number(row.topup_margin_assumed_thb ?? 0),
      topup_pg_fee_assumed_thb: Number(row.topup_pg_fee_assumed_thb ?? 0),
      topup_paid_thb_total: Number(row.topup_paid_thb_total ?? 0),
      topup_paid_gold_total: Number(row.topup_paid_gold_total ?? 0),
      topup_paid_thb_today: Number(row.topup_paid_thb_today ?? 0),
      topup_today: Number(row.topup_today ?? 0),
      gmv_today: Number(row.gmv_today ?? 0),
      works_published: Number(row.works_published ?? 0),
      works_total: Number(row.works_total ?? 0),
      chapters_published: Number(row.chapters_published ?? 0),
      views_total: Number(row.views_total ?? 0),
      categories_active: Number(row.categories_active ?? 0),
      authors_pending: Number(row.authors_pending ?? 0),
      payouts_pending: Number(row.payouts_pending ?? 0),
      reports_open: Number(row.reports_open ?? 0),
      takedowns_open: Number(row.takedowns_open ?? 0),
      recent: recent.map((e) => ({
        id: String(e.id),
        label: String(e.label ?? e.kind ?? 'รายการ'),
        kind: String(e.kind ?? ''),
        created_at: String(e.created_at ?? ''),
        amount: Number(e.amount ?? 0),
      })),
      top_works: top.map((w) => ({
        id: String(w.id),
        title: String(w.title ?? ''),
        category: String(w.category ?? ''),
        rating: String(w.rating ?? 'general'),
        views: Number(w.views ?? 0),
      })),
      series_30d: series.map(mapDay).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.day)),
      series_90d: series90.map(mapDay).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.day)),
      series_12m: series12.map(mapMonth).filter((s) => /^\d{4}-\d{2}$/.test(s.month)),
    };
  },

  async listWriterWorks() {
    const author = await this.getMyAuthor();
    if (!author) return [];
    const [worksRes, cats] = await Promise.all([
      sb().from('works')
        .select('*')
        .eq('author_id', author.id)
        .is('deleted_at', null)
        .order('created_at', { ascending: false }),
      this.listCategories(false).catch(() => [] as Category[]),
    ]);
    if (worksRes.error) throw toAppError(worksRes.error, { scope: 'listWriterWorks' });
    const mapped = (worksRes.data ?? []).map((row) => mapWriterWork(row as Record<string, unknown>, cats));
    const ids = mapped.map((w) => w.id);
    const countByWork = new Map<string, number>();
    if (ids.length) {
      const { data: chs } = await sb().from('chapters').select('work_id').in('work_id', ids);
      for (const ch of chs ?? []) {
        const wid = String((ch as { work_id: string }).work_id);
        countByWork.set(wid, (countByWork.get(wid) ?? 0) + 1);
      }
    }
    const withCounts = mapped.map((w) => ({
      ...w,
      chapter_count: countByWork.get(w.id) ?? w.chapter_count ?? 0,
    }));
    return hydrateWriterWorkCovers(withCounts);
  },

  async adminListWorks() {
    const client = sb();
    const cats = await this.listCategories(false).catch(() => []);
    let rows: Record<string, unknown>[] = [];
    const { data: rpcData, error: rpcErr } = await client.rpc('admin_list_works');
    if (!rpcErr && Array.isArray(rpcData)) {
      rows = rpcData as Record<string, unknown>[];
    } else {
      const { data, error } = await client.from('works').select('*').order('created_at', { ascending: false });
      if (error) throw toAppError(error, { scope: 'adminListWorks' });
      rows = (data ?? []) as Record<string, unknown>[];
    }
    const ids = rows.map((r) => String(r.id));
    const countByWork = new Map<string, number>();
    if (ids.length) {
      const { data: chs } = await client.from('chapters').select('work_id').in('work_id', ids);
      for (const ch of chs ?? []) {
        const wid = String((ch as { work_id: string }).work_id);
        countByWork.set(wid, (countByWork.get(wid) ?? 0) + 1);
      }
    }
    const mapped = rows.map((row) => {
      const m = mapWriterWork(row, cats);
      return { ...m, chapter_count: countByWork.get(m.id) ?? m.chapter_count ?? 0 };
    });
    return hydrateWriterWorkCovers(mapped);
  },

  async getWriterWork(workId) {
    const { data, error } = await sb().from('works').select('*').eq('id', workId).maybeSingle();
    if (error) throw toAppError(error, { scope: 'getWriterWork' });
    if (!data) throw appErr('CNT-001', 404);
    if ((data as { deleted_at?: string | null }).deleted_at) throw appErr('CNT-001', 404);
    const cats = await this.listCategories(false).catch(() => []);
    return hydrateWriterWorkCover(mapWriterWork(data as Record<string, unknown>, cats));
  },

  async saveWriterWorkAccess(input) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const mode = input.country_access_mode === 'block' || input.country_access_mode === 'allow'
      ? input.country_access_mode
      : 'none';
    const codes = mode === 'none'
      ? []
      : [...new Set(input.country_codes.map((c) => c.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))];
    const { data, error } = await client.rpc('writer_save_work_access', {
      p_work_id: input.work_id,
      p_country_mode: mode,
      p_country_codes: codes,
    });
    if (error) {
      const msg = error.message || '';
      if (/function .*writer_save_work_access/i.test(msg) || msg.includes('PGRST202')) {
        const author = await this.getMyAuthor();
        if (!author) throw appErr('PERM-001', 403);
        const { data: updated, error: upErr } = await client
          .from('works')
          .update({
            require_phone_verify: false,
            country_access_mode: mode,
            country_codes: codes,
          })
          .eq('id', input.work_id)
          .eq('author_id', author.id)
          .select('*')
          .maybeSingle();
        if (upErr) throw toAppError(upErr, { scope: 'saveWriterWorkAccess' });
        if (!updated) throw appErr('CNT-001', 404);
        const cats = await this.listCategories(false).catch(() => []);
        return hydrateWriterWorkCover(mapWriterWork(updated as Record<string, unknown>, cats));
      }
      if (msg.includes('NOT_FOUND')) throw appErr('CNT-001', 404);
      if (msg.includes('LOGIN_REQUIRED')) throw appErr('AUTH-003', 401);
      throw toAppError(error, { scope: 'saveWriterWorkAccess' });
    }
    const cats = await this.listCategories(false).catch(() => []);
    return hydrateWriterWorkCover(mapWriterWork((data ?? {}) as Record<string, unknown>, cats));
  },

  async setWriterWorkPublication(workId, status) {
    const { error } = await sb().rpc('writer_set_work_publication', {
      p_work_id: workId,
      p_status: status,
    });
    if (error) throw toAppError(error, { scope: 'setWriterWorkPublication' });
  },

  async deleteWriterWork(workId) {
    const { error } = await sb().rpc('writer_delete_work', { p_work_id: workId });
    if (error) throw toAppError(error, { scope: 'deleteWriterWork' });
  },

  async saveWriterWork(input) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);
    const author = await this.getMyAuthor();
    if (!author || author.status !== 'approved') {
      throw appErr('PERM-003', 403);
    }

    const cats = await this.listCategories(false).catch(() => []);
    const catNames = input.category_ids
      .map((id) => cats.find((c) => c.id === id)?.name)
      .filter(Boolean) as string[];
    const category = input.category?.trim() || catNames[0] || '';

    let cover_path: string | null | undefined;

    if (input.cover_blob || input.cover_data_url) {
      const blob = input.cover_blob
        ?? await (await fetch(input.cover_data_url!)).blob();
      const ext = blob.type.includes('webp') ? 'webp' : blob.type.includes('png') ? 'png' : 'jpg';
      const path = `${auth.user.id}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await client.storage.from('covers').upload(path, blob, {
        contentType: blob.type || 'image/webp',
        cacheControl: '31536000',
        upsert: false,
      });
      if (upErr) throw toAppError(upErr, { scope: 'upload:cover' });
      if (input.cover_thumb_blob) {
        const thumbExt = input.cover_thumb_blob.type === 'image/webp' ? 'webp' : 'jpg';
        const { error: thumbErr } = await client.storage.from('covers').upload(
          `${path}.thumb.${thumbExt}`,
          input.cover_thumb_blob,
          { contentType: input.cover_thumb_blob.type, cacheControl: '31536000', upsert: false },
        );
        if (thumbErr) {
          await client.storage.from('covers').remove([path]);
          throw toAppError(thumbErr, { scope: 'upload:cover-thumb' });
        }
      }
      cover_path = path;
    }

    const payload: Record<string, unknown> = {
      author_id: author.id,
      author_name: author.display_name,
      title: input.title.trim(),
      original_title: input.original_title.trim(),
      slug: input.slug.trim(),
      short_synopsis: input.short_synopsis.trim().slice(0, 140),
      synopsis: input.synopsis.trim(),
      kind: input.kind,
      category,
      category_ids: input.category_ids,
      age_rating: input.age_rating,
      language: input.language,
      series_status: input.series_status,
      completed: input.series_status === 'completed',
      rating: input.age_rating === '18' ? '18+' : 'general',
      free_episode_count: Math.max(0, input.free_episode_count | 0),
      origin: input.origin === 'translation' ? 'translation' : 'original',
      rights_attested: Boolean(input.rights_attested),
      is_example_data: false,
      require_phone_verify: false,
      country_access_mode: input.country_access_mode === 'block' || input.country_access_mode === 'allow'
        ? input.country_access_mode
        : 'none',
      country_codes: (input.country_codes ?? []).map((c) => c.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)),
    };
    if (cover_path !== undefined) {
      // Persist path only — display URL is signed on read
      payload.cover_path = cover_path;
    }

    const rpcPayload: Record<string, unknown> = {
      ...payload,
      id: input.id ?? null,
    };
    const { data, error } = await client.rpc('writer_upsert_work', { p_payload: rpcPayload });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('AUTHOR_UNAVAILABLE')) throw appErr('PERM-003', 403);
      if (msg.includes('NOT_FOUND')) throw appErr('CNT-001', 404);
      if (msg.includes('LOGIN_REQUIRED')) throw appErr('AUTH-003', 401);
      // Fallback for DBs that do not have writer_upsert_work yet
      if (/function .*writer_upsert_work/i.test(msg) || msg.includes('PGRST202') || msg.includes('Could not find the function')) {
    if (input.id) {
          const { status: _status, ...updatePayload } = payload as Record<string, unknown> & { status?: unknown };
          void _status;
          const { data: updated, error: upErr } = await client
            .from('works')
            .update(updatePayload)
            .eq('id', input.id)
            .eq('author_id', author.id)
            .in('status', ['draft', 'pending_review', 'published'])
            .select('*')
            .maybeSingle();
          if (upErr) throw toAppError(upErr, { scope: 'saveWriterWork' });
          if (!updated) throw appErr('CNT-001', 404);
          return hydrateWriterWorkCover(mapWriterWork(updated as Record<string, unknown>, cats));
        }
        const { data: inserted, error: insErr } = await client
          .from('works')
          .insert({ ...payload, status: 'pending_review' })
          .select('*')
          .single();
        if (insErr) throw toAppError(insErr, { scope: 'saveWriterWork' });
        return hydrateWriterWorkCover(mapWriterWork(inserted as Record<string, unknown>, cats));
      }
      throw toAppError(error, { scope: 'saveWriterWork' });
    }
    return hydrateWriterWorkCover(mapWriterWork((data ?? {}) as Record<string, unknown>, cats));
  },

  async writerUnlockCount() {
    const { data, error } = await sb().rpc('writer_unlock_count');
    if (error) {
      const msg = error.message || '';
      if (/function .*writer_unlock_count/i.test(msg) || msg.includes('PGRST202')) return 0;
      throw toAppError(error, { scope: 'writerUnlockCount' });
    }
    return Number(data ?? 0);
  },

  async convertDiamondToGold(amount) {
    const n = Math.floor(Number(amount));
    if (!Number.isFinite(n) || n < 1) throw appErr('VAL-015', 400);
    const { data, error } = await sb().rpc('convert_diamond_to_gold', { p_amount: n });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('INSUFFICIENT_DIAMOND')) throw appErr('PAY-012', 400);
      if (msg.includes('AUTHOR_FUNDS_HELD')) throw appErr('PAY-202', 400);
      if (msg.includes('AUTHOR_UNAVAILABLE')) throw appErr('PERM-003', 403);
      if (msg.includes('LOGIN_REQUIRED')) throw appErr('AUTH-003', 401);
      if (/function .*convert_diamond_to_gold/i.test(msg) || msg.includes('PGRST202')) {
        throw appErr('SYS-002', 400);
      }
      throw toAppError(error, { scope: 'convertDiamondToGold' });
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      transaction_id: String(row.transaction_id ?? ''),
      amount: Number(row.amount ?? n),
      gold_out: Number(row.gold_out ?? row.amount ?? n),
      rate: Number(row.rate ?? 1),
      gold_balance: Number(row.gold_balance ?? 0),
      diamond_available: Number(row.diamond_available ?? 0),
    };
  },

  async listWriterChapters(workId) {
    const map = await listWriterChaptersByWorkIdsImpl([workId]);
    return map[workId] ?? [];
  },

  async listWriterChaptersByWorkIds(workIds) {
    return listWriterChaptersByWorkIdsImpl(workIds);
  },

  async getWriterChapter(chapterId) {
    const { data, error } = await sb().from('chapters').select('*').eq('id', chapterId).maybeSingle();
    if (error) throw toAppError(error, { scope: 'getWriterChapter' });
    if (!data) throw appErr('CNT-001', 404);
    return hydrateWriterChapter(data as Record<string, unknown>);
  },

  async saveWriterChapter(input) {
    const client = sb();
    const { data: auth } = await client.auth.getUser();
    if (!auth.user) throw appErr('AUTH-003', 401);

    const work = await this.getWriterWork(input.work_id);
    const author = await this.getMyAuthor();
    if (!author || author.id !== work.author_id || author.status !== 'approved') {
      throw appErr('PERM-001', 403);
    }

    const title = (input.title || `ตอนที่ ${input.number}`).trim() || `ตอนที่ ${input.number}`;
    const pricing = input.pricing === 'coin' ? 'coin' : 'free';
    const coin_price = pricing === 'coin' ? Math.max(1, input.coin_price | 0) : 0;
    const reading_format = input.reading_format === 'page' ? 'page' : 'webtoon';
    let chapterId = input.id;

    if (chapterId) {
      const { error } = await client.rpc('writer_update_chapter', {
        p_chapter: chapterId,
        p_title: title,
        p_description: input.description ?? '',
        p_number: input.number,
        p_pricing: pricing,
        p_coin_price: coin_price,
        p_reading_format: reading_format,
        p_follow_to_read: Boolean(input.follow_free),
      });
      if (error) throw toAppError(error, { scope: 'saveWriterChapter' });
    } else {
      const { data, error } = await client.from('chapters').insert({
        work_id: input.work_id,
        number: input.number,
        title,
        description: input.description ?? '',
        pricing,
        coin_price,
        status: 'draft',
        content_type: work.kind,
        reading_format,
        follow_to_read: Boolean(input.follow_free),
        page_count: 0,
      }).select('*').single();
      if (error) throw toAppError(error, { scope: 'saveWriterChapter' });
      chapterId = String(data.id);
    }

    if (work.kind === 'novel' && input.body != null) {
      const { error } = await client.rpc('writer_set_chapter_content', {
        p_chapter: chapterId,
        p_body: input.body,
      });
      if (error) {
        // draft fallback if RPC not applied yet
        const { error: upErr } = await client.from('chapter_contents').upsert({
          chapter_id: chapterId,
          body: input.body,
        });
        if (upErr) throw toAppError(upErr, { scope: 'saveChapterContent' });
      }
    }

    if (work.kind === 'manga' && input.page_slots) {
      const stamp = Date.now();
      const paths: string[] = [];
      for (let i = 0; i < input.page_slots.length; i += 1) {
        const slot = input.page_slots[i];
        if ('storage_path' in slot) {
          paths.push(slot.storage_path);
          continue;
        }
        const blob = slot.blob;
        const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
        const path = `${auth.user.id}/${chapterId}/${stamp}_${String(i + 1).padStart(4, '0')}.${ext}`;
        const { error: upErr } = await client.storage.from('manga-pages').upload(path, blob, {
          contentType: blob.type || 'image/webp',
          cacheControl: '31536000',
          upsert: true,
        });
        if (upErr) throw toAppError(upErr, { scope: 'upload:page' });
        paths.push(path);
      }
      const { error: setErr } = await client.rpc('writer_set_chapter_pages', {
        p_chapter: chapterId,
        p_paths: paths,
      });
      if (setErr) throw toAppError(setErr, { scope: 'saveWriterChapter' });
    }

    const mode = input.publish_mode ?? 'draft';
    if (mode === 'now' || mode === 'schedule') {
      const at = mode === 'schedule' ? input.schedule_at : null;
      // เรื่องอนุมัติแล้ว → เผยแพร่ตอนเอง · ยังไม่เคยอนุมัติ → ส่งตรวจรายเรื่อง
      if (work.status === 'published') return publishChapterRpc(chapterId!, at);
      return submitChapterForReviewRpc(chapterId!, at);
    }
    return this.getWriterChapter(chapterId!);
  },

  async submitChapterForReview(chapterId, publishAt) {
    return submitChapterForReviewRpc(chapterId, publishAt);
  },

  async publishChapter(chapterId, publishAt) {
    return publishChapterRpc(chapterId, publishAt);
  },

  async adminApproveWork(workId) {
    const { data, error } = await sb().rpc('admin_approve_work', { p_work: workId });
    if (error) throw toAppError(error, { scope: 'adminApproveWork' });
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      work_id: String(row.work_id ?? workId),
      status: String(row.status ?? 'published'),
      chapters_approved: Number(row.chapters_approved ?? 0),
    };
  },

  async adminRejectWork(workId, note) {
    const { data, error } = await sb().rpc('admin_reject_work', {
      p_work: workId,
      p_note: note || null,
    });
    if (error) throw toAppError(error, { scope: 'adminRejectWork' });
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      work_id: String(row.work_id ?? workId),
      status: String(row.status ?? 'draft'),
    };
  },

  async adminApproveChapter(chapterId) {
    const { error } = await sb().rpc('admin_approve_chapter', { p_chapter: chapterId });
    if (error) throw toAppError(error, { scope: 'adminApproveChapter' });
    return this.getWriterChapter(chapterId);
  },

  async adminRejectChapter(chapterId, note) {
    const { error } = await sb().rpc('admin_reject_chapter', {
      p_chapter: chapterId,
      p_note: note || null,
    });
    if (error) throw toAppError(error, { scope: 'adminRejectChapter' });
    return this.getWriterChapter(chapterId);
  },

  async hideChapter(chapterId) {
    const { error } = await sb().rpc('hide_chapter', { p_chapter: chapterId });
    if (error) throw toAppError(error, { scope: 'hideChapter' });
    return this.getWriterChapter(chapterId);
  },

  async listChapterEditLog(chapterId) {
    const { data, error } = await sb()
      .from('chapter_edit_log')
      .select('*')
      .eq('chapter_id', chapterId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw toAppError(error, { scope: 'listChapterEditLog' });
    return (data ?? []).map((row) => ({
      id: String(row.id),
      chapter_id: String(row.chapter_id),
      actor_id: row.actor_id ? String(row.actor_id) : null,
      summary: String(row.summary ?? ''),
      created_at: String(row.created_at),
    }));
  },

  async recordChapterView(chapterId) {
    const { data, error } = await sb().rpc('record_chapter_view', { p_chapter: chapterId });
    if (error) return 0;
    return typeof data === 'number' ? data : Number(data ?? 0);
  },

  async recordWorkView(workId) {
    const { data, error } = await sb().rpc('record_work_view', { p_work: workId });
    if (error) throw toAppError(error, { scope: 'recordWorkView' });
    return Number(data ?? 0);
  },

  async adminGrantGold(userId, amount, reason, opts) {
    const { data, error } = await sb().rpc('admin_grant_gold', {
      p_user: userId,
      p_amount: amount,
      p_reason: reason,
      p_count_cycle: opts?.countCycle !== false,
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('FORBIDDEN')) throw appErr('PERM-005', 403);
      throw toAppError(error, { scope: 'adminGrantGold' });
    }
    const row = data as Record<string, unknown>;
    return {
      transaction_id: String(row.transaction_id ?? ''),
      balance: Number(row.balance ?? 0),
      amount: Number(row.amount ?? amount),
      cycle_bonus: Number(row.cycle_bonus ?? 0),
    };
  },

  async readerTopupCycleStatus() {
    const { data, error } = await sb().rpc('reader_topup_cycle_status');
    if (error) throw toAppError(error, { scope: 'readerTopupCycleStatus' });
    const row = (data ?? {}) as Record<string, unknown>;
    const settings = (row.settings ?? {}) as Record<string, unknown>;
    return {
      topup_deal: (row.topup_deal === 'standard' ? 'standard' : 'special') as import('../types').TopupDealKind,
      progress: Number(row.progress ?? 0),
      mid_awarded: Boolean(row.mid_awarded),
      lifetime_topup: Number(row.lifetime_topup ?? 0),
      lifetime_bonus_gold: Number(row.lifetime_bonus_gold ?? 0),
      cycles_completed: Number(row.cycles_completed ?? 0),
      next_bonus_at: row.next_bonus_at == null ? null : Number(row.next_bonus_at),
      next_bonus_amount: row.next_bonus_amount == null ? null : Number(row.next_bonus_amount),
      near_mid: Boolean(row.near_mid),
      near_full: Boolean(row.near_full),
      rank_id: String(row.rank_id ?? 'none'),
      rank_label: String(row.rank_label ?? 'ทั่วไป'),
      comment_frame: String(row.comment_frame ?? 'none'),
      settings: {
        mid_threshold: Number(settings.mid_threshold ?? 500),
        mid_bonus: Number(settings.mid_bonus ?? 5),
        full_threshold: Number(settings.full_threshold ?? 1000),
        full_bonus: Number(settings.full_bonus ?? 20),
        near_window: Number(settings.near_window ?? 100),
        assumed_pg_fee_thb: Number(settings.assumed_pg_fee_thb ?? 17),
        assumed_margin_thb: Number(settings.assumed_margin_thb ?? 58),
        standard_commission_bps: Number(settings.standard_commission_bps ?? 1500),
      },
    };
  },

  async adminTopupCycleReport() {
    const { data, error } = await sb().rpc('admin_topup_cycle_report');
    if (error) throw toAppError(error, { scope: 'adminTopupCycleReport' });
    const row = (data ?? {}) as Record<string, unknown>;
    const settings = (row.settings ?? {}) as Record<string, unknown>;
    return {
      settings: {
        mid_threshold: Number(settings.mid_threshold ?? 500),
        mid_bonus: Number(settings.mid_bonus ?? 5),
        full_threshold: Number(settings.full_threshold ?? 1000),
        full_bonus: Number(settings.full_bonus ?? 20),
        near_window: Number(settings.near_window ?? 100),
        assumed_pg_fee_thb: Number(settings.assumed_pg_fee_thb ?? 17),
        assumed_margin_thb: Number(settings.assumed_margin_thb ?? 58),
        standard_commission_bps: Number(settings.standard_commission_bps ?? 1500),
      },
      cycles_completed_total: Number(row.cycles_completed_total ?? 0),
      lifetime_bonus_gold_total: Number(row.lifetime_bonus_gold_total ?? 0),
      special_deal_users: Number(row.special_deal_users ?? 0),
      standard_deal_users: Number(row.standard_deal_users ?? 0),
      assumed_pg_fee_total_thb: Number(row.assumed_pg_fee_total_thb ?? 0),
      assumed_margin_total_thb: Number(row.assumed_margin_total_thb ?? 0),
      assumed_bonus_cost_per_cycle: Number(row.assumed_bonus_cost_per_cycle ?? 25),
      standard_commission_bps: Number(row.standard_commission_bps ?? 1500),
    };
  },

  async adminListTopupCycles(limit) {
    const { data, error } = await sb().rpc('admin_list_topup_cycles', { p_limit: limit ?? 100 });
    if (error) throw toAppError(error, { scope: 'adminListTopupCycles' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      user_id: String(r.user_id),
      display_name: String(r.display_name ?? ''),
      email: String(r.email ?? ''),
      topup_deal: (r.topup_deal === 'standard' ? 'standard' : 'special') as import('../types').TopupDealKind,
      progress: Number(r.progress ?? 0),
      mid_awarded: Boolean(r.mid_awarded),
      lifetime_topup: Number(r.lifetime_topup ?? 0),
      lifetime_bonus_gold: Number(r.lifetime_bonus_gold ?? 0),
      cycles_completed: Number(r.cycles_completed ?? 0),
      rank_id: String(r.rank_id ?? 'none'),
      updated_at: String(r.updated_at ?? ''),
    }));
  },

  async adminSetTopupDeal(userId, deal) {
    const { data, error } = await sb().rpc('admin_set_topup_deal', {
      p_user: userId,
      p_deal: deal,
    });
    if (error) throw toAppError(error, { scope: 'adminSetTopupDeal' });
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      user_id: String(row.user_id ?? userId),
      topup_deal: (row.topup_deal === 'standard' ? 'standard' : 'special') as import('../types').TopupDealKind,
    };
  },

  async adminResetTopupCycle(userId, reason) {
    const { data, error } = await sb().rpc('admin_reset_topup_cycle', {
      p_user: userId,
      p_reason: reason,
    });
    if (error) throw toAppError(error, { scope: 'adminResetTopupCycle' });
    const row = (data ?? {}) as Record<string, unknown>;
    return { user_id: String(row.user_id ?? userId), progress: Number(row.progress ?? 0) };
  },

  async adminUpdateTopupCycleSettings(patch) {
    const { data, error } = await sb().rpc('admin_update_topup_cycle_settings', { p_patch: patch });
    if (error) throw toAppError(error, { scope: 'adminUpdateTopupCycleSettings' });
    const s = (data ?? {}) as Record<string, unknown>;
    return {
      mid_threshold: Number(s.mid_threshold ?? 500),
      mid_bonus: Number(s.mid_bonus ?? 5),
      full_threshold: Number(s.full_threshold ?? 1000),
      full_bonus: Number(s.full_bonus ?? 20),
      near_window: Number(s.near_window ?? 100),
      assumed_pg_fee_thb: Number(s.assumed_pg_fee_thb ?? 17),
      assumed_margin_thb: Number(s.assumed_margin_thb ?? 58),
      standard_commission_bps: Number(s.standard_commission_bps ?? 1500),
    };
  },

  async adminListReaderRankDefs() {
    // Prefer table read (same pattern as writer_tier_defs). RPC exists after 0071 too.
    const { data, error } = await sb()
      .from('reader_rank_defs')
      .select('*')
      .order('sort_order');
    if (error) {
      const msg = error.message || '';
      if (/schema cache|does not exist|Could not find/i.test(msg)) {
        throw appErr('SYS-002', 400);
      }
      throw toAppError(error, { scope: 'adminListReaderRankDefs' });
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      label: String(r.label ?? r.id),
      sort_order: Number(r.sort_order ?? 0),
      min_lifetime: Number(r.min_lifetime ?? 0),
      min_cycles: Number(r.min_cycles ?? 0),
      frame: String(r.frame ?? r.id),
      bonus_percent: Number(r.bonus_percent ?? 0),
      updated_at: r.updated_at ? String(r.updated_at) : undefined,
    }));
  },

  async adminUpsertReaderRankDef(input) {
    const { data, error } = await sb().rpc('admin_upsert_reader_rank_def', {
      p_id: input.id,
      p_label: input.label,
      p_min_lifetime: input.min_lifetime,
      p_min_cycles: input.min_cycles,
      p_frame: input.frame ?? null,
      p_sort_order: input.sort_order ?? null,
      p_bonus_percent: input.bonus_percent ?? null,
    });
    if (error) throw toAppError(error, { scope: 'adminUpsertReaderRankDef' });
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      id: String(r.id ?? input.id),
      label: String(r.label ?? input.label),
      sort_order: Number(r.sort_order ?? input.sort_order ?? 0),
      min_lifetime: Number(r.min_lifetime ?? input.min_lifetime),
      min_cycles: Number(r.min_cycles ?? input.min_cycles),
      frame: String(r.frame ?? input.frame ?? input.id),
      bonus_percent: Number(r.bonus_percent ?? input.bonus_percent ?? 0),
      updated_at: r.updated_at ? String(r.updated_at) : undefined,
      refreshed_profiles: r.refreshed_profiles == null ? undefined : Number(r.refreshed_profiles),
    };
  },

  async adminListNearTopupThreshold(kind) {
    const { data, error } = await sb().rpc('admin_list_near_topup_threshold', {
      p_kind: kind ?? 'any',
    });
    if (error) throw toAppError(error, { scope: 'adminListNearTopupThreshold' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      user_id: String(r.user_id),
      display_name: String(r.display_name ?? ''),
      email: String(r.email ?? ''),
      progress: Number(r.progress ?? 0),
      mid_awarded: Boolean(r.mid_awarded),
      signal: String(r.signal ?? ''),
    }));
  },

  async listUsersForAdmin() {
    const { data, error } = await sb().rpc('admin_list_users');
    if (error) throw toAppError(error, { scope: 'listUsersForAdmin' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      user_id: String(r.user_id),
      email: String(r.email ?? ''),
      display_name: String(r.display_name ?? ''),
      status: String(r.status ?? 'active'),
      gold: Number(r.gold ?? 0),
      avatar_url: r.avatar_url ? String(r.avatar_url) : null,
      comment_frame: String(r.profile_frame ?? 'none'),
      author_id: r.author_id ? String(r.author_id) : null,
      author_status: r.author_status ? String(r.author_status) : null,
      author_display_name: r.author_display_name ? String(r.author_display_name) : null,
      author_banner_url: r.author_banner_url ? String(r.author_banner_url) : null,
      created_at: String(r.created_at ?? ''),
      topup_deal: (r.topup_deal === 'standard' ? 'standard' : 'special') as 'special' | 'standard',
      cycle_progress: Number(r.cycle_progress ?? 0),
      cycle_bonus_lifetime: Number(r.cycle_bonus_lifetime ?? 0),
      last_read_at: r.last_read_at ? String(r.last_read_at) : null,
      crm_notes: String(r.crm_notes ?? ''),
      crm_tags: Array.isArray(r.crm_tags) ? r.crm_tags.map(String) : [],
    }));
  },

  async adminListCollectionItems(input = {}) {
    const { data, error } = await sb().rpc('admin_list_collection_items', {
      p_query: input.q?.trim() || null,
      p_item_type: input.item_type || null,
      p_limit: Math.min(Math.max(input.limit ?? 200, 1), 500),
      p_offset: Math.max(input.offset ?? 0, 0),
    });
    if (error) throw rpcErr(error, 'adminListCollectionItems');
    const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
    return hydrateCollectionItems(rows.map(mapCollectionItem));
  },

  async adminUpsertCollectionItem(input) {
    const patch = {
      slug: input.slug,
      name: input.name,
      description: input.description ?? '',
      item_type: input.item_type,
      rarity: input.rarity,
      is_limited: input.is_limited ?? false,
      source_kind: input.source_kind ?? 'admin',
      creator_user_id: input.creator_user_id ?? null,
      related_work_id: input.related_work_id ?? null,
      related_category_slugs: input.related_category_slugs ?? [],
      preview_object_path: input.preview_object_path ?? null,
      thumbnail_object_path: input.thumbnail_object_path ?? null,
      asset_object_path: input.asset_object_path ?? null,
      visibility: input.visibility ?? 'public',
      review_status: input.review_status ?? 'approved',
      distribution_status: input.distribution_status ?? 'distributing',
      asset_status: input.asset_status ?? 'equippable',
      metadata: input.metadata ?? {},
      suspended_reason: input.suspended_reason ?? null,
    };
    const { data, error } = await sb().rpc('admin_upsert_collection_item', {
      p_item_id: input.id ?? null,
      p_patch: patch,
    });
    if (error) throw rpcErr(error, 'adminUpsertCollectionItem');
    const [row] = await hydrateCollectionItems([mapCollectionItem((data ?? {}) as Record<string, unknown>)]);
    return row;
  },

  async adminGrantCollectionItem(input) {
    const { data, error } = await sb().rpc('collection_grant_item', {
      p_user: input.user_id,
      p_item: input.item_id,
      p_source_kind: input.source_kind ?? 'admin_manual',
      p_source_ref: input.source_ref ?? null,
      p_reason: input.reason ?? null,
      p_idempotency_key: input.idempotency_key ?? null,
      p_is_private_legacy: input.is_private_legacy ?? false,
    });
    if (error) throw rpcErr(error, 'adminGrantCollectionItem');
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      grant_id: String(row.grant_id ?? ''),
      ownership_id: String(row.ownership_id ?? ''),
      user_id: String(row.user_id ?? input.user_id),
      item_id: String(row.item_id ?? input.item_id),
      active_grant_count: Number(row.active_grant_count ?? 0),
      replayed: Boolean(row.replayed),
    };
  },

  async adminRevokeCollectionGrant(grantId, reason) {
    const { data, error } = await sb().rpc('admin_revoke_collection_grant', {
      p_grant_id: grantId,
      p_reason: reason,
    });
    if (error) throw rpcErr(error, 'adminRevokeCollectionGrant');
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      grant_id: String(row.grant_id ?? grantId),
      user_id: String(row.user_id ?? ''),
      item_id: String(row.item_id ?? ''),
      ownership_status: String(row.ownership_status ?? ''),
    };
  },

  async adminRevokeCollectionOwnership(userId, itemId, reason) {
    const { data, error } = await sb().rpc('admin_revoke_collection_ownership', {
      p_user: userId,
      p_item: itemId,
      p_reason: reason,
    });
    if (error) throw rpcErr(error, 'adminRevokeCollectionOwnership');
    return mapCollectionOwnershipRow((data ?? {}) as Record<string, unknown>);
  },

  async adminListCollectionGrants(input = {}) {
    const { data, error } = await sb().rpc('admin_list_collection_grants', {
      p_user: input.user_id ?? null,
      p_item: input.item_id ?? null,
      p_limit: Math.min(Math.max(input.limit ?? 200, 1), 500),
      p_offset: Math.max(input.offset ?? 0, 0),
    });
    if (error) throw rpcErr(error, 'adminListCollectionGrants');
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapCollectionGrantHistoryRow);
  },

  async adminGetCollectionSettings() {
    const { data, error } = await sb().rpc('collection_get_settings');
    if (error) throw rpcErr(error, 'adminGetCollectionSettings');
    return mapCollectionSettings((data ?? {}) as Record<string, unknown>);
  },

  async adminUpdateCollectionSettings(patch) {
    const { data, error } = await sb().rpc('admin_update_collection_settings', {
      p_patch: patch,
    });
    if (error) throw rpcErr(error, 'adminUpdateCollectionSettings');
    return mapCollectionSettings((data ?? {}) as Record<string, unknown>);
  },

  async collectionReaderStats(userId, period = 'all') {
    const args: Record<string, unknown> = { p_period: period ?? 'all' };
    if (userId) args.p_user = userId;
    const { data, error } = await sb().rpc('collection_reader_stats', args);
    if (error) throw rpcErr(error, 'collectionReaderStats');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionCreatorStats(authorId) {
    const { data, error } = await sb().rpc('collection_creator_stats', {
      p_author: authorId ?? null,
    });
    if (error) throw rpcErr(error, 'collectionCreatorStats');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionListMyAchievements() {
    const { data, error } = await sb().rpc('collection_list_my_achievements');
    if (error) throw rpcErr(error, 'collectionListMyAchievements');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async collectionUpsertPrivacySettings(patch) {
    const { data, error } = await sb().rpc('collection_upsert_privacy_settings', { p_patch: patch });
    if (error) throw rpcErr(error, 'collectionUpsertPrivacySettings');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionRecomputeAffinity(year, month) {
    const { data: userData } = await sb().auth.getUser();
    const uid = userData.user?.id;
    if (!uid) throw rpcErr('UNAUTHORIZED');
    const { data, error } = await sb().rpc('collection_recompute_category_affinity', {
      p_user: uid,
      p_year: year,
      p_month: month,
    });
    if (error) throw rpcErr(error, 'collectionRecomputeAffinity');
    await sb().rpc('collection_recompute_genre_achievement_counts', { p_user: uid });
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminListAchievements(input = {}) {
    const { data, error } = await sb().rpc('admin_list_achievements', {
      p_query: input.q ?? null,
      p_limit: Math.min(Math.max(input.limit ?? 200, 1), 500),
      p_offset: Math.max(input.offset ?? 0, 0),
    });
    if (error) throw rpcErr(error, 'adminListAchievements');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async adminUpsertAchievement(input) {
    const { data, error } = await sb().rpc('admin_upsert_achievement', {
      p_id: (input.id as string | null | undefined) ?? null,
      p_patch: input,
    });
    if (error) throw rpcErr(error, 'adminUpsertAchievement');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminGrantAchievement(userId, achievementId, sourceRef) {
    const { data, error } = await sb().rpc('collection_grant_achievement', {
      p_user: userId,
      p_achievement: achievementId,
      p_source_ref: sourceRef ?? null,
    });
    if (error) throw rpcErr(error, 'adminGrantAchievement');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionEvaluateMyAchievements(trigger = 'manual', forceGrant = false) {
    const { data: userData } = await sb().auth.getUser();
    const uid = userData.user?.id;
    if (!uid) throw rpcErr('UNAUTHORIZED');
    const { data, error } = await sb().rpc('collection_evaluate_user_achievements', {
      p_user: uid,
      p_trigger: trigger,
      p_force_grant: forceGrant,
    });
    if (error) throw rpcErr(error, 'collectionEvaluateMyAchievements');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionDrainMyAchievementJobs(limit = 20) {
    const { data, error } = await sb().rpc('collection_drain_my_achievement_jobs', { p_limit: limit });
    if (error) throw rpcErr(error, 'collectionDrainMyAchievementJobs');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionRegisterAssetValidation(patch) {
    const { data, error } = await sb().rpc('collection_register_asset_validation', { p_patch: patch });
    if (error) throw rpcErr(error, 'collectionRegisterAssetValidation');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminEvaluateAchievementHistorical(achievementId, limit = 500) {
    const { data, error } = await sb().rpc('admin_evaluate_achievement_historical', {
      p_achievement: achievementId,
      p_limit: limit,
    });
    if (error) throw rpcErr(error, 'adminEvaluateAchievementHistorical');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminListCollectionOutbox(status = null, limit = 100) {
    const { data, error } = await sb().rpc('admin_list_collection_outbox', {
      p_status: status,
      p_limit: limit,
    });
    if (error) throw rpcErr(error, 'adminListCollectionOutbox');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async adminRetryCollectionOutbox(limit = 50) {
    const { data, error } = await sb().rpc('admin_retry_collection_outbox', {
      p_limit: limit,
    });
    if (error) throw rpcErr(error, 'adminRetryCollectionOutbox');
    return (data ?? {}) as Record<string, unknown>;
  },

  async creatorRewardDashboard() {
    const { data, error } = await sb().rpc('creator_reward_dashboard');
    if (error) throw rpcErr(error, 'creatorRewardDashboard');
    return (data ?? {}) as Record<string, unknown>;
  },

  async creatorListMyRewards(input = {}) {
    const { data, error } = await sb().rpc('creator_list_my_rewards', {
      p_query: input.q ?? null,
      p_limit: Math.min(Math.max(input.limit ?? 100, 1), 300),
      p_offset: Math.max(input.offset ?? 0, 0),
    });
    if (error) throw rpcErr(error, 'creatorListMyRewards');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async creatorUpsertReward(input) {
    const { data, error } = await sb().rpc('creator_upsert_reward', {
      p_id: (input.id as string | null | undefined) ?? null,
      p_patch: input,
    });
    if (error) throw rpcErr(error, 'creatorUpsertReward');
    return (data ?? {}) as Record<string, unknown>;
  },

  async creatorSubmitReward(id) {
    const { data, error } = await sb().rpc('creator_submit_reward', { p_id: id });
    if (error) throw rpcErr(error, 'creatorSubmitReward');
    return (data ?? {}) as Record<string, unknown>;
  },

  async creatorSubmitRewardRevision(id, patch) {
    const { data, error } = await sb().rpc('creator_submit_reward_revision', {
      p_id: id,
      p_patch: patch,
    });
    if (error) throw rpcErr(error, 'creatorSubmitRewardRevision');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminListCreatorRewards(status = null, limit = 100) {
    const { data, error } = await sb().rpc('admin_list_creator_rewards', {
      p_status: status,
      p_limit: limit,
      p_offset: 0,
    });
    if (error) throw rpcErr(error, 'adminListCreatorRewards');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async adminReviewCreatorReward(id, action, note = '', rarity = null) {
    const { data, error } = await sb().rpc('admin_review_creator_reward', {
      p_id: id,
      p_action: action,
      p_note: note,
      p_rarity: rarity,
    });
    if (error) throw rpcErr(error, 'adminReviewCreatorReward');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminListRewardRevisions(rewardId) {
    const { data, error } = await sb().rpc('admin_list_reward_revisions', { p_reward: rewardId });
    if (error) throw rpcErr(error, 'adminListRewardRevisions');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async adminListRewardReviewHistory(rewardId) {
    const { data, error } = await sb().rpc('admin_list_reward_review_history', { p_reward: rewardId });
    if (error) throw rpcErr(error, 'adminListRewardReviewHistory');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async collectionListWorkRewards(workId) {
    const { data, error } = await sb().rpc('collection_list_work_rewards', { p_work: workId });
    if (error) throw rpcErr(error, 'collectionListWorkRewards');
    const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
    return hydrateCollectionItems(rows as Array<{
      preview_object_path?: string | null;
      thumbnail_object_path?: string | null;
      asset_object_path?: string | null;
    }>);
  },

  async collectionListCreatorPublicRewards(authorId) {
    const { data, error } = await sb().rpc('collection_list_creator_public_rewards', { p_author: authorId });
    if (error) throw rpcErr(error, 'collectionListCreatorPublicRewards');
    const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
    return hydrateCollectionItems(rows as Array<{
      preview_object_path?: string | null;
      thumbnail_object_path?: string | null;
      asset_object_path?: string | null;
    }>);
  },

  async collectionCreatorRewardProgress(rewardId) {
    const { data, error } = await sb().rpc('collection_creator_reward_progress', { p_reward: rewardId });
    if (error) throw rpcErr(error, 'collectionCreatorRewardProgress');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionEvaluateCreatorRewards(trigger = 'manual') {
    const { data: userData } = await sb().auth.getUser();
    const uid = userData.user?.id;
    if (!uid) throw rpcErr('UNAUTHORIZED');
    const { data, error } = await sb().rpc('collection_evaluate_creator_rewards_for_user', {
      p_user: uid,
      p_trigger: trigger,
    });
    if (error) throw rpcErr(error, 'collectionEvaluateCreatorRewards');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionRequestServerAssetValidation(objectPath) {
    // Client can only queue pending_server via register; this re-registers as pending.
    const { data, error } = await sb().rpc('collection_register_asset_validation', {
      p_patch: {
        object_path: objectPath,
        mime_detected: 'image/webp',
        decode_ok: true,
        byte_size: 1,
        width: 64,
        height: 64,
        purpose: 'creator_reward',
      },
    });
    if (error) throw rpcErr(error, 'collectionRequestServerAssetValidation');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionServerAcceptAssetValidation(objectPath, patch) {
    const { data, error } = await sb().rpc('collection_server_accept_asset_validation', {
      p_object_path: objectPath,
      p_patch: patch,
    });
    if (error) throw rpcErr(error, 'collectionServerAcceptAssetValidation');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionListEvents(status = null, limit = 50) {
    const { data, error } = await sb().rpc('collection_list_events', {
      p_status: status,
      p_limit: limit,
      p_offset: 0,
    });
    if (error) throw rpcErr(error, 'collectionListEvents');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async collectionGetEvent(slug) {
    const { data, error } = await sb().rpc('collection_get_event', { p_slug: slug });
    if (error) throw rpcErr(error, 'collectionGetEvent');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionOptInEvent(eventId) {
    const { data, error } = await sb().rpc('collection_opt_in_event', { p_event: eventId });
    if (error) throw rpcErr(error, 'collectionOptInEvent');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionEventProgress(eventId) {
    const { data, error } = await sb().rpc('collection_event_progress', { p_event: eventId });
    if (error) throw rpcErr(error, 'collectionEventProgress');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminListEvents(status = null, limit = 100) {
    const { data, error } = await sb().rpc('admin_list_events', {
      p_status: status,
      p_type: null,
      p_author: null,
      p_limit: limit,
      p_offset: 0,
    });
    if (error) throw rpcErr(error, 'adminListEvents');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async adminUpsertEvent(input) {
    const { data, error } = await sb().rpc('admin_upsert_event', {
      p_event_id: (input.id as string | null | undefined) ?? null,
      p_patch: input,
    });
    if (error) throw rpcErr(error, 'adminUpsertEvent');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminSetEventStatus(id, status, note = '') {
    const { data, error } = await sb().rpc('admin_set_event_status', {
      p_event: id,
      p_status: status,
      p_note: note,
    });
    if (error) throw rpcErr(error, 'adminSetEventStatus');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionGetMyIdentityCard(kind = 'reader') {
    const { data, error } = await sb().rpc('collection_get_my_identity_card', { p_kind: kind });
    if (error) throw rpcErr(error, 'collectionGetMyIdentityCard');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionUpsertIdentityCard(kind, patch) {
    const { data, error } = await sb().rpc('collection_upsert_identity_card', {
      p_kind: kind,
      p_patch: patch,
    });
    if (error) throw rpcErr(error, 'collectionUpsertIdentityCard');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionPublishIdentityCard(kind = 'reader') {
    const { data, error } = await sb().rpc('collection_publish_identity_card', { p_kind: kind });
    if (error) throw rpcErr(error, 'collectionPublishIdentityCard');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionUnpublishIdentityCard(kind = 'reader') {
    const { data, error } = await sb().rpc('collection_unpublish_identity_card', { p_kind: kind });
    if (error) throw rpcErr(error, 'collectionUnpublishIdentityCard');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionGetPublicIdentityCard(token) {
    const { data, error } = await sb().rpc('collection_get_public_identity_card', { p_token: token });
    if (error) throw rpcErr(error, 'collectionGetPublicIdentityCard');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionBuildMonthlySummary(year, month) {
    const { data: userData } = await sb().auth.getUser();
    const uid = userData.user?.id;
    if (!uid) throw rpcErr('UNAUTHORIZED');
    const { data, error } = await sb().rpc('collection_build_monthly_summary', {
      p_user: uid,
      p_year: year,
      p_month: month,
    });
    if (error) throw rpcErr(error, 'collectionBuildMonthlySummary');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionBuildYearlyWrapped(year) {
    const { data: userData } = await sb().auth.getUser();
    const uid = userData.user?.id;
    if (!uid) throw rpcErr('UNAUTHORIZED');
    const { data, error } = await sb().rpc('collection_build_yearly_wrapped', {
      p_user: uid,
      p_year: year,
    });
    if (error) throw rpcErr(error, 'collectionBuildYearlyWrapped');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionResolveReaderIdentityLabel() {
    const { data, error } = await sb().rpc('collection_resolve_reader_identity_label');
    if (error) throw rpcErr(error, 'collectionResolveReaderIdentityLabel');
    return (data ?? {}) as Record<string, unknown>;
  },

  async collectionRegenerateIdentityShareToken(kind = 'reader') {
    const { data, error } = await sb().rpc('collection_regenerate_identity_share_token', { p_kind: kind });
    if (error) throw rpcErr(error, 'collectionRegenerateIdentityShareToken');
    return (data ?? {}) as Record<string, unknown>;
  },

  /** p_author null => caller's own author. Response includes a PRIVATE `financial` block — UI must not render it. */
  async collectionBuildCreatorYearlySummary(year, authorId = null) {
    const { data, error } = await sb().rpc('collection_build_creator_yearly_summary', {
      p_author: authorId,
      p_year: year,
    });
    if (error) throw rpcErr(error, 'collectionBuildCreatorYearlySummary');
    return (data ?? {}) as Record<string, unknown>;
  },

  /**
   * Active card templates the caller may pick. No dedicated user RPC exists in 0095, so this reads
   * the RLS-protected table (policy card_templates_read: active + identity enabled).
   */
  async collectionListCardTemplates(kind = 'reader') {
    const allowed = kind === 'creator'
      ? ['default', 'creator', 'seasonal', 'special']
      : ['default', 'fantasy', 'romance', 'action', 'seasonal', 'special'];
    const { data, error } = await sb()
      .from('card_templates')
      .select('id, slug, name, kind, color_theme, branding, supported_fields, active')
      .eq('active', true)
      .in('kind', allowed)
      .order('slug', { ascending: true });
    if (error) throw rpcErr(error, 'collectionListCardTemplates');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  /**
   * Unlocked, non-hidden achievements usable as featured items on a CREATOR card.
   * collection_list_my_achievements only returns audience reader|both, so creator-only grants
   * are read from achievement_grants (RLS: own rows) joined to achievement_defs.
   */
  async collectionListMyCreatorAchievements() {
    const { data: userData } = await sb().auth.getUser();
    const uid = userData.user?.id;
    if (!uid) throw rpcErr('UNAUTHORIZED');
    const { data, error } = await sb()
      .from('achievement_grants')
      .select('achievement_id, granted_at, achievement_defs!inner(id, code, title, description, icon_object_path, audience, is_hidden, is_active)')
      .eq('user_id', uid)
      .in('achievement_defs.audience', ['creator', 'both'])
      .eq('achievement_defs.is_hidden', false)
      .eq('achievement_defs.is_active', true)
      .order('granted_at', { ascending: false });
    if (error) throw rpcErr(error, 'collectionListMyCreatorAchievements');
    const rows = (Array.isArray(data) ? data : []) as unknown as Array<Record<string, unknown>>;
    return rows.map((r) => {
      const raw = r.achievement_defs;
      const d = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown>;
      return {
        id: String(d?.id ?? r.achievement_id),
        code: d?.code ?? null,
        title: d?.title ?? '',
        description: d?.description ?? '',
        icon_object_path: d?.icon_object_path ?? null,
        audience: d?.audience ?? null,
        granted_at: r.granted_at ?? null,
        unlocked: true,
      } as Record<string, unknown>;
    });
  },

  async adminListCardTemplates(kind = null, limit = 200, offset = 0) {
    const { data, error } = await sb().rpc('admin_list_card_templates', {
      p_kind: kind,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw rpcErr(error, 'adminListCardTemplates');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async adminUpsertCardTemplate(id, patch) {
    const { data, error } = await sb().rpc('admin_upsert_card_template', {
      p_id: id,
      p_patch: patch,
    });
    if (error) throw rpcErr(error, 'adminUpsertCardTemplate');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminListIdentityRules(limit = 200, offset = 0) {
    const { data, error } = await sb().rpc('admin_list_identity_rules', {
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw rpcErr(error, 'adminListIdentityRules');
    return (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
  },

  async adminUpsertIdentityRule(id, patch) {
    const { data, error } = await sb().rpc('admin_upsert_identity_rule', {
      p_id: id,
      p_patch: patch,
    });
    if (error) throw rpcErr(error, 'adminUpsertIdentityRule');
    return (data ?? {}) as Record<string, unknown>;
  },

  /** patch null/undefined => read (any admin); object => update (superadmin). */
  async adminWrappedSettings(patch = null) {
    const { data, error } = await sb().rpc('admin_wrapped_settings', { p_patch: patch });
    if (error) throw rpcErr(error, 'adminWrappedSettings');
    return (data ?? {}) as Record<string, unknown>;
  },

  async adminSetProfileCosmetics(userId, input) {
    const { data, error } = await sb().rpc('admin_set_profile_cosmetics', {
      p_user: userId,
      p_avatar_url: input.avatar_url ?? null,
      p_profile_frame: input.comment_frame ?? null,
      p_author_banner_url: input.author_banner_url ?? null,
    });
    if (error) throw toAppError(error, { scope: 'adminSetProfileCosmetics' });
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      user_id: String(row.user_id ?? userId),
      avatar_url: row.avatar_url ? String(row.avatar_url) : null,
      comment_frame: String(row.comment_frame ?? 'none'),
      author_banner_url: row.author_banner_url ? String(row.author_banner_url) : null,
    };
  },

  async adminListReaderCrmCohort(kind, days = 14, limit = 100, minGold = 100) {
    const { data, error } = await sb().rpc('admin_list_reader_crm_cohort', {
      p_kind: kind,
      p_days: days,
      p_limit: limit,
      p_min_gold: minGold,
    });
    if (error) throw toAppError(error, { scope: 'adminListReaderCrmCohort' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      user_id: String(r.user_id),
      display_name: String(r.display_name ?? ''),
      email: String(r.email ?? ''),
      status: String(r.status ?? 'active'),
      gold: Number(r.gold ?? 0),
      signal: String(r.signal ?? kind),
      last_read_at: r.last_read_at ? String(r.last_read_at) : null,
      lifetime_topup: Number(r.lifetime_topup ?? 0),
      cycle_progress: Number(r.cycle_progress ?? 0),
      crm_tags: Array.isArray(r.crm_tags) ? r.crm_tags.map(String) : [],
      crm_notes: String(r.crm_notes ?? ''),
      detail: r.detail ? String(r.detail) : undefined,
    }));
  },

  async adminSetProfileCrm(userId, input) {
    const { data, error } = await sb().rpc('admin_set_profile_crm', {
      p_user: userId,
      p_notes: input.notes ?? null,
      p_tags: input.tags ?? null,
    });
    if (error) {
      const msg = error.message || '';
      if (/FORBIDDEN/i.test(msg)) throw appErr('PERM-001', 403);
      if (/NOT_FOUND/i.test(msg)) throw appErr('CNT-001', 404);
      if (/NOTES_TOO_LONG/i.test(msg)) throw appErr('VAL-013', 400);
      throw rpcErr(error, 'adminSetProfileCrm');
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      user_id: String(row.user_id ?? userId),
      crm_notes: String(row.crm_notes ?? ''),
      crm_tags: Array.isArray(row.crm_tags) ? row.crm_tags.map(String) : [],
    };
  },

  async adminNotifyReader(userId, title, body) {
    const { data, error } = await sb().rpc('admin_notify_reader', {
      p_user: userId,
      p_title: title,
      p_body: body,
    });
    if (error) {
      const msg = error.message || '';
      if (/FORBIDDEN/i.test(msg)) throw appErr('PERM-001', 403);
      if (/NOT_FOUND/i.test(msg)) throw appErr('CNT-001', 404);
      if (/INVALID_TITLE|INVALID_BODY/i.test(msg)) {
        throw appErr('ADM-014', 400);
      }
      throw rpcErr(error, 'adminNotifyReader');
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      id: String(row.id ?? ''),
      user_id: String(row.user_id ?? userId),
      title: String(row.title ?? title),
      body: String(row.body ?? body),
    };
  },

  async adminCrmIssueWinbackCode(userId, gold = 20, label, notify = true) {
    const { data, error } = await sb().rpc('admin_crm_issue_winback_code', {
      p_user: userId,
      p_gold: gold,
      p_label: label ?? null,
      p_notify: notify ?? true,
    });
    if (error) {
      const msg = error.message || '';
      if (/FORBIDDEN/i.test(msg)) throw appErr('PERM-005', 403);
      if (/NOT_FOUND/i.test(msg)) throw appErr('CNT-001', 404);
      if (/EMAIL_REQUIRED/i.test(msg)) throw appErr('ADM-013', 400);
      if (/INVALID_GOLD/i.test(msg)) throw appErr('PAY-310', 400);
      throw rpcErr(error, 'adminCrmIssueWinbackCode');
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      user_id: String(row.user_id ?? userId),
      email: String(row.email ?? ''),
      code: String(row.code ?? ''),
      gold: Number(row.gold ?? gold),
    };
  },

  async adminSetProfileStatus(userId, status, note) {
    const { data, error } = await sb().rpc('admin_set_profile_status', {
      p_user: userId,
      p_status: status,
      p_note: note ?? null,
    });
    if (error) {
      const msg = error.message || '';
      if (/FORBIDDEN/i.test(msg)) throw appErr('PERM-001', 403);
      if (/CANNOT_MODERATE_SELF/i.test(msg)) throw appErr('ADM-023', 400);
      if (/INVALID_REASON/i.test(msg)) throw appErr('VAL-027', 400);
      if (/NOT_FOUND/i.test(msg)) throw appErr('CNT-001', 404);
      throw rpcErr(error, 'adminSetProfileStatus');
    }
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      user_id: String(row.user_id ?? userId),
      status: String(row.status ?? status),
      devices_revoked: Number(row.devices_revoked ?? 0),
    };
  },

  async adminListGoldPromoCodes() {
    const { data, error } = await sb().rpc('admin_list_gold_promo_codes');
    if (error) {
      const msg = error.message || '';
      if (msg.includes('FORBIDDEN')) throw appErr('PERM-001', 403);
      throw toAppError(error, { scope: 'adminListGoldPromoCodes' });
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapGoldPromoCode);
  },

  async adminUpsertGoldPromoCode(input) {
    const { data, error } = await sb().rpc('admin_upsert_gold_promo_code', {
      p_code: input.code,
      p_label: input.label ?? '',
      p_gold_per_redeem: input.gold_per_redeem,
      p_total_gold_limit: input.total_gold_limit,
      p_active: input.active ?? true,
      p_max_users: input.max_users ?? null,
      p_allowed_emails: input.allowed_emails ?? [],
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('FORBIDDEN')) throw appErr('PERM-005', 403);
      if (msg.includes('INVALID_CODE')) throw appErr('VAL-030', 400);
      if (msg.includes('INVALID_TOTAL_LIMIT')) throw appErr('PAY-307', 400);
      if (msg.includes('TOTAL_BELOW_REDEEMED')) throw appErr('PAY-307', 400);
      if (msg.includes('MAX_USERS_BELOW_USED')) throw appErr('PAY-307', 400);
      if (msg.includes('INVALID_MAX_USERS')) throw appErr('PAY-307', 400);
      throw toAppError(error, { scope: 'adminUpsertGoldPromoCode' });
    }
    return mapGoldPromoCode(data as Record<string, unknown>);
  },

  async redeemGoldPromoCode(code) {
    const { data, error } = await sb().rpc('redeem_gold_promo_code', { p_code: code });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('CODE_NOT_FOUND')) throw appErr('PAY-301', 404);
      if (msg.includes('CODE_INACTIVE')) throw appErr('PAY-302', 400);
      if (msg.includes('CODE_EXHAUSTED')) throw appErr('PAY-303', 400);
      if (msg.includes('CODE_USER_LIMIT')) throw appErr('PAY-304', 400);
      if (msg.includes('CODE_NOT_ALLOWED')) throw appErr('PAY-306', 403);
      if (msg.includes('ALREADY_REDEEMED')) throw appErr('PAY-305', 409);
      if (msg.includes('UNAUTHORIZED')) throw appErr('AUTH-003', 401);
      throw toAppError(error, { scope: 'redeemGoldPromoCode' });
    }
    const row = data as Record<string, unknown>;
    return {
      code: String(row.code ?? code),
      gold: Number(row.gold ?? 0),
      transaction_id: String(row.transaction_id ?? ''),
      balance: spendableBalance(row),
      free: row.free === true,
      expires_at: row.expires_at ? String(row.expires_at) : null,
      expiry_days: row.expiry_days == null ? undefined : Number(row.expiry_days),
    };
  },

  async writerAchievement(authorId) {
    const { data, error } = await sb().rpc('writer_achievement', { p_author: authorId ?? null });
    if (error) throw toAppError(error, { scope: 'writerAchievement' });
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      lifetime_sales: Number(row.lifetime_sales ?? 0),
      month_sales: Number(row.month_sales ?? 0),
      month_key: String(row.month_key ?? ''),
      tier_id: String(row.tier_id ?? 't1'),
      tier_label: String(row.tier_label ?? 'ระดับ 1'),
      fee_bps: Number(row.fee_bps ?? 1500),
      maintain_need: Number(row.maintain_need ?? 0),
      promote_target: row.promote_target == null ? null : Number(row.promote_target),
      grace_until_month: row.grace_until_month ? String(row.grace_until_month) : null,
      in_grace: Boolean(row.in_grace),
      tier_locked_until: row.tier_locked_until ? String(row.tier_locked_until) : null,
      tier_locked: Boolean(row.tier_locked),
      payouts_per_month: row.payouts_per_month == null ? null : Number(row.payouts_per_month),
      payout_min: Number(row.payout_min),
      payout_max: Number(row.payout_max),
      payouts_used_this_month: Number(row.payouts_used_this_month ?? 0),
      can_promo_banner: Boolean(row.can_promo_banner),
    };
  },

  async readerAchievement() {
    const { data, error } = await sb().rpc('reader_achievement');
    if (error) throw rpcErr(error, 'readerAchievement');
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      lifetime_topup: Number(row.lifetime_topup ?? 0),
      tier_id: String(row.tier_id ?? 'none'),
      tier_label: String(row.tier_label ?? 'ทั่วไป'),
      bonus_percent: Number(row.bonus_percent ?? 0),
      next_tier_at: row.next_tier_at == null ? null : Number(row.next_tier_at),
    };
  },

  async notifyWriterChapterIssue(input) {
    const { data, error } = await sb().rpc('admin_notify_writer_issue', {
      p_author: input.author_id,
      p_work: input.work_id,
      p_chapter: input.chapter_id || null,
      p_message: input.message || null,
    });
    if (error) throw rpcErr(error, 'notifyWriterChapterIssue');
    const row = (data ?? {}) as Record<string, unknown>;
    return {
      id: String(row.id ?? ''),
      user_id: String(row.user_id ?? ''),
      kind: (String(row.kind ?? 'admin_chapter') as 'admin_chapter'),
      title: String(row.title ?? ''),
      body: String(row.body ?? ''),
      work_id: row.work_id ? String(row.work_id) : null,
      chapter_id: row.chapter_id ? String(row.chapter_id) : null,
      created_at: String(row.created_at ?? new Date().toISOString()),
      read: Boolean(row.read),
    };
  },

  async listNotifications(limit = 30) {
    // Fetch extra so hidden achievement rows don't leave the list short.
    const fetchLimit = Math.min(Math.max(limit * 3, limit + 20), 100);
    const { data, error } = await sb().rpc('list_my_notifications', { p_limit: fetchLimit });
    if (error) throw rpcErr(error, 'listNotifications');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    const kinds = new Set([
      'admin_chapter', 'system', 'payout', 'author',
      'achievement', 'collection', 'creator_reward', 'new_chapter', 'profile_post',
    ]);
    const mapped = rows.map((r): import('../types').AppNotification => {
      const kindRaw = String(r.kind ?? 'system');
      const workKind = r.work_kind === 'novel' || r.work_kind === 'manga' ? r.work_kind : null;
      return {
        id: String(r.id ?? ''),
        user_id: String(r.user_id ?? ''),
        kind: (kinds.has(kindRaw) ? kindRaw : 'system') as import('../types').AppNotificationKind,
        title: String(r.title ?? ''),
        body: String(r.body ?? ''),
        work_id: r.work_id ? String(r.work_id) : null,
        chapter_id: r.chapter_id ? String(r.chapter_id) : null,
        work_slug: r.work_slug ? String(r.work_slug) : null,
        work_kind: workKind,
        chapter_number: r.chapter_number != null ? Number(r.chapter_number) : null,
        href: r.href ? String(r.href) : null,
        created_at: String(r.created_at ?? ''),
        read: Boolean(r.read),
      };
    });
    return filterVisibleNotifications(mapped).slice(0, limit);
  },

  async markNotificationsRead() {
    const { data, error } = await sb().rpc('mark_my_notifications_read');
    if (error) throw rpcErr(error, 'markNotificationsRead');
    return Number(data ?? 0);
  },

  async markNotificationRead(id: string) {
    const { data, error } = await sb().rpc('mark_my_notification_read', { p_id: id });
    if (error) throw rpcErr(error, 'markNotificationRead');
    return Boolean(data);
  },

  async adminCategoryWorkCounts() {
    const { data, error } = await sb().rpc('admin_category_work_counts');
    if (error) throw rpcErr(error, 'adminCategoryWorkCounts');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    const map: Record<string, number> = {};
    for (const r of rows) {
      map[String(r.id)] = Number(r.work_count ?? 0);
    }
    return map;
  },

  async listAdminComments(opts) {
    const { data, error } = await sb().rpc('admin_list_comments', {
      p_status: opts?.status && opts.status !== 'all' ? opts.status : null,
      p_q: opts?.q ?? null,
      p_limit: opts?.limit ?? 100,
    });
    if (error) throw rpcErr(error, 'listAdminComments');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => {
      const st = String(r.status ?? 'visible');
      return {
        id: String(r.id ?? ''),
        chapter_id: r.chapter_id ? String(r.chapter_id) : null,
        work_id: r.work_id ? String(r.work_id) : null,
        user_id: String(r.user_id ?? ''),
        display_name: String(r.display_name ?? 'ผู้อ่าน'),
        body: String(r.body ?? ''),
        status: (['visible', 'hidden', 'deleted'].includes(st)
          ? st
          : 'visible') as 'visible' | 'hidden' | 'deleted',
        created_at: String(r.created_at ?? ''),
        moderated_at: r.moderated_at ? String(r.moderated_at) : null,
        moderate_note: r.moderate_note ? String(r.moderate_note) : null,
        work_title: r.work_title ? String(r.work_title) : null,
        work_slug: r.work_slug ? String(r.work_slug) : null,
        chapter_number: r.chapter_number == null ? null : Number(r.chapter_number),
        chapter_title: r.chapter_title ? String(r.chapter_title) : null,
        like_count: Number(r.like_count ?? 0),
      };
    });
  },

  async listAdminProfilePosts(opts) {
    const { data, error } = await sb().rpc('admin_list_profile_posts', {
      p_status: opts?.status && opts.status !== 'all' ? opts.status : null,
      p_q: opts?.q ?? null,
      p_limit: opts?.limit ?? 100,
    });
    if (error) throw rpcErr(error, 'listAdminProfilePosts');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => ({
      id: String(r.id ?? ''),
      profile_id: String(r.profile_id ?? ''),
      author_id: String(r.author_id ?? ''),
      display_name: String(r.display_name ?? 'ผู้อ่าน'),
      body: String(r.body ?? ''),
      status: (['visible', 'hidden', 'deleted'].includes(String(r.status))
        ? String(r.status)
        : 'visible') as ProfilePostStatus,
      created_at: String(r.created_at ?? ''),
      moderated_at: r.moderated_at ? String(r.moderated_at) : null,
      moderate_note: r.moderate_note ? String(r.moderate_note) : null,
      like_count: Number(r.like_count ?? 0),
      comment_count: Number(r.comment_count ?? 0),
      image_count: Number(r.image_count ?? 0),
      report_count: Number(r.report_count ?? 0),
    }));
  },

  async setAdminProfilePostStatus(postId, status, note) {
    const { data, error } = await sb().rpc('admin_set_profile_post_status', {
      p_post: postId,
      p_status: status,
      p_note: note ?? null,
    });
    if (error) throw rpcErr(error, 'setAdminProfilePostStatus');
    const row = (data ?? {}) as Record<string, unknown>;
    return { id: String(row.id ?? postId), status: String(row.status ?? status) };
  },

  async listAdminProfilePostComments(opts) {
    const { data, error } = await sb().rpc('admin_list_profile_post_comments', {
      p_status: opts?.status && opts.status !== 'all' ? opts.status : null,
      p_q: opts?.q ?? null,
      p_limit: opts?.limit ?? 100,
    });
    if (error) throw rpcErr(error, 'listAdminProfilePostComments');
    const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    return rows.map((r) => ({
      id: String(r.id ?? ''),
      post_id: String(r.post_id ?? ''),
      profile_id: String(r.profile_id ?? ''),
      user_id: String(r.user_id ?? ''),
      display_name: String(r.display_name ?? 'ผู้อ่าน'),
      body: String(r.body ?? ''),
      status: (['visible', 'hidden', 'deleted'].includes(String(r.status))
        ? String(r.status)
        : 'visible') as ProfilePostStatus,
      created_at: String(r.created_at ?? ''),
      moderated_at: r.moderated_at ? String(r.moderated_at) : null,
      moderate_note: r.moderate_note ? String(r.moderate_note) : null,
      report_count: Number(r.report_count ?? 0),
    }));
  },

  async setAdminProfilePostCommentStatus(commentId, status, note) {
    const { data, error } = await sb().rpc('admin_set_profile_post_comment_status', {
      p_comment: commentId,
      p_status: status,
      p_note: note ?? null,
    });
    if (error) throw rpcErr(error, 'setAdminProfilePostCommentStatus');
    const row = (data ?? {}) as Record<string, unknown>;
    return { id: String(row.id ?? commentId), status: String(row.status ?? status) };
  },

  async setAdminCommentStatus(commentId, status, note) {
    const { data, error } = await sb().rpc('admin_set_comment_status', {
      p_comment: commentId,
      p_status: status,
      p_note: note ?? null,
    });
    if (error) throw rpcErr(error, 'setAdminCommentStatus');
    const row = (data ?? {}) as Record<string, unknown>;
    return { id: String(row.id ?? commentId), status: String(row.status ?? status) };
  },

  async adminSetWriterTier(authorId, tierId, reason, lockMonths) {
    const { data, error } = await sb().rpc('admin_set_writer_tier', {
      p_author: authorId,
      p_tier: tierId,
      p_reason: reason,
      p_lock_months: lockMonths ?? null,
    });
    if (error) throw toAppError(error, { scope: 'adminSetWriterTier' });
    return data;
  },

  async listWriterTierDefs() {
    const { data, error } = await sb()
      .from('writer_tier_defs')
      .select('*')
      .order('level');
    if (error) throw toAppError(error, { scope: 'listWriterTierDefs' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      label: String(r.label),
      level: Number(r.level),
      promote_target: Number(r.promote_target),
      maintain_need: Number(r.maintain_need),
      fee_bps: Number(r.fee_bps),
      payouts_per_month: r.payouts_per_month == null ? null : Number(r.payouts_per_month),
      payout_min: Number(r.payout_min),
      payout_max: Number(r.payout_max),
      can_promo_banner: Boolean(r.can_promo_banner),
    }));
  },

  async adminUpsertWriterTierDef(input) {
    const { data, error } = await sb().rpc('admin_upsert_writer_tier_def', {
      p_id: input.id,
      p_label: input.label,
      p_promote_target: input.promote_target,
      p_maintain_need: input.maintain_need,
      p_fee_bps: input.fee_bps,
      p_payouts_per_month: input.payouts_per_month ?? null,
      p_payout_min: input.payout_min ?? null,
      p_payout_max: input.payout_max ?? null,
      p_can_promo_banner: input.can_promo_banner ?? null,
    });
    if (error) throw toAppError(error, { scope: 'adminUpsertWriterTierDef' });
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      id: String(r.id ?? input.id),
      label: String(r.label ?? input.label),
      level: Number(r.level ?? 0),
      promote_target: Number(r.promote_target ?? input.promote_target),
      maintain_need: Number(r.maintain_need ?? input.maintain_need),
      fee_bps: Number(r.fee_bps ?? input.fee_bps),
      payouts_per_month: r.payouts_per_month == null ? null : Number(r.payouts_per_month),
      payout_min: Number(r.payout_min ?? input.payout_min),
      payout_max: Number(r.payout_max ?? input.payout_max),
      can_promo_banner: Boolean(r.can_promo_banner ?? input.can_promo_banner),
    };
  },

  async adminCreateWriterTierDef(input) {
    const { data, error } = await sb().rpc('admin_create_writer_tier_def', {
      p_label: input?.label ?? null,
      p_fee_bps: input?.fee_bps ?? null,
      p_promote_target: input?.promote_target ?? null,
      p_maintain_need: input?.maintain_need ?? null,
      p_payouts_per_month: input?.payouts_per_month ?? null,
      p_payout_min: input?.payout_min ?? null,
      p_payout_max: input?.payout_max ?? null,
      p_can_promo_banner: input?.can_promo_banner ?? null,
    });
    if (error) throw toAppError(error, { scope: 'adminCreateWriterTierDef' });
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      id: String(r.id),
      label: String(r.label ?? ''),
      level: Number(r.level ?? 0),
      promote_target: Number(r.promote_target ?? 0),
      maintain_need: Number(r.maintain_need ?? 0),
      fee_bps: Number(r.fee_bps ?? 1000),
      payouts_per_month: r.payouts_per_month == null ? null : Number(r.payouts_per_month),
      payout_min: Number(r.payout_min),
      payout_max: Number(r.payout_max),
      can_promo_banner: Boolean(r.can_promo_banner),
    };
  },

  async adminDeleteWriterTierDef(id) {
    const { data, error } = await sb().rpc('admin_delete_writer_tier_def', { p_id: id });
    if (error) throw toAppError(error, { scope: 'adminDeleteWriterTierDef' });
    const r = (data ?? {}) as Record<string, unknown>;
    return { deleted: Boolean(r.deleted), id: String(r.id ?? id) };
  },

  async listWriterDealCodes() {
    const { data, error } = await sb()
      .from('writer_deal_codes')
      .select('*')
      .order('code');
    if (error) throw toAppError(error, { scope: 'listWriterDealCodes' });
    return ((data ?? []) as Array<Record<string, unknown>>).map((r) => mapWriterDealRow(r));
  },

  async lookupWriterDeal(code) {
    const { data, error } = await sb().rpc('lookup_writer_deal', { p_code: code });
    if (error) throw toAppError(error, { scope: 'lookupWriterDeal' });
    if (!data) return null;
    return mapWriterDealRow(data as Record<string, unknown>);
  },

  async upsertWriterDealCode(input) {
    const status = input.status
      ?? (input.active === false ? 'suspended' : 'active');
    const { data, error } = await sb().rpc('admin_upsert_writer_deal_code', {
      p_code: input.code,
      p_label: input.label,
      p_tier: input.start_tier_id,
      p_lock_months: input.lock_months,
      p_active: status === 'active',
      p_note: input.note ?? '',
      p_status: status,
    });
    if (error) {
      const msg = error.message || '';
      if (msg.includes('DEFAULT_DEAL_LOCKED')) {
        throw appErr('ADM-010', 400);
      }
      if (msg.includes('Could not find the function') || msg.includes('p_status')) {
        const fallback = await sb().rpc('admin_upsert_writer_deal_code', {
          p_code: input.code,
          p_label: input.label,
          p_tier: input.start_tier_id,
          p_lock_months: input.lock_months,
          p_active: status === 'active',
          p_note: input.note ?? '',
        });
        if (fallback.error) throw toAppError(fallback.error, { scope: 'upsertWriterDealCode' });
        return mapWriterDealRow(fallback.data as Record<string, unknown>);
      }
      throw toAppError(error, { scope: 'upsertWriterDealCode' });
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
  const buyerCount = new Map<string, number>();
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
  await Promise.all(ids.map(async (workId) => {
    const { data: buyerRows, error: buyerErr } = await client.rpc('writer_chapter_buyer_counts', {
      p_work: workId,
    });
    if (buyerErr) {
      // Older DBs without the RPC still list chapters; buyer column stays 0.
      if (!/function .*writer_chapter_buyer_counts/i.test(buyerErr.message || '')
        && !String(buyerErr.message || '').includes('PGRST202')) {
        throw toAppError(buyerErr, { scope: 'writer_chapter_buyer_counts' });
      }
      return;
    }
    for (const row of (buyerRows ?? []) as Array<{ chapter_id?: string; buyers?: number }>) {
      const cid = String(row.chapter_id ?? '');
      if (!cid) continue;
      buyerCount.set(cid, Number(row.buyers ?? 0));
    }
  }));
  const out: Record<string, WriterChapter[]> = {};
  for (const id of ids) out[id] = [];
  for (const row of rows) {
    const wid = String(row.work_id);
    if (!out[wid]) out[wid] = [];
    out[wid].push(mapWriterChapterLite(
      row,
      commentCount.get(String(row.id)) ?? 0,
      buyerCount.get(String(row.id)) ?? 0,
    ));
  }
  return out;
}

function mapWriterChapterLite(
  row: Record<string, unknown>,
  commentCount = 0,
  buyerCount = 0,
): WriterChapter {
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
    buyer_count: buyerCount,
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
