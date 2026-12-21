import type {
  AutoUnlockState,
  Work, Chapter, ChapterContent, CoinPack, SessionUser, WalletInfo,
  LedgerEntry, UnlockResult, TopupResult, MangaPageUrl, BookshelfItem,
  ReadingProgress, SeriesUpdate, CheckInCalendar, CheckInClaim,
  ReaderComment, RatingResult, Category, CategoryIconKey, UpdateProfileInput,
  ProfilePost, ProfilePostComment, ProfilePostStatus,
  HeroBanner, AuthorRecord, AuthorStatus, WorkType, WriterWork, SaveWriterWorkInput, SaveWriterWorkAccessInput,
  WriterChapter, SaveWriterChapterInput, ChapterEditLogEntry, UserDevice,
} from './types';

export interface PublicReaderProfile {
  id: string;
  slug: string;
  display_name: string;
  avatar_url: string | null;
  banner_url: string | null;
  bio: string | null;
  author_id: string | null;
}
import type { SiteAssetKey, SiteAssetsMap } from './siteAssets';

export interface ListWorksParams {
  kind?: 'novel' | 'manga';
  category?: string;
  q?: string;
  popular?: boolean;
  isNew?: boolean;
  featured?: boolean;
  status?: 'published' | 'completed';
  sort?: 'updated' | 'views' | 'rating' | 'new' | 'daily' | 'weekly' | 'monthly';
}

/** ประเภทเอกสารยืนยันตัวตนสำหรับถอนเงิน (ไม่มีเลขบัตรประชาชน) */
export type PayoutDocKind = 'id_card' | 'bank_book';

/** สถานะการตรวจยืนยันตัวตนโดยแอดมิน (none = ยังไม่เคยส่ง) */
export type PayoutIdentityStatus = 'none' | 'pending' | 'approved' | 'rejected';

export interface WriterPayoutIdentity {
  complete: boolean;
  status: PayoutIdentityStatus;
  /** เหตุผลที่แอดมินไม่อนุมัติ (เมื่อ status = rejected) */
  review_note: string | null;
  legal_name: string;
  birth_date: string | null;
  phone: string;
  /** ที่อยู่รวมเป็นข้อความเดียว (แอดมินอ่าน) */
  address: string;
  address_line: string;
  province: string;
  district: string;
  subdistrict: string;
  postcode: string;
  has_id_card: boolean;
  has_bank_book: boolean;
  /** จำนวนไฟล์ที่อัปโหลดไว้แล้วต่อรายการ (สูงสุด PAYOUT_DOC_MAX_FILES) */
  id_card_count: number;
  bank_book_count: number;
  submitted_at: string | null;
}

/** แนบได้สูงสุดกี่ไฟล์ต่อรายการเอกสาร (ต้องตรงกับ migration payout_identity_multi_files) */
export const PAYOUT_DOC_MAX_FILES = 5;

/** บันทึกครั้งเดียว: ข้อมูลรับเงิน + ยืนยันตัวตน (ส่งให้แอดมินตรวจ) */
export interface WriterPayoutSettingsInput {
  profile: import('./writerApply').WriterPayoutProfileInput;
  legal_name: string;
  birth_date: string;
  phone: string;
  address_line: string;
  province: string;
  district: string;
  subdistrict: string;
  postcode: string;
  /** ส่งมา = แทนที่ทั้งชุดของรายการนั้น · ไม่ส่ง = ใช้ไฟล์เดิม */
  id_card_paths?: string[] | null;
  bank_book_paths?: string[] | null;
}

export interface AdminAuthorIdentity {
  found: boolean;
  status?: PayoutIdentityStatus;
  legal_name?: string | null;
  birth_date?: string | null;
  phone?: string | null;
  address?: string | null;
  id_card_paths?: string[];
  bank_book_paths?: string[];
  submitted_at?: string | null;
  reviewed_at?: string | null;
  review_note?: string | null;
  complete?: boolean;
  payout_method?: string | null;
  payout_currency?: string | null;
}

/** แถวในคิวยืนยันตัวตน (แอดมินการเงิน) */
export interface AdminPayoutIdentityRow {
  author_id: string;
  display_name: string;
  legal_name: string | null;
  status: PayoutIdentityStatus;
  submitted_at: string | null;
}

export interface ReaderTopupPricingSettings {
  minimum_thb: number;
  custom_minimum_thb: number;
  maximum_thb: number;
  fee_threshold_thb: number;
  fee_gold: number;
}

export interface CoinReaderApi {
  isMock: boolean;
  getSession(): Promise<SessionUser | null>;
  login(email: string, password: string): Promise<SessionUser>;
  signup(
    email: string,
    password: string,
    displayName: string,
    /** YYYY-MM-DD — age ≥ 18 unlocks 18+ catalog */
    birthDate?: string,
  ): Promise<SessionUser>;
  logout(): Promise<void>;
  updateProfile(input: UpdateProfileInput): Promise<SessionUser>;
  getPublicReaderProfile(slug: string): Promise<PublicReaderProfile | null>;
  /** Persist age attestation (profiles.is_adult = true) after explicit confirm */
  confirmAdult?(): Promise<SessionUser>;
  listWorks(params?: ListWorksParams): Promise<Work[]>;
  /** Admin: all works including draft / pending_review */
  adminListWorks?(): Promise<WriterWork[]>;
  getWorkBySlug(slug: string): Promise<Work>;
  getWork(id: string, opts?: { skipAuthorAvatar?: boolean }): Promise<Work>;
  listChapters(workId: string): Promise<Chapter[]>;
  getChapter(chapterId: string): Promise<Chapter>;
  getChapterContent(chapterId: string): Promise<ChapterContent>;
  listPacks(): Promise<CoinPack[]>;
  readerTopupPricing(): Promise<ReaderTopupPricingSettings>;
  myWallet(): Promise<WalletInfo>;
  listLedger(): Promise<LedgerEntry[]>;
  /** Admin global coin ledger (wallet / writer_payable / platform_revenue) */
  adminListLedger?(limit?: number): Promise<AdminLedgerRow[]>;
  /** Soft-launch payment / pack topup records (basis for future gateway refunds) */
  adminListPayments?(limit?: number): Promise<AdminPaymentRow[]>;
  /** แนบสลิปโอนเงินเป็นหลักฐานของรายการเติม (โหมดจริงเท่านั้น) */
  submitTopupSlip?(input: { payment_id: string; file: Blob; note?: string }): Promise<string>;
  adminListTopupSlips?(input?: { status?: 'new' | 'reviewed' | ''; limit?: number }): Promise<AdminTopupSlipRow[]>;
  adminReviewTopupSlip?(id: string): Promise<void>;
  /** URL ชั่วคราวสำหรับเปิดสลิป (private bucket) */
  adminTopupSlipUrl?(storagePath: string): Promise<string>;
  getLegalPage?(id: import('./types').LegalPageId): Promise<import('./types').LegalPageDoc | null>;
  adminListLegalPages?(): Promise<import('./types').LegalPageDoc[]>;
  adminUpsertLegalPage?(input: {
    id: import('./types').LegalPageId;
    title: string;
    version: string;
    effective_label: string;
    body_html: string;
  }): Promise<import('./types').LegalPageDoc>;
  /** ช่องทางติดต่อท้ายเว็บ (Facebook / LINE / X) — อ่านได้ทุกคน */
  getSiteContactLinks?(): Promise<import('./types').SiteContactLink[]>;
  /** แอดมินบันทึก URL ช่องทางติดต่อ (ส่งเฉพาะช่องที่แก้ก็ได้ · ค่าว่าง = ซ่อนโลโก้) */
  adminSaveSiteContactLinks?(
    links: Partial<Record<import('./types').SiteContactKey, string>>,
  ): Promise<import('./types').SiteContactLink[]>;
  getCopyrightContact?(): Promise<import('./copyrightContact').CopyrightContact>;
  adminUpsertCopyrightContact?(input: import('./copyrightContact').CopyrightContact): Promise<import('./copyrightContact').CopyrightContact>;
  collectionListDiscoverable?(input?: {
    q?: string;
    item_type?: import('./types').CollectionItemType | '';
    rarity?: import('./types').CollectionRarity | '';
    limit?: number;
    offset?: number;
  }): Promise<import('./types').CollectionItem[]>;
  collectionListOwned?(userId?: string): Promise<import('./types').CollectionOwnershipRow[]>;
  collectionGetEquipment?(userId?: string): Promise<import('./types').CollectionEquipmentInfo>;
  collectionGetPublicEquipment?(userId: string): Promise<import('./types').CollectionPublicEquipment>;
  collectionEquipItem?(itemId: string): Promise<import('./types').CollectionEquipmentInfo>;
  collectionUnequipSlot?(slot: import('./types').CollectionEquipSlot): Promise<import('./types').CollectionEquipmentInfo>;
  reportQualifiedReadProgress?(chapterId: string, progress: number, signal?: 'open' | 'progress' | 'threshold' | 'hide' | 'resume'): Promise<import('./types').QualifiedReadResult>;
  mockTopup(packId: string, idempotencyKey: string): Promise<TopupResult>;
  unlockChapter(input: {
    chapter_id?: string;
    work_id?: string;
    expected_price: number;
  }): Promise<UnlockResult>;
  getMangaPageUrl(chapterId: string, pageNumber: number): Promise<MangaPageUrl>;
  /** Batch-sign every page for a chapter (one unlock check + one pages query + createSignedUrls). */
  getMangaPageUrls(chapterId: string, opts?: { alreadyUnlocked?: boolean }): Promise<MangaPageUrl[]>;
  listBookshelf(): Promise<BookshelfItem[]>;
  toggleBookshelf(workId: string): Promise<boolean>;
  inBookshelf(workId: string): Promise<boolean>;
  listHistory(): Promise<ReadingProgress[]>;
  saveProgress(workId: string, chapterId: string, position: number): Promise<void>;
  isChapterUnlocked(chapterId: string): Promise<boolean>;
  /** Auto-unlock settings for the logged-in reader */
  autoUnlockState(): Promise<AutoUnlockState>;
  /** Turn auto-unlock on (with consent + optional total Gold limit) or off */
  setAutoUnlock(input: {
    enabled: boolean;
    /** Gold cap while on; null = ไม่จำกัด */
    limit?: number | null;
    consent_version?: string;
  }): Promise<AutoUnlockState>;
  /** Server-side auto unlock of one chapter. expected_price = price the reader saw. */
  autoUnlockChapter(input: { chapter_id: string; expected_price: number }): Promise<UnlockResult>;
  /** Pass works already loaded on Home to skip a second catalog/cover hydrate. */
  listRecentUpdates(limit?: number, works?: Work[]): Promise<SeriesUpdate[]>;
  checkInCalendar(): Promise<CheckInCalendar>;
  claimCheckIn(): Promise<CheckInClaim>;
  listComments(chapterId: string): Promise<ReaderComment[]>;
  addComment(chapterId: string, body: string): Promise<ReaderComment>;
  listWorkComments(workId: string): Promise<ReaderComment[]>;
  addWorkComment(workId: string, body: string): Promise<ReaderComment>;
  toggleCommentLike(commentId: string): Promise<ReaderComment>;
  listProfilePosts(profileId: string, opts?: { limit?: number; before?: string }): Promise<ProfilePost[]>;
  getProfilePost(postId: string): Promise<ProfilePost>;
  createProfilePost(input: { body: string; images?: File[] }): Promise<ProfilePost>;
  updateProfilePost(postId: string, body: string): Promise<ProfilePost>;
  deleteProfilePost(postId: string): Promise<void>;
  toggleProfilePostLike(postId: string): Promise<ProfilePost>;
  listProfilePostComments(postId: string): Promise<ProfilePostComment[]>;
  addProfilePostComment(postId: string, body: string, parentId?: string | null): Promise<ProfilePostComment>;
  deleteProfilePostComment(commentId: string): Promise<void>;
  reportProfilePost(input: { reason: string; postId?: string; commentId?: string }): Promise<void>;
  rateWork(workId: string, stars: number): Promise<RatingResult>;
  myRating(workId: string): Promise<number | null>;
  tipWriter(workId: string, coins: number): Promise<{ balance: number; transaction_id: string }>;
  getAuthorPublic?(authorId: string): Promise<import('./types').Author>;
  followAuthor?(authorId: string): Promise<{ following: boolean; follower_count: number }>;
  /** Approved Creator: set or clear public page hero banner */
  updateAuthorBanner?(input: import('./types').UpdateAuthorBannerInput): Promise<import('./types').Author>;
  /** Approved Creator: update bio / pen name */
  updateAuthorProfile?(input: import('./types').UpdateAuthorProfileInput): Promise<import('./types').AuthorRecord>;
  requestPasswordReset?(email: string): Promise<void>;
  /** Change password while logged in. Pass currentPassword when re-auth is required. */
  updatePassword?(newPassword: string, currentPassword?: string): Promise<void>;
  /** Send a 6-digit email OTP (Supabase Auth). Does not create a new user. */
  requestEmailOtp?(email: string): Promise<void>;
  /** Verify email OTP and establish session. */
  verifyEmailOtp?(email: string, token: string): Promise<SessionUser>;
  /** ส่งรหัส 6 หลักยืนยันการถอนเงินไปอีเมลของบัญชี (ระบบเราเอง ไม่ใช้ Supabase Auth) */
  requestWithdrawOtp?(): Promise<void>;
  /** ตรวจรหัสยืนยันการถอนเงิน → ได้สิทธิ์ถอน 15 นาที (ใช้ได้ครั้งเดียว) */
  verifyWithdrawOtp?(code: string): Promise<void>;
  /** Active devices for this account (max 5). */
  listDevices?(): Promise<UserDevice[]>;
  /** สถานะการรีเซ็ตอุปกรณ์ (ได้ 1 ครั้งทุก 90 วัน) */
  deviceResetStatus?(): Promise<{ can_reset: boolean; reset_available_at: string | null }>;
  /**
   * รีเซ็ต = ออกจากทุกเครื่องอื่น (ลบทีละเครื่องไม่ได้).
   * ใช้ได้จากเครื่องที่อยู่ในรายการ 5 เครื่อง และ 1 ครั้งทุก 90 วัน.
   */
  revokeOtherDevices?(): Promise<{ revoked_count: number; reset_available_at: string | null }>;
  closeAccount?(password: string): Promise<void>;
  submitHelpReport?(input: {
    category: string;
    subject: string;
    detail: string;
    email: string;
  }): Promise<{ id: string }>;
  submitTakedown?(input: {
    reporter_name: string;
    reporter_email: string;
    reporter_phone?: string;
    work_url: string;
    detail: string;
    evidence?: string;
  }): Promise<{ id: string; status: string }>;
  listAdminReports?(status?: string): Promise<AdminHelpReportRow[]>;
  reviewAdminReport?(id: string, status: string, note?: string): Promise<void>;
  listAdminTakedowns?(status?: string): Promise<AdminTakedownRow[]>;
  reviewAdminTakedown?(id: string, status: string, note?: string): Promise<void>;
  adminModerationCounts?(): Promise<{ reports_open: number; takedowns_open: number }>;
  listAdminComments?(opts?: {
    status?: 'all' | 'visible' | 'hidden' | 'deleted';
    q?: string;
    limit?: number;
  }): Promise<AdminCommentRow[]>;
  setAdminCommentStatus?(
    commentId: string,
    status: 'visible' | 'hidden' | 'deleted',
    note?: string,
  ): Promise<{ id: string; status: string }>;
  listAdminProfilePosts?(opts?: {
    status?: 'all' | ProfilePostStatus;
    q?: string;
    limit?: number;
  }): Promise<AdminProfilePostRow[]>;
  setAdminProfilePostStatus?(
    postId: string,
    status: ProfilePostStatus,
    note?: string,
  ): Promise<{ id: string; status: string }>;
  listAdminProfilePostComments?(opts?: {
    status?: 'all' | ProfilePostStatus;
    q?: string;
    limit?: number;
  }): Promise<AdminProfilePostCommentRow[]>;
  setAdminProfilePostCommentStatus?(
    commentId: string,
    status: ProfilePostStatus,
    note?: string,
  ): Promise<{ id: string; status: string }>;
  listCategories(activeOnly?: boolean): Promise<Category[]>;
  upsertCategory(input: {
    id?: string;
    name: string;
    slug: string;
    icon_key: CategoryIconKey;
    sort_order: number;
    active: boolean;
    requires_adult?: boolean;
  }): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
  listWorkTypes(activeOnly?: boolean): Promise<WorkType[]>;
  upsertWorkType(input: {
    id?: string;
    name: string;
    slug: string;
    maps_to_kind?: 'novel' | 'manga' | null;
    sort_order: number;
    active: boolean;
  }): Promise<WorkType>;
  deleteWorkType(id: string): Promise<void>;
  listBanners(activeOnly?: boolean): Promise<HeroBanner[]>;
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
  }): Promise<HeroBanner>;
  deleteBanner(id: string): Promise<void>;
  getSiteAssets(): Promise<SiteAssetsMap>;
  updateSiteAsset(key: SiteAssetKey, imageUrl: string): Promise<SiteAssetsMap>;
  resetSiteAsset(key: SiteAssetKey): Promise<SiteAssetsMap>;

  /** Writer / admin author flow (real Supabase when not mock) */
  isAdmin(): Promise<boolean>;
  getMyAuthor(): Promise<AuthorRecord | null>;
  applyAuthor(input: import('./writerApply').ApplyAuthorInput): Promise<AuthorRecord>;
  listAuthors(status?: AuthorStatus | 'all'): Promise<AuthorRecord[]>;
  upsertPayoutProfile?(input: import('./writerApply').WriterPayoutProfileInput): Promise<import('./writerApply').WriterPayoutProfile>;
  /** ยืนยันตัวตนสำหรับถอนเงิน: สถานะของตัวเอง (ไม่คืนเอกสาร) */
  myPayoutIdentity?(): Promise<WriterPayoutIdentity>;
  /** อัปโหลดเอกสาร (รูปภาพ) เข้า bucket ส่วนตัว คืน path ที่ใช้ส่งให้ saveWriterPayoutSettings */
  uploadPayoutDocument?(kind: PayoutDocKind, file: Blob): Promise<string>;
  /** บันทึกครั้งเดียว: ข้อมูลรับเงิน + ยืนยันตัวตน → เข้าคิวให้แอดมินตรวจ (ถอนได้หลังอนุมัติ) */
  saveWriterPayoutSettings?(input: WriterPayoutSettingsInput): Promise<WriterPayoutIdentity>;
  /** แอดมินการเงิน: ดูข้อมูลยืนยันตัวตนของ Creator */
  adminAuthorIdentity?(authorId: string): Promise<AdminAuthorIdentity>;
  /** แอดมินการเงิน: อนุมัติ / ไม่อนุมัติ การยืนยันตัวตน (ไม่อนุมัติต้องมีเหตุผล) */
  adminReviewPayoutIdentity?(authorId: string, decision: 'approved' | 'rejected', note?: string): Promise<void>;
  /** แอดมินการเงิน: คิวยืนยันตัวตน */
  adminListPayoutIdentities?(status?: PayoutIdentityStatus | 'all'): Promise<AdminPayoutIdentityRow[]>;
  /** แอดมินการเงิน: ลิงก์ดูเอกสาร (อายุสั้น) */
  adminPayoutDocUrl?(path: string): Promise<string>;
  reviewAuthor(
    authorId: string,
    decision: 'approved' | 'rejected',
    reason: string,
  ): Promise<AuthorRecord>;
  setAuthorStatus?(
    authorId: string,
    status: 'approved' | 'suspended' | 'rejected',
    reason?: string,
  ): Promise<AuthorRecord>;
  /**
   * Admin: demote approved/suspended Creator to rejected reader state
   * (clears approved_at, hides published works, allows re-apply).
   */
  revokeCreator?(authorId: string, reason?: string): Promise<AuthorRecord>;
  /** Admin: change a Creator's pen name (follows on every work). */
  adminSetAuthorPenName?(authorId: string, displayName: string): Promise<AuthorRecord>;
  listWriterWorks(): Promise<WriterWork[]>;
  listAuthorWorksForAdmin?(authorId: string): Promise<WriterWork[]>;
  setWorkStatus?(
    workId: string,
    status: 'published' | 'draft' | 'pending_review' | 'suspended' | 'takedown',
    note?: string,
  ): Promise<{ id: string; status: string }>;
  listAdminActivity?(opts?: {
    q?: string;
    action?: string;
    limit?: number;
  }): Promise<AdminActivityRow[]>;
  adminDashboardStats?(): Promise<AdminDashboardStats>;
  getWriterWork(workId: string): Promise<WriterWork>;
  saveWriterWork(input: SaveWriterWorkInput): Promise<WriterWork>;
  setWriterWorkPublication?(workId: string, status: 'draft' | 'pending_review'): Promise<void>;
  /** Soft-delete: hide from creator list + public catalog (keeps rows for purchase history). */
  deleteWriterWork?(workId: string): Promise<void>;
  saveWriterWorkAccess?(input: SaveWriterWorkAccessInput): Promise<WriterWork>;
  listWriterChapters(workId: string): Promise<WriterChapter[]>;
  /** Batch list chapters for many works (lite — no page signed URLs). */
  listWriterChaptersByWorkIds?(workIds: string[]): Promise<Record<string, WriterChapter[]>>;
  getWriterChapter(chapterId: string): Promise<WriterChapter>;
  saveWriterChapter(input: SaveWriterChapterInput): Promise<WriterChapter>;
  publishChapter(chapterId: string, publishAt?: string | null): Promise<WriterChapter>;
  submitChapterForReview?(chapterId: string, publishAt?: string | null): Promise<WriterChapter>;
  adminApproveWork?(workId: string): Promise<{ work_id: string; status: string; chapters_approved: number }>;
  adminRejectWork?(workId: string, note?: string | null): Promise<{ work_id: string; status: string }>;
  adminApproveChapter?(chapterId: string): Promise<WriterChapter>;
  adminRejectChapter?(chapterId: string, note?: string | null): Promise<WriterChapter>;
  hideChapter(chapterId: string): Promise<WriterChapter>;
  listChapterEditLog(chapterId: string): Promise<ChapterEditLogEntry[]>;
  recordChapterView?(chapterId: string): Promise<number>;
  recordWorkView?(workId: string): Promise<number>;

  /** Soft-launch finance (admin credit + tiers + payout) */
  adminGrantGold?(
    userId: string,
    amount: number,
    reason: string,
    opts?: { countCycle?: boolean },
  ): Promise<{
    transaction_id: string;
    balance: number;
    amount: number;
    cycle_bonus?: number;
  }>;
  /** Soft-launch: superadmin credits an active CMS coin pack (paid → tube, pack bonus separate) */
  softMockTopupPack?(packId: string, userId?: string): Promise<{
    transaction_id: string;
    balance: number;
    coins_added: number;
    paid_coins: number;
    pack_bonus: number;
    cycle_bonus: number;
    replayed: boolean;
  }>;
  listUsersForAdmin?(): Promise<AdminUserRow[]>;
  readerTopupCycleStatus?(): Promise<import('./types').TopupCycleStatusInfo>;
  adminTopupCycleReport?(): Promise<import('./types').TopupCycleReportInfo>;
  adminListTopupCycles?(limit?: number): Promise<import('./types').TopupCycleUserRow[]>;
  adminSetTopupDeal?(
    userId: string,
    deal: import('./types').TopupDealKind,
  ): Promise<{ user_id: string; topup_deal: import('./types').TopupDealKind }>;
  adminResetTopupCycle?(userId: string, reason: string): Promise<{ user_id: string; progress: number }>;
  adminUpdateTopupCycleSettings?(
    patch: Partial<import('./types').TopupCycleSettingsInfo>,
  ): Promise<import('./types').TopupCycleSettingsInfo>;
  adminListReaderRankDefs?(): Promise<ReaderRankDefRow[]>;
  adminUpsertReaderRankDef?(input: {
    id: string;
    label: string;
    min_lifetime: number;
    min_cycles: number;
    frame?: string;
    sort_order?: number;
    bonus_percent?: number;
  }): Promise<ReaderRankDefRow & { refreshed_profiles?: number }>;
  adminListNearTopupThreshold?(
    kind?: 'any' | 'near_mid' | 'near_full',
  ): Promise<Array<{
    user_id: string;
    display_name: string;
    email: string;
    progress: number;
    mid_awarded: boolean;
    signal: string;
  }>>;
  adminListReaderCrmCohort?(
    kind: import('./types').ReaderCrmCohortKind,
    days?: number,
    limit?: number,
    minGold?: number,
  ): Promise<import('./types').ReaderCrmCohortRow[]>;
  adminSetProfileCrm?(
    userId: string,
    input: { notes?: string; tags?: string[] },
  ): Promise<{ user_id: string; crm_notes: string; crm_tags: string[] }>;
  adminSetProfileCosmetics?(
    userId: string,
    input: {
      avatar_url?: string | null;
      comment_frame?: string | null;
      author_banner_url?: string | null;
    },
  ): Promise<{
    user_id: string;
    avatar_url?: string | null;
    comment_frame?: string | null;
    author_banner_url?: string | null;
  }>;
  adminListCollectionItems?(input?: {
    q?: string;
    item_type?: import('./types').CollectionItemType | '';
    limit?: number;
    offset?: number;
  }): Promise<import('./types').CollectionItem[]>;
  adminUpsertCollectionItem?(input: {
    id?: string | null;
    slug: string;
    name: string;
    description?: string;
    item_type: import('./types').CollectionItemType;
    rarity: import('./types').CollectionRarity;
    is_limited?: boolean;
    source_kind?: string;
    creator_user_id?: string | null;
    related_work_id?: string | null;
    related_category_slugs?: string[];
    preview_object_path?: string | null;
    thumbnail_object_path?: string | null;
    asset_object_path?: string | null;
    visibility?: import('./types').CollectionVisibility;
    review_status?: import('./types').CollectionReviewStatus;
    distribution_status?: import('./types').CollectionDistributionStatus;
    asset_status?: import('./types').CollectionAssetStatus;
    metadata?: Record<string, unknown>;
    suspended_reason?: string | null;
  }): Promise<import('./types').CollectionItem>;
  adminGrantCollectionItem?(input: {
    user_id: string;
    item_id: string;
    source_kind?: import('./types').CollectionGrantSourceKind | string;
    source_ref?: string | null;
    reason?: string | null;
    idempotency_key?: string | null;
    is_private_legacy?: boolean;
  }): Promise<{ grant_id: string; ownership_id: string; user_id: string; item_id: string; active_grant_count: number; replayed?: boolean }>;
  adminRevokeCollectionGrant?(grantId: string, reason: string): Promise<{ grant_id: string; user_id: string; item_id: string; ownership_status: string }>;
  adminRevokeCollectionOwnership?(userId: string, itemId: string, reason: string): Promise<import('./types').CollectionOwnershipRow>;
  adminListCollectionGrants?(input?: {
    user_id?: string | null;
    item_id?: string | null;
    limit?: number;
    offset?: number;
  }): Promise<import('./types').CollectionGrantHistoryRow[]>;
  adminGetCollectionSettings?(): Promise<import('./types').CollectionSettingsInfo>;
  adminUpdateCollectionSettings?(patch: Partial<import('./types').CollectionSettingsInfo>): Promise<import('./types').CollectionSettingsInfo>;
  /** Phase 2 */
  collectionReaderStats?(userId?: string, period?: string): Promise<Record<string, unknown>>;
  collectionCreatorStats?(authorId?: string | null): Promise<Record<string, unknown>>;
  collectionListMyAchievements?(): Promise<Array<Record<string, unknown>>>;
  collectionUpsertPrivacySettings?(patch: {
    stats_public?: boolean;
    affinity_public?: boolean;
    achievements_public?: boolean;
  }): Promise<Record<string, unknown>>;
  collectionRecomputeAffinity?(year: number, month: number): Promise<Record<string, unknown>>;
  collectionEvaluateMyAchievements?(trigger?: string, forceGrant?: boolean): Promise<Record<string, unknown>>;
  collectionDrainMyAchievementJobs?(limit?: number): Promise<Record<string, unknown>>;
  collectionRegisterAssetValidation?(patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  adminListAchievements?(input?: { q?: string; limit?: number; offset?: number }): Promise<Array<Record<string, unknown>>>;
  adminUpsertAchievement?(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  adminGrantAchievement?(userId: string, achievementId: string, sourceRef?: string | null): Promise<Record<string, unknown>>;
  adminEvaluateAchievementHistorical?(achievementId: string, limit?: number): Promise<Record<string, unknown>>;
  adminListCollectionOutbox?(status?: string | null, limit?: number): Promise<Array<Record<string, unknown>>>;
  adminRetryCollectionOutbox?(limit?: number): Promise<Record<string, unknown>>;
  /** Phase 3 Creator Fan Rewards */
  creatorRewardDashboard?(): Promise<Record<string, unknown>>;
  creatorListMyRewards?(input?: { q?: string; limit?: number; offset?: number }): Promise<Array<Record<string, unknown>>>;
  creatorUpsertReward?(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  creatorSubmitReward?(id: string): Promise<Record<string, unknown>>;
  creatorSubmitRewardRevision?(id: string, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  adminListCreatorRewards?(status?: string | null, limit?: number): Promise<Array<Record<string, unknown>>>;
  adminReviewCreatorReward?(id: string, action: string, note?: string, rarity?: string | null): Promise<Record<string, unknown>>;
  adminListRewardRevisions?(rewardId: string): Promise<Array<Record<string, unknown>>>;
  adminListRewardReviewHistory?(rewardId: string): Promise<Array<Record<string, unknown>>>;
  collectionListWorkRewards?(workId: string): Promise<Array<Record<string, unknown>>>;
  collectionListCreatorPublicRewards?(authorId: string): Promise<Array<Record<string, unknown>>>;
  collectionCreatorRewardProgress?(rewardId: string): Promise<Record<string, unknown>>;
  collectionEvaluateCreatorRewards?(trigger?: string): Promise<Record<string, unknown>>;
  collectionRequestServerAssetValidation?(objectPath: string): Promise<Record<string, unknown>>;
  collectionServerAcceptAssetValidation?(objectPath: string, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Phase 4 Events */
  collectionListEvents?(status?: string | null, limit?: number): Promise<Array<Record<string, unknown>>>;
  collectionGetEvent?(slug: string): Promise<Record<string, unknown>>;
  collectionOptInEvent?(eventId: string): Promise<Record<string, unknown>>;
  collectionEventProgress?(eventId: string): Promise<Record<string, unknown>>;
  adminListEvents?(status?: string | null, limit?: number): Promise<Array<Record<string, unknown>>>;
  adminUpsertEvent?(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  adminSetEventStatus?(id: string, status: string, note?: string): Promise<Record<string, unknown>>;
  /** Phase 5 Identity / Wrapped */
  collectionGetMyIdentityCard?(kind?: 'reader' | 'creator'): Promise<Record<string, unknown>>;
  collectionUpsertIdentityCard?(kind: 'reader' | 'creator', patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  collectionPublishIdentityCard?(kind?: 'reader' | 'creator'): Promise<Record<string, unknown>>;
  collectionUnpublishIdentityCard?(kind?: 'reader' | 'creator'): Promise<Record<string, unknown>>;
  collectionGetPublicIdentityCard?(token: string): Promise<Record<string, unknown>>;
  collectionBuildMonthlySummary?(year: number, month: number): Promise<Record<string, unknown>>;
  collectionBuildYearlyWrapped?(year: number): Promise<Record<string, unknown>>;
  collectionResolveReaderIdentityLabel?(): Promise<Record<string, unknown>>;
  collectionRegenerateIdentityShareToken?(kind?: 'reader' | 'creator'): Promise<Record<string, unknown>>;
  /** authorId null => caller's own author. Payload may include a private `financial` block; never render it. */
  collectionBuildCreatorYearlySummary?(year: number, authorId?: string | null): Promise<Record<string, unknown>>;
  /** Active card templates selectable for the given card kind (reads RLS-protected card_templates). */
  collectionListCardTemplates?(kind?: 'reader' | 'creator'): Promise<Array<Record<string, unknown>>>;
  /** Unlocked creator-eligible achievements (audience creator|both) for featured selection. */
  collectionListMyCreatorAchievements?(): Promise<Array<Record<string, unknown>>>;
  adminListCardTemplates?(kind?: string | null, limit?: number, offset?: number): Promise<Array<Record<string, unknown>>>;
  adminUpsertCardTemplate?(id: string | null, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  adminListIdentityRules?(limit?: number, offset?: number): Promise<Array<Record<string, unknown>>>;
  adminUpsertIdentityRule?(id: string | null, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** patch omitted/null => read; object => update (superadmin only). */
  adminWrappedSettings?(patch?: Record<string, unknown> | null): Promise<Record<string, unknown>>;
  adminNotifyReader?(
    userId: string,
    title: string,
    body: string,
  ): Promise<{ id: string; user_id: string; title: string; body: string }>;
  adminCrmIssueWinbackCode?(
    userId: string,
    gold?: number,
    label?: string,
    notify?: boolean,
  ): Promise<{
    user_id: string;
    email: string;
    code: string;
    gold: number;
  }>;
  /** Admin: active | suspended (ระงับ) | closed (แบน) */
  adminSetProfileStatus?(
    userId: string,
    status: 'active' | 'suspended' | 'closed',
    note?: string,
  ): Promise<{ user_id: string; status: string; devices_revoked?: number }>;
  adminListCoinPacks?(): Promise<import('./types').CoinPack[]>;
  adminUpsertCoinPack?(input: {
    id?: string | null;
    name: string;
    coins: number;
    bonus_coins: number;
    /** 0 = ทุกครั้ง, N = N ครั้งแรกต่อผู้ใช้ */
    bonus_claim_limit?: number;
    amount_thb: number;
    active?: boolean;
  }): Promise<import('./types').CoinPack>;
  adminGetReaderTopupPricing?(): Promise<ReaderTopupPricingSettings>;
  adminUpdateReaderTopupPricing?(input: ReaderTopupPricingSettings): Promise<ReaderTopupPricingSettings>;
  adminListGoldPromoCodes?(): Promise<GoldPromoCodeRow[]>;
  adminUpsertGoldPromoCode?(input: {
    code: string;
    label?: string;
    gold_per_redeem: number;
    total_gold_limit: number;
    active?: boolean;
    /** null = ไม่จำกัดจำนวนคน (ใช้ลิมิต Gold อย่างเดียว) */
    max_users?: number | null;
    /** ว่าง = ทุกคนใช้ได้ */
    allowed_emails?: string[];
  }): Promise<GoldPromoCodeRow>;
  redeemGoldPromoCode?(code: string): Promise<{
    code: string;
    gold: number;
    transaction_id: string;
    /** ยอดใช้ได้รวม (เหรียญที่เติมเอง + เหรียญฟรี) */
    balance: number;
    /** โค้ดแจก Gold ให้เป็นเหรียญฟรี (หมดอายุได้) */
    free?: boolean;
    expires_at?: string | null;
    expiry_days?: number;
  }>;
  /** ล็อตเหรียญฟรีของฉัน (ยอด/วันหมดอายุ/สถานะ) */
  myFreeCoins?(): Promise<{ balance: number; nearest_expires_at: string | null; lots: import('./types').FreeCoinLot[] }>;
  adminFreeCoinSummary?(): Promise<AdminFreeCoinSummary>;
  adminListFreeCoinSpends?(input?: { limit?: number; search?: string }): Promise<AdminFreeCoinSpendRow[]>;
  adminListFreeCoinLots?(input?: { status?: 'active' | 'used' | 'expired' | ''; limit?: number }): Promise<AdminFreeCoinLotRow[]>;
  adminSetFreeCoinExpiryDays?(days: number): Promise<number>;
  /** กวาดเหรียญหมดอายุทั้งระบบลง ledger — คืนจำนวนเหรียญที่ตัด */
  adminExpireFreeCoins?(): Promise<number>;
  /** เมลแจ้งเตือน: สรุปจำนวนที่ส่ง (ช่วงเวลา ISO, to = ไม่รวม) */
  adminEmailSummary?(range?: { from?: string; to?: string }): Promise<AdminEmailSummary>;
  adminListEmailLog?(filter?: AdminEmailLogFilter): Promise<{ total: number; rows: AdminEmailLogRow[] }>;
  adminListEmailTypes?(): Promise<AdminEmailType[]>;
  adminSetEmailTypeEnabled?(key: string, enabled: boolean): Promise<void>;
  /** ส่งซ้ำเมลที่ล้มเหลว (เข้าคิวใหม่) */
  adminRetryEmail?(id: string): Promise<void>;
  /** LINE: ค่าสาธารณะ (ปุ่มล็อกอิน / ลิงก์เพิ่มเพื่อน) — ไม่มีใน mock */
  linePublicConfig?(): Promise<LinePublicConfig>;
  /** ขอ URL หน้าอนุญาตของ LINE (เก็บ nonce ผูกกับเบราว์เซอร์ไว้ใน sessionStorage) */
  lineLoginStart?(opts: { mode: 'login' | 'link'; next?: string }): Promise<string>;
  /** แลกโทเค็นแบบใช้ครั้งเดียวจาก callback เป็น session แล้วลงทะเบียนอุปกรณ์ */
  lineLoginFinish?(tokenHash: string): Promise<SessionUser>;
  /** Google: redirect ไปหน้ายินยอมของ Google แล้วกลับมาที่ /auth/google/callback */
  googleLoginStart?(next: string): Promise<void>;
  /** Google: อ่าน session หลัง redirect กลับมา แล้วลงทะเบียนอุปกรณ์ (เหมือนการล็อกอินปกติ) */
  googleLoginFinish?(): Promise<SessionUser>;
  myLineIdentity?(): Promise<MyLineIdentity>;
  unlinkMyLine?(): Promise<void>;
  /** บัญชีที่สมัครด้วย LINE: ตั้งชื่อที่แสดง + วันเกิด (ไม่บังคับ — ใช้ปลดล็อกเนื้อหา 18+) */
  completeLineProfile?(input: { display_name: string; birth_date: string }): Promise<SessionUser>;
  /** ผูกอีเมลจริงให้บัญชี LINE: ขอรหัส → ยืนยันรหัส */
  requestEmailBind?(email: string): Promise<void>;
  verifyEmailBind?(code: string): Promise<SessionUser>;
  adminLineSettings?(): Promise<LineSettings>;
  adminLineSaveSettings?(patch: LineSettingsPatch): Promise<LineSettings>;
  adminLineSummary?(): Promise<LineSummary>;
  adminLineStatus?(): Promise<LineAdminStatus>;
  adminLineListMessages?(filter?: LineMessageFilter): Promise<{ total: number; rows: LineMessageRow[] }>;
  adminLineSetMessagesStatus?(ids: string[], status: 'new' | 'handled'): Promise<number>;
  /** อัปโหลดรูป + สร้าง Rich menu ตามค่าที่บันทึกไว้ แล้วตั้งเป็นเมนูหลักของ OA (superadmin) */
  adminLineSyncMenu?(imageBase64: string): Promise<{ rich_menu_id: string }>;
  /** อัปโหลดรูปพื้นหลังปุ่ม (superadmin) คืนพาธในบักเก็ต */
  adminLineUploadMenuImage?(blob: Blob): Promise<string>;
  /** โหลดรูปพื้นหลังปุ่มเพื่อแสดงตัวอย่าง */
  adminLineMenuImageBlob?(path: string): Promise<Blob>;
  /** ลบรูปที่ไม่ได้ใช้แล้ว (best-effort) */
  adminLineRemoveMenuImages?(paths: string[]): Promise<void>;
  adminLineDeleteMenu?(): Promise<void>;
  writerAchievement?(authorId?: string): Promise<import('./types').WriterAchievementInfo>;
  readerAchievement?(): Promise<import('./types').ReaderAchievementInfo>;
  notifyWriterChapterIssue?(input: {
    author_id: string;
    work_id: string;
    chapter_id?: string | null;
    message: string;
  }): Promise<import('./types').AppNotification>;
  listNotifications?(limit?: number): Promise<import('./types').AppNotification[]>;
  markNotificationsRead?(): Promise<number>;
  markNotificationRead?(id: string): Promise<boolean>;
  adminCategoryWorkCounts?(): Promise<Record<string, number>>;
  adminSetWriterTier?(authorId: string, tierId: string, reason: string, lockMonths?: number | null): Promise<unknown>;
  listWriterTierDefs?(): Promise<WriterTierDefRow[]>;
  adminUpsertWriterTierDef?(input: {
    id: string;
    label: string;
    promote_target: number;
    maintain_need: number;
    fee_bps: number;
    payouts_per_month?: number | null;
    payout_min?: number;
    payout_max?: number;
    can_promo_banner?: boolean;
  }): Promise<WriterTierDefRow>;
  adminCreateWriterTierDef?(input?: {
    label?: string;
    fee_bps?: number;
    promote_target?: number;
    maintain_need?: number;
    payouts_per_month?: number | null;
    payout_min?: number;
    payout_max?: number;
    can_promo_banner?: boolean;
  }): Promise<WriterTierDefRow>;
  adminDeleteWriterTierDef?(id: string): Promise<{ deleted: boolean; id: string }>;
  listWriterTierHistory?(authorId?: string): Promise<WriterTierHistoryRow[]>;
  listWriterDealCodes?(): Promise<WriterDealCodeRow[]>;
  upsertWriterDealCode?(input: {
    code: string;
    label: string;
    start_tier_id: string;
    lock_months: number;
    active?: boolean;
    status?: WriterDealStatus;
    note?: string;
  }): Promise<WriterDealCodeRow>;
  lookupWriterDeal?(code: string): Promise<WriterDealCodeRow | null>;
  myWriterFinance?(): Promise<WriterFinanceInfo>;
  /** Count paid unlocks across this writer's works */
  writerUnlockCount?(): Promise<number>;
  /** Convert available Diamond → Gold (rate from platform_settings) */
  convertDiamondToGold?(amount: number): Promise<{
    transaction_id: string;
    amount: number;
    gold_out?: number;
    rate?: number;
    gold_balance: number;
    diamond_available: number;
  }>;
  requestPayout?(amount: number, bankDocumentId: string | null, requestId: string): Promise<string>;
  upsertBankDocument?(storagePath: string): Promise<string>;
  listPayouts?(status?: string): Promise<AdminPayoutRow[]>;
  /** แอดมินการเงิน: เปิดดูเลขบัญชี/ที่อยู่ USDT เต็มเพื่อโอน (บันทึก audit) */
  adminRevealPayoutAccount?(payoutId: string): Promise<AdminPayoutAccountReveal>;
  listMyPayouts?(): Promise<AdminPayoutRow[]>;
  reviewPayout?(payoutId: string, status: 'approved' | 'rejected', note: string): Promise<void>;
  markPayoutPaid?(payoutId: string, note: string): Promise<void>;
  verifyAuthorBank?(documentId: string, note: string): Promise<void>;
  adminGetPayoutPlatformSettings?(): Promise<PayoutPlatformSettings>;
  adminUpdatePayoutPlatformSettings?(input: {
    minimum_payout?: number;
    payout_extra_fee?: number;
    hold_days?: number;
    diamond_to_gold_rate?: number;
    diamond_to_baht_rate?: number;
    crypto_minimum_payout?: number;
  }): Promise<PayoutPlatformSettings>;

  /** Creator zone ops */
  writerSalesHistory?(opts?: { from?: string; to?: string; limit?: number }): Promise<WriterSaleRow[]>;
  writerSalesDaily?(opts?: { from?: string; to?: string }): Promise<WriterSalesDayRow[]>;
  writerListReports?(limit?: number): Promise<WriterReportRow[]>;
  writerListComments?(opts?: {
    status?: 'visible' | 'hidden' | 'deleted' | 'all';
    includeDeleted?: boolean;
    limit?: number;
  }): Promise<WriterCommentRow[]>;
  writerSetCommentStatus?(
    commentId: string,
    status: 'visible' | 'hidden' | 'deleted',
    note?: string,
  ): Promise<{ id: string; status: string }>;
  writerListBlocks?(limit?: number): Promise<WriterBlockRow[]>;
  writerBlockUser?(userId: string, note?: string): Promise<{ user_id: string; blocked: boolean }>;
  writerUnblockUser?(userId: string): Promise<{ user_id: string; blocked: boolean }>;
}

export interface WriterSaleRow {
  id: string;
  created_at: string;
  buyer_id: string;
  buyer_name: string;
  work_id: string;
  work_title: string;
  work_slug: string;
  chapter_id: string;
  chapter_number: number;
  chapter_title: string;
  writer_amount: number;
  sale_amount: number;
}

export interface WriterSalesDayRow {
  day: string;
  sales_count: number;
  writer_amount: number;
}

export interface WriterReportRow {
  id: string;
  reason: string;
  status: string;
  created_at: string;
  work_id: string | null;
  work_title: string | null;
  work_slug: string | null;
  chapter_id: string | null;
  chapter_number: number | null;
  reporter_name: string;
}

export interface WriterCommentRow {
  id: string;
  body: string;
  status: 'visible' | 'hidden' | 'deleted';
  created_at: string;
  user_id: string;
  display_name: string;
  avatar_url?: string | null;
  work_id: string | null;
  work_title: string | null;
  work_slug: string | null;
  chapter_id: string | null;
  chapter_number: number | null;
}

export interface WriterBlockRow {
  user_id: string;
  display_name: string;
  avatar_url?: string | null;
  note?: string | null;
  created_at: string;
}


export interface AdminUserRow {
  user_id: string;
  email: string;
  display_name: string;
  status: string;
  gold: number;
  avatar_url?: string | null;
  comment_frame?: string | null;
  author_id: string | null;
  author_status: string | null;
  author_display_name: string | null;
  author_banner_url?: string | null;
  created_at: string;
  topup_deal?: import('./types').TopupDealKind;
  cycle_progress?: number;
  cycle_bonus_lifetime?: number;
  last_read_at?: string | null;
  crm_notes?: string;
  crm_tags?: string[];
}

export interface AdminLedgerRow {
  id: string;
  transaction_id: string;
  account: string;
  amount: number;
  currency: string;
  kind: string;
  label: string;
  created_at: string;
  user_id?: string | null;
  author_id?: string | null;
  email?: string;
  display_name?: string;
  author_name?: string;
}

export interface AdminPaymentRow {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  pack_id: string | null;
  pack_name: string;
  provider: string;
  provider_ref: string | null;
  status: string;
  coins: number;
  amount_thb: number;
  transaction_id: string | null;
  created_at: string;
}

/** สรุปเหรียญฟรี (แยกจากการเงินหลัก — ไม่นับเป็นกำไร) */
export interface AdminFreeCoinSummary {
  expiry_days: number;
  granted_total: number;
  granted_lots: number;
  granted_users: number;
  spent_total: number;
  spent_count: number;
  spent_users: number;
  expired_total: number;
  outstanding_total: number;
  /** ค่าคอมของเราจากเหรียญฟรี — ไม่รวมอยู่ใน platform_revenue จึงห้ามนับเป็นกำไร */
  fee_not_counted_total: number;
  /** ไดมอนด์ที่ครีเอเตอร์ได้จากเหรียญฟรี = เงินจริงที่ต้องจ่าย → หักออกจากกำไร */
  creator_cost_total: number;
  platform_revenue_total: number;
  profit_after_free_cost: number;
}

export interface AdminFreeCoinSpendRow {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  kind: 'chapter' | 'work' | 'auto';
  price: number;
  free_used: number;
  paid_used: number;
  writer_amount: number;
  fee_amount: number;
  author_name: string;
  work_title: string;
  chapter_title: string;
  chapter_number: number | null;
  allocations: Array<{ lot_id: string; source_ref: string; amount: number }>;
  created_at: string;
}

export interface AdminFreeCoinLotRow {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  source_ref: string;
  amount: number;
  remaining: number;
  expired_amount: number;
  spent_amount: number;
  expiry_days: number;
  granted_at: string;
  expires_at: string;
  status: 'active' | 'used' | 'expired';
}

export type AdminEmailStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';

export interface AdminEmailSummary {
  total: number;
  sent: number;
  failed: number;
  /** รอส่ง + กำลังส่ง */
  queued: number;
  /** ถูกข้ามเพราะแอดมินปิดประเภทนี้ไว้ */
  skipped: number;
  unique_recipients: number;
  by_type: Array<{ type_key: string; label: string; total: number; sent: number; failed: number; skipped: number }>;
}

export interface AdminEmailLogFilter {
  /** ISO — เริ่ม (รวม) */
  from?: string;
  /** ISO — สิ้นสุด (ไม่รวม) */
  to?: string;
  type?: string;
  status?: AdminEmailStatus | '';
  /** ค้นชื่อ/อีเมลผู้รับ */
  search?: string;
  limit?: number;
  offset?: number;
}

export interface AdminEmailLogRow {
  id: string;
  type_key: string;
  type_label: string;
  user_id: string;
  recipient_email: string;
  recipient_name: string;
  subject: string;
  status: AdminEmailStatus;
  attempts: number;
  last_error: string;
  created_at: string;
  sent_at: string | null;
}

export interface AdminEmailType {
  key: string;
  label: string;
  description: string;
  category: string;
  enabled: boolean;
  /** ฟังก์ชันหลัก — ปิดไม่ได้ */
  locked: boolean;
  sort: number;
  updated_at: string;
}

// ── LINE ────────────────────────────────────────────────────────────────────
export interface LinePublicConfig {
  login_enabled: boolean;
  add_friend_url: string;
}

export interface MyLineIdentity {
  linked: boolean;
  display_name: string;
  linked_at: string | null;
  /** false = บัญชีที่สมัครด้วย LINE และยังไม่ได้ผูกอีเมลจริง */
  has_real_email: boolean;
}

export interface LineMenuButton {
  label: string;
  type: 'uri' | 'message';
  /** uri: ขึ้นต้นด้วย / (ต่อท้ายโดเมนเว็บ) หรือ https:// · message: ข้อความที่ผู้ใช้ส่งเข้าแชท */
  value: string;
  color: string;
  /** ไอคอนบนรูปเมนู: globe | coin | chat | help (ไม่ระบุ = เลือกให้ตามชนิดปุ่ม) */
  icon?: string;
  /** รูปพื้นหลังปุ่ม (พาธในบักเก็ต line-menu เช่น btn/xxx.jpg) · null/ไม่ระบุ = ใช้สีปุ่ม */
  bg_image?: string | null;
  /** แสดงไอคอน + ชื่อปุ่มบนรูปเมนู · true = แสดง · ไม่ระบุ/false = ซ่อน (ชื่อปุ่ม label ยังใช้เป็นข้อความของ LINE) */
  show_label?: boolean;
}

export interface LineAutoReply {
  keywords: string[];
  reply: string;
}

export interface LineFlowOption {
  label: string;
  /** id ของโหนดถัดไป หรือ 'human' (ส่งเข้ากล่องแอดมิน) */
  next: string;
}

export interface LineFlowNode {
  /** a-z 0-9 _ - (≤32) · 'root' = เมนูหลัก */
  id: string;
  /** ชื่อไว้เลือกในหน้าแอดมินเท่านั้น */
  title: string;
  reply: string;
  options: LineFlowOption[];
}

export interface LineSettings {
  login_enabled: boolean;
  /** เมนูแบบมีขั้นตอน (ปุ่ม Quick Reply) */
  guided_enabled: boolean;
  flow_nodes: LineFlowNode[];
  webhook_enabled: boolean;
  oa_add_friend_url: string;
  welcome_message: string;
  auto_ack_enabled: boolean;
  ack_message: string;
  inquiry_prompt: string;
  auto_replies: LineAutoReply[];
  menu: LineMenuButton[];
  menu_chat_bar_text: string;
  menu_bg: string;
  rich_menu_id: string;
  menu_synced_at: string | null;
  updated_at: string;
  /** superadmin เท่านั้นที่แก้ค่า/ซิงก์เมนูได้ */
  can_manage: boolean;
}

export type LineSettingsPatch = Partial<
  Omit<LineSettings, 'rich_menu_id' | 'menu_synced_at' | 'updated_at' | 'can_manage'>
>;

export interface LineSummary {
  new_messages: number;
  total_messages: number;
  contacts: number;
  linked_accounts: number;
}

export interface LineAdminStatus {
  env: {
    login_channel: boolean;
    messaging_secret: boolean;
    messaging_token: boolean;
    email_sender: boolean;
  };
  app_url: string;
  webhook_url: string;
  callback_url: string;
  bot: { name: string; basic_id: string } | null;
  bot_error?: string;
  webhook: { endpoint: string; active: boolean } | null;
}

export interface LineMessageFilter {
  status?: 'new' | 'handled' | '';
  search?: string;
  limit?: number;
  offset?: number;
}

export interface LineMessageRow {
  id: string;
  kind: string;
  body: string;
  status: 'new' | 'handled';
  auto_replied: boolean;
  handled_at: string | null;
  created_at: string;
  line_user_id: string;
  line_name: string;
  picture_url: string;
  followed: boolean;
  user_id: string | null;
  site_name: string | null;
}

export interface AdminTopupSlipRow {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  payment_id: string | null;
  charge_id: string;
  /** สถานะรายการชำระ: pending / successful / failed / expired — successful แปลว่า Gold เข้าแล้ว */
  payment_status: string;
  amount_thb: number;
  coins: number;
  pack_name: string;
  storage_path: string;
  note: string;
  status: 'new' | 'reviewed';
  created_at: string;
  reviewed_at: string | null;
}

export interface GoldPromoCodeRow {
  id: string;
  code: string;
  label: string;
  gold_per_redeem: number;
  total_gold_limit: number;
  gold_redeemed: number;
  redeem_count: number;
  max_redeems: number;
  /** null = ไม่จำกัดจำนวนคนแยกจากลิมิต Gold */
  max_users?: number | null;
  /** อีเมลที่อนุญาต · ว่าง = ทุกคน */
  allowed_emails?: string[];
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface WriterTierDefRow {
  id: string;
  label: string;
  level: number;
  promote_target: number;
  maintain_need: number;
  fee_bps: number;
  payouts_per_month?: number | null;
  payout_min?: number;
  payout_max?: number;
  can_promo_banner?: boolean;
}

/** P4 reader cosmetic rank defs (ยศ / กรอบคอมเมนต์ / โบนัสเติมสะสม %) */
export interface ReaderRankDefRow {
  id: string;
  label: string;
  sort_order: number;
  min_lifetime: number;
  min_cycles: number;
  frame: string;
  /** Bonus % on paid top-up (0–100), from reader_rank_defs */
  bonus_percent: number;
  updated_at?: string;
}

/** รหัสแนะนำ / quotation เซลล์ → ระดับเริ่มต้น + จำนวนเดือนล็อค */
export type WriterDealStatus = 'active' | 'suspended' | 'cancelled';

export interface WriterDealCodeRow {
  code: string;
  label: string;
  start_tier_id: string;
  lock_months: number;
  active: boolean;
  /** active | suspended | cancelled — falls back from `active` if missing */
  status: WriterDealStatus;
  note?: string;
}

export interface WriterTierHistoryRow {
  id: string;
  author_id: string;
  from_tier: string;
  to_tier: string;
  reason: string;
  month_key: string;
  month_sales: number;
  note?: string | null;
  created_at: string;
}

export interface WriterFinanceInfo {
  author_id: string;
  available: number;
  diamond_balance: number;
  achievement: import('./types').WriterAchievementInfo | null;
  bank_document_id: string | null;
  bank_verified: boolean;
  payout_profile: import('./writerApply').WriterPayoutProfile | null;
  payout_profile_complete: boolean;
  /** Platform floor for withdrawal (Diamond) */
  platform_minimum_payout?: number;
  /** Fee when over free monthly quota (Diamond) */
  payout_extra_fee?: number;
  /** Days before writer earnings become withdrawable */
  hold_days?: number;
  /** Gold received per 1 Diamond when converting */
  diamond_to_gold_rate?: number;
  /** บาทต่อ 1 Diamond (แอดมินตั้งที่ /admin/payouts) */
  diamond_to_baht_rate?: number;
  /** ขั้นต่ำถอนช่องทางคริปโต (Diamond) — แอดมินตั้งที่ /admin/payouts */
  crypto_minimum_payout?: number;
}

export interface PayoutPlatformSettings {
  minimum_payout: number;
  crypto_minimum_payout: number;
  payout_extra_fee: number;
  hold_days: number;
  diamond_to_gold_rate: number;
  diamond_to_baht_rate: number;
}

export interface AdminPayoutRow {
  id: string;
  author_id: string;
  author_name: string;
  amount: number;
  /** Extra Diamond fee when over free monthly quota (0 = free slot). */
  fee_amount?: number;
  /** บาทต่อ 1 Diamond ที่บันทึกไว้ตอนสร้างคำขอ (ยอดโอน = amount × baht_rate) */
  baht_rate?: number | null;
  status: string;
  /** null = ยังไม่มีเอกสารบัญชีแนบกับคำขอนี้ */
  bank_document_id: string | null;
  bank_verified: boolean;
  created_at: string;
  paid_at?: string | null;
  admin_notes?: string | null;
  /** ข้อมูลที่ใช้โอน (snapshot ตอนแจ้งถอน) — เลขบัญชีเต็มไม่ส่งมาในรายการ ต้องกด reveal */
  payout_method?: 'bank' | 'crypto' | null;
  bank_name?: string | null;
  account_name?: string | null;
  /** 4 ตัวท้ายของเลขบัญชี */
  account_last4?: string | null;
  crypto_network?: string | null;
  has_bank_book?: boolean;
}

/** ข้อมูลโอนเต็ม — เรียกเฉพาะเมื่อแอดมินกดเปิดดู (บันทึก audit ทุกครั้ง) */
export interface AdminPayoutAccountReveal {
  payout_method: 'bank' | 'crypto' | null;
  bank_name: string | null;
  account_name: string | null;
  bank_account_number: string | null;
  crypto_network: string | null;
  crypto_address: string | null;
  /** path ในบัคเก็ต author-kyc — เปิดด้วย adminPayoutDocUrl */
  bank_book_paths: string[];
}

export interface AdminHelpReportRow {
  id: string;
  category: string;
  subject: string;
  detail: string;
  email: string;
  reporter_name?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'rejected' | 'reviewed';
  created_at: string;
  reason_raw?: string;
}

export interface AdminTakedownRow {
  id: string;
  reporter_name: string;
  reporter_email: string;
  work_url: string;
  work_title?: string | null;
  work_id?: string | null;
  detail: string;
  status: 'received' | 'reviewing' | 'resolved' | 'rejected' | 'open';
  admin_notes?: string | null;
  created_at: string;
}

export interface AdminCommentRow {
  id: string;
  chapter_id: string | null;
  work_id: string | null;
  user_id: string;
  display_name: string;
  body: string;
  status: 'visible' | 'hidden' | 'deleted';
  created_at: string;
  moderated_at?: string | null;
  moderate_note?: string | null;
  work_title?: string | null;
  work_slug?: string | null;
  chapter_number?: number | null;
  chapter_title?: string | null;
  like_count: number;
}

export interface AdminProfilePostRow {
  id: string;
  profile_id: string;
  author_id: string;
  display_name: string;
  body: string;
  status: ProfilePostStatus;
  created_at: string;
  moderated_at?: string | null;
  moderate_note?: string | null;
  like_count: number;
  comment_count: number;
  image_count: number;
  report_count: number;
}

export interface AdminProfilePostCommentRow {
  id: string;
  post_id: string;
  profile_id: string;
  user_id: string;
  display_name: string;
  body: string;
  status: ProfilePostStatus;
  created_at: string;
  moderated_at?: string | null;
  moderate_note?: string | null;
  report_count: number;
}

export interface AdminActivityRow {
  id: string;
  action: string;
  summary: string;
  actor_name: string;
  target_table: string;
  target_id: string | null;
  created_at: string;
  work_id?: string | null;
}

export interface AdminDashboardDay {
  day: string; // YYYY-MM-DD (Asia/Bangkok)
  topup: number;
  gmv: number;
  unlocks: number;
  /** Successful gateway THB that day */
  paid_thb?: number;
  /** Platform fee from unlock/tip (Diamond) */
  commission?: number;
  /** Payout over-quota fees (Diamond) */
  payout_fees?: number;
  /** commission + payout_fees */
  commission_total?: number;
}

export interface AdminDashboardMonth {
  month: string; // YYYY-MM (Asia/Bangkok)
  topup: number;
  gmv: number;
  unlocks: number;
  paid_thb?: number;
  commission?: number;
  payout_fees?: number;
  commission_total?: number;
}

export interface AdminDashboardStats {
  gold_liability: number;
  diamond_outstanding: number;
  /** Alias of gold_liability — Gold in reader wallets */
  gold_in_circulation?: number;
  /** Alias of diamond_outstanding — Diamond owed to creators */
  diamond_in_circulation?: number;
  /** Sum of platform_revenue ledger */
  platform_revenue_total?: number;
  /** Platform fee from unlocks/tips (Diamond) */
  commission_spend?: number;
  /** Extra payout fees charged over free quota (Diamond) */
  commission_payout_fees?: number;
  /** commission_spend + commission_payout_fees */
  commission_withdraw_side?: number;
  lifetime_gmv?: number;
  topup_cycles_completed?: number;
  /** Assumed THB margin from completed topup cycles */
  topup_margin_assumed_thb?: number;
  topup_pg_fee_assumed_thb?: number;
  /** Lifetime successful top-up THB (customer money) */
  topup_paid_thb_total?: number;
  /** Lifetime Gold credited from paid packs (excludes bonus) */
  topup_paid_gold_total?: number;
  /** Successful gateway THB today (Bangkok) */
  topup_paid_thb_today?: number;
  topup_today: number;
  gmv_today: number;
  works_published: number;
  works_total: number;
  chapters_published: number;
  views_total: number;
  categories_active: number;
  authors_pending: number;
  payouts_pending: number;
  reports_open: number;
  takedowns_open: number;
  recent: { id: string; label: string; kind: string; created_at: string; amount: number }[];
  top_works: { id: string; title: string; category: string; rating: string; views: number }[];
  /** Last ~30 Bangkok calendar days (ascending). Optional on older backends. */
  series_30d?: AdminDashboardDay[];
  /** Last ~90 Bangkok calendar days (ascending). */
  series_90d?: AdminDashboardDay[];
  /** Last 12 Bangkok months (ascending). */
  series_12m?: AdminDashboardMonth[];
}

