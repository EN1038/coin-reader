export type WorkKind = 'novel' | 'manga';
export type Pricing = 'free' | 'coin';
export type CoverTone = 'default' | 'warm' | 'teal' | 'rose' | 'blue';

/** icon_key maps to SVG in CategoryIcon — managed from admin/backend */
export type CategoryIconKey =
  | 'book'
  | 'zap'
  | 'sparkles'
  | 'heart'
  | 'ghost'
  | 'masks'
  | 'rocket'
  | 'search';

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon_key: CategoryIconKey;
  sort_order: number;
  active: boolean;
  /** แสดงเฉพาะผู้อ่านที่ติ๊กยืนยันอายุ 18+ */
  requires_adult: boolean;
}

/** Homepage hero slides — managed from admin CMS */
export interface HeroBanner {
  id: string;
  /** Overlay headline — empty hides title on homepage */
  title: string;
  /** Overlay synopsis / image alt — empty hides synopsis */
  alt: string;
  image_url: string;
  href: string;
  /** Overlay badge/tag — empty hides badge */
  badge: string;
  /** Overlay CTA button label — empty hides button (href still used if panel links) */
  cta_label: string;
  sort_order: number;
  active: boolean;
}

export interface Author {
  id: string;
  display_name: string;
  bio?: string | null;
  avatar_url?: string | null;
  /** Custom hero background on Creator public page */
  banner_url?: string | null;
  /** Account id for /u profile link */
  user_id?: string | null;
  /** Social / portfolio URL from Creator application */
  portfolio_url?: string | null;
  /** Profile fields used to build /u/:slug */
  profile_display_name?: string | null;
  profile_email?: string | null;
  follower_count?: number;
  following?: boolean;
}

export interface UpdateAuthorBannerInput {
  banner_blob?: Blob | null;
  clear_banner?: boolean;
}

export interface UpdateAuthorProfileInput {
  bio?: string | null;
  display_name?: string;
}

export type AuthorStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type AgeRating = 'all' | '7' | '13' | '17' | '18';
export type SeriesStatus = 'ongoing' | 'completed';
export type ContentLanguage = 'th' | 'en';
export type WorkAdminStatus = 'draft' | 'pending_review' | 'published' | 'suspended' | 'takedown';
/** none = ไม่จำกัด · block = ปิดกั้นบางประเทศ · allow = อนุญาตเฉพาะบางประเทศ */
export type CountryAccessMode = 'none' | 'block' | 'allow';

/** Admin CMS — ประเภทผลงานสำหรับใบสมัคร Creator */
export interface WorkType {
  id: string;
  name: string;
  slug: string;
  maps_to_kind: WorkKind | null;
  sort_order: number;
  active: boolean;
}

/** Author application / writer zone record */
export interface AuthorRecord {
  id: string;
  user_id: string;
  display_name: string;
  bio: string;
  /** work type slugs (legacy / optional) */
  content_types: string[];
  /** category names (legacy / optional) */
  preferred_genres: string[];
  /** Facebook Page URL with Stock Comic profile backlink (ข้อ 7) */
  portfolio_url?: string;
  /** Marketing / promo quotation code from apply form */
  marketing_code?: string;
  banner_url?: string | null;
  banner_path?: string | null;
  status: AuthorStatus;
  created_at: string;
  approved_at?: string;
  reject_reason?: string;
}

/** The legacy `translation` database value identifies the Fan-Comic shelf. */
export type WorkOrigin = 'original' | 'translation';

/** Writer-owned work (draft-first on real path) */
export interface WriterWork {
  id: string;
  author_id: string;
  slug: string;
  title: string;
  original_title: string;
  short_synopsis: string;
  synopsis: string;
  kind: WorkKind;
  category: string;
  category_ids: string[];
  age_rating: AgeRating;
  language: ContentLanguage;
  series_status: SeriesStatus;
  status: WorkAdminStatus;
  origin: WorkOrigin;
  rights_attested_at?: string | null;
  canvas_approved_at?: string | null;
  price_full_work: number | null;
  free_episode_count: number;
  cover_tone: CoverTone;
  cover_url?: string | null;
  cover_path?: string | null;
  created_at: string;
  updated_at: string;
  chapter_count: number;
  /** Soft-deleted by Creator — hidden from writer list + public catalog */
  deleted_at?: string | null;
  require_phone_verify?: boolean;
  country_access_mode?: CountryAccessMode;
  country_codes?: string[];
}

export interface SaveWriterWorkInput {
  id?: string;
  title: string;
  original_title: string;
  slug: string;
  short_synopsis: string;
  synopsis: string;
  kind: WorkKind;
  category_ids: string[];
  category?: string;
  age_rating: AgeRating;
  language: ContentLanguage;
  series_status: SeriesStatus;
  free_episode_count: number;
  origin?: WorkOrigin;
  /** Original: รับรองว่าเป็นเจ้าของสิทธิ์ / มีสิทธิ์เผยแพร่ */
  rights_attested?: boolean;
  /** Optimized image blob or data URL for cover upload */
  cover_blob?: Blob | null;
  /** Small cover image for listings; the full image remains available on the work page. */
  cover_thumb_blob?: Blob | null;
  cover_data_url?: string | null;
  /** Keep existing cover when editing without new file */
  keep_cover?: boolean;
  country_access_mode?: CountryAccessMode;
  country_codes?: string[];
}

export interface SaveWriterWorkAccessInput {
  work_id: string;
  country_access_mode: CountryAccessMode;
  country_codes: string[];
}

export interface Work {
  id: string;
  slug: string;
  title: string;
  synopsis: string;
  kind: WorkKind;
  category: string;
  tags: string[];
  /** 'ทั่วไป' or '18+' — adult catalog filter (18+ only) */
  rating: string;
  /** เรทอายุจาก CMS / writer — ใช้โชว์ป้าย 7+ · 13+ · 17+ · 18+ */
  age_rating?: AgeRating;
  /** published = กำลังดำเนินเรื่อง, completed = จบ */
  status: 'published' | 'completed';
  /** Original ต้นฉบับ vs แปล */
  origin?: WorkOrigin;
  cover_tone: CoverTone;
  /** URL ปกเรื่อง — ว่างหรือโหลดไม่ได้ให้ใช้ COVER_DEFAULT */
  cover_url?: string | null;
  author_id: string;
  author_name: string;
  /** Profile avatar of the author account (profiles.avatar_url) */
  author_avatar_url?: string | null;
  price_full_work: number | null;
  chapter_count: number;
  /** first N episodes are free regardless of the stored per-episode price */
  free_episode_count: number;
  views: number;
  /** จำนวนติดตาม/บุ๊คมาร์ก */
  bookmark_count: number;
  score: number;
  /** จำนวนคนให้คะแนน — แสดงเป็นไลค์บนการ์ด */
  rating_count: number;
  /** higher sorts first on /ranking tabs */
  rank_daily: number;
  rank_weekly: number;
  rank_monthly: number;
  latest_at: string;
  is_example_data: true;
  featured?: boolean;
  popular?: boolean;
  is_new?: boolean;
  require_phone_verify?: boolean;
  country_access_mode?: CountryAccessMode;
  country_codes?: string[];
}

export interface Chapter {
  id: string;
  work_id: string;
  number: number;
  title: string;
  pricing: Pricing;
  coin_price: number;
  /** followers can read this paid episode without spending coins */
  follow_free?: boolean;
  published_at: string;
  status: 'published' | 'draft' | 'pending_review' | 'suspended' | 'takedown';
  is_example_data: true;
  description?: string;
  reading_format?: 'webtoon' | 'page';
  page_count?: number;
  views?: number;
}

export type ReadingFormat = 'webtoon' | 'page';
export type PublishMode = 'draft' | 'now' | 'schedule';

export interface WriterChapterPage {
  page_number: number;
  storage_path: string;
  preview_url?: string | null;
}

export interface WriterChapter {
  id: string;
  work_id: string;
  number: number;
  title: string;
  description: string;
  pricing: Pricing;
  coin_price: number;
  follow_free: boolean;
  status: WorkAdminStatus;
  reading_format: ReadingFormat;
  page_count: number;
  views: number;
  /** Distinct readers who unlocked this chapter (paid chapter or full-work buy). */
  buyer_count?: number;
  publish_at?: string | null;
  created_at: string;
  pages: WriterChapterPage[];
  comment_count?: number;
}

export interface SaveWriterChapterInput {
  id?: string;
  work_id: string;
  number: number;
  title: string;
  description?: string;
  pricing: Pricing;
  coin_price: number;
  follow_free?: boolean;
  reading_format?: ReadingFormat;
  /** novel body */
  body?: string;
  /**
   * Ordered page slots for manga. Each entry is either an existing storage path
   * or a new blob to upload. Omitting keeps pages unchanged when keep_pages is true.
   */
  page_slots?: Array<{ storage_path: string } | { blob: Blob }>;
  /** Keep existing pages when editing without re-upload or reorder */
  keep_pages?: boolean;
  publish_mode?: PublishMode;
  schedule_at?: string | null;
}

export interface ChapterEditLogEntry {
  id: string;
  chapter_id: string;
  actor_id: string | null;
  summary: string;
  created_at: string;
}

export interface ChapterContent {
  chapter_id: string;
  body: string;
}

export interface ChapterPage {
  chapter_id: string;
  page_number: number;
  /** mock: placeholder key; real: storage path */
  storage_path: string;
}

export interface CoinPack {
  id: string;
  name: string;
  /** paid coins (base; excludes pack / cycle bonus) */
  coins: number;
  /** extra coins that are not part of the paid top-up */
  bonus_coins: number;
  /**
   * How many times a user can receive pack bonus for this pack.
   * 0 = every purchase; N = first N purchases per user.
   */
  bonus_claim_limit?: number;
  /** Times this user already received pack bonus (reader list) */
  bonus_claims_used?: number;
  /** Whether this user still gets pack bonus on next purchase */
  bonus_eligible?: boolean;
  amount_thb: number;
  active: boolean;
  is_example_data?: boolean;
}

export interface SessionUser {
  id: string;
  email: string;
  display_name: string;
  watermark_id: string;
  /** Public URL or data URL for profile photo */
  avatar_url?: string | null;
  banner_url?: string | null;
  bio?: string | null;
  /** Confirmed 18+ at reader signup (unlocks adult categories) */
  is_adult?: boolean;
  /** YYYY-MM-DD from signup; drives is_adult */
  birth_date?: string | null;
  phone?: string | null;
  phone_verified_at?: string | null;
}

export interface UpdateProfileInput {
  display_name: string;
  bio?: string | null;
  /** Compressed image blob; omit to keep current photo */
  avatar_blob?: Blob | null;
  /** Clear photo without uploading a new one */
  clear_avatar?: boolean;
  banner_blob?: Blob | null;
  clear_banner?: boolean;
}

export type CoinCurrency = 'gold' | 'diamond';

export type LedgerKind =
  | 'topup'
  | 'topup_bonus'
  | 'topup_cycle_bonus'
  | 'unlock'
  | 'unlock_work'
  | 'checkin'
  | 'referral'
  | 'tip'
  | 'diamond_earn'
  | 'diamond_payout'
  | 'diamond_to_gold'
  | 'admin_grant'
  | 'promo_code';

export interface LedgerEntry {
  id: string;
  user_id?: string;
  kind: LedgerKind;
  amount: number; // signed for wallet view: +credit, -spend
  coins: number;
  /** gold = reader spendable; diamond = translator earnings */
  currency?: CoinCurrency;
  label: string;
  created_at: string;
  transaction_id: string;
  /** Gateway charge id (top-ups) */
  reference?: string | null;
  /** Chapter unlock charged automatically (auto-unlock) */
  auto?: boolean;
}

export interface UnlockRecord {
  user_id: string;
  chapter_id: string;
  work_id: string;
  transaction_id: string | null;
  free: boolean;
}

export interface BookshelfItem {
  user_id: string;
  work_id: string;
  added_at: string;
}

export interface ReadingProgress {
  user_id: string;
  work_id: string;
  chapter_id: string;
  position: number;
  updated_at: string;
}

export interface WalletInfo {
  /** Reader spendable currency (เติม/ซื้อตอน) */
  gold: number;
  /** Translator earnings currency */
  diamond: number;
  /** Alias of gold — kept for older call sites */
  balance: number;
  /**
   * ส่วนของ gold ที่เป็นเหรียญฟรี (แจกจากโค้ด หมดอายุได้) — gold = เหรียญที่เติมเอง + เหรียญฟรี
   * ใช้ทิปไม่ได้ ใช้ได้เฉพาะปลดล็อกตอน/ซื้อทั้งเรื่อง
   */
  free_gold?: number;
  /** วันหมดอายุของล็อตเหรียญฟรีที่ใกล้ที่สุด */
  free_expires_at?: string | null;
}

/** ล็อตเหรียญฟรีของผู้ใช้ (หน้ากระเป๋าเหรียญ) */
export interface FreeCoinLot {
  id: string;
  source_ref: string;
  amount: number;
  remaining: number;
  expired_amount: number;
  granted_at: string;
  expires_at: string;
  status: 'active' | 'used' | 'expired';
}

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'INSUFFICIENT_COINS'
  | 'PRICE_CHANGED'
  | 'NOT_FOUND'
  | 'IDEMPOTENCY_CONFLICT'
  | 'CONFLICT'
  | 'VALIDATION'
  | 'MOCK_DISABLED'
  | 'ALREADY_UNLOCKED'
  /** Auto-unlock is not turned on for this account */
  | 'AUTO_UNLOCK_OFF'
  /** Auto-unlock total limit reached; turn off and on again to set a new limit */
  | 'AUTO_LIMIT_REACHED'
  /** Signup/login succeeded but email still needs OTP confirmation */
  | 'EMAIL_PENDING'
  /** Account already has max concurrent devices logged in */
  | 'DEVICE_LIMIT'
  /** This device was revoked from another session */
  | 'DEVICE_REVOKED'
  /** Profile suspended or banned by admin */
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_BANNED'
  /** Too many takedown notices from the same email */
  | 'RATE_LIMIT'
  | 'UNKNOWN';

/** Active login device (max 5 per account) */
export interface UserDevice {
  id: string;
  device_key: string;
  label: string;
  platform: string;
  last_seen_at: string;
  created_at: string;
  /** True when device_key matches this browser */
  is_current?: boolean;
}

export class ApiError extends Error {
  status: number;
  code: ApiErrorCode;
  extra?: Record<string, unknown>;
  constructor(
    status: number,
    code: ApiErrorCode,
    message?: string,
    extra?: Record<string, unknown>,
  ) {
    super(message ?? code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export interface UnlockResult {
  free?: boolean;
  already?: boolean;
  transaction_id?: string;
  balance: number;
  gold?: number;
  diamond?: number;
  chapter_id?: string;
  work_id?: string;
}

/** Reader auto-unlock settings (ปลดล็อกตอนอัตโนมัติ) */
export interface AutoUnlockState {
  enabled: boolean;
  /** Total Gold cap counted from turn-on until turn-off; null = ไม่จำกัด */
  limit: number | null;
  /** Gold already auto-unlocked since turn-on */
  spent: number;
  consent_version: string | null;
  enabled_at: string | null;
}

export interface TopupResult {
  transaction_id: string;
  balance: number;
  gold?: number;
  coins_added: number;
  bonus_added?: number;
  replayed: boolean;
}

export interface ReaderAchievementInfo {
  lifetime_topup: number;
  tier_id: string;
  tier_label: string;
  bonus_percent: number;
  next_tier_at: number | null;
}

export type TopupDealKind = 'special' | 'standard';

/** ช่องทางติดต่อท้ายเว็บ (แอดมินตั้ง URL เองที่ /admin/contact) */
export type SiteContactKey = 'facebook' | 'line' | 'x';

export interface SiteContactLink {
  key: SiteContactKey;
  /** ค่าว่าง = ยังไม่ตั้ง (ไม่แสดงโลโก้) */
  url: string;
}

/** CMS legal documents (admin-editable) */
export type LegalPageId = 'tos' | 'privacy' | 'coins' | 'writer' | 'guide';

export interface LegalPageDoc {
  id: LegalPageId;
  title: string;
  version: string;
  effective_label: string;
  body_html: string;
  updated_at?: string;
}

export type CollectionItemType =
  | 'profile_frame'
  | 'profile_background'
  | 'achievement_badge'
  | 'profile_title';

export type CollectionRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export type CollectionVisibility = 'public' | 'hidden' | 'private_legacy';
export type CollectionReviewStatus = 'draft' | 'pending_review' | 'approved' | 'rejected' | 'suspended';
export type CollectionDistributionStatus = 'not_started' | 'distributing' | 'stopped' | 'ended';
export type CollectionAssetStatus = 'equippable' | 'unequippable' | 'revoked_display';
export type CollectionOwnershipStatus = 'active' | 'revoked';
export type CollectionEquipSlot = 'frame' | 'background' | 'badge' | 'title';
export type CollectionGrantSourceKind =
  | 'admin_manual'
  | 'legacy_migrate'
  | 'supporter_migrate'
  | 'achievement'
  | 'creator_reward'
  | 'event'
  | 'system';

export interface CollectionSettingsInfo {
  collection_enabled: boolean;
  profile_collection_picker_enabled: boolean;
  qualified_reads_enabled: boolean;
  max_asset_bytes: number;
  frame_max_width: number;
  frame_max_height: number;
  background_max_width: number;
  background_max_height: number;
  manga_threshold: number;
  novel_threshold: number;
  short_novel_chars: number;
  short_manga_pages: number;
  min_session_seconds_manga: number;
  min_session_seconds_novel: number;
  min_session_seconds_short: number;
  qualification_rule_version: number;
  updated_at?: string;
}

export interface CollectionItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  item_type: CollectionItemType;
  rarity: CollectionRarity;
  is_limited: boolean;
  source_kind: string;
  creator_user_id?: string | null;
  related_work_id?: string | null;
  related_category_slugs: string[];
  preview_object_path?: string | null;
  thumbnail_object_path?: string | null;
  asset_object_path?: string | null;
  visibility: CollectionVisibility;
  review_status: CollectionReviewStatus;
  distribution_status: CollectionDistributionStatus;
  asset_status: CollectionAssetStatus;
  metadata: Record<string, unknown>;
  suspended_reason?: string | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
  preview_url?: string | null;
  thumbnail_url?: string | null;
  asset_url?: string | null;
}

export interface CollectionOwnershipRow extends CollectionItem {
  ownership_id: string;
  item_id: string;
  ownership_status: CollectionOwnershipStatus;
  active_grant_count: number;
  is_private_legacy: boolean;
  acquired_at: string;
  last_granted_at: string;
  equipped_slot?: CollectionEquipSlot | null;
}

export interface CollectionEquipmentInfo {
  user_id: string;
  frame_item_id?: string | null;
  background_item_id?: string | null;
  badge_item_id?: string | null;
  title_item_id?: string | null;
  updated_at?: string;
}

export interface CollectionPublicEquipment {
  user_id: string;
  frame_item_id?: string | null;
  background_item_id?: string | null;
  frame_preview_path?: string | null;
  background_preview_path?: string | null;
  frame_preview_url?: string | null;
  background_preview_url?: string | null;
}

export interface CollectionGrantHistoryRow {
  grant_id: string;
  user_id: string;
  item_id: string;
  item_name: string;
  item_slug: string;
  source_kind: CollectionGrantSourceKind | string;
  source_ref?: string | null;
  actor_id?: string | null;
  reason?: string | null;
  granted_at: string;
  revoked_at?: string | null;
  revoke_reason?: string | null;
}

export interface QualifiedReadResult {
  accepted: boolean;
  qualified: boolean;
  reason?: string;
  chapter_id?: string;
  work_id?: string;
  content_type?: WorkKind;
  work_origin?: WorkOrigin;
  rule_version?: number;
  max_progress?: number;
  elapsed_seconds?: number;
  required_seconds?: number;
  threshold?: number;
  short_threshold?: number | null;
  progress_row?: number;
  session_progress?: number;
}

export interface TopupCycleSettingsInfo {
  mid_threshold: number;
  mid_bonus: number;
  full_threshold: number;
  full_bonus: number;
  near_window: number;
  assumed_pg_fee_thb: number;
  assumed_margin_thb: number;
  standard_commission_bps: number;
}

export interface TopupCycleStatusInfo {
  topup_deal: TopupDealKind;
  progress: number;
  mid_awarded: boolean;
  lifetime_topup: number;
  lifetime_bonus_gold: number;
  cycles_completed: number;
  next_bonus_at: number | null;
  next_bonus_amount: number | null;
  near_mid: boolean;
  near_full: boolean;
  rank_id: string;
  rank_label: string;
  comment_frame: string;
  settings: TopupCycleSettingsInfo;
}

export interface TopupCycleReportInfo {
  settings: TopupCycleSettingsInfo;
  cycles_completed_total: number;
  lifetime_bonus_gold_total: number;
  special_deal_users: number;
  standard_deal_users: number;
  assumed_pg_fee_total_thb: number;
  assumed_margin_total_thb: number;
  assumed_bonus_cost_per_cycle: number;
  standard_commission_bps: number;
}

export interface TopupCycleUserRow {
  user_id: string;
  display_name: string;
  email: string;
  topup_deal: TopupDealKind;
  progress: number;
  mid_awarded: boolean;
  lifetime_topup: number;
  lifetime_bonus_gold: number;
  cycles_completed: number;
  rank_id: string;
  updated_at: string;
}

export type AppNotificationKind =
  | 'admin_chapter'
  | 'system'
  | 'payout'
  | 'author'
  | 'achievement'
  | 'collection'
  | 'creator_reward'
  | 'new_chapter'
  | 'profile_post';

export interface AppNotification {
  id: string;
  user_id: string;
  kind: AppNotificationKind;
  title: string;
  body: string;
  work_id?: string | null;
  chapter_id?: string | null;
  work_slug?: string | null;
  work_kind?: 'manga' | 'novel' | null;
  chapter_number?: number | null;
  /** In-app path for kinds that are not a work/chapter, e.g. a profile post */
  href?: string | null;
  created_at: string;
  read: boolean;
}

export type ProfilePostStatus = 'visible' | 'hidden' | 'deleted';

export interface ProfilePostImage {
  id: string;
  storage_path: string;
  url: string;
  sort_order: number;
}

export interface ProfilePost {
  id: string;
  profile_id: string;
  author_id: string;
  display_name: string;
  avatar_url: string | null;
  body: string;
  status: ProfilePostStatus;
  created_at: string;
  updated_at: string;
  like_count: number;
  liked_by_me: boolean;
  comment_count: number;
  images: ProfilePostImage[];
}

export interface ProfilePostComment {
  id: string;
  post_id: string;
  user_id: string;
  parent_id: string | null;
  display_name: string;
  avatar_url: string | null;
  body: string;
  status: ProfilePostStatus;
  created_at: string;
}

/** Admin reader CRM-lite cohorts */
export type ReaderCrmCohortKind =
  | 'inactive'
  | 'never_topup'
  | 'one_and_done'
  | 'gold_idle'
  | 'stalled'
  | 'unlocked_unread'
  | 'near_mid'
  | 'near_full'
  | 'near_any';

export interface ReaderCrmCohortRow {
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
  detail?: string;
}

export const READER_CRM_TAG_PRESETS = [
  { value: 'soft_whale', label: 'Soft whale' },
  { value: 'support', label: 'Support' },
  { value: 'winback', label: 'Win-back' },
  { value: 'vip_candidate', label: 'VIP candidate' },
  { value: 'risk', label: 'Risk' },
] as const;

export interface WriterAchievementInfo {
  lifetime_sales: number;
  month_sales: number;
  month_key: string;
  tier_id: string;
  tier_label: string;
  fee_bps: number;
  maintain_need: number;
  promote_target?: number | null;
  grace_until_month?: string | null;
  in_grace?: boolean;
  tier_locked_until?: string | null;
  tier_locked?: boolean;
  payouts_per_month?: number | null;
  payout_min?: number;
  payout_max?: number;
  payouts_used_this_month?: number;
  can_promo_banner?: boolean;
}

export interface MangaPageUrl {
  page_number: number;
  url: string;
  expires_in: number;
  watermarked: boolean;
}

export interface SeriesUpdate {
  work: Work;
  episodes: Pick<Chapter, 'id' | 'number' | 'title' | 'published_at'>[];
}

export interface CheckInCalendar {
  month: string;
  today: string;
  claimed: string[];
  claimed_today: boolean;
  daily_coins: number;
  month_end_coins: number;
  days_in_month: number;
}

export interface CheckInClaim {
  already: boolean;
  coins: number;
  balance: number;
  month_end: boolean;
  today: string;
}

export type CommentModerationStatus = 'visible' | 'hidden' | 'deleted';

export interface ReaderComment {
  id: string;
  chapter_id?: string | null;
  work_id?: string | null;
  user_id: string;
  display_name: string;
  /** Profile photo — same as header avatar when set */
  avatar_url?: string | null;
  /** Optional public profile background displayed behind the comment. */
  banner_url?: string | null;
  /** False for deleted or inactive accounts. */
  profile_available?: boolean;
  /** Cosmetic comment frame from reader rank / top-up cycle */
  comment_frame?: string | null;
  body: string;
  created_at: string;
  like_count: number;
  liked_by_me: boolean;
  /** Admin moderation — public readers only see visible */
  status?: CommentModerationStatus;
}

export interface RatingResult {
  score: number;
  rating_count: number;
  mine: number;
}
