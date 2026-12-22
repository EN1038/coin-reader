import type {
  SessionUser, UnlockRecord, BookshelfItem, ReadingProgress, LedgerEntry, ReaderComment,
  Work, Chapter, Category, CategoryIconKey, HeroBanner, WorkType, UserDevice,
  LegalPageDoc, LegalPageId, AgeRating,
} from '../types';
import { isNotificationVisible } from '../notifications';
import {
  AGE_RATING_OPTIONS,
  ageRatingLabel,
  ageRatingShort,
  normalizeAgeRating,
} from '../ageRating';
import { COPYRIGHT_CONTACT_PLACEHOLDER } from '../copyrightContact';
import { LEGAL_PAGE_DEFAULTS } from '../legalDefaults';
import { takedownNoticeError } from '../takedownNotice';
import { MAX_USER_DEVICES } from '../device';
import {
  seedWorks, seedChapters, seedContents, seedPacks, seedAuthors, DEMO_PASSWORD,
  seedCategories,
} from './seed';
import { BRAND_HERO, COVER_DEFAULT } from '../brand';
import {
  mergeSiteAssets,
  SITE_ASSET_DEFAULTS,
  type SiteAssetKey,
  type SiteAssetsMap,
} from '../siteAssets';
import { bangkokToday, checkInReward, isoDay, bangkokParts, daysInMonth } from '../format';
import {
  evaluateWriterTierDrop,
  feeBpsForWriterTier,
  monthKeyBangkok,
  nextWriterPromoteTarget,
  normalizeWriterTierId,
  readerTierForLifetime,
  writerTierForMonthSales,
  writerTierIndex,
  WRITER_TIERS,
  type ReaderTierId,
  type WriterTierId,
} from '../economy/achievements';
import {
  applyTopupCycle,
  buildTopupCycleStatus,
  DEFAULT_TOPUP_CYCLE_SETTINGS,
  READER_COSMETIC_RANKS,
  type CommentFrameId,
  type ReaderCosmeticRankId,
  type ReaderRankDef,
  type TopupCycleSettings,
  type TopupDeal,
} from '../economy/topupCycle';

/** Soft-launch: bump key so taxonomy seeds (categories + work types) refresh */
const LS_KEY = 'stock-manga-mock-v7-writer-apply';

export type { AgeRating } from '../types';
export type SeriesStatus = 'ongoing' | 'completed';
export type ContentLanguage = 'th' | 'en';

export {
  AGE_RATING_OPTIONS,
  ageRatingLabel,
  ageRatingShort,
  normalizeAgeRating,
};

function slugify(raw: string, fallback: string) {
  return raw.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\u0e00-\u0e7f-]/gi, '') || fallback;
}

function resolveCategoryMeta(cats: Category[], ids: string[] | undefined, fallbackName: string) {
  const picked = (ids ?? [])
    .map((id) => cats.find((c) => c.id === id))
    .filter(Boolean) as Category[];
  const names = picked.map((c) => c.name);
  const primary = names[0] ?? fallbackName ?? 'ทั่วไป';
  return { category: primary, category_ids: picked.map((c) => c.id), tags: names.length ? names : [primary] };
}

export interface HelpReport {
  id: string;
  category: string;
  subject: string;
  detail: string;
  email: string;
  created_at: string;
  user_id?: string;
  status: 'open' | 'reviewed';
}

export interface TakedownRequest {
  id: string;
  reporter_name: string;
  reporter_email: string;
  reporter_phone?: string;
  work_url: string;
  detail: string;
  evidence?: string;
  sworn: boolean;
  created_at: string;
  reporter_user_id?: string;
  status: 'received' | 'reviewing' | 'resolved' | 'rejected';
  admin_notes?: string;
  work_id?: string;
}

export interface PasswordResetRequest {
  id: string;
  email: string;
  created_at: string;
}


export type AuthorStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type PayoutStatus = 'pending' | 'approved' | 'rejected' | 'paid';
export type WorkAdminStatus = 'draft' | 'pending_review' | 'published' | 'suspended' | 'takedown';

/** สถานะที่ Creator เห็น — 3 ค่าหลัก */
export function contentStatusLabel(status: string): string {
  if (status === 'published') return 'เผยแพร่';
  if (status === 'pending_review') return 'รอการตรวจสอบ';
  if (status === 'suspended') return 'ระงับ';
  if (status === 'takedown') return 'ถอด';
  return 'ยังไม่เผยแพร่';
}

export function contentStatusBadgeKind(status: string): 'ok' | 'note' | 'danger' {
  if (status === 'published') return 'ok';
  if (status === 'takedown' || status === 'suspended') return 'danger';
  return 'note';
}

export type WriterDealStatus = 'active' | 'suspended' | 'cancelled';

export interface WriterDealCode {
  code: string;
  label: string;
  start_tier_id: WriterTierId;
  lock_months: number;
  active: boolean;
  status: WriterDealStatus;
  note?: string;
}

/** รหัสแนะนำ = quotation เซลล์ (ระดับเริ่ม + เดือนล็อค) */
let writerDealCodes: WriterDealCode[] = [
  { code: '000', label: 'ไม่มีดีล / เริ่มมาตรฐาน', start_tier_id: 't1', lock_months: 0, active: true, status: 'active', note: 'ใส่เมื่อไม่มีรหัสแนะนำจากเซลล์' },
  { code: 'T4-3M', label: 'ดีล T4 · 3 เดือน', start_tier_id: 't4', lock_months: 3, active: true, status: 'active', note: 'ตัวอย่าง quotation เซลล์' },
  { code: 'T3-2M', label: 'ดีล T3 · 2 เดือน', start_tier_id: 't3', lock_months: 2, active: true, status: 'active', note: 'ตัวอย่าง quotation เซลล์' },
];

export function lookupWriterDealCode(raw: string | null | undefined): WriterDealCode | null {
  const code = (raw || '').trim().toUpperCase() || '000';
  return writerDealCodes.find((d) => d.status === 'active' && d.active && d.code.toUpperCase() === code) ?? null;
}

export interface GoldPromoCode {
  id: string;
  code: string;
  label: string;
  gold_per_redeem: number;
  total_gold_limit: number;
  gold_redeemed: number;
  max_users?: number | null;
  allowed_emails?: string[];
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** userId -> set of promo code ids already redeemed */
let goldPromoRedemptions: Record<string, string[]> = {};
let goldPromoCodes: GoldPromoCode[] = [
  {
    id: 'gpc-demo',
    code: 'GAYFORD',
    label: 'ตัวอย่าง GayFord',
    gold_per_redeem: 4,
    total_gold_limit: 100,
    gold_redeemed: 0,
    active: true,
    created_at: nowIso(),
    updated_at: nowIso(),
  },
];

export type ActivityAction =
  | 'work_create'
  | 'work_update'
  | 'chapter_create'
  | 'chapter_update'
  | 'work_status'
  | 'category_upsert'
  | 'category_delete'
  | 'banner_upsert'
  | 'banner_delete'
  | 'site_asset_update'
  | 'site_asset_reset'
  | 'author_review'
  | 'takedown_review'
  | 'admin_grant_gold'
  | 'admin_set_writer_tier'
  | 'user_status';

export type ActivityTargetType = 'work' | 'chapter' | 'category' | 'banner' | 'site_asset' | 'author' | 'takedown' | 'user';

export interface ActivityLogEntry {
  id: string;
  at: string;
  actor_id: string;
  actor_name: string;
  action: ActivityAction;
  target_type: ActivityTargetType;
  target_id: string;
  work_id?: string;
  work_title?: string;
  summary: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  kind: import('../types').AppNotificationKind;
  title: string;
  body: string;
  work_id?: string;
  chapter_id?: string;
  work_slug?: string | null;
  work_kind?: 'manga' | 'novel' | null;
  chapter_number?: number | null;
  href?: string | null;
  created_at: string;
  read: boolean;
}

export interface AuthorRecord {
  id: string;
  user_id: string;
  display_name: string;
  bio: string;
  content_types: string[];
  preferred_genres: string[];
  portfolio_url?: string;
  marketing_code?: string;
  banner_url?: string | null;
  banner_path?: string | null;
  status: AuthorStatus;
  created_at: string;
  approved_at?: string;
  reject_reason?: string;
}

export interface MockPayoutProfile {
  author_id: string;
  method: 'bank' | 'crypto';
  currency: 'THB' | 'USDT';
  bank_name?: string | null;
  account_name: string;
  bank_account_number?: string | null;
  crypto_network?: string | null;
  crypto_address?: string | null;
  terms_accepted_at: string;
  updated_at: string;
}

export interface WriterWork {
  id: string;
  author_id: string;
  slug: string;
  title: string;
  /** ชื่อต้นฉบับ / ชื่ออื่นสำหรับค้นหา */
  original_title: string;
  /** รายละเอียดแบบย่อ ≤140 */
  short_synopsis: string;
  synopsis: string;
  kind: 'novel' | 'manga';
  /** ชื่อหมวดหลัก (ตัวแรก) สำหรับ sync แคตตาล็อก */
  category: string;
  category_ids: string[];
  age_rating: AgeRating;
  language: ContentLanguage;
  /** สถานะเรื่อง: ยังไม่จบ / จบ */
  series_status: SeriesStatus;
  status: WorkAdminStatus;
  /** The legacy `translation` value identifies Fan-Comic in the catalog. */
  origin: 'original' | 'translation';
  rights_attested_at?: string | null;
  canvas_approved_at?: string | null;
  price_full_work: number | null;
  free_episode_count: number;
  cover_tone: 'default' | 'warm' | 'teal' | 'rose' | 'blue';
  cover_url?: string | null;
  created_at: string;
  updated_at: string;
  /** Soft-deleted by Creator */
  deleted_at?: string | null;
  is_example_data: true;
  require_phone_verify?: boolean;
  country_access_mode?: 'none' | 'block' | 'allow';
  country_codes?: string[];
}

export interface WriterChapter {
  id: string;
  work_id: string;
  number: number;
  title: string;
  pricing: 'free' | 'coin';
  coin_price: number;
  follow_free: boolean;
  status: 'draft' | 'pending_review' | 'published' | 'suspended' | 'takedown';
  /** ISO publish / schedule time — mirrors prod chapters.publish_at */
  publish_at?: string | null;
  body: string;
  page_count: number;
  /** ชื่อไฟล์รูปที่อัปโหลด (mock) */
  image_names: string[];
  /** ชื่อ ZIP สำหรับโหมดหลายตอน (mock) */
  zip_name?: string | null;
  updated_at: string;
  is_example_data: true;
}

export interface PayoutRequest {
  id: string;
  author_id: string;
  amount: number;
  /** Extra fee when over free monthly quota (Diamond) */
  fee_amount?: number;
  /** บาทต่อ 1 Diamond ตอนสร้างคำขอ (snapshot จากตั้งค่าแพลตฟอร์ม) */
  baht_rate?: number;
  bank_document_id: string;
  status: PayoutStatus;
  created_at: string;
  reviewed_at?: string;
  note?: string;
  transaction_id?: string;
}

export interface WriterEarningsFixture {
  pending: number;
  available: number;
  reserved: number;
  paid: number;
  unlock_count: number;
  views_label: string;
  /** coin sales before the platform fee */
  sales_coins: number;
  tip_coins: number;
  platform_fee_coins: number;
  net_coins: number;
}

export interface ReaderEconomyRow {
  lifetime_topup: number;
  tier_id: ReaderTierId;
  last_bonus_tier: ReaderTierId;
  /** Special-deal tube progress (0 … full_threshold) */
  cycle_progress?: number;
  cycle_mid_awarded?: boolean;
  cycle_lifetime_bonus?: number;
  cycles_completed?: number;
  topup_deal?: TopupDeal;
  comment_frame?: string;
  crm_notes?: string;
  crm_tags?: string[];
}

export interface WriterEconomyRow {
  lifetime_sales: number;
  month_key: string;
  month_sales: number;
  tier_id: WriterTierId;
  /** ไม่ประเมินลดระดับจนกว่าจะพ้นเดือนนี้ (เช่น เดือนที่อนุมัติ/เลื่อน) */
  grace_until_month?: string | null;
  /** แอดมินล็อคระดับไว้จนถึงเวลานี้ (ดีล Creator) */
  tier_locked_until?: string | null;
}

export interface WriterTierHistoryEntry {
  id: string;
  user_id: string;
  from_tier: WriterTierId;
  to_tier: WriterTierId;
  reason: 'promote' | 'demote' | 'admin_override' | 'migrate' | 'deal_code';
  month_key: string;
  month_sales: number;
  note?: string;
  created_at: string;
}

export interface MockState {
  user: SessionUser | null;
  /** email -> { password, user, status } */
  accounts: Record<string, {
    password: string;
    user: SessionUser;
    deleted?: boolean;
    /** active | suspended | closed */
    status?: 'active' | 'suspended' | 'closed';
  }>;
  /** Gold balances (reader spendable) — legacy field name kept for seed compatibility */
  balances: Record<string, number>;
  /** Diamond balances (translator earnings) keyed by user id */
  diamondBalances: Record<string, number>;
  unlocks: UnlockRecord[];
  workPurchases: { user_id: string; work_id: string; transaction_id: string }[];
  bookshelf: BookshelfItem[];
  progress: ReadingProgress[];
  ledger: LedgerEntry[];
  /** idempotency: userId|key -> { pack_id, transaction_id, coins } */
  topupKeys: Record<string, { pack_id: string; transaction_id: string; coins: number }>;
  /** Auto-unlock settings keyed by user id (mirrors profiles.auto_unlock_* in 0115) */
  autoUnlock: Record<string, {
    enabled: boolean;
    limit: number | null;
    spent: number;
    consent_version: string | null;
    enabled_at: string | null;
  }>;
  helpReports: HelpReport[];
  takedownRequests: TakedownRequest[];
  passwordResetRequests: PasswordResetRequest[];
  authorsRegistry: AuthorRecord[];
  writerWorks: WriterWork[];
  writerChapters: WriterChapter[];
  payoutRequests: PayoutRequest[];
  payoutProfiles: Record<string, MockPayoutProfile>;
  writerEarnings: Record<string, WriterEarningsFixture>;
  checkins: Record<string, string[]>;
  comments: ReaderComment[];
  commentLikes: { user_id: string; comment_id: string }[];
  ratings: { user_id: string; work_id: string; stars: number }[];
  categories: Category[];
  workTypes: WorkType[];
  banners: HeroBanner[];
  siteAssets: SiteAssetsMap;
  readerEconomy: Record<string, ReaderEconomyRow>;
  writerEconomy: Record<string, WriterEconomyRow>;
  writerTierHistory: WriterTierHistoryEntry[];
  notifications: AppNotification[];
  activityLog: ActivityLogEntry[];
  /** Active login devices keyed by user id (max 5) */
  devices: Record<string, UserDevice[]>;
  /** เวลารีเซ็ตอุปกรณ์ล่าสุดของแต่ละบัญชี (ได้ 1 ครั้งทุก 90 วัน) */
  deviceResets: Record<string, string>;
  /** Writer-blocked readers: authorId -> blocked user ids */
  writerBlocks: { author_id: string; blocked_user_id: string; note?: string | null; created_at: string }[];
  /** P5 tunables for special-deal top-up tube */
  topupCycleSettings: TopupCycleSettings;
  /** P4 reader cosmetic ranks (editable in admin) */
  readerRankDefs: ReaderRankDef[];
  /** Creator tier defs (editable in admin; also mirrored onto WRITER_TIERS for mock logic) */
  writerTierDefs: typeof WRITER_TIERS;
  /** Idempotency: source topup/grant tx → cycle bonus already applied */
  topupCycleAwards: Record<string, { user_id: string; bonus_total: number }>;
  /** Per user+pack: purchase / bonus claim counts */
  packClaims: Record<string, { purchase_count: number; bonus_claim_count: number }>;
  /** CMS legal docs (tos / privacy / coins) */
  legalPages: Record<LegalPageId, LegalPageDoc>;
  copyrightContact: import('../copyrightContact').CopyrightContact;
}

function seedBanners(): HeroBanner[] {
  return [];
}

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

const DEMO_USER_ID = 'user-demo-001';
const DEMO_BOOKSHELF_WORKS = ['w-cafe', 'w-island', 'w-kdt', 'w-sword', 'w-lib'] as const;

function demoBookshelfSeed(): BookshelfItem[] {
  return DEMO_BOOKSHELF_WORKS.map((work_id, i) => ({
    user_id: DEMO_USER_ID,
    work_id,
    added_at: new Date(Date.now() - (i + 1) * 86400000).toISOString(),
  }));
}

function authorNameOf(authorId: string, registry: AuthorRecord[]): string {
  return (
    registry.find((a) => a.id === authorId)?.display_name
    ?? seedAuthors.find((a) => a.id === authorId)?.display_name
    ?? 'Creator'
  );
}

function seedActivityFromCatalog(
  works: WriterWork[],
  chapters: WriterChapter[],
  registry: AuthorRecord[],
): ActivityLogEntry[] {
  const entries: ActivityLogEntry[] = [];
  const recentChapters = [...chapters]
    .sort((a, b) => b.number - a.number)
    .slice(0, 12);
  recentChapters.forEach((c, i) => {
    const work = works.find((w) => w.id === c.work_id);
    if (!work) return;
    const name = authorNameOf(work.author_id, registry);
    const author = registry.find((a) => a.id === work.author_id);
    entries.push({
      id: `act-seed-ch-${c.id}`,
      at: new Date(Date.now() - (i + 1) * 2.5 * 3600_000).toISOString(),
      actor_id: author?.user_id ?? work.author_id,
      actor_name: name,
      action: 'chapter_update',
      target_type: 'chapter',
      target_id: c.id,
      work_id: work.id,
      work_title: work.title,
      summary: `อัปเดตตอนที่ ${c.number} · ${work.title}`,
    });
  });
  const recentWorks = [...works]
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 8);
  recentWorks.forEach((w, i) => {
    const name = authorNameOf(w.author_id, registry);
    const author = registry.find((a) => a.id === w.author_id);
    entries.push({
      id: `act-seed-w-${w.id}`,
      at: new Date(Date.now() - (i + 1) * 5 * 3600_000).toISOString(),
      actor_id: author?.user_id ?? w.author_id,
      actor_name: name,
      action: 'work_update',
      target_type: 'work',
      target_id: w.id,
      work_id: w.id,
      work_title: w.title,
      summary: `อัปเดตเรื่อง · ${w.title}`,
    });
  });
  return entries.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20);
}

function seedWriterCatalog(): { works: WriterWork[]; chapters: WriterChapter[] } {
  // retained for optional local demos; soft-launch defaultState does not call this
  const now = nowIso();
  const works: WriterWork[] = seedWorks
    .filter((w) => w.author_id === 'a-001')
    .map((w) => {
      const legacy: Record<string, string> = {
        โรแมนติก: 'romance', สยองขวัญ: 'horror', ดราม่า: 'drama', แฟนตาซี: 'fantasy',
        ไซไฟ: 'sci-fi', แอ็กชัน: 'action', ลึกลับ: 'mystery',
      };
      const want = legacy[w.category] ?? w.category.toLowerCase();
      const match = seedCategories.find(
        (c) => c.slug === want || c.name.includes(w.category) || c.name === w.category,
      );
      const cat = match ?? seedCategories.find((c) => c.slug === 'romance') ?? seedCategories[0];
      return {
        id: w.id,
        author_id: w.author_id,
        slug: w.slug,
        title: w.title,
        original_title: w.title,
        short_synopsis: w.synopsis.slice(0, 140),
        synopsis: w.synopsis,
        kind: w.kind,
        category: cat?.name ?? w.category,
        category_ids: cat ? [cat.id] : [],
        age_rating: normalizeAgeRating(w.age_rating ?? (w.rating === '18+' ? '18' : 'all')),
        language: 'th' as ContentLanguage,
        series_status: (w.status === 'completed' ? 'completed' : 'ongoing') as SeriesStatus,
        status: 'published' as WorkAdminStatus,
        origin: (w.origin === 'translation' ? 'translation' : 'original') as 'original' | 'translation',
        price_full_work: w.price_full_work,
        free_episode_count: w.free_episode_count,
        cover_tone: w.cover_tone,
        cover_url: w.cover_url ?? COVER_DEFAULT,
        created_at: now,
        updated_at: now,
        is_example_data: true as const,
      };
    });
  const chapters: WriterChapter[] = seedChapters
    .filter((c) => works.some((w) => w.id === c.work_id))
    .map((c) => {
      const content = seedContents.find((x) => x.chapter_id === c.id);
      const pages = c.work_id.startsWith('w-') && seedWorks.find((w) => w.id === c.work_id)?.kind === 'manga' ? 3 : 0;
      return {
        id: c.id,
        work_id: c.work_id,
        number: c.number,
        title: c.title,
        pricing: c.pricing,
        coin_price: c.coin_price,
        follow_free: !!c.follow_free,
        status: 'published' as const,
        body: content?.body ?? '',
        page_count: pages,
        image_names: pages > 0 ? Array.from({ length: pages }, (_, i) => `${i + 1}.jpg`) : [],
        zip_name: null,
        updated_at: now,
        is_example_data: true as const,
      };
    });
  return { works, chapters };
}

function earningsOf(sales: number, tips: number, pending = 0, feeBps = 1500): WriterEarningsFixture {
  const gross = sales + tips;
  const fee = Math.floor((gross * feeBps) / 10000);
  const net = gross - fee;
  return {
    pending,
    available: net,
    reserved: 0,
    paid: 15000,
    unlock_count: 856,
    views_label: '86.2k',
    sales_coins: sales,
    tip_coins: tips,
    platform_fee_coins: fee,
    net_coins: net,
  };
}

function priorCheckins(today: string): string[] {
  const { y, m, d } = bangkokParts(today);
  const out: string[] = [];
  for (let day = 1; day < d; day += 1) out.push(isoDay(y, m, day));
  return out;
}

function sumCheckin(days: string[], today: string): { coins: number } {
  return days.reduce(
    (acc, day) => {
      const reward = checkInReward(day, today);
      acc.coins += reward.coins;
      return acc;
    },
    { coins: 0 },
  );
}

function defaultState(): MockState {
  // Soft-launch clean slate: only admin login, no demo catalog/ledger/queues
  const demoUser: SessionUser = {
    id: DEMO_USER_ID,
    email: 'demo@example.com',
    display_name: 'แอดมิน',
    watermark_id: 'admin-001',
  };
  return {
    user: null,
    accounts: {
      [demoUser.email]: { password: DEMO_PASSWORD, user: demoUser },
    },
    balances: { [demoUser.id]: 0 },
    diamondBalances: { [demoUser.id]: 0 },
    unlocks: [],
    workPurchases: [],
    bookshelf: [],
    progress: [],
    ledger: [],
    topupKeys: {},
    autoUnlock: {},
    helpReports: [],
    takedownRequests: [],
    passwordResetRequests: [],
    authorsRegistry: [],
    writerWorks: [],
    writerChapters: [],
    payoutRequests: [],
    payoutProfiles: {},
    writerEarnings: {},
    checkins: { [demoUser.id]: [] },
    comments: [],
    commentLikes: [],
    ratings: [],
    categories: seedCategories.map((c) => ({ ...c })),
    workTypes: [
      { id: 'wt-novel', name: 'นิยาย', slug: 'novel', maps_to_kind: 'novel', sort_order: 1, active: false },
      { id: 'wt-manga', name: 'คอมิก / การ์ตูน', slug: 'manga', maps_to_kind: 'manga', sort_order: 1, active: true },
    ],
    banners: [],
    siteAssets: { ...SITE_ASSET_DEFAULTS },
    writerBlocks: [],
    topupCycleSettings: { ...DEFAULT_TOPUP_CYCLE_SETTINGS },
    readerRankDefs: READER_COSMETIC_RANKS.map((r) => ({ ...r })),
    writerTierDefs: WRITER_TIERS.map((t) => ({ ...t })),
    topupCycleAwards: {},
    packClaims: {},
    legalPages: {
      tos: { ...LEGAL_PAGE_DEFAULTS.tos },
      privacy: { ...LEGAL_PAGE_DEFAULTS.privacy },
      coins: { ...LEGAL_PAGE_DEFAULTS.coins },
      writer: { ...LEGAL_PAGE_DEFAULTS.writer },
      guide: { ...LEGAL_PAGE_DEFAULTS.guide },
    },
    copyrightContact: { ...COPYRIGHT_CONTACT_PLACEHOLDER },
    readerEconomy: {
      [demoUser.id]: {
        lifetime_topup: 0,
        tier_id: 'none',
        last_bonus_tier: 'none',
        cycle_progress: 0,
        cycle_mid_awarded: false,
        cycle_lifetime_bonus: 0,
        cycles_completed: 0,
        topup_deal: 'special',
        comment_frame: 'none',
      },
    },
    writerEconomy: {},
    writerTierHistory: [],
    notifications: [],
    activityLog: [],
    devices: {},
    deviceResets: {},
  };
}

/** Soft-launch: do not re-seed demo bookshelf from catalog fixtures. */
function ensureDemoBookshelf(s: MockState): MockState {
  if (true) return s;
  const demoRows = s.bookshelf.filter((b) => b.user_id === DEMO_USER_ID);
  if (demoRows.length === 0 && s.accounts['demo@example.com']) {
    s.bookshelf = [...s.bookshelf, ...demoBookshelfSeed()];
  }
  return s;
}

function normalize(parsed: Partial<MockState>): MockState {
  const base = defaultState();
  const merged: MockState = {
    ...base,
    ...parsed,
    helpReports: (parsed.helpReports ?? base.helpReports).map((r) => ({
      ...r,
      status: (r as HelpReport).status ?? 'open',
    })),
    takedownRequests: parsed.takedownRequests ?? base.takedownRequests,
    passwordResetRequests: parsed.passwordResetRequests ?? [],
    accounts: { ...base.accounts, ...(parsed.accounts ?? {}) },
    balances: { ...base.balances, ...(parsed.balances ?? {}) },
    diamondBalances: { ...base.diamondBalances, ...(parsed.diamondBalances ?? {}) },
    readerEconomy: { ...base.readerEconomy, ...(parsed.readerEconomy ?? {}) },
    autoUnlock: parsed.autoUnlock ?? {},
    writerEconomy: { ...base.writerEconomy, ...(parsed.writerEconomy ?? {}) },
    writerTierHistory: parsed.writerTierHistory ?? base.writerTierHistory ?? [],
    authorsRegistry: (parsed.authorsRegistry?.length ? parsed.authorsRegistry : base.authorsRegistry).map((a) => ({
      ...a,
      content_types: a.content_types ?? [],
      preferred_genres: a.preferred_genres ?? [],
      portfolio_url: a.portfolio_url,
      marketing_code: a.marketing_code,
    })),
    writerWorks: parsed.writerWorks?.length ? parsed.writerWorks : base.writerWorks,
    writerChapters: parsed.writerChapters?.length ? parsed.writerChapters : base.writerChapters,
    payoutRequests: parsed.payoutRequests ?? base.payoutRequests,
    payoutProfiles: { ...base.payoutProfiles, ...(parsed.payoutProfiles ?? {}) },
    writerEarnings: { ...base.writerEarnings, ...(parsed.writerEarnings ?? {}) },
    checkins: { ...base.checkins, ...(parsed.checkins ?? {}) },
    comments: parsed.comments?.length ? parsed.comments : base.comments,
    commentLikes: parsed.commentLikes ?? base.commentLikes,
    ratings: parsed.ratings ?? [],
    categories: (parsed.categories?.length ? parsed.categories : base.categories).map((c) => ({
      ...c,
      requires_adult: Boolean((c as Category).requires_adult),
    })),
    workTypes: parsed.workTypes?.length ? parsed.workTypes : base.workTypes,
    banners: parsed.banners?.length ? parsed.banners : base.banners,
    siteAssets: mergeSiteAssets(parsed.siteAssets),
    notifications: parsed.notifications ?? [],
    activityLog: parsed.activityLog?.length
      ? parsed.activityLog
      : seedActivityFromCatalog(
          parsed.writerWorks?.length ? parsed.writerWorks : base.writerWorks,
          parsed.writerChapters?.length ? parsed.writerChapters : base.writerChapters,
          parsed.authorsRegistry?.length ? parsed.authorsRegistry : base.authorsRegistry,
        ),
    devices: { ...base.devices, ...(parsed.devices ?? {}) },
    deviceResets: { ...(parsed.deviceResets ?? {}) },
    writerBlocks: parsed.writerBlocks ?? base.writerBlocks ?? [],
    topupCycleSettings: {
      ...DEFAULT_TOPUP_CYCLE_SETTINGS,
      ...(parsed.topupCycleSettings ?? {}),
    },
    readerRankDefs: (parsed.readerRankDefs?.length
      ? parsed.readerRankDefs
      : base.readerRankDefs
    ).map((r) => ({ ...r })),
    writerTierDefs: (parsed.writerTierDefs?.length
      ? parsed.writerTierDefs
      : base.writerTierDefs
    ).map((t) => ({ ...t })),
    topupCycleAwards: { ...(parsed.topupCycleAwards ?? {}) },
    packClaims: { ...(parsed.packClaims ?? {}) },
    legalPages: {
      tos: { ...LEGAL_PAGE_DEFAULTS.tos, ...(parsed.legalPages?.tos ?? {}) },
      privacy: { ...LEGAL_PAGE_DEFAULTS.privacy, ...(parsed.legalPages?.privacy ?? {}) },
      coins: { ...LEGAL_PAGE_DEFAULTS.coins, ...(parsed.legalPages?.coins ?? {}) },
      writer: { ...LEGAL_PAGE_DEFAULTS.writer, ...(parsed.legalPages?.writer ?? {}) },
      guide: { ...LEGAL_PAGE_DEFAULTS.guide, ...(parsed.legalPages?.guide ?? {}) },
    },
    copyrightContact: {
      ...COPYRIGHT_CONTACT_PLACEHOLDER,
      ...(parsed.copyrightContact ?? {}),
    },
  };
  // Keep WRITER_TIERS in sync so mock promote/fee logic sees admin create/edit/delete.
  {
    const savedIds = new Set(merged.writerTierDefs.map((t) => t.id));
    for (let i = WRITER_TIERS.length - 1; i >= 0; i -= 1) {
      if (!savedIds.has(WRITER_TIERS[i]!.id)) WRITER_TIERS.splice(i, 1);
    }
    for (const saved of merged.writerTierDefs) {
      const live = WRITER_TIERS.find((t) => t.id === saved.id);
      if (live) Object.assign(live, saved);
      else WRITER_TIERS.push({ ...saved });
    }
    WRITER_TIERS.sort((a, b) => a.level - b.level);
  }
  for (const [id, row] of Object.entries(merged.writerEarnings)) {
    merged.writerEarnings[id] = {
      pending: row.pending ?? 0,
      available: row.available ?? 0,
      reserved: row.reserved ?? 0,
      paid: row.paid ?? 0,
      unlock_count: row.unlock_count ?? 0,
      views_label: row.views_label ?? '0',
      sales_coins: row.sales_coins ?? 0,
      tip_coins: row.tip_coins ?? 0,
      platform_fee_coins: row.platform_fee_coins ?? 0,
      net_coins: row.net_coins ?? 0,
    };
  }
  for (const [userId, eco] of Object.entries(merged.writerEconomy)) {
    const nextId = normalizeWriterTierId(eco.tier_id as string);
    if (nextId !== eco.tier_id) {
      merged.writerTierHistory = [
        {
          id: `th-mig-${userId}`,
          user_id: userId,
          from_tier: normalizeWriterTierId(String(eco.tier_id)),
          to_tier: nextId,
          reason: 'migrate',
          month_key: eco.month_key || monthKeyBangkok(),
          month_sales: eco.month_sales || 0,
          note: `migrate ${String(eco.tier_id)} → ${nextId}`,
          created_at: new Date().toISOString(),
        },
        ...(merged.writerTierHistory ?? []),
      ];
    }
    merged.writerEconomy[userId] = {
      lifetime_sales: eco.lifetime_sales ?? 0,
      month_key: eco.month_key || monthKeyBangkok(),
      month_sales: eco.month_sales ?? 0,
      tier_id: nextId,
      grace_until_month: eco.grace_until_month ?? null,
    };
  }
  return ensureDemoBookshelf(merged);
}

/** รีเซ็ตอุปกรณ์ได้ 1 ครั้งทุก 90 วัน (ตรงกับ device_reset_cooldown_days ใน DB) */
const DEVICE_RESET_COOLDOWN_MS = 90 * 24 * 60 * 60 * 1000;

function load(): MockState {
  try {
    // Do not migrate old seeded keys (v4/v5) — soft-launch starts clean
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return defaultState();
    const state = normalize(JSON.parse(raw) as Partial<MockState>);
    save(state);
    return state;
  } catch {
    return defaultState();
  }
}

function save(state: MockState): void {
  localStorage.setItem(LS_KEY, JSON.stringify(state));
}

let state = typeof localStorage !== 'undefined' ? load() : defaultState();

export const mockDb = {
  works: [] as Work[],
  chapters: [] as Chapter[],
  contents: [] as { chapter_id: string; body: string }[],
  pages: [] as { chapter_id: string; page_number: number; storage_path?: string }[],
  packs: seedPacks,
  authors: [] as { id: string; display_name: string }[],
  demoPassword: DEMO_PASSWORD,

  listCategories(activeOnly = true): Category[] {
    const adultOk = Boolean(state.user?.is_adult);
    return state.categories
      .map((c) => ({ ...c, requires_adult: Boolean(c.requires_adult) }))
      .filter((c) => (activeOnly ? c.active : true))
      .filter((c) => (activeOnly && c.requires_adult ? adultOk : true))
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'th'));
  },

  listWorkTypes(activeOnly = true): WorkType[] {
    return state.workTypes
      .filter((t) => (activeOnly ? t.active : true))
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'th'));
  },

  upsertWorkType(input: {
    id?: string;
    name: string;
    slug: string;
    maps_to_kind?: 'novel' | 'manga' | null;
    sort_order: number;
    active: boolean;
  }): WorkType {
    const name = input.name.trim();
    const slug = slugify(input.slug || name, 'type');
    if (!name) throw new Error('NAME_REQUIRED');
    const dup = state.workTypes.find(
      (t) => t.slug === slug && t.id !== input.id,
    );
    if (dup) throw new Error('SLUG_TAKEN');
    if (input.id) {
      const idx = state.workTypes.findIndex((t) => t.id === input.id);
      if (idx < 0) throw new Error('NOT_FOUND');
      const next: WorkType = {
        ...state.workTypes[idx],
        name,
        slug,
        maps_to_kind: input.maps_to_kind ?? null,
        sort_order: input.sort_order,
        active: input.active,
      };
      state.workTypes[idx] = next;
      save(state);
      return next;
    }
    const created: WorkType = {
      id: uid('wt'),
      name,
      slug,
      maps_to_kind: input.maps_to_kind ?? null,
      sort_order: input.sort_order,
      active: input.active,
    };
    state.workTypes.push(created);
    save(state);
    return created;
  },

  deleteWorkType(id: string) {
    const before = state.workTypes.length;
    state.workTypes = state.workTypes.filter((t) => t.id !== id);
    if (state.workTypes.length === before) throw new Error('NOT_FOUND');
    save(state);
  },

  pushActivityLog(
    input: Omit<ActivityLogEntry, 'id' | 'at'> & { id?: string; at?: string },
  ): ActivityLogEntry {
    const row: ActivityLogEntry = {
      id: input.id ?? uid('act'),
      at: input.at ?? nowIso(),
      actor_id: input.actor_id,
      actor_name: input.actor_name,
      action: input.action,
      target_type: input.target_type,
      target_id: input.target_id,
      work_id: input.work_id,
      work_title: input.work_title,
      summary: input.summary,
    };
    state.activityLog = [row, ...state.activityLog].slice(0, 500);
    return row;
  },

  listActivityLog(params?: {
    q?: string;
    action?: ActivityAction | 'all';
    limit?: number;
  }): ActivityLogEntry[] {
    const q = params?.q?.trim().toLowerCase() ?? '';
    const action = params?.action && params.action !== 'all' ? params.action : null;
    const limit = params?.limit ?? 200;
    return state.activityLog
      .filter((e) => (action ? e.action === action : true))
      .filter((e) => {
        if (!q) return true;
        return (
          e.summary.toLowerCase().includes(q)
          || e.actor_name.toLowerCase().includes(q)
          || (e.work_title ?? '').toLowerCase().includes(q)
          || e.action.toLowerCase().includes(q)
        );
      })
      .slice(0, limit);
  },

  upsertCategory(input: {
    id?: string;
    name: string;
    slug: string;
    icon_key: CategoryIconKey;
    sort_order: number;
    active: boolean;
    requires_adult?: boolean;
  }): Category {
    const name = input.name.trim();
    const slug = input.slug.trim().toLowerCase().replace(/\s+/g, '-');
    if (!name || !slug) throw new Error('VALIDATION');
    const dup = state.categories.find(
      (c) => c.id !== input.id && (c.name === name || c.slug === slug),
    );
    if (dup) throw new Error('CONFLICT');
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    if (input.id) {
      const idx = state.categories.findIndex((c) => c.id === input.id);
      if (idx < 0) throw new Error('NOT_FOUND');
      const next: Category = {
        ...state.categories[idx],
        name,
        slug,
        icon_key: input.icon_key,
        sort_order: input.sort_order,
        active: input.active,
        requires_adult: Boolean(input.requires_adult),
      };
      state.categories[idx] = next;
      mockDb.pushActivityLog({
        actor_id: actor.id,
        actor_name: actor.name,
        action: 'category_upsert',
        target_type: 'category',
        target_id: next.id,
        summary: `แก้ไขหมวด · ${next.name}`,
      });
      save(state);
      return next;
    }
    const created: Category = {
      id: uid('cat'),
      name,
      slug,
      icon_key: input.icon_key,
      sort_order: input.sort_order,
      active: input.active,
      requires_adult: Boolean(input.requires_adult),
    };
    state.categories.push(created);
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'category_upsert',
      target_type: 'category',
      target_id: created.id,
      summary: `สร้างหมวด · ${created.name}`,
    });
    save(state);
    return created;
  },

  deleteCategory(id: string) {
    const cat = state.categories.find((c) => c.id === id);
    const before = state.categories.length;
    state.categories = state.categories.filter((c) => c.id !== id);
    if (state.categories.length === before) throw new Error('NOT_FOUND');
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'category_delete',
      target_type: 'category',
      target_id: id,
      summary: `ลบหมวด · ${cat?.name ?? id}`,
    });
    save(state);
  },

  getLegalPage(id: LegalPageId): LegalPageDoc {
    return { ...(state.legalPages[id] ?? LEGAL_PAGE_DEFAULTS[id]) };
  },

  adminListLegalPages(): LegalPageDoc[] {
    return (['tos', 'privacy', 'coins', 'writer', 'guide'] as LegalPageId[]).map((id) => this.getLegalPage(id));
  },

  adminUpsertLegalPage(input: {
    id: LegalPageId;
    title: string;
    version: string;
    effective_label: string;
    body_html: string;
  }): LegalPageDoc {
    const title = input.title.trim();
    if (!title) throw new Error('TITLE_REQUIRED');
    const next: LegalPageDoc = {
      id: input.id,
      title,
      version: (input.version || '').trim(),
      effective_label: (input.effective_label || '').trim(),
      body_html: input.body_html || '',
      updated_at: nowIso(),
    };
    state.legalPages = { ...state.legalPages, [input.id]: next };
    save(state);
    return { ...next };
  },

  getCopyrightContact() {
    return { ...state.copyrightContact };
  },

  adminUpsertCopyrightContact(input: import('../copyrightContact').CopyrightContact) {
    const agent_name = input.agent_name.trim();
    const address = input.address.trim();
    const phone = input.phone.trim();
    const email = input.email.trim();
    if (agent_name.length < 2) throw new Error('INVALID_AGENT_NAME');
    if (address.length < 8) throw new Error('INVALID_ADDRESS');
    if (phone.length < 8) throw new Error('INVALID_PHONE');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('INVALID_EMAIL');
    state.copyrightContact = { agent_name, address, phone, email, updated_at: nowIso() };
    save(state);
    return { ...state.copyrightContact };
  },

  listBanners(activeOnly = true): HeroBanner[] {
    return state.banners
      .filter((b) => (activeOnly ? b.active : true))
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, 'th'));
  },

  upsertBanner(input: {
    id?: string;
    title: string;
    alt: string;
    image_url: string;
    href: string;
    badge?: string;
    cta_label?: string;
    sort_order: number;
    active: boolean;
  }): HeroBanner {
    const title = input.title.trim();
    const image_url = input.image_url.trim();
    if (!image_url) throw new Error('VALIDATION');
    const href = input.href.trim() || '/discover';
    const alt = input.alt.trim();
    const badge = (input.badge ?? '').trim();
    const cta_label = (input.cta_label ?? '').trim();
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    const label = title || badge || 'แบนเนอร์';

    if (input.id) {
      const idx = state.banners.findIndex((b) => b.id === input.id);
      if (idx < 0) throw new Error('NOT_FOUND');
      const next: HeroBanner = {
        ...state.banners[idx],
        title,
        alt,
        image_url,
        href,
        badge,
        cta_label,
        sort_order: input.sort_order,
        active: input.active,
      };
      state.banners[idx] = next;
      mockDb.pushActivityLog({
        actor_id: actor.id,
        actor_name: actor.name,
        action: 'banner_upsert',
        target_type: 'banner',
        target_id: next.id,
        summary: `แก้ไขแบนเนอร์ · ${label}`,
      });
      save(state);
      return next;
    }

    const created: HeroBanner = {
      id: uid('banner'),
      title,
      alt,
      image_url,
      href,
      badge,
      cta_label,
      sort_order: input.sort_order,
      active: input.active,
    };
    state.banners.push(created);
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'banner_upsert',
      target_type: 'banner',
      target_id: created.id,
      summary: `สร้างแบนเนอร์ · ${label}`,
    });
    save(state);
    return created;
  },

  deleteBanner(id: string) {
    const row = state.banners.find((b) => b.id === id);
    const before = state.banners.length;
    state.banners = state.banners.filter((b) => b.id !== id);
    if (state.banners.length === before) throw new Error('NOT_FOUND');
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'banner_delete',
      target_type: 'banner',
      target_id: id,
      summary: `ลบแบนเนอร์ · ${row?.title ?? id}`,
    });
    save(state);
  },

  getSiteAssets(): SiteAssetsMap {
    return mergeSiteAssets(state.siteAssets);
  },

  updateSiteAsset(key: SiteAssetKey, imageUrl: string): SiteAssetsMap {
    const url = imageUrl.trim();
    if (!url) throw new Error('VALIDATION');
    if (!(key in SITE_ASSET_DEFAULTS)) throw new Error('VALIDATION');
    state.siteAssets = { ...mergeSiteAssets(state.siteAssets), [key]: url };
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'site_asset_update',
      target_type: 'site_asset',
      target_id: key,
      summary: `อัปเดตภาพเริ่มต้น · ${key}`,
    });
    save(state);
    return mockDb.getSiteAssets();
  },

  resetSiteAsset(key: SiteAssetKey): SiteAssetsMap {
    if (!(key in SITE_ASSET_DEFAULTS)) throw new Error('VALIDATION');
    state.siteAssets = { ...mergeSiteAssets(state.siteAssets), [key]: SITE_ASSET_DEFAULTS[key] };
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'site_asset_reset',
      target_type: 'site_asset',
      target_id: key,
      summary: `รีเซ็ตภาพเริ่มต้น · ${key}`,
    });
    save(state);
    return mockDb.getSiteAssets();
  },

  getState: () => state,
  persist: () => save(state),
  reset: () => {
    state = defaultState();
    save(state);
  },

  setUser(user: SessionUser | null) {
    state.user = user;
    save(state);
  },

  balanceOf(userId: string): number {
    return state.balances[userId] ?? 0;
  },

  goldOf(userId: string): number {
    return mockDb.balanceOf(userId);
  },

  diamondOf(userId: string): number {
    return state.diamondBalances[userId] ?? 0;
  },

  setBalance(userId: string, n: number) {
    state.balances[userId] = n;
    save(state);
  },

  setDiamond(userId: string, n: number) {
    state.diamondBalances[userId] = n;
    save(state);
  },

  walletOf(userId: string) {
    const gold = mockDb.goldOf(userId);
    const diamond = mockDb.diamondOf(userId);
    return { gold, diamond, balance: gold };
  },

  addLedger(entry: Omit<LedgerEntry, 'id' | 'created_at'> & { id?: string; created_at?: string }) {
    const full: LedgerEntry = {
      id: entry.id ?? uid('led'),
      user_id: entry.user_id ?? state.user?.id,
      created_at: entry.created_at ?? nowIso(),
      kind: entry.kind,
      amount: entry.amount,
      coins: entry.coins,
      currency: entry.currency ?? (entry.kind.startsWith('diamond') ? 'diamond' : 'gold'),
      label: entry.label,
      transaction_id: entry.transaction_id,
    };
    state.ledger = [full, ...state.ledger];
    save(state);
    return full;
  },

  signup(
    email: string,
    password: string,
    display_name: string,
    opts?: { isAdult?: boolean; birthDate?: string | null },
  ): SessionUser {
    const key = email.trim().toLowerCase();
    const existing = state.accounts[key];
    if (existing && !existing.deleted) throw new Error('EMAIL_TAKEN');
    const user: SessionUser = {
      id: existing?.user.id ?? uid('user'),
      email: key,
      display_name: display_name.trim() || key.split('@')[0],
      watermark_id: existing?.user.watermark_id ?? `wm-${Math.random().toString(36).slice(2, 10)}`,
      is_adult: Boolean(opts?.isAdult),
      birth_date: opts?.birthDate ?? null,
    };
    state.accounts[key] = { password, user };
    if (state.balances[user.id] == null) state.balances[user.id] = 0;
    if (state.diamondBalances[user.id] == null) state.diamondBalances[user.id] = 0;
    if (!state.readerEconomy[user.id]) {
      state.readerEconomy[user.id] = { lifetime_topup: 0, tier_id: 'none', last_bonus_tier: 'none' };
    }
    state.user = user;
    save(state);
    return user;
  },

  login(email: string, password: string): SessionUser {
    const key = email.trim().toLowerCase();
    const acc = state.accounts[key];
    if (!acc || acc.deleted || acc.password !== password) throw new Error('INVALID_CREDENTIALS');
    const st = acc.status ?? 'active';
    if (st === 'suspended') throw new Error('ACCOUNT_SUSPENDED');
    if (st === 'closed') throw new Error('ACCOUNT_BANNED');
    state.user = acc.user;
    save(state);
    return acc.user;
  },

  logout() {
    state.user = null;
    save(state);
  },

  registerDevice(input: {
    device_key: string;
    label: string;
    platform: string;
  }): UserDevice {
    const u = state.user;
    if (!u) throw new Error('UNAUTHORIZED');
    const key = input.device_key.trim();
    if (key.length < 8) throw new Error('INVALID_DEVICE_KEY');
    const list = [...(state.devices[u.id] ?? [])];
    const existing = list.find((d) => d.device_key === key);
    const now = nowIso();
    if (existing) {
      existing.label = input.label;
      existing.platform = input.platform;
      existing.last_seen_at = now;
      state.devices[u.id] = list;
      save(state);
      return { ...existing, is_current: true };
    }
    if (list.length >= MAX_USER_DEVICES) throw new Error('DEVICE_LIMIT');
    const row: UserDevice = {
      id: uid('dev'),
      device_key: key,
      label: input.label.slice(0, 120),
      platform: input.platform.slice(0, 80),
      last_seen_at: now,
      created_at: now,
      is_current: true,
    };
    state.devices[u.id] = [row, ...list];
    save(state);
    return row;
  },

  touchDevice(deviceKey: string): void {
    const u = state.user;
    if (!u) throw new Error('UNAUTHORIZED');
    const list = state.devices[u.id] ?? [];
    const row = list.find((d) => d.device_key === deviceKey);
    if (!row) {
      this.registerDevice({ device_key: deviceKey, label: 'Browser', platform: 'Unknown' });
      return;
    }
    row.last_seen_at = nowIso();
    state.devices[u.id] = [...list];
    save(state);
  },

  listDevices(currentKey: string): UserDevice[] {
    const u = state.user;
    if (!u) throw new Error('UNAUTHORIZED');
    return (state.devices[u.id] ?? [])
      .slice()
      .sort((a, b) => +new Date(b.last_seen_at) - +new Date(a.last_seen_at))
      .map((d) => ({ ...d, is_current: d.device_key === currentKey }));
  },

  deviceResetStatus(): { can_reset: boolean; reset_available_at: string | null } {
    const u = state.user;
    if (!u) throw new Error('UNAUTHORIZED');
    const last = state.deviceResets[u.id];
    if (!last) return { can_reset: true, reset_available_at: null };
    const avail = +new Date(last) + DEVICE_RESET_COOLDOWN_MS;
    if (avail <= Date.now()) return { can_reset: true, reset_available_at: null };
    return { can_reset: false, reset_available_at: new Date(avail).toISOString() };
  },

  /** รีเซ็ต = ออกจากทุกเครื่องอื่น (ต้องทำจากเครื่องในรายการ และยังไม่ถึง 90 วัน) */
  revokeOtherDevices(keepKey: string): { revoked_count: number; reset_available_at: string | null } {
    const u = state.user;
    if (!u) throw new Error('UNAUTHORIZED');
    const list = state.devices[u.id] ?? [];
    if (!list.some((d) => d.device_key === keepKey)) throw new Error('NOT_ON_DEVICE');
    const status = this.deviceResetStatus();
    if (!status.can_reset) throw new Error('DEVICE_RESET_COOLDOWN');
    const keep = list.filter((d) => d.device_key === keepKey);
    const revoked = list.length - keep.length;
    state.devices[u.id] = keep;
    const at = nowIso();
    state.deviceResets[u.id] = at;
    save(state);
    return {
      revoked_count: revoked,
      reset_available_at: new Date(+new Date(at) + DEVICE_RESET_COOLDOWN_MS).toISOString(),
    };
  },

  revokeCurrentDevice(deviceKey: string): void {
    const u = state.user;
    if (!u) return;
    const list = state.devices[u.id] ?? [];
    state.devices[u.id] = list.filter((d) => d.device_key !== deviceKey);
    save(state);
  },

  updateDisplayName(displayName: string): SessionUser {
    return this.updateProfile({ display_name: displayName });
  },

  updateProfile(input: {
    display_name: string;
    bio?: string | null;
    avatar_url?: string | null;
    banner_url?: string | null;
    clear_avatar?: boolean;
    clear_banner?: boolean;
    is_adult?: boolean;
  }): SessionUser {
    const u = state.user;
    if (!u) throw new Error('UNAUTHORIZED');
    const name = input.display_name.trim();
    if (!name) throw new Error('VALIDATION');
    if (name.length > 80) throw new Error('VALIDATION');
    let avatar_url = u.avatar_url ?? null;
    if (input.clear_avatar) avatar_url = null;
    else if (input.avatar_url !== undefined) avatar_url = input.avatar_url;
    let banner_url = u.banner_url ?? null;
    if (input.clear_banner) banner_url = null;
    else if (input.banner_url !== undefined) banner_url = input.banner_url;
    const next: SessionUser = {
      ...u,
      display_name: name,
      bio: input.bio === undefined ? u.bio ?? null : input.bio?.trim() || null,
      avatar_url,
      banner_url,
      is_adult: input.is_adult !== undefined ? Boolean(input.is_adult) : u.is_adult,
    };
    state.user = next;
    const key = u.email.toLowerCase();
    if (state.accounts[key]) {
      state.accounts[key] = { ...state.accounts[key], user: next };
    }
    save(state);
    return next;
  },

  deleteAccount(password: string): void {
    const u = state.user;
    if (!u) throw new Error('UNAUTHORIZED');
    const key = u.email.toLowerCase();
    const acc = state.accounts[key];
    if (!acc || acc.deleted || acc.password !== password) {
      throw new Error('INVALID_PASSWORD');
    }
    state.accounts[key] = { ...acc, deleted: true, password: '' };
    // Keep ledger/unlock history for admin demo; clear session
    state.user = null;
    save(state);
  },

  submitHelpReport(input: {
    category: string;
    subject: string;
    detail: string;
    email: string;
  }): HelpReport {
    const row: HelpReport = {
      id: uid('help'),
      category: input.category,
      subject: input.subject.trim(),
      detail: input.detail.trim(),
      email: input.email.trim().toLowerCase(),
      created_at: nowIso(),
      user_id: state.user?.id,
      status: 'open',
    };
    state.helpReports = [row, ...state.helpReports];
    save(state);
    return row;
  },

  submitTakedown(input: {
    reporter_name: string;
    reporter_email: string;
    reporter_phone?: string;
    work_url: string;
    detail: string;
    evidence?: string;
    sworn: boolean;
  }): TakedownRequest {
    const problem = takedownNoticeError(input);
    if (problem) throw new Error(problem);
    const email = input.reporter_email.trim().toLowerCase();
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const recent = state.takedownRequests.filter(
      (row) => row.reporter_email === email && Date.parse(row.created_at) > since,
    ).length;
    if (recent >= 5) throw new Error('RATE_LIMIT');
    const row: TakedownRequest = {
      id: uid('td'),
      reporter_name: input.reporter_name.trim(),
      reporter_email: email,
      reporter_phone: input.reporter_phone?.trim() || undefined,
      work_url: input.work_url.trim(),
      detail: input.detail.trim(),
      evidence: input.evidence?.trim() || undefined,
      sworn: true,
      created_at: nowIso(),
      status: 'received',
      reporter_user_id: state.user?.id,
    };
    state.takedownRequests = [row, ...state.takedownRequests];
    save(state);
    return row;
  },

  requestPasswordReset(email: string): PasswordResetRequest {
    const row: PasswordResetRequest = {
      id: uid('pwr'),
      email: email.trim().toLowerCase(),
      created_at: nowIso(),
    };
    state.passwordResetRequests = [row, ...state.passwordResetRequests];
    save(state);
    return row;
  },

  isUnlocked(userId: string | undefined, chapterId: string): boolean {
    if (!userId) return false;
    // Whole-work purchase writes unlock rows for every paid chapter that exists at purchase time (same as unlock_work).
    // Chapters published after the purchase have no row and must be paid (0115 can_read_chapter).
    return state.unlocks.some((u) => u.user_id === userId && u.chapter_id === chapterId);
  },

  hasWorkPurchase(userId: string, workId: string): boolean {
    return state.workPurchases.some((p) => p.user_id === userId && p.work_id === workId);
  },

  addUnlock(rec: UnlockRecord) {
    state.unlocks.push(rec);
    save(state);
  },

  addWorkPurchase(user_id: string, work_id: string, transaction_id: string) {
    state.workPurchases.push({ user_id, work_id, transaction_id });
    save(state);
  },

  toggleBookshelf(userId: string, workId: string): boolean {
    const i = state.bookshelf.findIndex((b) => b.user_id === userId && b.work_id === workId);
    const wi = mockDb.works.findIndex((w) => w.id === workId);
    if (i >= 0) {
      state.bookshelf.splice(i, 1);
      if (wi >= 0) {
        mockDb.works[wi] = {
          ...mockDb.works[wi],
          bookmark_count: Math.max(0, (mockDb.works[wi].bookmark_count ?? 0) - 1),
        };
      }
      save(state);
      return false;
    }
    state.bookshelf.push({ user_id: userId, work_id: workId, added_at: nowIso() });
    if (wi >= 0) {
      mockDb.works[wi] = {
        ...mockDb.works[wi],
        bookmark_count: (mockDb.works[wi].bookmark_count ?? 0) + 1,
      };
    }
    save(state);
    return true;
  },

  inBookshelf(userId: string | undefined, workId: string): boolean {
    if (!userId) return false;
    return state.bookshelf.some((b) => b.user_id === userId && b.work_id === workId);
  },

  setProgress(userId: string, workId: string, chapterId: string, position: number) {
    const i = state.progress.findIndex((p) => p.user_id === userId && p.work_id === workId);
    const row: ReadingProgress = {
      user_id: userId,
      work_id: workId,
      chapter_id: chapterId,
      position,
      updated_at: nowIso(),
    };
    if (i >= 0) state.progress[i] = row;
    else state.progress.push(row);
    save(state);
  },

  newTxId() {
    return uid('tx');
  },

  // —— Writer / Admin studio (mock) ——
  WRITER_POLICY: {
    /** ระดับ 1: writer 85% / platform 15% — อัตราจริงตาม tier ณ ตอนขาย */
    writer_share_bps: 8500,
    platform_fee_bps: 1500,
    hold_days: 0,
    minimum_payout: 200,
    /** Fee when over free monthly payout quota (admin-editable) */
    payout_extra_fee: 20,
    diamond_to_gold_rate: 1,
    /** บาทต่อ 1 Diamond (admin-editable) */
    diamond_to_baht_rate: 1,
    /** ขั้นต่ำถอนคริปโต (admin-editable) */
    crypto_minimum_payout: 3000,
    placeholder: true as const,
  },
  BANK_DOC_FIXTURE: 'bank-doc-a001-verified',

  authorForUser(userId: string | undefined): AuthorRecord | undefined {
    if (!userId) return undefined;
    return state.authorsRegistry.find((a) => a.user_id === userId);
  },

  listAuthorsRegistry() {
    return [...state.authorsRegistry];
  },

  applyAuthor(input: {
    display_name: string;
    bio?: string;
    content_types?: string[];
    preferred_genres?: string[];
    portfolio_url: string;
    marketing_code: string;
    accept_terms: boolean;
  }): AuthorRecord {
    const u = state.user;
    if (!u) throw new Error('UNAUTHORIZED');
    if (!input.accept_terms) throw new Error('TERMS_REQUIRED');
    const marketing_code = (input.marketing_code || '').trim().toUpperCase();
    if (!marketing_code) throw new Error('MARKETING_CODE_REQUIRED');
    if (!lookupWriterDealCode(marketing_code)) throw new Error('UNKNOWN_DEAL_CODE');
    if (!input.portfolio_url?.trim()) throw new Error('PORTFOLIO_REQUIRED');
    const existing = state.authorsRegistry.find((a) => a.user_id === u.id);
    if (existing && existing.status !== 'rejected') throw new Error('ALREADY_APPLIED');
    const row: AuthorRecord = {
      id: existing?.id ?? uid('a'),
      user_id: u.id,
      display_name: input.display_name.trim(),
      bio: (input.bio || '').trim(),
      content_types: [...new Set((input.content_types ?? []).map(String))],
      preferred_genres: [...new Set((input.preferred_genres ?? []).map((g) => g.trim()).filter(Boolean))],
      portfolio_url: input.portfolio_url.trim(),
      marketing_code,
      status: 'pending',
      created_at: nowIso(),
    };
    if (existing) {
      state.authorsRegistry = state.authorsRegistry.map((a) => (a.id === existing.id ? row : a));
    } else {
      state.authorsRegistry = [row, ...state.authorsRegistry];
    }
    save(state);
    return row;
  },

  upsertPayoutProfile(authorId: string, input: {
    method: 'bank' | 'crypto';
    currency: 'THB' | 'USDT';
    bank_name?: string;
    account_name: string;
    bank_account_number?: string;
    crypto_network?: string;
    crypto_address?: string;
    accept_terms: boolean;
  }): MockPayoutProfile {
    const author = state.authorsRegistry.find((a) => a.id === authorId);
    if (!author || author.status !== 'approved') throw new Error('AUTHOR_UNAVAILABLE');
    if (!input.accept_terms) throw new Error('TERMS_REQUIRED');
    const now = nowIso();
    const row: MockPayoutProfile = {
      author_id: authorId,
      method: input.method,
      currency: input.currency,
      bank_name: input.method === 'bank' ? (input.bank_name || '').trim() : null,
      account_name: input.account_name.trim(),
      bank_account_number: input.method === 'bank'
        ? (input.bank_account_number || '').replace(/\D/g, '')
        : null,
      crypto_network: input.method === 'crypto' ? (input.crypto_network || null) : null,
      crypto_address: input.method === 'crypto' ? (input.crypto_address || '').trim() : null,
      terms_accepted_at: now,
      updated_at: now,
    };
    state.payoutProfiles[authorId] = row;
    save(state);
    return row;
  },

  getPayoutProfile(authorId: string): MockPayoutProfile | undefined {
    return state.payoutProfiles[authorId];
  },

  /** Admin pen-name change; like the DB trigger, every work follows the new name. */
  setAuthorPenName(authorId: string, displayName: string): AuthorRecord {
    const i = state.authorsRegistry.findIndex((a) => a.id === authorId);
    if (i < 0) throw new Error('NOT_FOUND');
    state.authorsRegistry[i] = { ...state.authorsRegistry[i], display_name: displayName };
    state.writerWorks = state.writerWorks.map((w) => (
      w.author_id === authorId ? { ...w, author_name: displayName } : w
    ));
    save(state);
    return state.authorsRegistry[i];
  },

  setAuthorStatus(
    authorId: string,
    status: 'approved' | 'suspended' | 'rejected',
    reason?: string,
  ): AuthorRecord {
    const i = state.authorsRegistry.findIndex((a) => a.id === authorId);
    if (i < 0) throw new Error('NOT_FOUND');
    const row = state.authorsRegistry[i];
    if (row.status === 'pending') throw new Error('AUTHOR_REVIEW_CONFLICT');
    const why = (reason || '').trim() || (
      status === 'suspended'
        ? 'ระงับโดยแอดมิน · ตรวจพฤติกรรม'
        : status === 'approved'
          ? 'เปิดใช้งานอีกครั้งโดยแอดมิน'
          : 'อัปเดตสถานะโดยแอดมิน'
    );
    state.authorsRegistry[i] = {
      ...row,
      status,
      approved_at: status === 'approved'
        ? (row.approved_at || nowIso())
        : status === 'rejected'
          ? undefined
          : row.approved_at,
      reject_reason: status === 'approved' ? undefined : why,
    };
    if (status === 'suspended' || status === 'rejected') {
      for (const w of state.writerWorks) {
        if (w.author_id === authorId && w.status === 'published') {
          mockDb.setWriterWorkStatus(w.id, 'suspended');
        }
      }
    }
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'author_review',
      target_type: 'author',
      target_id: authorId,
      summary: `${status === 'suspended' ? 'ระงับ' : status === 'approved' ? 'เปิดใช้งาน' : status === 'rejected' ? 'ถอดสิทธิ์' : 'อัปเดต'}Creator · ${row.display_name}`,
    });
    save(state);
    return state.authorsRegistry[i];
  },

  revokeCreator(authorId: string, reason?: string): AuthorRecord {
    return mockDb.setAuthorStatus(
      authorId,
      'rejected',
      reason || 'ถอดสิทธิ์ Creator โดยแอดมิน · ให้สมัครใหม่ในฐานะนักอ่าน',
    );
  },

  reviewAuthor(authorId: string, decision: 'approved' | 'rejected', reason?: string) {
    const i = state.authorsRegistry.findIndex((a) => a.id === authorId);
    if (i < 0) throw new Error('NOT_FOUND');
    const row = state.authorsRegistry[i];
    state.authorsRegistry[i] = {
      ...row,
      status: decision,
      approved_at: decision === 'approved' ? nowIso() : undefined,
      reject_reason: decision === 'rejected' ? (reason || 'ไม่อนุมัติ') : undefined,
    };
    if (decision === 'approved') {
      const deal = lookupWriterDealCode(row.marketing_code) ?? lookupWriterDealCode('000');
      if (!deal) throw new Error('UNKNOWN_DEAL_CODE');
      mockDb.adminSetWriterTier(
        row.user_id,
        deal.start_tier_id,
        `รหัสแนะนำ ${deal.code} · ${deal.label}`,
        deal.lock_months,
      );
      const eco = mockDb.ensureWriterEconomy(row.user_id);
      eco.grace_until_month = monthKeyBangkok();
      state.writerEconomy[row.user_id] = eco;
    }
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'author_review',
      target_type: 'author',
      target_id: authorId,
      summary: `${decision === 'approved' ? 'อนุมัติ' : 'ปฏิเสธ'}Creator · ${row.display_name}${row.marketing_code ? ` · รหัส ${row.marketing_code}` : ''}`,
    });
    save(state);
    return state.authorsRegistry[i];
  },

  listWriterDealCodes() {
    return [...writerDealCodes].sort((a, b) => a.code.localeCompare(b.code));
  },

  upsertWriterDealCode(input: {
    code: string;
    label: string;
    start_tier_id: string;
    lock_months: number;
    active?: boolean;
    status?: WriterDealStatus;
    note?: string;
  }) {
    const code = input.code.trim().toUpperCase();
    if (!code || code.length > 40) throw new Error('INVALID_CODE');
    if (!WRITER_TIERS.some((t) => t.id === input.start_tier_id)) throw new Error('INVALID_TIER');
    const tier = input.start_tier_id as WriterTierId;
    const lock_months = Math.max(0, Math.min(36, Math.floor(input.lock_months || 0)));
    const status: WriterDealStatus = input.status
      ?? (input.active === false ? 'suspended' : 'active');
    if (code === '000' && status !== 'active') throw new Error('DEFAULT_DEAL_LOCKED');
    const next: WriterDealCode = {
      code,
      label: input.label.trim() || code,
      start_tier_id: tier,
      lock_months,
      status,
      active: status === 'active',
      note: (input.note || '').trim(),
    };
    const i = writerDealCodes.findIndex((d) => d.code === code);
    if (i >= 0) writerDealCodes[i] = next;
    else writerDealCodes = [...writerDealCodes, next];
    return next;
  },

  writerDashboard(authorId: string) {
    const author = state.authorsRegistry.find((a) => a.id === authorId);
    if (!author) throw new Error('NOT_FOUND');
    const works = state.writerWorks.filter((w) => w.author_id === authorId);
    const earnings = state.writerEarnings[authorId] ?? {
      pending: 0, available: 0, reserved: 0, paid: 0, unlock_count: 0, views_label: '0',
      sales_coins: 0, tip_coins: 0, platform_fee_coins: 0, net_coins: 0,
    };
    return {
      author_id: authorId,
      author_status: author.status,
      metrics_origin: 'mock-fixture' as const,
      works_count: works.length,
      unlock_count: earnings.unlock_count,
      earnings: {
        pending: earnings.pending,
        available: earnings.available,
        reserved: earnings.reserved,
        paid: earnings.paid,
        sales_coins: earnings.sales_coins,
        tip_coins: earnings.tip_coins,
        platform_fee_coins: earnings.platform_fee_coins,
        net_coins: earnings.net_coins,
      },
      views_label: earnings.views_label,
      policy: mockDb.WRITER_POLICY,
    };
  },

  writerSalesHistory(authorId: string, limit = 100) {
    const workIds = new Set(state.writerWorks.filter((w) => w.author_id === authorId).map((w) => w.id));
    const paid = state.unlocks.filter((u) => workIds.has(u.work_id) && !u.free);
    const rows = paid.length
      ? paid.slice(-limit).reverse().map((u, i) => {
        const work = state.writerWorks.find((w) => w.id === u.work_id);
        const ch = state.writerChapters.find((c) => c.id === u.chapter_id);
        const buyer = Object.values(state.accounts).find((a) => a.user.id === u.user_id)?.user;
        const dayOffset = i % 14;
        const created = new Date(Date.now() - dayOffset * 86400000).toISOString();
        const sale = ch?.coin_price ?? 5;
        const fee = 0.15;
        return {
          id: `sale-${u.transaction_id ?? u.chapter_id}-${u.user_id}`,
          created_at: created,
          buyer_id: u.user_id,
          buyer_name: buyer?.display_name ?? 'ผู้อ่าน',
          work_id: u.work_id,
          work_title: work?.title ?? '—',
          work_slug: (work as { slug?: string } | undefined)?.slug ?? '',
          chapter_id: u.chapter_id,
          chapter_number: ch?.number ?? 0,
          chapter_title: ch?.title ?? '',
          writer_amount: Math.round(sale * (1 - fee) * 100) / 100,
          sale_amount: sale,
        };
      })
      : (() => {
        const works = state.writerWorks.filter((w) => w.author_id === authorId);
        const earnings = state.writerEarnings[authorId];
        const n = Math.min(limit, earnings?.unlock_count ?? 0, 12);
        return Array.from({ length: n }, (_, i) => {
          const w = works[i % Math.max(works.length, 1)];
          const created = new Date(Date.now() - i * 86400000).toISOString();
          return {
            id: `mock-sale-${i}`,
            created_at: created,
            buyer_id: `buyer-${i}`,
            buyer_name: `ผู้อ่าน ${i + 1}`,
            work_id: w?.id ?? '',
            work_title: w?.title ?? 'ตัวอย่าง',
            work_slug: '',
            chapter_id: `ch-${i}`,
            chapter_number: i + 1,
            chapter_title: `ตอนที่ ${i + 1}`,
            writer_amount: 4.25,
            sale_amount: 5,
          };
        });
      })();
    return rows;
  },

  writerSalesDaily(authorId: string) {
    const sales = mockDb.writerSalesHistory(authorId, 200);
    const byDay = new Map<string, { day: string; sales_count: number; writer_amount: number }>();
    for (const s of sales) {
      const day = s.created_at.slice(0, 10);
      const cur = byDay.get(day) ?? { day, sales_count: 0, writer_amount: 0 };
      cur.sales_count += 1;
      cur.writer_amount += s.writer_amount;
      byDay.set(day, cur);
    }
    return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  },

  writerListReports(authorId: string, limit = 100) {
    const workIds = new Set(state.writerWorks.filter((w) => w.author_id === authorId).map((w) => w.id));
    return state.helpReports
      .filter((r) => {
        const detail = `${r.subject} ${r.detail}`.toLowerCase();
        return [...workIds].some((id) => detail.includes(id.toLowerCase()))
          || state.writerWorks.some((w) => w.author_id === authorId && detail.includes(w.title.toLowerCase()));
      })
      .slice(0, limit)
      .map((r) => {
        const work = state.writerWorks.find((w) => w.author_id === authorId && `${r.subject} ${r.detail}`.includes(w.title));
        return {
          id: r.id,
          reason: r.detail || r.subject,
          status: r.status,
          created_at: r.created_at,
          work_id: work?.id ?? null,
          work_title: work?.title ?? null,
          work_slug: null as string | null,
          chapter_id: null as string | null,
          chapter_number: null as number | null,
          reporter_name: r.email || 'ผู้อ่าน',
        };
      });
  },

  writerListComments(authorId: string, opts?: { status?: string; includeDeleted?: boolean; limit?: number }) {
    const works = state.writerWorks.filter((w) => w.author_id === authorId);
    const workIds = new Set(works.map((w) => w.id));
    const chapterIds = new Set(state.writerChapters.filter((c) => workIds.has(c.work_id)).map((c) => c.id));
    for (const wid of workIds) chapterIds.add(`work:${wid}`);
    const st = opts?.status && opts.status !== 'all' ? opts.status : null;
    const limit = opts?.limit ?? 100;
    return state.comments
      .filter((c) => c.chapter_id && chapterIds.has(c.chapter_id))
      .filter((c) => {
        const status = c.status ?? 'visible';
        if (opts?.includeDeleted) return !st || status === st;
        return status === (st ?? 'visible');
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit)
      .map((c) => {
        const isWork = (c.chapter_id || '').startsWith('work:');
        const workId = isWork
          ? (c.chapter_id || '').slice(5)
          : state.writerChapters.find((ch) => ch.id === c.chapter_id)?.work_id;
        const work = workId ? works.find((w) => w.id === workId) : undefined;
        const chapter = !isWork && c.chapter_id
          ? state.writerChapters.find((ch) => ch.id === c.chapter_id)
          : undefined;
        const acc = Object.values(state.accounts).find((a) => a.user.id === c.user_id);
        const status = (c.status ?? 'visible') as 'visible' | 'hidden' | 'deleted';
        return {
          id: c.id,
          body: c.body,
          status,
          created_at: c.created_at,
          user_id: c.user_id,
          display_name: acc?.user.display_name ?? c.display_name,
          avatar_url: acc?.user.avatar_url ?? c.avatar_url ?? null,
          work_id: workId ?? null,
          work_title: work?.title ?? null,
          work_slug: null as string | null,
          chapter_id: isWork ? null : (c.chapter_id ?? null),
          chapter_number: chapter?.number ?? null,
        };
      });
  },

  writerListBlocks(authorId: string) {
    return state.writerBlocks
      .filter((b) => b.author_id === authorId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((b) => {
        const acc = Object.values(state.accounts).find((a) => a.user.id === b.blocked_user_id);
        return {
          user_id: b.blocked_user_id,
          display_name: acc?.user.display_name ?? 'ผู้อ่าน',
          avatar_url: acc?.user.avatar_url ?? null,
          note: b.note ?? null,
          created_at: b.created_at,
        };
      });
  },

  writerBlockUser(authorId: string, userId: string, note?: string) {
    if (userId === state.user?.id) throw new Error('CANNOT_BLOCK_SELF');
    const i = state.writerBlocks.findIndex((b) => b.author_id === authorId && b.blocked_user_id === userId);
    const row = {
      author_id: authorId,
      blocked_user_id: userId,
      note: note ?? null,
      created_at: nowIso(),
    };
    if (i >= 0) state.writerBlocks[i] = { ...state.writerBlocks[i], note: row.note };
    else state.writerBlocks = [row, ...state.writerBlocks];
    // Hide existing visible comments on this creator's works
    const workIds = new Set(
      state.writerWorks.filter((w) => w.author_id === authorId).map((w) => w.id),
    );
    const chapterIds = new Set(
      state.writerChapters.filter((c) => workIds.has(c.work_id)).map((c) => c.id),
    );
    state.comments = state.comments.map((c) => {
      if (c.user_id !== userId || (c.status ?? 'visible') !== 'visible') return c;
      const isWork = (c.chapter_id || '').startsWith('work:');
      const wid = isWork ? (c.chapter_id || '').slice(5) : null;
      const onWork = (wid && workIds.has(wid))
        || (!isWork && c.chapter_id && chapterIds.has(c.chapter_id));
      return onWork ? { ...c, status: 'hidden' as const } : c;
    });
    save(state);
    return { user_id: userId, blocked: true };
  },

  writerUnblockUser(authorId: string, userId: string) {
    const before = state.writerBlocks.length;
    state.writerBlocks = state.writerBlocks.filter(
      (b) => !(b.author_id === authorId && b.blocked_user_id === userId),
    );
    if (state.writerBlocks.length === before) throw new Error('NOT_FOUND');
    save(state);
    return { user_id: userId, blocked: false };
  },

  listWriterWorks(authorId: string) {
    return state.writerWorks
      .filter((w) => w.author_id === authorId && !w.deleted_at)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  getWriterWork(workId: string) {
    const w = state.writerWorks.find((x) => x.id === workId);
    if (!w || w.deleted_at) return undefined;
    return w;
  },

  deleteWriterWork(workId: string, authorId: string) {
    const i = state.writerWorks.findIndex((w) => w.id === workId && w.author_id === authorId);
    if (i < 0) throw new Error('NOT_FOUND');
    const prev = state.writerWorks[i]!;
    if (prev.deleted_at) return prev;
    if (prev.status === 'suspended' || prev.status === 'takedown') throw new Error('WORK_RESTRICTED');
    const now = nowIso();
    const next: WriterWork = {
      ...prev,
      deleted_at: now,
      status: 'draft',
      updated_at: now,
    };
    state.writerWorks[i] = next;
    state.writerChapters = state.writerChapters.map((c) => (
      c.work_id === workId && c.status === 'published'
        ? { ...c, status: 'suspended' as const, updated_at: now }
        : c
    ));
    save(state);
    return next;
  },

  saveWriterWork(input: Partial<WriterWork> & { author_id: string; title: string; kind: 'novel' | 'manga' }): WriterWork {
    const now = nowIso();
    const author = state.authorsRegistry.find((a) => a.id === input.author_id);
    const actorName = authorNameOf(input.author_id, state.authorsRegistry);
    const actorId = author?.user_id ?? input.author_id;
    if (input.id) {
      const i = state.writerWorks.findIndex((w) => w.id === input.id);
      if (i < 0) throw new Error('NOT_FOUND');
      const prev = state.writerWorks[i];
      const catMeta = resolveCategoryMeta(
        state.categories,
        input.category_ids ?? prev.category_ids,
        input.category ?? prev.category,
      );
      const next: WriterWork = {
        ...prev,
        ...input,
        title: input.title.trim(),
        original_title: (input.original_title ?? prev.original_title ?? input.title).trim(),
        short_synopsis: (input.short_synopsis ?? prev.short_synopsis ?? '').trim().slice(0, 140),
        synopsis: (input.synopsis ?? prev.synopsis).trim(),
        slug: slugify(input.slug ?? prev.slug, prev.id),
        category: catMeta.category,
        category_ids: catMeta.category_ids,
        age_rating: normalizeAgeRating(input.age_rating ?? prev.age_rating ?? 'all'),
        language: input.language ?? prev.language ?? 'th',
        series_status: input.series_status ?? prev.series_status ?? 'ongoing',
        updated_at: now,
        is_example_data: true,
      };
      state.writerWorks[i] = next;
      mockDb.pushActivityLog({
        actor_id: actorId,
        actor_name: actorName,
        action: 'work_update',
        target_type: 'work',
        target_id: next.id,
        work_id: next.id,
        work_title: next.title,
        summary: `อัปเดตเรื่อง · ${next.title}`,
      });
      save(state);
      mockDb.syncReaderCatalog();
      return next;
    }
    const id = uid('ww');
    const slug = slugify(input.slug || input.title, id);
    const catMeta = resolveCategoryMeta(state.categories, input.category_ids, input.category ?? 'ทั่วไป');
    const row: WriterWork = {
      id,
      author_id: input.author_id,
      slug,
      title: input.title.trim(),
      original_title: (input.original_title ?? input.title).trim(),
      short_synopsis: (input.short_synopsis ?? '').trim().slice(0, 140),
      synopsis: (input.synopsis ?? '').trim(),
      kind: input.kind,
      category: catMeta.category,
      category_ids: catMeta.category_ids,
      age_rating: normalizeAgeRating(input.age_rating ?? 'all'),
      language: input.language ?? 'th',
      series_status: input.series_status ?? 'ongoing',
      status: input.status ?? 'pending_review',
      origin: input.origin === 'translation' ? 'translation' : 'original',
      rights_attested_at: input.rights_attested_at ?? null,
      canvas_approved_at: input.canvas_approved_at ?? null,
      price_full_work: input.price_full_work ?? null,
      free_episode_count: input.free_episode_count ?? 0,
      cover_tone: input.cover_tone ?? 'default',
      cover_url: input.cover_url ?? null,
      created_at: now,
      updated_at: now,
      is_example_data: true,
      require_phone_verify: Boolean(input.require_phone_verify),
      country_access_mode: input.country_access_mode === 'block' || input.country_access_mode === 'allow'
        ? input.country_access_mode
        : 'none',
      country_codes: input.country_codes ?? [],
    };
    state.writerWorks = [row, ...state.writerWorks];
    mockDb.pushActivityLog({
      actor_id: actorId,
      actor_name: actorName,
      action: 'work_create',
      target_type: 'work',
      target_id: row.id,
      work_id: row.id,
      work_title: row.title,
      summary: `สร้างเรื่อง · ${row.title}`,
    });
    save(state);
    mockDb.syncReaderCatalog();
    return row;
  },

  listWriterChapters(workId: string) {
    return state.writerChapters.filter((c) => c.work_id === workId).sort((a, b) => a.number - b.number);
  },

  getWriterChapter(chapterId: string) {
    return state.writerChapters.find((c) => c.id === chapterId);
  },

  saveWriterChapter(input: Partial<WriterChapter> & { work_id: string; title?: string }): WriterChapter {
    const now = nowIso();
    const rawPrice = Number(input.coin_price ?? 0);
    const coinPrice = Math.max(0, Math.round((Number.isFinite(rawPrice) ? rawPrice : 0) * 100) / 100);
    const pricing: 'free' | 'coin' = input.pricing ?? (coinPrice > 0 ? 'coin' : 'free');
    const resolvedPrice = pricing === 'coin' ? (coinPrice || Number(input.coin_price) || 0.01) : 0;
    const work = state.writerWorks.find((w) => w.id === input.work_id);
    const authorId = work?.author_id ?? '';
    const author = state.authorsRegistry.find((a) => a.id === authorId);
    const actorName = authorNameOf(authorId, state.authorsRegistry);
    const actorId = author?.user_id ?? (authorId || 'writer');
    if (input.id) {
      const i = state.writerChapters.findIndex((c) => c.id === input.id);
      if (i < 0) throw new Error('NOT_FOUND');
      const prev = state.writerChapters[i];
      const next: WriterChapter = {
        ...prev,
        ...input,
        title: (input.title ?? prev.title ?? '').trim() || `ตอนที่ ${input.number ?? prev.number}`,
        number: input.number ?? prev.number,
        pricing,
        coin_price: resolvedPrice,
        follow_free: pricing === 'coin' && !!(input.follow_free ?? prev.follow_free),
        publish_at: input.publish_at !== undefined ? input.publish_at : prev.publish_at,
        body: input.body ?? prev.body,
        page_count: input.page_count ?? prev.page_count,
        image_names: input.image_names ?? prev.image_names ?? [],
        zip_name: input.zip_name !== undefined ? input.zip_name : prev.zip_name,
        updated_at: now,
        is_example_data: true,
      };
      state.writerChapters[i] = next;
      if (next.status === 'published' && prev.status !== 'published') {
        mockDb.notifyBookshelfNewChapter(next.id);
      }
      mockDb.pushActivityLog({
        actor_id: actorId,
        actor_name: actorName,
        action: 'chapter_update',
        target_type: 'chapter',
        target_id: next.id,
        work_id: next.work_id,
        work_title: work?.title,
        summary: `อัปเดตตอนที่ ${next.number} · ${work?.title ?? next.work_id}`,
      });
      save(state);
      mockDb.syncReaderCatalog();
      return next;
    }
    const siblings = state.writerChapters.filter((c) => c.work_id === input.work_id);
    const number = input.number ?? (siblings.reduce((m, c) => Math.max(m, c.number), 0) + 1);
    const row: WriterChapter = {
      id: uid('wch'),
      work_id: input.work_id,
      number,
      title: (input.title ?? '').trim() || `ตอนที่ ${number}`,
      pricing,
      coin_price: resolvedPrice,
      follow_free: pricing === 'coin' && !!input.follow_free,
      status: input.status ?? 'draft',
      publish_at: input.publish_at ?? null,
      body: input.body ?? '',
      page_count: input.page_count ?? (input.image_names?.length ?? 0),
      image_names: input.image_names ?? [],
      zip_name: input.zip_name ?? null,
      updated_at: now,
      is_example_data: true,
    };
    state.writerChapters = [...state.writerChapters, row];
    const wi = state.writerWorks.findIndex((w) => w.id === input.work_id);
    if (wi >= 0) state.writerWorks[wi] = { ...state.writerWorks[wi], updated_at: now };
    mockDb.pushActivityLog({
      actor_id: actorId,
      actor_name: actorName,
      action: 'chapter_create',
      target_type: 'chapter',
      target_id: row.id,
      work_id: row.work_id,
      work_title: work?.title,
      summary: `สร้างตอนที่ ${row.number} · ${work?.title ?? row.work_id}`,
    });
    save(state);
    mockDb.syncReaderCatalog();
    if (row.status === 'published') mockDb.notifyBookshelfNewChapter(row.id);
    return row;
  },

  requestPayout(authorId: string, amount: number, bankDocumentId: string): PayoutRequest {
    const author = state.authorsRegistry.find((a) => a.id === authorId);
    if (!author || author.status !== 'approved') throw new Error('AUTHOR_NOT_APPROVED');
    const profile = state.payoutProfiles[authorId];
    if (!profile?.method || !profile.terms_accepted_at) throw new Error('PAYOUT_PROFILE_REQUIRED');
    const ach = mockDb.writerAchievement(author.user_id);
    const platformMin = Number(mockDb.WRITER_POLICY.minimum_payout);
    const minP = Math.max(ach.payout_min ?? platformMin, platformMin);
    const maxP = ach.payout_max;
    if (amount < minP || amount > maxP) throw new Error('PAYOUT_UNAVAILABLE');
    if (profile.method === 'crypto' && amount < Number(mockDb.WRITER_POLICY.crypto_minimum_payout)) {
      throw new Error('PAYOUT_UNAVAILABLE');
    }
    let fee = 0;
    if (ach.payouts_per_month != null && (ach.payouts_used_this_month ?? 0) >= ach.payouts_per_month) {
      fee = Math.max(0, Number(mockDb.WRITER_POLICY.payout_extra_fee));
    }
    const total = amount + fee;
    const earnings = state.writerEarnings[authorId];
    if (!earnings || total > earnings.available) throw new Error('INSUFFICIENT_AVAILABLE');
    const diamond = mockDb.diamondOf(author.user_id);
    if (diamond < total) throw new Error('INSUFFICIENT_DIAMOND');
    const tx = mockDb.newTxId();
    const row: PayoutRequest = {
      id: uid('po'),
      author_id: authorId,
      amount,
      bank_document_id: bankDocumentId,
      status: 'pending',
      created_at: nowIso(),
      transaction_id: tx,
      fee_amount: fee,
      baht_rate: Number(mockDb.WRITER_POLICY.diamond_to_baht_rate),
    };
    state.payoutRequests = [row, ...state.payoutRequests];
    earnings.available -= total;
    earnings.reserved += total;
    mockDb.setDiamond(author.user_id, diamond - total);
    mockDb.addLedger({
      user_id: author.user_id,
      kind: 'diamond_payout',
      amount: -total,
      coins: amount,
      currency: 'diamond',
      label: fee > 0
        ? `ขอถอน ${amount} Diamond + ค่าธรรมเนียม ${fee} D`
        : `ขอถอน ${amount} Diamond (ขั้นต่ำ ${mockDb.WRITER_POLICY.minimum_payout})`,
      transaction_id: tx,
    });
    save(state);
    return row;
  },

  listPayouts(authorId?: string) {
    const list = authorId ? state.payoutRequests.filter((p) => p.author_id === authorId) : state.payoutRequests;
    return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  reviewPayout(payoutId: string, decision: 'approved' | 'rejected', note?: string) {
    const i = state.payoutRequests.findIndex((p) => p.id === payoutId);
    if (i < 0) throw new Error('NOT_FOUND');
    const row = state.payoutRequests[i];
    if (row.status !== 'pending') throw new Error('INVALID_STATUS');
    const earnings = state.writerEarnings[row.author_id];
    if (decision === 'rejected' && earnings) {
      const total = row.amount + (row.fee_amount ?? 0);
      earnings.reserved = Math.max(0, earnings.reserved - total);
      earnings.available += total;
      const author = state.authorsRegistry.find((a) => a.id === row.author_id);
      if (author) {
        mockDb.setDiamond(author.user_id, mockDb.diamondOf(author.user_id) + total);
      }
    }
    state.payoutRequests[i] = {
      ...row,
      status: decision,
      reviewed_at: nowIso(),
      note: note || (decision === 'approved' ? 'อนุมัติ (mock)' : 'ปฏิเสธ (mock)'),
    };
    save(state);
    return state.payoutRequests[i];
  },

  payPayout(payoutId: string, note?: string) {
    const i = state.payoutRequests.findIndex((p) => p.id === payoutId);
    if (i < 0) throw new Error('NOT_FOUND');
    const row = state.payoutRequests[i];
    if (row.status !== 'approved' && row.status !== 'pending') throw new Error('INVALID_STATUS');
    const earnings = state.writerEarnings[row.author_id];
    const total = row.amount + (row.fee_amount ?? 0);
    if (earnings) {
      earnings.reserved = Math.max(0, earnings.reserved - total);
      earnings.paid += row.amount;
    }
    const tx = uid('tx');
    state.payoutRequests[i] = {
      ...row,
      status: 'paid',
      reviewed_at: nowIso(),
      note: note || 'จ่ายแล้ว (admin_mock_pay)',
      transaction_id: tx,
    };
    mockDb.addLedger({
      kind: 'topup',
      amount: -total,
      coins: 0,
      label: `ถอน Creator mock · ${row.author_id}`,
      transaction_id: tx,
    });
    save(state);
    return state.payoutRequests[i];
  },

  markHelpReviewed(id: string) {
    const i = state.helpReports.findIndex((r) => r.id === id);
    if (i < 0) throw new Error('NOT_FOUND');
    state.helpReports[i] = { ...state.helpReports[i], status: 'reviewed' };
    save(state);
    return state.helpReports[i];
  },

  reviewTakedown(id: string, decision: 'reviewing' | 'resolved' | 'rejected', notes?: string) {
    const i = state.takedownRequests.findIndex((r) => r.id === id);
    if (i < 0) throw new Error('NOT_FOUND');
    const row = state.takedownRequests[i];
    state.takedownRequests[i] = {
      ...row,
      status: decision,
      admin_notes: notes,
    };
    let workTitle: string | undefined;
    if (decision === 'resolved' && row.work_id) {
      const wi = state.writerWorks.findIndex((w) => w.id === row.work_id);
      if (wi >= 0) {
        state.writerWorks[wi] = { ...state.writerWorks[wi], status: 'takedown', updated_at: nowIso() };
        workTitle = state.writerWorks[wi].title;
      }
    }
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'takedown_review',
      target_type: 'takedown',
      target_id: id,
      work_id: row.work_id,
      work_title: workTitle,
      summary: `Takedown ${decision}${workTitle ? ` · ${workTitle}` : ''}`,
    });
    save(state);
    return state.takedownRequests[i];
  },

  setWriterWorkStatus(
    workId: string,
    status: WorkAdminStatus,
    actor?: { id: string; name: string },
    note?: string,
  ) {
    const i = state.writerWorks.findIndex((w) => w.id === workId);
    if (i < 0) throw new Error('NOT_FOUND');
    const prev = state.writerWorks[i];
    const now = nowIso();
    const newlyPublished: string[] = [];
    if (status === 'published') {
      state.writerChapters = state.writerChapters.map((c) => {
        if (c.work_id === workId && c.status === 'pending_review') {
          newlyPublished.push(c.id);
          return { ...c, status: 'published' as const, updated_at: now };
        }
        return c;
      });
    }
    if (status === 'draft' && prev.status === 'pending_review') {
      state.writerChapters = state.writerChapters.map((c) => (
        c.work_id === workId && c.status === 'pending_review'
          ? { ...c, status: 'draft' as const, updated_at: now }
          : c
      ));
    }
    state.writerWorks[i] = {
      ...prev,
      status,
      updated_at: now,
      canvas_approved_at: status === 'published' && (prev.origin ?? 'original') === 'original'
        ? (prev.canvas_approved_at || now)
        : prev.canvas_approved_at,
    };
    const who = actor
      ?? (state.user
        ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
        : { id: 'admin', name: 'แอดมิน' });
    const noteBit = note?.trim() ? ` · ${note.trim()}` : '';
    mockDb.pushActivityLog({
      actor_id: who.id,
      actor_name: who.name,
      action: 'work_status',
      target_type: 'work',
      target_id: workId,
      work_id: workId,
      work_title: prev.title,
      summary: `เปลี่ยนสถานะเป็น ${status} · ${prev.title}${noteBit}`,
    });
    save(state);
    mockDb.syncReaderCatalog();
    for (const chapterId of newlyPublished) {
      mockDb.notifyBookshelfNewChapter(chapterId);
    }
    return state.writerWorks[i];
  },

  syncReaderCatalog() {
    for (const w of state.writerWorks) {
      if (w.status !== 'published') continue;
      const catMeta = resolveCategoryMeta(state.categories, w.category_ids, w.category);
      const synopsis = [w.short_synopsis, w.synopsis].filter(Boolean).join('\n\n') || w.synopsis;
      const age = normalizeAgeRating(w.age_rating ?? 'all');
      const rating = age === '18' ? '18+' : 'ทั่วไป';
      const seriesStatus = w.series_status === 'completed' ? 'completed' : 'published';
      const idx = mockDb.works.findIndex((x) => x.id === w.id);
      if (idx >= 0) {
        mockDb.works[idx] = {
          ...mockDb.works[idx],
          title: w.title,
          synopsis,
          slug: w.slug,
          category: catMeta.category,
          tags: catMeta.tags,
          rating,
          age_rating: age,
          status: seriesStatus,
          kind: w.kind,
          origin: w.origin ?? 'original',
          free_episode_count: w.free_episode_count ?? mockDb.works[idx].free_episode_count,
          price_full_work: w.price_full_work,
          cover_url: w.cover_url ?? mockDb.works[idx].cover_url ?? COVER_DEFAULT,
          author_id: w.author_id,
          require_phone_verify: Boolean(w.require_phone_verify),
          country_access_mode: w.country_access_mode === 'block' || w.country_access_mode === 'allow'
            ? w.country_access_mode
            : 'none',
          country_codes: w.country_codes ?? [],
        };
      } else {
        const author = state.authorsRegistry.find((a) => a.id === w.author_id);
        mockDb.works.unshift({
          id: w.id,
          slug: w.slug,
          title: w.title,
          synopsis,
          kind: w.kind,
          origin: w.origin ?? 'original',
          category: catMeta.category,
          tags: catMeta.tags,
          rating,
          age_rating: age,
          status: seriesStatus,
          cover_tone: w.cover_tone,
          cover_url: w.cover_url ?? COVER_DEFAULT,
          author_id: w.author_id,
          author_name: author?.display_name ?? 'Creator',
          price_full_work: w.price_full_work,
          chapter_count: state.writerChapters.filter((c) => c.work_id === w.id && c.status === 'published').length,
          free_episode_count: w.free_episode_count ?? 0,
          views: 0,
          bookmark_count: 0,
          score: 0,
          rating_count: 0,
          rank_daily: 0,
          rank_weekly: 0,
          rank_monthly: 0,
          latest_at: w.updated_at,
          is_example_data: true,
          is_new: true,
          require_phone_verify: Boolean(w.require_phone_verify),
          country_access_mode: w.country_access_mode === 'block' || w.country_access_mode === 'allow'
            ? w.country_access_mode
            : 'none',
          country_codes: w.country_codes ?? [],
        });
      }
    }
    for (const c of state.writerChapters) {
      if (c.status !== 'published') continue;
      const patch: Partial<Chapter> = {
        title: c.title,
        pricing: c.pricing,
        coin_price: c.pricing === 'coin' ? c.coin_price : 0,
        follow_free: c.pricing === 'coin' && !!c.follow_free,
      };
      const idx = mockDb.chapters.findIndex((x) => x.id === c.id);
      if (idx >= 0) mockDb.chapters[idx] = { ...mockDb.chapters[idx], ...patch };
      else {
        mockDb.chapters.push({
          id: c.id,
          work_id: c.work_id,
          number: c.number,
          title: c.title,
          pricing: c.pricing,
          coin_price: patch.coin_price ?? 0,
          follow_free: patch.follow_free,
          published_at: c.updated_at,
          status: 'published',
          is_example_data: true,
        });
      }
      if (c.body) {
        const ci = mockDb.contents.findIndex((x) => x.chapter_id === c.id);
        if (ci >= 0) mockDb.contents[ci] = { chapter_id: c.id, body: c.body };
        else mockDb.contents.push({ chapter_id: c.id, body: c.body });
      }
      const work = mockDb.works.find((w) => w.id === c.work_id);
      if (work) {
        const published = mockDb.chapters.filter((ch) => ch.work_id === work.id);
        work.chapter_count = published.length;
        const latest = published.map((ch) => ch.published_at).sort().at(-1);
        if (latest) work.latest_at = latest;
      }
    }
  },

  findWork(id: string): Work | undefined {
    return mockDb.works.find((w) => w.id === id);
  },

  findChapter(id: string): Chapter | undefined {
    return mockDb.chapters.find((c) => c.id === id);
  },

  canRead(userId: string | undefined, chapterId: string): boolean {
    const chapter = mockDb.findChapter(chapterId);
    const work = chapter ? mockDb.findWork(chapter.work_id) : undefined;
    if (!chapter || !work) return false;
    // Owner preview (writer) — same idea as owns_work
    if (userId) {
      const author = mockDb.authorForUser(userId);
      if (author && work.author_id === author.id) return true;
    }
    if (chapter.pricing === 'free' || chapter.number <= work.free_episode_count) return true;
    if (userId && mockDb.isUnlocked(userId, chapterId)) return true;
    if (chapter.follow_free && userId && mockDb.inBookshelf(userId, work.id)) return true;
    return false;
  },

  checkInView(userId: string) {
    const today = bangkokToday();
    const claimed = state.checkins[userId] ?? [];
    const { y, m } = bangkokParts(today);
    return {
      month: `${y}-${String(m).padStart(2, '0')}`,
      today,
      claimed: claimed.filter((d) => d.startsWith(`${y}-${String(m).padStart(2, '0')}`)),
      claimed_today: claimed.includes(today),
      daily_coins: 0,
      month_end_coins: 0,
      days_in_month: daysInMonth(today),
      retired: true,
    };
  },

  claimCheckIn(_userId: string) {
    throw new Error('CHECKIN_RETIRED');
  },

  listComments(chapterId: string, userId?: string): ReaderComment[] {
    return state.comments
      .filter((c) => c.chapter_id === chapterId && (c.status ?? 'visible') === 'visible')
      .map((c) => {
        const acc = Object.values(state.accounts).find((a) => a.user.id === c.user_id);
        const eco = state.readerEconomy[c.user_id];
        return {
          ...c,
          display_name: acc?.user.display_name ?? c.display_name,
          avatar_url: acc?.user.avatar_url ?? c.avatar_url ?? null,
          banner_url: acc?.user.banner_url ?? null,
          profile_available: Boolean(acc && !acc.deleted),
          comment_frame: eco?.comment_frame ?? c.comment_frame ?? 'none',
          like_count: state.commentLikes.filter((l) => l.comment_id === c.id).length,
          liked_by_me: !!userId && state.commentLikes.some((l) => l.comment_id === c.id && l.user_id === userId),
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  isBlockedFromCommenting(userId: string, chapterId?: string | null, workId?: string | null): boolean {
    let authorId: string | null = null;
    if (workId) {
      const w = state.writerWorks.find((x) => x.id === workId) ?? mockDb.works.find((x) => x.id === workId);
      authorId = w && 'author_id' in w ? String((w as { author_id?: string }).author_id ?? '') || null : null;
    }
    if (!authorId && chapterId) {
      if (chapterId.startsWith('work:')) {
        const wid = chapterId.slice(5);
        const w = state.writerWorks.find((x) => x.id === wid) ?? mockDb.works.find((x) => x.id === wid);
        authorId = w && 'author_id' in w ? String((w as { author_id?: string }).author_id ?? '') || null : null;
      } else {
        const ch = state.writerChapters.find((c) => c.id === chapterId)
          ?? mockDb.chapters.find((c) => c.id === chapterId);
        const wid = ch?.work_id;
        if (wid) {
          const w = state.writerWorks.find((x) => x.id === wid) ?? mockDb.works.find((x) => x.id === wid);
          authorId = w && 'author_id' in w ? String((w as { author_id?: string }).author_id ?? '') || null : null;
        }
      }
    }
    if (!authorId) return false;
    return state.writerBlocks.some((b) => b.author_id === authorId && b.blocked_user_id === userId);
  },

  addComment(userId: string, chapterId: string, body: string): ReaderComment {
    const text = body.trim();
    if (text.length < 1 || text.length > 1000) throw new Error('VALIDATION');
    const isWorkThread = chapterId.startsWith('work:');
    if (!isWorkThread && !mockDb.canRead(userId, chapterId)) throw new Error('UNAUTHORIZED');
    if (mockDb.isBlockedFromCommenting(userId, chapterId, isWorkThread ? chapterId.slice(5) : null)) {
      throw new Error('BLOCKED');
    }
    const acc = Object.values(state.accounts).find((a) => a.user.id === userId);
    const eco = mockDb.ensureReaderEconomy(userId);
    const row: ReaderComment = {
      id: uid('cmt'),
      chapter_id: chapterId,
      user_id: userId,
      display_name: acc?.user.display_name ?? 'ผู้อ่าน',
      avatar_url: acc?.user.avatar_url ?? null,
      banner_url: acc?.user.banner_url ?? null,
      profile_available: Boolean(acc && !acc.deleted),
      comment_frame: eco.comment_frame ?? 'none',
      body: text,
      created_at: nowIso(),
      like_count: 0,
      liked_by_me: false,
      status: 'visible',
    };
    state.comments = [row, ...state.comments];
    save(state);
    return row;
  },

  listAdminComments(opts?: {
    status?: 'all' | 'visible' | 'hidden' | 'deleted';
    q?: string;
    limit?: number;
  }) {
    const st = opts?.status && opts.status !== 'all' ? opts.status : null;
    const q = opts?.q?.trim().toLowerCase() ?? '';
    const limit = opts?.limit ?? 100;
    return state.comments
      .filter((c) => (st ? (c.status ?? 'visible') === st : true))
      .filter((c) => {
        if (!q) return true;
        return (
          c.body.toLowerCase().includes(q)
          || c.display_name.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit)
      .map((c) => {
        const isWork = (c.chapter_id || '').startsWith('work:');
        const workId = isWork ? (c.chapter_id || '').slice(5) : (mockDb.chapters.find((ch) => ch.id === c.chapter_id)?.work_id
          ?? state.writerChapters.find((ch) => ch.id === c.chapter_id)?.work_id);
        const work = workId
          ? (mockDb.works.find((w) => w.id === workId) ?? state.writerWorks.find((w) => w.id === workId))
          : undefined;
        const chapter = !isWork && c.chapter_id
          ? (state.writerChapters.find((ch) => ch.id === c.chapter_id) ?? mockDb.chapters.find((ch) => ch.id === c.chapter_id))
          : undefined;
        return {
          id: c.id,
          chapter_id: isWork ? null : (c.chapter_id ?? null),
          work_id: isWork ? workId ?? null : (workId ?? null),
          user_id: c.user_id,
          display_name: c.display_name,
          body: c.body,
          status: (c.status ?? 'visible') as 'visible' | 'hidden' | 'deleted',
          created_at: c.created_at,
          moderated_at: null as string | null,
          moderate_note: null as string | null,
          work_title: work?.title ?? null,
          work_slug: work && 'slug' in work ? String((work as { slug?: string }).slug ?? '') || null : null,
          chapter_number: chapter && 'number' in chapter ? Number((chapter as { number: number }).number) : null,
          chapter_title: chapter && 'title' in chapter ? String((chapter as { title?: string }).title ?? '') || null : null,
          like_count: state.commentLikes.filter((l) => l.comment_id === c.id).length,
        };
      });
  },

  setCommentStatus(commentId: string, status: 'visible' | 'hidden' | 'deleted', note?: string) {
    const i = state.comments.findIndex((c) => c.id === commentId);
    if (i < 0) throw new Error('NOT_FOUND');
    state.comments[i] = { ...state.comments[i], status };
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'work_status',
      target_type: 'chapter',
      target_id: commentId,
      summary: `${status === 'hidden' ? 'ปิด' : status === 'deleted' ? 'ลบ' : 'เปิด'}คอมเมนต์${note ? ` · ${note}` : ''}`,
    });
    save(state);
    return { id: commentId, status };
  },

  /** คอมเมนต์โซนหน้า detail เรื่อง + คอมเมนต์รายตอนของเรื่องนั้น */
  listWorkComments(workId: string, userId?: string): ReaderComment[] {
    const chapterIds = new Set([
      `work:${workId}`,
      ...mockDb.chapters.filter((c) => c.work_id === workId).map((c) => c.id),
      ...state.writerChapters.filter((c) => c.work_id === workId).map((c) => c.id),
    ]);
    return state.comments
      .filter((c) => c.chapter_id != null && chapterIds.has(c.chapter_id) && (c.status ?? 'visible') === 'visible')
      .map((c) => {
        const acc = Object.values(state.accounts).find((a) => a.user.id === c.user_id);
        return {
          ...c,
          display_name: acc?.user.display_name ?? c.display_name,
          avatar_url: acc?.user.avatar_url ?? c.avatar_url ?? null,
          banner_url: acc?.user.banner_url ?? null,
          profile_available: Boolean(acc && !acc.deleted),
          like_count: state.commentLikes.filter((l) => l.comment_id === c.id).length,
          liked_by_me: !!userId && state.commentLikes.some((l) => l.comment_id === c.id && l.user_id === userId),
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  addWorkComment(userId: string, workId: string, body: string): ReaderComment {
    return mockDb.addComment(userId, `work:${workId}`, body);
  },

  listNotifications(userId: string): AppNotification[] {
    return state.notifications
      .filter((n) => n.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  pushNotification(row: AppNotification) {
    state.notifications.unshift(row);
  },

  unreadNotificationCount(userId: string): number {
    // TWILIGHT_COLLECTION_HIDDEN — keep badge count aligned with filterVisibleNotifications
    return state.notifications.filter((n) => n.user_id === userId && !n.read && isNotificationVisible(n)).length;
  },

  markNotificationsRead(userId: string) {
    let changed = false;
    state.notifications = state.notifications.map((n) => {
      if (n.user_id === userId && !n.read) {
        changed = true;
        return { ...n, read: true };
      }
      return n;
    });
    if (changed) save(state);
  },

  markNotificationRead(userId: string, id: string): boolean {
    const i = state.notifications.findIndex((n) => n.id === id && n.user_id === userId);
    if (i < 0) return false;
    if (!state.notifications[i].read) {
      state.notifications[i] = { ...state.notifications[i], read: true };
      save(state);
    }
    return true;
  },

  notifyUser(input: {
    user_id: string;
    kind: AppNotification['kind'];
    title: string;
    body: string;
    work_id?: string;
    chapter_id?: string;
    work_slug?: string | null;
    work_kind?: 'manga' | 'novel' | null;
    chapter_number?: number | null;
  }): AppNotification {
    const row: AppNotification = {
      id: uid('ntf'),
      user_id: input.user_id,
      kind: input.kind,
      title: input.title.trim(),
      body: input.body.trim(),
      work_id: input.work_id,
      chapter_id: input.chapter_id,
      work_slug: input.work_slug ?? null,
      work_kind: input.work_kind ?? null,
      chapter_number: input.chapter_number ?? null,
      created_at: nowIso(),
      read: false,
    };
    state.notifications = [row, ...state.notifications];
    save(state);
    return row;
  },

  /** Notify bookshelf followers when a chapter becomes published (mock mirror of DB trigger). */
  notifyBookshelfNewChapter(chapterId: string) {
    const chapter =
      state.writerChapters.find((c) => c.id === chapterId)
      ?? mockDb.chapters.find((c) => c.id === chapterId);
    if (!chapter || chapter.status !== 'published') return;
    const work =
      state.writerWorks.find((w) => w.id === chapter.work_id)
      ?? mockDb.works.find((w) => w.id === chapter.work_id);
    if (!work || (work as { status?: string }).status === 'draft') return;
    const author = state.authorsRegistry.find((a) => a.id === (work as { author_id?: string }).author_id);
    const followers = state.bookshelf.filter((b) => b.work_id === chapter.work_id);
    const title = `ตอนใหม่ · ${(work as { title?: string }).title ?? 'เรื่อง'}`;
    const body = chapter.title?.trim()
      ? `ตอนที่ ${chapter.number} · ${chapter.title}`
      : `อัปเดตตอนที่ ${chapter.number} แล้ว — แตะเพื่ออ่าน`;
    for (const b of followers) {
      if (author?.user_id && b.user_id === author.user_id) continue;
      if (state.notifications.some((n) => n.user_id === b.user_id && n.chapter_id === chapter.id && n.kind === 'new_chapter')) {
        continue;
      }
      mockDb.notifyUser({
        user_id: b.user_id,
        kind: 'new_chapter',
        title,
        body,
        work_id: chapter.work_id,
        chapter_id: chapter.id,
        work_slug: (work as { slug?: string }).slug ?? null,
        work_kind: (work as { kind?: 'manga' | 'novel' }).kind ?? 'manga',
        chapter_number: chapter.number,
      });
    }
  },

  /** แอดมินแจ้ง Creator ว่าตอนมีปัญหา */
  notifyWriterChapterIssue(input: {
    author_id: string;
    work_id: string;
    chapter_id?: string;
    message: string;
  }): AppNotification {
    const author = state.authorsRegistry.find((a) => a.id === input.author_id);
    if (!author) throw new Error('NOT_FOUND');
    const work = state.writerWorks.find((w) => w.id === input.work_id) ?? mockDb.works.find((w) => w.id === input.work_id);
    const chapter = input.chapter_id
      ? state.writerChapters.find((c) => c.id === input.chapter_id) ?? mockDb.chapters.find((c) => c.id === input.chapter_id)
      : undefined;
    const title = chapter
      ? `แจ้งปัญหาตอน · ${work?.title ?? 'เรื่อง'} ตอนที่ ${(chapter as { number?: number }).number ?? '?'}`
      : `แจ้งปัญหาเรื่อง · ${work?.title ?? 'เรื่อง'}`;
    return mockDb.notifyUser({
      user_id: author.user_id,
      kind: 'admin_chapter',
      title,
      body: input.message.trim() || 'แอดมินแจ้งว่ามีปัญหา กรุณาตรวจสอบ',
      work_id: input.work_id,
      chapter_id: input.chapter_id,
    });
  },

  toggleCommentLike(userId: string, commentId: string): ReaderComment {
    const comment = state.comments.find((c) => c.id === commentId);
    if (!comment) throw new Error('NOT_FOUND');
    const i = state.commentLikes.findIndex((l) => l.user_id === userId && l.comment_id === commentId);
    if (i >= 0) state.commentLikes.splice(i, 1);
    else state.commentLikes.push({ user_id: userId, comment_id: commentId });
    save(state);
    const threadKey = comment.chapter_id || (comment.work_id ? `work:${comment.work_id}` : '');
    if (!threadKey) throw new Error('NOT_FOUND');
    if (threadKey.startsWith('work:')) {
      return mockDb.listWorkComments(threadKey.slice(5), userId).find((c) => c.id === commentId)!;
    }
    return mockDb.listComments(threadKey, userId).find((c) => c.id === commentId)!;
  },

  myStars(userId: string | undefined, workId: string): number | null {
    if (!userId) return null;
    return state.ratings.find((r) => r.user_id === userId && r.work_id === workId)?.stars ?? null;
  },

  rateWork(userId: string, workId: string, stars: number) {
    if (stars < 1 || stars > 5) throw new Error('VALIDATION');
    const work = mockDb.findWork(workId);
    if (!work) throw new Error('NOT_FOUND');
    const prev = state.ratings.find((r) => r.user_id === userId && r.work_id === workId);
    const prevTotal = work.score * work.rating_count;
    if (prev) {
      const nextTotal = prevTotal - prev.stars + stars;
      work.score = Math.round((nextTotal / Math.max(1, work.rating_count)) * 10) / 10;
      prev.stars = stars;
    } else {
      const count = work.rating_count + 1;
      work.score = Math.round(((prevTotal + stars) / count) * 10) / 10;
      work.rating_count = count;
      state.ratings.push({ user_id: userId, work_id: workId, stars });
    }
    save(state);
    return { score: work.score, rating_count: work.rating_count, mine: stars };
  },

  pushTierHistory(entry: Omit<WriterTierHistoryEntry, 'id' | 'created_at'>) {
    const row: WriterTierHistoryEntry = {
      ...entry,
      id: uid('th'),
      created_at: new Date().toISOString(),
    };
    state.writerTierHistory = [row, ...state.writerTierHistory].slice(0, 200);
    return row;
  },

  ensureWriterEconomy(userId: string): WriterEconomyRow {
    const mk = monthKeyBangkok();
    const row = state.writerEconomy[userId];
    if (!row) {
      const created: WriterEconomyRow = {
        lifetime_sales: 0,
        month_key: mk,
        month_sales: 0,
        tier_id: 't1',
        grace_until_month: mk,
      };
      state.writerEconomy[userId] = created;
      return created;
    }
    row.tier_id = normalizeWriterTierId(row.tier_id);
    if (row.month_key !== mk) {
      const prevSales = row.month_sales;
      const from = row.tier_id;
      const locked = Boolean(row.tier_locked_until && new Date(row.tier_locked_until).getTime() > Date.now());
      const inGrace = Boolean(row.grace_until_month && row.grace_until_month >= row.month_key);
      if (!locked && !inGrace) {
        const next = evaluateWriterTierDrop(from, prevSales);
        if (next !== from) {
          mockDb.pushTierHistory({
            user_id: userId,
            from_tier: from,
            to_tier: next,
            reason: 'demote',
            month_key: row.month_key,
            month_sales: prevSales,
            note: `ยอดเดือนก่อน ${prevSales} ไม่ถึงเกณฑ์รักษา`,
          });
          row.tier_id = next;
        }
      }
      row.month_key = mk;
      row.month_sales = 0;
    }
    state.writerEconomy[userId] = row;
    return row;
  },

  ensureReaderEconomy(userId: string): ReaderEconomyRow {
    if (!state.readerEconomy[userId]) {
      state.readerEconomy[userId] = {
        lifetime_topup: 0,
        tier_id: 'none',
        last_bonus_tier: 'none',
        cycle_progress: 0,
        cycle_mid_awarded: false,
        cycle_lifetime_bonus: 0,
        cycles_completed: 0,
        topup_deal: 'special',
        comment_frame: 'none',
      };
    }
    const eco = state.readerEconomy[userId];
    if (eco.cycle_progress == null) eco.cycle_progress = 0;
    if (eco.cycle_mid_awarded == null) eco.cycle_mid_awarded = false;
    if (eco.cycle_lifetime_bonus == null) eco.cycle_lifetime_bonus = 0;
    if (eco.cycles_completed == null) eco.cycles_completed = 0;
    if (!eco.topup_deal) eco.topup_deal = 'special';
    if (!eco.comment_frame) eco.comment_frame = 'none';
    return eco;
  },

  readerRankDefs() {
    return (state.readerRankDefs ?? READER_COSMETIC_RANKS).map((r) => ({ ...r }));
  },

  readerTopupCycleStatus(userId: string) {
    const eco = mockDb.ensureReaderEconomy(userId);
    const settings = state.topupCycleSettings ?? DEFAULT_TOPUP_CYCLE_SETTINGS;
    return buildTopupCycleStatus(
      {
        progress: eco.cycle_progress ?? 0,
        mid_awarded: eco.cycle_mid_awarded ?? false,
        lifetime_topup: eco.lifetime_topup,
        lifetime_bonus_gold: eco.cycle_lifetime_bonus ?? 0,
        cycles_completed: eco.cycles_completed ?? 0,
        topup_deal: eco.topup_deal ?? 'special',
      },
      settings,
      mockDb.readerRankDefs(),
    );
  },

  applyReaderTopupCycle(userId: string, paidAmount: number, sourceTx: string) {
    const prev = state.topupCycleAwards[sourceTx];
    if (prev) {
      return { bonus_total: prev.bonus_total, replayed: true as const, awards: [] as { kind: 'mid' | 'full'; amount: number }[] };
    }
    const eco = mockDb.ensureReaderEconomy(userId);
    const settings = state.topupCycleSettings ?? DEFAULT_TOPUP_CYCLE_SETTINGS;
    const deal = eco.topup_deal ?? 'special';
    const result = applyTopupCycle(
      {
        progress: eco.cycle_progress ?? 0,
        mid_awarded: eco.cycle_mid_awarded ?? false,
        lifetime_topup: eco.lifetime_topup,
        lifetime_bonus_gold: eco.cycle_lifetime_bonus ?? 0,
        cycles_completed: eco.cycles_completed ?? 0,
        topup_deal: deal,
      },
      paidAmount,
      settings,
    );
    eco.lifetime_topup = result.lifetime_topup;
    eco.cycle_progress = result.progress;
    eco.cycle_mid_awarded = result.mid_awarded;
    eco.cycle_lifetime_bonus = result.lifetime_bonus_gold;
    eco.cycles_completed = result.cycles_completed;
    buildTopupCycleStatus(
      {
        progress: result.progress,
        mid_awarded: result.mid_awarded,
        lifetime_topup: result.lifetime_topup,
        lifetime_bonus_gold: result.lifetime_bonus_gold,
        cycles_completed: result.cycles_completed,
        topup_deal: deal,
      },
      settings,
      mockDb.readerRankDefs(),
    );
    eco.tier_id = readerTierForLifetime(eco.lifetime_topup).id;
    state.topupCycleAwards[sourceTx] = { user_id: userId, bonus_total: result.bonus_total };
    if (result.bonus_total > 0) {
      mockDb.setBalance(userId, mockDb.goldOf(userId) + result.bonus_total);
      mockDb.addLedger({
        user_id: userId,
        kind: 'topup_cycle_bonus',
        amount: result.bonus_total,
        coins: result.bonus_total,
        currency: 'gold',
        label: `โบนัสหลอดเติม +${result.bonus_total} Gold`,
        transaction_id: sourceTx,
      });
    }
    state.readerEconomy[userId] = eco;
    save(state);
    return {
      bonus_total: result.bonus_total,
      replayed: false as const,
      awards: result.awards,
      progress: result.progress,
    };
  },

  /**
   * Credit translator Diamond from a Gold spend (unlock/tip).
   * Fee ตามระดับปัจจุบันก่อนเลื่อน — ธุรกรรมถัดไปใช้อัตราใหม่หลัง promote
   */
  creditWriterSale(opts: {
    authorId: string;
    goldSpent: number;
    kind: 'sales' | 'tip';
    tx: string;
    label: string;
  }) {
    const author = state.authorsRegistry.find((a) => a.id === opts.authorId);
    const writerUserId = author?.user_id;
    const eco = writerUserId
      ? mockDb.ensureWriterEconomy(writerUserId)
      : ({
        lifetime_sales: 0,
        month_key: monthKeyBangkok(),
        month_sales: 0,
        tier_id: 't1' as WriterTierId,
      } as WriterEconomyRow);

    const feeBps = feeBpsForWriterTier(eco.tier_id);
    const fee = Math.round((opts.goldSpent * feeBps) / 10000 * 100) / 100;
    const net = opts.goldSpent - fee;

    if (writerUserId) {
      eco.lifetime_sales += opts.goldSpent;
      eco.month_sales += opts.goldSpent;
      const byMonth = writerTierForMonthSales(eco.month_sales);
      if (writerTierIndex(byMonth.id) > writerTierIndex(eco.tier_id)) {
        const from = eco.tier_id;
        eco.tier_id = byMonth.id;
        eco.grace_until_month = eco.month_key;
        mockDb.pushTierHistory({
          user_id: writerUserId,
          from_tier: from,
          to_tier: byMonth.id,
          reason: 'promote',
          month_key: eco.month_key,
          month_sales: eco.month_sales,
          note: `ยอดเดือนถึง ${eco.month_sales}`,
        });
      }
      state.writerEconomy[writerUserId] = eco;
    }

    const earnings = state.writerEarnings[opts.authorId] ?? {
      pending: 0, available: 0, reserved: 0, paid: 0, unlock_count: 0, views_label: '0',
      sales_coins: 0, tip_coins: 0, platform_fee_coins: 0, net_coins: 0,
    };
    const alreadyDrawn = Math.max(0, earnings.net_coins - earnings.available - earnings.reserved);
    if (opts.kind === 'tip') earnings.tip_coins += opts.goldSpent;
    else {
      earnings.sales_coins += opts.goldSpent;
      earnings.unlock_count += 1;
    }
    const gross = earnings.sales_coins + earnings.tip_coins;
    earnings.platform_fee_coins = Math.floor((gross * feeBps) / 10000);
    earnings.net_coins = gross - earnings.platform_fee_coins;
    earnings.available = Math.max(0, earnings.net_coins - earnings.reserved - alreadyDrawn);
    state.writerEarnings[opts.authorId] = earnings;

    if (writerUserId && net > 0) {
      const nextDiamond = mockDb.diamondOf(writerUserId) + net;
      mockDb.setDiamond(writerUserId, nextDiamond);
      mockDb.addLedger({
        user_id: writerUserId,
        kind: 'diamond_earn',
        amount: net,
        coins: net,
        currency: 'diamond',
        label: opts.label,
        transaction_id: opts.tx,
      });
    }
    save(state);
    return { fee, net, feeBps };
  },

  /** Apply paid top-up Gold + lifetime achievement bonus when crossing tiers */
  applyGoldTopup(userId: string, paidCoins: number, bonusCoins: number, tx: string) {
    const totalPack = paidCoins + bonusCoins;
    const eco = mockDb.ensureReaderEconomy(userId);
    // Pack credit first (cycle bonus applied separately; paid coins enter the tube)
    const nextPack = mockDb.goldOf(userId) + totalPack;
    mockDb.setBalance(userId, nextPack);
    mockDb.addLedger({
      user_id: userId,
      kind: 'topup',
      amount: totalPack,
      coins: totalPack,
      currency: 'gold',
      label: bonusCoins > 0
        ? `เติม ${paidCoins} Gold + โบนัสแพ็ก ${bonusCoins} (mock)`
        : `เติม ${paidCoins} Gold (mock)`,
      transaction_id: tx,
    });

    const cycle = mockDb.applyReaderTopupCycle(userId, paidCoins, tx);
    const tier = readerTierForLifetime(eco.lifetime_topup);
    eco.tier_id = tier.id;
    state.readerEconomy[userId] = eco;
    save(state);
    const gold = mockDb.goldOf(userId);
    return {
      credit: totalPack + cycle.bonus_total,
      achievementBonus: cycle.bonus_total,
      cycleBonus: cycle.bonus_total,
      gold,
      tier,
    };
  },

  convertDiamondToGold(userId: string, amount: number) {
    const n = Math.round(Number(amount) * 100) / 100;
    if (!(n >= 0.01)) throw new Error('VALIDATION');
    const rate = Number(mockDb.WRITER_POLICY.diamond_to_gold_rate ?? 1) || 1;
    const goldOut = Math.round(n * rate * 100) / 100;
    if (goldOut < 0.01) throw new Error('VALIDATION');
    const diamond = mockDb.diamondOf(userId);
    if (diamond < n) throw new Error('INSUFFICIENT_DIAMOND');
    const tx = mockDb.newTxId();
    mockDb.setDiamond(userId, diamond - n);
    mockDb.setBalance(userId, mockDb.goldOf(userId) + goldOut);
    mockDb.addLedger({
      user_id: userId,
      kind: 'diamond_to_gold',
      amount: -n,
      coins: n,
      currency: 'diamond',
      label: `แลก ${n} Diamond → ${goldOut} Gold (อัตรา ${rate})`,
      transaction_id: tx,
    });
    mockDb.addLedger({
      user_id: userId,
      kind: 'diamond_to_gold',
      amount: goldOut,
      coins: goldOut,
      currency: 'gold',
      label: `ได้รับ ${goldOut} Gold จากแลก Diamond`,
      transaction_id: tx,
    });
    const author = state.authorsRegistry.find((a) => a.user_id === userId);
    if (author) {
      const earnings = state.writerEarnings[author.id];
      if (earnings) {
        const take = Math.min(n, earnings.available);
        earnings.available -= take;
        earnings.net_coins = Math.max(0, earnings.net_coins - take);
      }
    }
    save(state);
    return {
      ...mockDb.walletOf(userId),
      transaction_id: tx,
      amount: n,
      gold_out: goldOut,
      rate,
      gold_balance: mockDb.goldOf(userId),
      diamond_available: mockDb.diamondOf(userId),
    };
  },

  readerAchievement(userId: string) {
    const eco = mockDb.ensureReaderEconomy(userId);
    const ranks = mockDb.readerRankDefs();
    const ordered = [...ranks].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    let cur = ordered[0] ?? READER_COSMETIC_RANKS[0]!;
    for (const r of ordered) {
      if (eco.lifetime_topup >= r.minLifetime) cur = r;
    }
    const next = ordered.find((r) => r.minLifetime > eco.lifetime_topup)?.minLifetime ?? null;
    const fallback = readerTierForLifetime(eco.lifetime_topup);
    return {
      lifetime_topup: eco.lifetime_topup,
      tier_id: cur.id,
      tier_label: cur.label,
      bonus_percent: cur.bonusPercent ?? fallback.bonusPercent,
      next_tier_at: next,
    };
  },

  writerAchievement(userId: string) {
    const eco = mockDb.ensureWriterEconomy(userId);
    const active = WRITER_TIERS.find((t) => t.id === eco.tier_id) ?? WRITER_TIERS[0];
    const nextPromote = nextWriterPromoteTarget(eco.tier_id);
    const author = state.authorsRegistry.find((a) => a.user_id === userId);
    const used = author
      ? state.payoutRequests.filter((p) => (
        p.author_id === author.id
        && p.status !== 'rejected'
        && monthKeyBangkok(new Date(p.created_at)) === eco.month_key
      )).length
      : 0;
    const locked = Boolean(eco.tier_locked_until && new Date(eco.tier_locked_until).getTime() > Date.now());
    return {
      lifetime_sales: eco.lifetime_sales,
      month_sales: eco.month_sales,
      month_key: eco.month_key,
      tier_id: eco.tier_id,
      tier_label: active.label,
      fee_bps: feeBpsForWriterTier(eco.tier_id),
      maintain_need: active.maintainNeed,
      promote_target: nextPromote,
      grace_until_month: eco.grace_until_month ?? null,
      in_grace: Boolean(eco.grace_until_month && eco.grace_until_month >= eco.month_key),
      tier_locked_until: eco.tier_locked_until ?? null,
      tier_locked: locked,
      payouts_per_month: active.payoutsPerMonth,
      payout_min: active.payoutMin,
      payout_max: active.payoutMax,
      payouts_used_this_month: used,
      can_promo_banner: active.canPromoBanner,
    };
  },

  listAccountsForAdmin() {
    return Object.values(state.accounts)
      .filter((a) => !a.deleted)
      .map((a) => {
        const author = state.authorsRegistry.find((x) => x.user_id === a.user.id);
        const eco = author ? mockDb.ensureWriterEconomy(a.user.id) : null;
        return {
          user: a.user,
          status: (a.status ?? 'active') as 'active' | 'suspended' | 'closed',
          gold: mockDb.goldOf(a.user.id),
          diamond: mockDb.diamondOf(a.user.id),
          author: author ?? null,
          writer_tier: eco ? mockDb.writerAchievement(a.user.id) : null,
        };
      })
      .sort((a, b) => a.user.email.localeCompare(b.user.email));
  },

  setAccountStatus(userId: string, status: 'active' | 'suspended' | 'closed', note?: string) {
    const entry = Object.entries(state.accounts).find(([, a]) => a.user.id === userId);
    if (!entry) throw new Error('NOT_FOUND');
    const [email, acc] = entry;
    if (state.user?.id === userId) throw new Error('CANNOT_MODERATE_SELF');
    state.accounts[email] = { ...acc, status };
    if (status !== 'active') {
      state.devices[userId] = [];
      if (state.user?.id === userId) state.user = null;
    }
    const actor = state.user
      ? { id: state.user.id, name: state.user.display_name || 'แอดมิน' }
      : { id: 'admin', name: 'แอดมิน' };
    mockDb.pushActivityLog({
      actor_id: actor.id,
      actor_name: actor.name,
      action: 'user_status',
      target_type: 'user',
      target_id: userId,
      summary: `${status === 'suspended' ? 'ระงับ' : status === 'closed' ? 'แบน' : 'ปลดระงับ'}บัญชี · ${acc.user.email}${note ? ` · ${note}` : ''}`,
    });
    save(state);
    return { user_id: userId, status, devices_revoked: 0 };
  },

  listCoinPacks(activeOnly = false, forUserId?: string) {
    return [...mockDb.packs]
      .filter((p) => (activeOnly ? p.active : true))
      .sort((a, b) => a.amount_thb - b.amount_thb || a.name.localeCompare(b.name))
      .map((p) => {
        const limit = p.bonus_claim_limit ?? 0;
        const key = forUserId ? `${forUserId}|${p.id}` : '';
        const used = key ? (state.packClaims[key]?.bonus_claim_count ?? 0) : 0;
        const eligible = (p.bonus_coins ?? 0) >= 0.01
          && (limit === 0 || used < limit);
        return {
          ...p,
          bonus_claim_limit: limit,
          bonus_claims_used: forUserId ? used : undefined,
          bonus_eligible: forUserId ? eligible : undefined,
        };
      });
  },

  upsertCoinPack(input: {
    id?: string | null;
    name: string;
    coins: number;
    bonus_coins: number;
    bonus_claim_limit?: number;
    amount_thb: number;
    active?: boolean;
  }) {
    const name = input.name.trim();
    if (!name || name.length > 80) throw new Error('INVALID_NAME');
    const coins = Math.round(Number(input.coins) * 100) / 100;
    const bonus = Math.round(Number(input.bonus_coins) * 100) / 100;
    const thb = Math.round(Number(input.amount_thb) * 100) / 100;
    const limit = Math.max(0, Math.floor(Number(input.bonus_claim_limit ?? 0)));
    if (!(coins >= 0.01) || coins > 1000000) throw new Error('INVALID_COINS');
    if (!(bonus >= 0) || bonus > 1000000) throw new Error('INVALID_BONUS');
    if (!(thb >= 0.01) || thb > 1000000) throw new Error('INVALID_AMOUNT');
    if (limit > 1000000) throw new Error('INVALID_BONUS_LIMIT');
    if (input.id) {
      const i = mockDb.packs.findIndex((p) => p.id === input.id);
      if (i < 0) throw new Error('NOT_FOUND');
      mockDb.packs[i] = {
        ...mockDb.packs[i],
        name,
        coins,
        bonus_coins: bonus,
        bonus_claim_limit: limit,
        amount_thb: thb,
        active: input.active !== false,
        is_example_data: false,
      };
      return mockDb.packs[i];
    }
    const row = {
      id: uid('pack'),
      name,
      coins,
      bonus_coins: bonus,
      bonus_claim_limit: limit,
      amount_thb: thb,
      active: input.active !== false,
      is_example_data: false,
    };
    mockDb.packs = [...mockDb.packs, row];
    return row;
  },

  listGoldPromoCodes() {
    return goldPromoCodes
      .map((c) => {
        const redeem_count = Object.values(goldPromoRedemptions).filter((ids) => ids.includes(c.id)).length;
        const poolMax = c.gold_per_redeem > 0 ? Math.floor(c.total_gold_limit / c.gold_per_redeem) : 0;
        const maxUsers = c.max_users ?? null;
        return {
          ...c,
          max_users: maxUsers,
          allowed_emails: c.allowed_emails ?? [],
          redeem_count,
          max_redeems: maxUsers == null ? poolMax : Math.min(poolMax, maxUsers),
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  upsertGoldPromoCode(input: {
    code: string;
    label?: string;
    gold_per_redeem: number;
    total_gold_limit: number;
    active?: boolean;
    max_users?: number | null;
    allowed_emails?: string[];
  }) {
    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,40}$/.test(code)) throw new Error('INVALID_CODE');
    const per = Math.round(Number(input.gold_per_redeem) * 100) / 100;
    const limit = Math.round(Number(input.total_gold_limit) * 100) / 100;
    if (per < 0.01) throw new Error('INVALID_GOLD_PER');
    if (limit < per) throw new Error('INVALID_TOTAL_LIMIT');
    const maxUsers = input.max_users == null || input.max_users === undefined
      ? null
      : Math.max(1, Math.floor(Number(input.max_users)));
    if (input.max_users != null && !(maxUsers! >= 1)) throw new Error('INVALID_MAX_USERS');
    const emails = [...new Set(
      (input.allowed_emails ?? [])
        .map((e) => String(e).trim().toLowerCase())
        .filter(Boolean),
    )];
    const now = nowIso();
    const i = goldPromoCodes.findIndex((c) => c.code === code);
    if (i >= 0) {
      const prev = goldPromoCodes[i];
      if (limit < prev.gold_redeemed) throw new Error('TOTAL_BELOW_REDEEMED');
      const usedCount = Object.values(goldPromoRedemptions).filter((ids) => ids.includes(prev.id)).length;
      if (maxUsers != null && maxUsers < usedCount) throw new Error('MAX_USERS_BELOW_USED');
      goldPromoCodes[i] = {
        ...prev,
        label: (input.label || '').trim() || prev.label || code,
        gold_per_redeem: per,
        total_gold_limit: limit,
        max_users: maxUsers,
        allowed_emails: emails,
        active: input.active !== false,
        updated_at: now,
      };
      return mockDb.listGoldPromoCodes().find((c) => c.code === code)!;
    }
    const row: GoldPromoCode = {
      id: uid('gpc'),
      code,
      label: (input.label || '').trim() || code,
      gold_per_redeem: per,
      total_gold_limit: limit,
      gold_redeemed: 0,
      max_users: maxUsers,
      allowed_emails: emails,
      active: input.active !== false,
      created_at: now,
      updated_at: now,
    };
    goldPromoCodes = [row, ...goldPromoCodes];
    return mockDb.listGoldPromoCodes().find((c) => c.code === code)!;
  },

  redeemGoldPromoCode(userId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const i = goldPromoCodes.findIndex((c) => c.code === code);
    if (i < 0) throw new Error('CODE_NOT_FOUND');
    const row = goldPromoCodes[i];
    if (!row.active) throw new Error('CODE_INACTIVE');
    if (row.gold_redeemed + row.gold_per_redeem > row.total_gold_limit) throw new Error('CODE_EXHAUSTED');
    const redeemCount = Object.values(goldPromoRedemptions).filter((ids) => ids.includes(row.id)).length;
    if (row.max_users != null && redeemCount >= row.max_users) throw new Error('CODE_USER_LIMIT');
    const emails = row.allowed_emails ?? [];
    if (emails.length) {
      const acc = Object.values(state.accounts).find((a) => a.user.id === userId);
      const email = (acc?.user.email || '').trim().toLowerCase();
      if (!email || !emails.includes(email)) throw new Error('CODE_NOT_ALLOWED');
    }
    const used = goldPromoRedemptions[userId] ?? [];
    if (used.includes(row.id)) throw new Error('ALREADY_REDEEMED');
    const tx = mockDb.newTxId();
    const nextBal = mockDb.goldOf(userId) + row.gold_per_redeem;
    mockDb.setBalance(userId, nextBal);
    mockDb.addLedger({
      user_id: userId,
      kind: 'promo_code',
      amount: row.gold_per_redeem,
      coins: row.gold_per_redeem,
      currency: 'gold',
      label: `แลกโค้ด ${row.code} · +${row.gold_per_redeem} Gold`,
      transaction_id: tx,
    });
    const nextRedeemed = row.gold_redeemed + row.gold_per_redeem;
    goldPromoCodes[i] = {
      ...row,
      gold_redeemed: nextRedeemed,
      active: nextRedeemed + row.gold_per_redeem <= row.total_gold_limit ? row.active : false,
      updated_at: nowIso(),
    };
    goldPromoRedemptions[userId] = [...used, row.id];
    save(state);
    return {
      code: row.code,
      gold: row.gold_per_redeem,
      transaction_id: tx,
      balance: nextBal,
    };
  },

  /** Soft-launch: admin grant counts as paid top-up into the special-deal tube (unless countCycle=false) */
  adminGrantGold(userId: string, amount: number, note: string, countCycle = true) {
    const n = Math.round(Number(amount) * 100) / 100;
    if (!(n >= 0.01) || n > 1_000_000) throw new Error('VALIDATION');
    const account = Object.values(state.accounts).find((a) => a.user.id === userId && !a.deleted);
    if (!account) throw new Error('USER_NOT_FOUND');
    const reason = note.trim() || 'แอดมินเติม Gold สำหรับทดสอบ';
    const tx = mockDb.newTxId();
    const next = mockDb.goldOf(userId) + n;
    mockDb.setBalance(userId, next);
    mockDb.addLedger({
      user_id: userId,
      kind: 'admin_grant',
      amount: n,
      coins: n,
      currency: 'gold',
      label: `แอดมินเติม +${n} Gold · ${reason}`,
      transaction_id: tx,
    });
    const cycle = countCycle
      ? mockDb.applyReaderTopupCycle(userId, n, tx)
      : { bonus_total: 0 };
    mockDb.pushActivityLog({
      actor_id: state.user?.id ?? 'admin',
      actor_name: state.user?.display_name ?? 'แอดมิน',
      action: 'admin_grant_gold',
      target_type: 'user',
      target_id: userId,
      summary: `เติม ${n} Gold ให้ ${account.user.email}${cycle.bonus_total ? ` · โบนัสหลอด +${cycle.bonus_total}` : ''}`,
    });
    save(state);
    const balance = mockDb.goldOf(userId);
    return { balance, gold: balance, transaction_id: tx, cycle_bonus: cycle.bonus_total };
  },

  softMockTopupPack(userId: string, packId: string) {
    const pack = mockDb.packs.find((p) => p.id === packId && p.active);
    if (!pack) throw new Error('PACK_NOT_FOUND');
    const paid = pack.coins;
    const packBonusConfigured = pack.bonus_coins ?? 0;
    const limit = pack.bonus_claim_limit ?? 0;
    const claimKey = `${userId}|${packId}`;
    const claims = state.packClaims[claimKey] ?? { purchase_count: 0, bonus_claim_count: 0 };
    const eligible = packBonusConfigured >= 0.01
      && (limit === 0 || claims.bonus_claim_count < limit);
    const grantBonus = eligible ? packBonusConfigured : 0;

    const tx = mockDb.newTxId();
    mockDb.setBalance(userId, mockDb.goldOf(userId) + paid);
    mockDb.addLedger({
      user_id: userId,
      kind: 'topup',
      amount: paid,
      coins: paid,
      currency: 'gold',
      label: `จำลองเติมแพ็ก CMS «${pack.name}» ${paid} Gold`,
      transaction_id: tx,
    });
    const cycle = mockDb.applyReaderTopupCycle(userId, paid, tx);
    if (grantBonus > 0) {
      const bonusTx = mockDb.newTxId();
      mockDb.setBalance(userId, mockDb.goldOf(userId) + grantBonus);
      mockDb.addLedger({
        user_id: userId,
        kind: 'topup_bonus',
        amount: grantBonus,
        coins: grantBonus,
        currency: 'gold',
        label: `โบนัสแพ็ก CMS «${pack.name}» +${grantBonus} Gold`,
        transaction_id: bonusTx,
      });
    }
    state.packClaims[claimKey] = {
      purchase_count: claims.purchase_count + 1,
      bonus_claim_count: claims.bonus_claim_count + (grantBonus > 0 ? 1 : 0),
    };
    save(state);
    const balance = mockDb.goldOf(userId);
    return {
      transaction_id: tx,
      balance,
      coins_added: paid + grantBonus + cycle.bonus_total,
      paid_coins: paid,
      pack_bonus: grantBonus,
      cycle_bonus: cycle.bonus_total,
      replayed: false,
    };
  },

  adminSetTopupDeal(userId: string, deal: TopupDeal) {
    const eco = mockDb.ensureReaderEconomy(userId);
    eco.topup_deal = deal;
    state.readerEconomy[userId] = eco;
    save(state);
    return { user_id: userId, topup_deal: deal };
  },

  adminResetTopupCycle(userId: string) {
    const eco = mockDb.ensureReaderEconomy(userId);
    eco.cycle_progress = 0;
    eco.cycle_mid_awarded = false;
    state.readerEconomy[userId] = eco;
    save(state);
    return { user_id: userId, progress: 0 };
  },

  adminTopupCycleReport() {
    const settings = state.topupCycleSettings ?? DEFAULT_TOPUP_CYCLE_SETTINGS;
    const rows = Object.values(state.readerEconomy);
    const cycles = rows.reduce((s, r) => s + (r.cycles_completed ?? 0), 0);
    const bonus = rows.reduce((s, r) => s + (r.cycle_lifetime_bonus ?? 0), 0);
    let special = 0;
    let standard = 0;
    for (const r of rows) {
      if ((r.topup_deal ?? 'special') === 'standard') standard += 1;
      else special += 1;
    }
    return {
      settings,
      cycles_completed_total: cycles,
      lifetime_bonus_gold_total: bonus,
      special_deal_users: special,
      standard_deal_users: standard,
      assumed_pg_fee_total_thb: cycles * settings.assumed_pg_fee_thb,
      assumed_margin_total_thb: cycles * settings.assumed_margin_thb,
      assumed_bonus_cost_per_cycle: settings.mid_bonus + settings.full_bonus,
      standard_commission_bps: settings.standard_commission_bps,
    };
  },

  adminListTopupCycles(limit = 100) {
    return Object.entries(state.readerEconomy)
      .map(([user_id, eco]) => {
        const account = Object.values(state.accounts).find((a) => a.user.id === user_id);
        const status = mockDb.readerTopupCycleStatus(user_id);
        return {
          user_id,
          display_name: account?.user.display_name ?? '',
          email: account?.user.email ?? '',
          topup_deal: (eco.topup_deal ?? 'special') as TopupDeal,
          progress: eco.cycle_progress ?? 0,
          mid_awarded: eco.cycle_mid_awarded ?? false,
          lifetime_topup: eco.lifetime_topup,
          lifetime_bonus_gold: eco.cycle_lifetime_bonus ?? 0,
          cycles_completed: eco.cycles_completed ?? 0,
          rank_id: status.rank_id,
          updated_at: new Date().toISOString(),
        };
      })
      .sort((a, b) => b.lifetime_topup - a.lifetime_topup)
      .slice(0, limit);
  },

  adminListNearTopupThreshold(kind: 'any' | 'near_mid' | 'near_full' = 'any') {
    return Object.keys(state.readerEconomy)
      .map((id) => {
        const st = mockDb.readerTopupCycleStatus(id);
        if (st.topup_deal !== 'special') return null;
        let signal: string | null = null;
        if (st.near_mid) signal = 'near_mid';
        else if (st.near_full) signal = 'near_full';
        if (!signal) return null;
        if (kind !== 'any' && signal !== kind) return null;
        const account = Object.values(state.accounts).find((a) => a.user.id === id);
        return {
          user_id: id,
          display_name: account?.user.display_name ?? '',
          email: account?.user.email ?? '',
          progress: st.progress,
          mid_awarded: st.mid_awarded,
          signal,
        };
      })
      .filter(Boolean) as Array<{
        user_id: string;
        display_name: string;
        email: string;
        progress: number;
        mid_awarded: boolean;
        signal: string;
      }>;
  },

  lastReadAt(userId: string): string | null {
    const times = state.progress
      .filter((p) => p.user_id === userId)
      .map((p) => p.updated_at)
      .filter(Boolean);
    if (!times.length) return null;
    return times.sort((a, b) => b.localeCompare(a))[0] ?? null;
  },

  adminSetProfileCrm(userId: string, input: { notes?: string; tags?: string[] }) {
    const eco = mockDb.ensureReaderEconomy(userId);
    if (input.notes != null) {
      if (input.notes.length > 4000) throw new Error('NOTES_TOO_LONG');
      eco.crm_notes = input.notes;
    }
    if (input.tags) {
      eco.crm_tags = [...new Set(
        input.tags
          .map((t) => t.trim().toLowerCase())
          .filter((t) => /^[a-z0-9_]{1,40}$/.test(t)),
      )];
    }
    state.readerEconomy[userId] = eco;
    save(state);
    return {
      user_id: userId,
      crm_notes: eco.crm_notes ?? '',
      crm_tags: eco.crm_tags ?? [],
    };
  },

  adminSetProfileCosmetics(userId: string, input: {
    avatar_url?: string | null;
    comment_frame?: string | null;
    author_banner_url?: string | null;
  }) {
    const entry = Object.entries(state.accounts).find(([, a]) => a.user.id === userId);
    if (!entry) throw new Error('NOT_FOUND');
    const [email, acc] = entry;
    const frame = (input.comment_frame ?? 'none').trim() || 'none';
    if (!['none', 'bronze', 'silver', 'gold', 'platinum'].includes(frame)) {
      throw new Error('INVALID_FRAME');
    }
    const avatar = input.avatar_url?.trim() || null;
    const banner = input.author_banner_url?.trim() || null;
    state.accounts[email] = {
      ...acc,
      user: { ...acc.user, avatar_url: avatar },
    };
    if (state.user?.id === userId) {
      state.user = { ...state.user, avatar_url: avatar };
    }
    const eco = mockDb.ensureReaderEconomy(userId);
    eco.comment_frame = frame;
    state.readerEconomy[userId] = eco;
    const authorIdx = state.authorsRegistry.findIndex((a) => a.user_id === userId);
    if (authorIdx >= 0) {
      state.authorsRegistry[authorIdx] = {
        ...state.authorsRegistry[authorIdx]!,
        banner_url: banner,
        banner_path: null,
      };
    }
    save(state);
    return {
      user_id: userId,
      avatar_url: avatar,
      comment_frame: frame,
      author_banner_url: authorIdx >= 0 ? banner : null,
    };
  },

  adminNotifyReader(userId: string, title: string, body: string) {
    const acc = Object.values(state.accounts).find((a) => a.user.id === userId);
    if (!acc) throw new Error('NOT_FOUND');
    const t = title.trim();
    const b = body.trim();
    if (!t || t.length > 200) throw new Error('INVALID_TITLE');
    if (!b || b.length > 2000) throw new Error('INVALID_BODY');
    const n = mockDb.notifyUser({
      user_id: userId,
      kind: 'system',
      title: t,
      body: b,
    });
    return {
      id: n.id,
      user_id: n.user_id,
      title: n.title,
      body: n.body,
    };
  },

  adminCrmIssueWinbackCode(userId: string, gold = 20, label?: string, notify = true) {
    const acc = Object.values(state.accounts).find((a) => a.user.id === userId);
    if (!acc) throw new Error('NOT_FOUND');
    const email = acc.user.email.trim().toLowerCase();
    if (!email) throw new Error('EMAIL_REQUIRED');
    const g = Math.round(Number(gold) * 100) / 100;
    if (!(g >= 0.01 && g <= 10000)) throw new Error('INVALID_GOLD');
    const code = `WB${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    mockDb.upsertGoldPromoCode({
      code,
      label: (label || '').trim() || `Win-back ${g} G`,
      gold_per_redeem: g,
      total_gold_limit: g,
      active: true,
      max_users: 1,
      allowed_emails: [email],
    });
    if (notify) {
      mockDb.adminNotifyReader(
        userId,
        'ของขวัญ Gold สำหรับคุณ',
        `ใช้โค้ด ${code} ที่กระเป๋าเพื่อรับ ${g} Gold (ใช้ได้เฉพาะบัญชีนี้ · ครั้งเดียว)`,
      );
    }
    mockDb.adminSetProfileCrm(userId, {
      tags: [...new Set([...(mockDb.ensureReaderEconomy(userId).crm_tags ?? []), 'winback'])],
    });
    return { user_id: userId, email, code, gold: g };
  },

  adminListReaderCrmCohort(
    kind: string,
    days = 14,
    limit = 100,
    minGold = 100,
  ) {
    const cutoff = Date.now() - Math.max(1, Math.min(days, 365)) * 86400000;
    const lim = Math.max(1, Math.min(limit, 500));

    if (kind === 'near_mid' || kind === 'near_full' || kind === 'near_any') {
      const nearKind = kind === 'near_any' ? 'any' : kind;
      return mockDb.adminListNearTopupThreshold(nearKind as 'any' | 'near_mid' | 'near_full')
        .slice(0, lim)
        .map((n) => {
          const eco = mockDb.ensureReaderEconomy(n.user_id);
          const last = mockDb.lastReadAt(n.user_id);
          return {
            user_id: n.user_id,
            display_name: n.display_name,
            email: n.email,
            status: 'active',
            gold: mockDb.goldOf(n.user_id),
            signal: n.signal,
            last_read_at: last,
            lifetime_topup: eco.lifetime_topup ?? 0,
            cycle_progress: n.progress,
            crm_tags: eco.crm_tags ?? [],
            crm_notes: eco.crm_notes ?? '',
            detail: `หลอด ${n.progress}`,
          };
        });
    }

    const rows = Object.values(state.accounts)
      .filter((a) => !a.deleted && (a.status ?? 'active') === 'active')
      .map((a) => {
        const id = a.user.id;
        const eco = mockDb.ensureReaderEconomy(id);
        const last = mockDb.lastReadAt(id);
        const lastMs = last ? Date.parse(last) : null;
        const inactive = lastMs == null || lastMs < cutoff;
        const hasShelf = state.bookshelf.some((b) => b.user_id === id);
        const hasProgress = state.progress.some((p) => p.user_id === id);
        const unlockedWorks = new Set(
          state.unlocks.filter((u) => u.user_id === id).map((u) => u.work_id),
        );
        const readWorks = new Set(
          state.progress.filter((p) => p.user_id === id).map((p) => p.work_id),
        );
        const hasUnlockedUnread = [...unlockedWorks].some((w) => !readWorks.has(w));
        const gold = mockDb.goldOf(id);
        const lifetime = eco.lifetime_topup ?? 0;
        const cycles = eco.cycles_completed ?? 0;

        let match = false;
        if (kind === 'inactive') match = inactive;
        else if (kind === 'never_topup') match = lifetime < 0.01;
        else if (kind === 'one_and_done') match = lifetime >= 0.01 && cycles === 0 && inactive;
        else if (kind === 'gold_idle') match = gold >= minGold && inactive;
        else if (kind === 'stalled') match = (hasShelf || hasProgress) && inactive;
        else if (kind === 'unlocked_unread') match = hasUnlockedUnread;

        if (!match) return null;
        return {
          user_id: id,
          display_name: a.user.display_name,
          email: a.user.email,
          status: a.status ?? 'active',
          gold,
          signal: kind,
          last_read_at: last,
          lifetime_topup: lifetime,
          cycle_progress: eco.cycle_progress ?? 0,
          crm_tags: eco.crm_tags ?? [],
          crm_notes: eco.crm_notes ?? '',
          detail: last ? `อ่านล่าสุด ${last.slice(0, 10)}` : 'ไม่เคยอ่าน',
        };
      })
      .filter(Boolean) as Array<{
        user_id: string;
        display_name: string;
        email: string;
        status: string;
        gold: number;
        signal: string;
        last_read_at: string | null;
        lifetime_topup: number;
        cycle_progress: number;
        crm_tags: string[];
        crm_notes: string;
        detail: string;
      }>;

    return rows
      .sort((a, b) => {
        if (!a.last_read_at && b.last_read_at) return -1;
        if (a.last_read_at && !b.last_read_at) return 1;
        if (a.last_read_at && b.last_read_at) return a.last_read_at.localeCompare(b.last_read_at);
        return b.gold - a.gold;
      })
      .slice(0, lim);
  },

  adminUpdateTopupCycleSettings(patch: Partial<TopupCycleSettings>) {
    state.topupCycleSettings = {
      ...(state.topupCycleSettings ?? DEFAULT_TOPUP_CYCLE_SETTINGS),
      ...patch,
    };
    if (state.topupCycleSettings.full_threshold <= state.topupCycleSettings.mid_threshold) {
      throw new Error('INVALID_THRESHOLDS');
    }
    save(state);
    return state.topupCycleSettings;
  },

  adminGetPayoutPlatformSettings() {
    return {
      minimum_payout: Number(mockDb.WRITER_POLICY.minimum_payout),
      crypto_minimum_payout: Number(mockDb.WRITER_POLICY.crypto_minimum_payout),
      payout_extra_fee: Number(mockDb.WRITER_POLICY.payout_extra_fee),
      hold_days: Number(mockDb.WRITER_POLICY.hold_days),
      diamond_to_gold_rate: Number(mockDb.WRITER_POLICY.diamond_to_gold_rate),
      diamond_to_baht_rate: Number(mockDb.WRITER_POLICY.diamond_to_baht_rate),
    };
  },

  adminUpdatePayoutPlatformSettings(input: {
    minimum_payout?: number;
    payout_extra_fee?: number;
    hold_days?: number;
    diamond_to_gold_rate?: number;
    diamond_to_baht_rate?: number;
    crypto_minimum_payout?: number;
  }) {
    const cryptoMin = input.crypto_minimum_payout ?? mockDb.WRITER_POLICY.crypto_minimum_payout;
    const baht = input.diamond_to_baht_rate ?? mockDb.WRITER_POLICY.diamond_to_baht_rate;
    const minP = input.minimum_payout ?? mockDb.WRITER_POLICY.minimum_payout;
    const fee = input.payout_extra_fee ?? mockDb.WRITER_POLICY.payout_extra_fee;
    const hold = input.hold_days ?? mockDb.WRITER_POLICY.hold_days;
    const rate = input.diamond_to_gold_rate ?? mockDb.WRITER_POLICY.diamond_to_gold_rate;
    if (!(minP >= 0.01) || !Number.isFinite(minP)) throw new Error('INVALID_MINIMUM_PAYOUT');
    if (!(fee >= 0) || !Number.isFinite(fee)) throw new Error('INVALID_PAYOUT_EXTRA_FEE');
    if (!Number.isInteger(hold) || hold < 0 || hold > 365) throw new Error('INVALID_HOLD_DAYS');
    if (!(rate > 0) || rate > 1000 || !Number.isFinite(rate)) throw new Error('INVALID_DIAMOND_TO_GOLD_RATE');
    if (!(baht > 0) || baht > 100000 || !Number.isFinite(baht)) throw new Error('INVALID_DIAMOND_TO_BAHT_RATE');
    if (!(cryptoMin >= 0.01) || !Number.isFinite(cryptoMin)) throw new Error('INVALID_CRYPTO_MINIMUM_PAYOUT');
    mockDb.WRITER_POLICY.crypto_minimum_payout = Math.round(Number(cryptoMin) * 100) / 100;
    mockDb.WRITER_POLICY.diamond_to_baht_rate = Math.round(Number(baht) * 1e6) / 1e6;
    mockDb.WRITER_POLICY.minimum_payout = Math.round(Number(minP) * 100) / 100;
    mockDb.WRITER_POLICY.payout_extra_fee = Math.round(Number(fee) * 100) / 100;
    mockDb.WRITER_POLICY.hold_days = Math.floor(Number(hold));
    mockDb.WRITER_POLICY.diamond_to_gold_rate = Math.round(Number(rate) * 1e6) / 1e6;
    save(state);
    return mockDb.adminGetPayoutPlatformSettings();
  },

  listWriterTierDefs() {
    const defs = (state.writerTierDefs?.length ? state.writerTierDefs : WRITER_TIERS)
      .map((t) => ({ ...t }))
      .sort((a, b) => a.level - b.level);
    return defs.map((t) => ({
      id: t.id,
      label: t.label,
      level: t.level,
      promote_target: t.promoteTarget,
      maintain_need: t.maintainNeed,
      fee_bps: t.feeBps,
      payouts_per_month: t.payoutsPerMonth,
      payout_min: t.payoutMin,
      payout_max: t.payoutMax,
      can_promo_banner: t.canPromoBanner,
    }));
  },

  adminUpsertWriterTierDef(input: {
    id: string;
    label: string;
    promote_target: number;
    maintain_need: number;
    fee_bps: number;
    payouts_per_month?: number | null;
    payout_min?: number;
    payout_max?: number;
    can_promo_banner?: boolean;
  }) {
    if (!input.label.trim()) throw new Error('LABEL_REQUIRED');
    if (input.fee_bps < 0 || input.fee_bps > 10000) throw new Error('INVALID_FEE_BPS');
    if (input.promote_target < 0 || input.maintain_need < 0) throw new Error('INVALID_TARGETS');
    if (input.payouts_per_month != null && input.payouts_per_month < 1) {
      throw new Error('INVALID_PAYOUTS_PER_MONTH');
    }
    const defs = (state.writerTierDefs?.length ? state.writerTierDefs : WRITER_TIERS.map((t) => ({ ...t })));
    const idx = defs.findIndex((t) => t.id === input.id);
    if (idx < 0) throw new Error('TIER_NOT_FOUND');
    const cur = defs[idx]!;
    const pmin = input.payout_min ?? cur.payoutMin;
    const pmax = input.payout_max ?? cur.payoutMax;
    if (pmin < 0 || pmax < pmin) throw new Error('INVALID_PAYOUT_RANGE');
    const next = {
      ...cur,
      label: input.label.trim(),
      promoteTarget: Math.floor(input.promote_target),
      maintainNeed: Math.floor(input.maintain_need),
      feeBps: Math.floor(input.fee_bps),
      payoutsPerMonth: input.payouts_per_month == null ? null : Math.floor(input.payouts_per_month),
      payoutMin: Math.floor(pmin),
      payoutMax: Math.floor(pmax),
      canPromoBanner: input.can_promo_banner ?? cur.canPromoBanner,
    };
    defs[idx] = next;
    state.writerTierDefs = defs;
    const live = WRITER_TIERS.find((t) => t.id === next.id);
    if (live) Object.assign(live, next);
    else WRITER_TIERS.push({ ...next });
    WRITER_TIERS.sort((a, b) => a.level - b.level);
    save(state);
    return {
      id: next.id,
      label: next.label,
      level: next.level,
      promote_target: next.promoteTarget,
      maintain_need: next.maintainNeed,
      fee_bps: next.feeBps,
      payouts_per_month: next.payoutsPerMonth,
      payout_min: next.payoutMin,
      payout_max: next.payoutMax,
      can_promo_banner: next.canPromoBanner,
    };
  },

  adminCreateWriterTierDef(input?: {
    label?: string;
    fee_bps?: number;
    promote_target?: number;
    maintain_need?: number;
    payouts_per_month?: number | null;
    payout_min?: number;
    payout_max?: number;
    can_promo_banner?: boolean;
  }) {
    const defs = (state.writerTierDefs?.length ? state.writerTierDefs : WRITER_TIERS.map((t) => ({ ...t })));
    const nextLevel = Math.max(0, ...defs.map((t) => t.level)) + 1;
    if (nextLevel > 99) throw new Error('TIER_LIMIT');
    let newId = `t${nextLevel}`;
    if (defs.some((t) => t.id === newId)) {
      newId = `t${nextLevel}_${Math.random().toString(36).slice(2, 8)}`;
    }
    const fee = input?.fee_bps ?? 1000;
    if (fee < 0 || fee > 10000) throw new Error('INVALID_FEE_BPS');
    const promo = input?.promote_target
      ?? (Math.max(0, ...defs.map((t) => t.promoteTarget)) + 50_000);
    const maintain = input?.maintain_need ?? Math.max(Math.floor(promo / 10), 0);
    if (promo < 0 || maintain < 0) throw new Error('INVALID_TARGETS');
    if (input?.payouts_per_month != null && input.payouts_per_month < 1) {
      throw new Error('INVALID_PAYOUTS_PER_MONTH');
    }
    const pmin = input?.payout_min ?? 200;
    const pmax = input?.payout_max ?? 20_000;
    if (pmin < 0 || pmax < pmin) throw new Error('INVALID_PAYOUT_RANGE');
    const next = {
      id: newId,
      label: (input?.label?.trim() || `ระดับ ${nextLevel}`),
      level: nextLevel,
      promoteTarget: Math.floor(promo),
      maintainNeed: Math.floor(maintain),
      feeBps: Math.floor(fee),
      payoutsPerMonth: input?.payouts_per_month == null
        ? null
        : Math.floor(input.payouts_per_month),
      payoutMin: Math.floor(pmin),
      payoutMax: Math.floor(pmax),
      canPromoBanner: input?.can_promo_banner ?? false,
    };
    defs.push(next);
    defs.sort((a, b) => a.level - b.level);
    state.writerTierDefs = defs;
    if (!WRITER_TIERS.some((t) => t.id === next.id)) WRITER_TIERS.push({ ...next });
    WRITER_TIERS.sort((a, b) => a.level - b.level);
    save(state);
    return {
      id: next.id,
      label: next.label,
      level: next.level,
      promote_target: next.promoteTarget,
      maintain_need: next.maintainNeed,
      fee_bps: next.feeBps,
      payouts_per_month: next.payoutsPerMonth,
      payout_min: next.payoutMin,
      payout_max: next.payoutMax,
      can_promo_banner: next.canPromoBanner,
    };
  },

  adminDeleteWriterTierDef(id: string) {
    if (!id) throw new Error('INVALID_TIER_ID');
    if (id === 't1') throw new Error('BASE_TIER_LOCKED');
    const defs = (state.writerTierDefs?.length ? state.writerTierDefs : WRITER_TIERS.map((t) => ({ ...t })));
    if (defs.length <= 1) throw new Error('LAST_TIER');
    const idx = defs.findIndex((t) => t.id === id);
    if (idx < 0) throw new Error('TIER_NOT_FOUND');
    const authorsUsing = Object.values(state.writerEconomy ?? {}).filter((e) => e.tier_id === id).length;
    if (authorsUsing > 0) throw new Error('TIER_IN_USE_AUTHORS');
    const dealsUsing = mockDb.listWriterDealCodes().filter((d) => d.start_tier_id === id).length;
    if (dealsUsing > 0) throw new Error('TIER_IN_USE_DEALS');
    const histUsing = (state.writerTierHistory ?? []).filter(
      (h) => h.from_tier === id || h.to_tier === id,
    ).length;
    if (histUsing > 0) throw new Error('TIER_IN_USE_HISTORY');
    defs.splice(idx, 1);
    state.writerTierDefs = defs;
    const liveIdx = WRITER_TIERS.findIndex((t) => t.id === id);
    if (liveIdx >= 0) WRITER_TIERS.splice(liveIdx, 1);
    save(state);
    return { deleted: true, id };
  },

  adminListReaderRankDefs() {
    return mockDb.readerRankDefs()
      .map((r) => ({
        id: r.id,
        label: r.label,
        sort_order: r.sortOrder ?? 0,
        min_lifetime: r.minLifetime,
        min_cycles: r.minCycles,
        frame: r.frame,
        bonus_percent: Number(r.bonusPercent ?? 0),
      }))
      .sort((a, b) => a.sort_order - b.sort_order);
  },

  adminUpsertReaderRankDef(input: {
    id: string;
    label: string;
    min_lifetime: number;
    min_cycles: number;
    frame?: string;
    sort_order?: number;
    bonus_percent?: number;
  }) {
    const id = input.id as ReaderCosmeticRankId;
    const allowed: ReaderCosmeticRankId[] = ['none', 'bronze', 'silver', 'gold', 'platinum'];
    if (!allowed.includes(id)) throw new Error('INVALID_RANK_ID');
    if (!input.label.trim()) throw new Error('LABEL_REQUIRED');
    if (input.min_lifetime < 0 || input.min_cycles < 0) throw new Error('INVALID_THRESHOLDS');
    const bonus = input.bonus_percent ?? mockDb.readerRankDefs().find((r) => r.id === id)?.bonusPercent ?? 0;
    if (!(bonus >= 0) || bonus > 100 || !Number.isFinite(bonus)) throw new Error('INVALID_BONUS_PERCENT');
    const frame = (input.frame || id) as CommentFrameId;
    const defs = mockDb.readerRankDefs();
    const idx = defs.findIndex((r) => r.id === id);
    if (idx < 0) throw new Error('RANK_NOT_FOUND');
    const next: ReaderRankDef = {
      ...defs[idx]!,
      label: input.label.trim(),
      minLifetime: Math.round(input.min_lifetime * 100) / 100,
      minCycles: Math.floor(input.min_cycles),
      frame,
      sortOrder: input.sort_order ?? defs[idx]!.sortOrder ?? idx,
      bonusPercent: Math.round(Number(bonus) * 100) / 100,
    };
    defs[idx] = next;
    state.readerRankDefs = defs;
    let refreshed = 0;
    for (const [userId, eco] of Object.entries(state.readerEconomy)) {
      buildTopupCycleStatus(
        {
          progress: eco.cycle_progress ?? 0,
          mid_awarded: eco.cycle_mid_awarded ?? false,
          lifetime_topup: eco.lifetime_topup,
          lifetime_bonus_gold: eco.cycle_lifetime_bonus ?? 0,
          cycles_completed: eco.cycles_completed ?? 0,
          topup_deal: eco.topup_deal ?? 'special',
        },
        state.topupCycleSettings ?? DEFAULT_TOPUP_CYCLE_SETTINGS,
        defs,
      );
      state.readerEconomy[userId] = eco;
      refreshed += 1;
    }
    save(state);
    return {
      id: next.id,
      label: next.label,
      sort_order: next.sortOrder ?? 0,
      min_lifetime: next.minLifetime,
      min_cycles: next.minCycles,
      frame: next.frame,
      bonus_percent: Number(next.bonusPercent ?? 0),
      refreshed_profiles: refreshed,
    };
  },

  adminSetWriterTier(userId: string, tierId: WriterTierId, note: string, lockMonths?: number | null) {
    const eco = mockDb.ensureWriterEconomy(userId);
    if (!WRITER_TIERS.some((t) => t.id === tierId)) throw new Error('INVALID_TIER');
    const to = tierId;
    const from = eco.tier_id;
    eco.tier_id = to;
    eco.grace_until_month = eco.month_key;
    if (lockMonths === 0) eco.tier_locked_until = null;
    else if (lockMonths != null && lockMonths > 0) {
      const d = new Date();
      d.setMonth(d.getMonth() + lockMonths);
      eco.tier_locked_until = d.toISOString();
    }
    state.writerEconomy[userId] = eco;
    let noteText = note.trim() || 'แอดมินปรับระดับ';
    if (lockMonths != null && lockMonths > 0) {
      noteText += ` · ล็อค ${lockMonths} เดือนถึง ${eco.tier_locked_until?.slice(0, 10)}`;
    } else if (lockMonths === 0) {
      noteText += ' · ยกเลิกล็อคระดับ';
    }
    mockDb.pushTierHistory({
      user_id: userId,
      from_tier: from,
      to_tier: to,
      reason: 'admin_override',
      month_key: eco.month_key,
      month_sales: eco.month_sales,
      note: noteText,
    });
    mockDb.pushActivityLog({
      actor_id: state.user?.id ?? 'admin',
      actor_name: state.user?.display_name ?? 'แอดมิน',
      action: 'admin_set_writer_tier',
      target_type: 'user',
      target_id: userId,
      summary: `ปรับระดับ ${from} → ${to}`,
    });
    save(state);
    return mockDb.writerAchievement(userId);
  },

  listWriterTierHistory(userId?: string) {
    const list = state.writerTierHistory ?? [];
    return userId ? list.filter((h) => h.user_id === userId) : [...list];
  },

  /** จำลองปิดเดือนเพื่อทดสอบลดระดับ (mock only) */
  adminForceMonthRollover(userId: string) {
    const eco = mockDb.ensureWriterEconomy(userId);
    const savedSales = eco.month_sales;
    const from = eco.tier_id;
    const locked = Boolean(eco.tier_locked_until && new Date(eco.tier_locked_until).getTime() > Date.now());
    const inGrace = Boolean(eco.grace_until_month && eco.grace_until_month >= eco.month_key);
    if (!locked && !inGrace) {
      const next = evaluateWriterTierDrop(from, savedSales);
      if (next !== from) {
        mockDb.pushTierHistory({
          user_id: userId,
          from_tier: from,
          to_tier: next,
          reason: 'demote',
          month_key: eco.month_key,
          month_sales: savedSales,
          note: 'จำลองปิดเดือน (admin)',
        });
        eco.tier_id = next;
      }
    }
    eco.month_key = monthKeyBangkok();
    eco.month_sales = 0;
    // หมด grace หลังจำลองปิดเดือนครั้งหนึ่ง
    if (eco.grace_until_month && eco.grace_until_month < eco.month_key) {
      eco.grace_until_month = null;
    } else if (eco.grace_until_month === eco.month_key) {
      eco.grace_until_month = null;
    }
    state.writerEconomy[userId] = eco;
    save(state);
    return mockDb.writerAchievement(userId);
  },

  tipWriter(userId: string, workId: string, coins: number) {
    if (!Number.isInteger(coins) || coins < 1) throw new Error('VALIDATION');
    const work = mockDb.findWork(workId);
    if (!work) throw new Error('NOT_FOUND');
    const bal = mockDb.balanceOf(userId);
    if (bal < coins) throw new Error('INSUFFICIENT_COINS');
    const tx = mockDb.newTxId();
    const next = bal - coins;
    mockDb.setBalance(userId, next);
    mockDb.addLedger({
      user_id: userId,
      kind: 'tip',
      amount: -coins,
      coins,
      currency: 'gold',
      label: `สนับสนุน Creator · ${work.title}`,
      transaction_id: tx,
    });
    mockDb.creditWriterSale({
      authorId: work.author_id,
      goldSpent: coins,
      kind: 'tip',
      tx,
      label: `ทิปจากผู้อ่าน · ${work.title}`,
    });
    save(state);
    return { balance: next, gold: next, diamond: mockDb.diamondOf(userId), transaction_id: tx };
  },

  adminSummary() {
    const today = bangkokToday();
    const goldLiability = Object.values(state.balances).reduce((s, n) => s + (n || 0), 0);
    const diamondOutstanding = Object.values(state.diamondBalances).reduce((s, n) => s + (n || 0), 0);

    let topupToday = 0;
    let gmvToday = 0;
    for (const e of state.ledger) {
      const day = bangkokToday(new Date(e.created_at));
      if (day !== today) continue;
      if (e.kind === 'topup' || e.kind === 'topup_bonus' || e.kind === 'admin_grant') {
        topupToday += Math.abs(e.coins || e.amount || 0);
      }
      if (e.kind === 'unlock' || e.kind === 'unlock_work' || e.kind === 'tip') {
        gmvToday += Math.abs(e.coins || e.amount || 0);
      }
    }

    const publishedWorks = state.writerWorks.filter((w) => w.status === 'published');
    const publishedChapters = state.writerChapters.filter((c) => c.status === 'published');
    const viewsTotal = mockDb.works.reduce((s, w) => s + (w.views || 0), 0);

    const authors_pending = state.authorsRegistry.filter((a) => a.status === 'pending').length;
    const reports_open = state.helpReports.filter((r) => r.status === 'open').length;
    const takedowns_open = state.takedownRequests.filter((r) => r.status === 'received' || r.status === 'reviewing').length;
    const payouts_pending = state.payoutRequests.filter((p) => p.status === 'pending').length;

    const commissionSpend = Object.values(state.writerEarnings)
      .reduce((s, e) => s + (e.platform_fee_coins || 0), 0);
    const commissionPayoutFees = state.payoutRequests
      .filter((p) => p.status !== 'rejected')
      .reduce((s, p) => s + Number((p as { fee_amount?: number }).fee_amount ?? 0), 0);
    const cycles = Object.values(state.readerEconomy)
      .reduce((s, e) => s + Number(e.cycles_completed ?? 0), 0);
    const marginPer = Number(state.topupCycleSettings?.assumed_margin_thb ?? 58);
    const pgPer = Number(state.topupCycleSettings?.assumed_pg_fee_thb ?? 17);

    return {
      gold_liability: goldLiability,
      diamond_outstanding: diamondOutstanding,
      gold_in_circulation: goldLiability,
      diamond_in_circulation: diamondOutstanding,
      platform_revenue_total: commissionSpend + commissionPayoutFees,
      commission_spend: commissionSpend,
      commission_payout_fees: commissionPayoutFees,
      commission_withdraw_side: commissionSpend + commissionPayoutFees,
      lifetime_gmv: gmvToday,
      topup_cycles_completed: cycles,
      topup_margin_assumed_thb: cycles * marginPer,
      topup_pg_fee_assumed_thb: cycles * pgPer,
      topup_today: topupToday,
      gmv_today: gmvToday,
      works_published: publishedWorks.length,
      works_total: state.writerWorks.length,
      chapters_published: publishedChapters.length,
      views_total: viewsTotal,
      authors_pending,
      reports_open,
      takedowns_open,
      payouts_pending,
      categories_active: state.categories.filter((c) => c.active).length,
      ledger_count: state.ledger.length,
      // legacy labels for any old callers
      topup_today_label: topupToday.toLocaleString('th-TH'),
      liability_label: goldLiability.toLocaleString('th-TH'),
      works_count: state.writerWorks.length,
    };
  },
};

mockDb.syncReaderCatalog();

void seedWorks;
void seedContents;
void seedBanners;
void seedWriterCatalog;
void earningsOf;
void priorCheckins;
void sumCheckin;
void BRAND_HERO;

