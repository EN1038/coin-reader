import { ApiError } from '../types';
import { AppError, appErr } from '../errors/AppError';
import type { AutoUnlockState, Chapter, SessionUser, SiteContactKey, SiteContactLink } from '../types';
import {
  emptyContactValues,
  SITE_CONTACT_KEYS,
  validateContactUrl,
  type SiteContactValues,
} from '../siteContactLinks';
import { getShowAdultCatalog, workIsAdult } from '../adultCatalog';
import { isAdultFromBirthDate, validateSignupBirthDate } from '../age';
import { deviceRegisterPayload, getDeviceKey, MAX_USER_DEVICES } from '../device';
import { mockDb } from './store';
import { profileSlugFor, slugsMatch } from '../profileSlug';
import { isValidPenName, normalizePenName } from '../penName';
import {
  mockAdminAuthorIdentity,
  mockAdminListPayoutIdentities,
  mockPayoutIdentity,
  mockReviewPayoutIdentity,
  mockSavePayoutIdentity,
  mockUploadPayoutDocument,
} from './payoutIdentity';
import { mockCollection } from './collection';
import type { CoinReaderApi, ReaderTopupPricingSettings } from '../api';
import { filterVisibleNotifications } from '../notifications';
import { mockProfilePosts } from './profilePosts';

function requireUser(): SessionUser {
  const u = mockDb.getState().user;
  if (!u) throw appErr('AUTH-003', 401);
  return u;
}

const MOCK_CONTACT_STORAGE_KEY = 'sc_mock_site_contact_links';
let mockReaderTopupPricing: ReaderTopupPricingSettings = {
  minimum_thb: 50,
  custom_minimum_thb: 100,
  maximum_thb: 30000,
  fee_threshold_thb: 100,
  fee_gold: 5,
};

function readMockContactValues(): SiteContactValues {
  const out = emptyContactValues();
  try {
    const parsed = JSON.parse(localStorage.getItem(MOCK_CONTACT_STORAGE_KEY) ?? '{}') as Partial<Record<SiteContactKey, unknown>>;
    for (const k of SITE_CONTACT_KEYS) {
      const v = parsed[k];
      if (typeof v === 'string') out[k] = v.trim();
    }
  } catch {
    /* ข้อมูลเสีย → ใช้ค่าว่าง */
  }
  return out;
}

function toContactLinks(values: SiteContactValues): SiteContactLink[] {
  return SITE_CONTACT_KEYS.map((key) => ({ key, url: values[key] }));
}

function withAuthorAvatars<T extends { author_id: string; author_avatar_url?: string | null }>(works: T[]): T[] {
  const state = mockDb.getState();
  const avatarByAuthor = new Map<string, string | null>();
  for (const author of state.authorsRegistry) {
    const acc = Object.values(state.accounts).find((a) => a.user.id === author.user_id);
    avatarByAuthor.set(author.id, acc?.user.avatar_url ?? null);
  }
  return works.map((w) => ({
    ...w,
    author_avatar_url: avatarByAuthor.get(w.author_id) ?? w.author_avatar_url ?? null,
  }));
}

function canReadChapter(userId: string | undefined, chapter: Chapter): boolean {
  return mockDb.canRead(userId, chapter.id);
}

function mockAutoUnlockState(userId: string): AutoUnlockState {
  const rec = mockDb.getState().autoUnlock[userId];
  return {
    enabled: !!rec?.enabled,
    limit: rec?.limit ?? null,
    spent: rec?.spent ?? 0,
    consent_version: rec?.consent_version ?? null,
    enabled_at: rec?.enabled_at ?? null,
  };
}

/** SVG placeholder as data URL — richer comic-panel look for demo scroll */
function placeholderPageUrl(label: string, page: number, wm: string): string {
  const title = escapeXml(label);
  const wmark = escapeXml(wm);
  const bubble =
    page === 1
      ? 'ที่นี่คือไหน…'
      : page === 2
        ? 'แผนที่เปียกฝน'
        : 'ไปต่อไหม?';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="1200" viewBox="0 0 780 1200">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#121820"/><stop offset="100%" stop-color="#0B1018"/>
      </linearGradient>
      <linearGradient id="panel" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1A2433"/><stop offset="100%" stop-color="#141C28"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#bg)"/>
    <text x="40" y="36" fill="#7A93B5" font-family="sans-serif" font-size="14" font-weight="600">Stock Comic · ตัวอย่างคอมิก</text>
    <text x="740" y="36" fill="#5A6B82" font-family="sans-serif" font-size="13" text-anchor="end">หน้า ${page}/3</text>
    <text x="40" y="62" fill="#C5D4E8" font-family="sans-serif" font-size="18" font-weight="700">${title}</text>

    <!-- top wide panel -->
    <rect x="36" y="84" width="708" height="320" rx="10" fill="url(#panel)" stroke="#0F52BA" stroke-width="2"/>
    <circle cx="180" cy="220" r="48" fill="#2A3A52" stroke="#6B8BB5" stroke-width="2"/>
    <circle cx="168" cy="208" r="6" fill="#9BB6D4"/><circle cx="192" cy="208" r="6" fill="#9BB6D4"/>
    <path d="M165 235 Q180 248 195 235" fill="none" stroke="#9BB6D4" stroke-width="3"/>
    <rect x="280" y="160" width="420" height="160" rx="8" fill="#101820" stroke="#2C3E55"/>
    <text x="300" y="210" fill="#8FA6C4" font-family="sans-serif" font-size="16">ฉากกว้าง · หาด / ซอย / เมืองสมมติ</text>
    <text x="300" y="240" fill="#5E738F" font-family="sans-serif" font-size="13">แผงตัวอย่างสำหรับเลื่อนอ่านแนวตั้ง</text>

    <!-- speech bubble on top panel -->
    <rect x="420" y="100" width="200" height="52" rx="16" fill="#FFFFFF" stroke="#0F52BA"/>
    <polygon points="450,152 470,152 455,170" fill="#FFFFFF" stroke="#0F52BA"/>
    <text x="520" y="132" fill="#1A2433" font-family="sans-serif" font-size="15" text-anchor="middle" font-weight="600">${escapeXml(bubble)}</text>

    <!-- mid left -->
    <rect x="36" y="424" width="340" height="280" rx="10" fill="url(#panel)" stroke="#0F52BA" stroke-width="2"/>
    <rect x="70" y="460" width="270" height="140" rx="8" fill="#0E1520" stroke="#2C3E55"/>
    <text x="205" y="535" fill="#7A93B5" font-family="sans-serif" font-size="14" text-anchor="middle">โคลสอัปตัวละคร</text>
    <rect x="90" y="620" width="160" height="44" rx="14" fill="#FFFFFF"/>
    <text x="170" y="648" fill="#1A2433" font-family="sans-serif" font-size="13" text-anchor="middle">…ได้ยินไหม</text>

    <!-- mid right -->
    <rect x="404" y="424" width="340" height="280" rx="10" fill="url(#panel)" stroke="#0F52BA" stroke-width="2"/>
    <path d="M430 480 L720 480 L720 650 L430 650 Z" fill="#0E1520" stroke="#2C3E55"/>
    <circle cx="575" cy="560" r="36" fill="#243246" stroke="#6B8BB5"/>
    <text x="575" y="680" fill="#5E738F" font-family="sans-serif" font-size="13" text-anchor="middle">แผงปฏิกิริยา</text>

    <!-- bottom full -->
    <rect x="36" y="724" width="708" height="360" rx="10" fill="url(#panel)" stroke="#0F52BA" stroke-width="2"/>
    <rect x="70" y="760" width="640" height="200" rx="8" fill="#0E1520" stroke="#2C3E55"/>
    <text x="390" y="850" fill="#8FA6C4" font-family="sans-serif" font-size="18" text-anchor="middle">ฉากต่อ · หน้า ${page}</text>
    <text x="390" y="885" fill="#5E738F" font-family="sans-serif" font-size="14" text-anchor="middle">SVG จำลองแผงคอมิก · ไม่ใช่ภาพลิขสิทธิ์จริง</text>
    <rect x="250" y="920" width="280" height="48" rx="16" fill="#FFFFFF"/>
    <text x="390" y="950" fill="#1A2433" font-family="sans-serif" font-size="14" text-anchor="middle" font-weight="600">พลิกหน้าถัดไปได้</text>

    <text x="390" y="1120" fill="rgba(197,212,232,0.12)" font-family="sans-serif" font-size="26" text-anchor="middle"
      transform="rotate(-24 390 980)">uid:${wmark} · Stock Comic</text>
    <text x="390" y="1175" fill="#4A5D75" font-family="sans-serif" font-size="13" text-anchor="middle">ตัวอย่างสำหรับพรีเซนต์ · watermark mock</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** authorId → follower user ids (session-local mock) */
const mockAuthorFollows = new Map<string, Set<string>>();

export const mockApi: CoinReaderApi = {
  isMock: true,

  async getPublicReaderProfile(slug) {
    const state = mockDb.getState();
    const row = Object.values(state.accounts).find((account) =>
      !account.deleted && (account.user.id === slug || slugsMatch(profileSlugFor(account.user), slug)));
    if (!row) return null;
    const reader = row.user;
    return {
      id: reader.id,
      slug: profileSlugFor(reader),
      display_name: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(reader.display_name)
        ? reader.display_name.split('@')[0] : reader.display_name,
      avatar_url: reader.avatar_url ?? null,
      banner_url: reader.banner_url ?? null,
      bio: reader.bio ?? null,
      author_id: state.authorsRegistry.find((a) => a.user_id === reader.id && a.status === 'approved')?.id ?? null,
    };
  },

  async getSession() {
    const u = mockDb.getState().user;
    if (!u) return null;
    const acc = Object.values(mockDb.getState().accounts).find((a) => a.user.id === u.id);
    const st = acc?.status ?? 'active';
    if (st === 'suspended' || st === 'closed' || acc?.deleted) {
      mockDb.logout();
      return null;
    }
    try {
      mockDb.touchDevice(getDeviceKey());
    } catch (e) {
      // DEVICE_LIMIT while claiming slot — keep session for picker
      if (!(e instanceof Error && e.message === 'DEVICE_LIMIT')) {
        // ignore other soft errors
      }
    }
    return mockDb.getState().user;
  },

  async login(email, password) {
    try {
      const u = mockDb.login(email, password);
      try {
        mockDb.registerDevice(deviceRegisterPayload());
      } catch (e) {
        if (e instanceof Error && e.message === 'DEVICE_LIMIT') {
          // เครื่องที่ 6 เข้าไม่ได้: ออก session ทันที (ไม่มีการเลือกเครื่องเพื่อแทนที่)
          mockDb.logout();
          throw new ApiError(403, 'DEVICE_LIMIT', `บัญชีนี้เข้าสู่ระบบครบ ${MAX_USER_DEVICES} เครื่องแล้ว`);
        }
        mockDb.logout();
        throw e;
      }
      return u;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (e instanceof Error && e.message === 'ACCOUNT_SUSPENDED') {
        throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'บัญชีถูกระงับชั่วคราว — ติดต่อฝ่ายสนับสนุน');
      }
      if (e instanceof Error && e.message === 'ACCOUNT_BANNED') {
        throw new ApiError(403, 'ACCOUNT_BANNED', 'บัญชีถูกแบนหรือปิดใช้งานแล้ว');
      }
      throw appErr('AUTH-001', 401);
    }
  },

  async signup(email, password, displayName, birthDate) {
    try {
      let isAdult = false;
      let birth: string | null = null;
      if (birthDate) {
        const err = validateSignupBirthDate(birthDate);
        if (err) throw new AppError(err, { raw: { source: 'app', rawStatus: 400 }, status: 400 });
        birth = birthDate.trim();
        isAdult = isAdultFromBirthDate(birth);
      }
      const u = mockDb.signup(email, password, displayName, { isAdult, birthDate: birth });
      try {
        mockDb.registerDevice(deviceRegisterPayload());
      } catch (e) {
        if (e instanceof Error && e.message === 'DEVICE_LIMIT') {
          // เครื่องที่ 6 เข้าไม่ได้: ออก session ทันที (ไม่มีการเลือกเครื่องเพื่อแทนที่)
          mockDb.logout();
          throw new ApiError(403, 'DEVICE_LIMIT', `บัญชีนี้เข้าสู่ระบบครบ ${MAX_USER_DEVICES} เครื่องแล้ว`);
        }
        throw e;
      }
      return u;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (e instanceof Error && e.message === 'EMAIL_TAKEN') {
        throw appErr('AUTH-010', 409);
      }
      throw e;
    }
  },

  async logout() {
    try {
      mockDb.revokeCurrentDevice(getDeviceKey());
    } catch {
      // ignore
    }
    mockDb.logout();
  },

  async listDevices() {
    requireUser();
    return mockDb.listDevices(getDeviceKey());
  },

  async deviceResetStatus() {
    requireUser();
    return mockDb.deviceResetStatus();
  },

  /** รีเซ็ต = ออกจากทุกเครื่องอื่น (ลบทีละเครื่องไม่ได้) */
  async revokeOtherDevices() {
    requireUser();
    try {
      return mockDb.revokeOtherDevices(getDeviceKey());
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_ON_DEVICE') throw appErr('AUTH-032', 403);
      if (e instanceof Error && e.message === 'DEVICE_RESET_COOLDOWN') throw appErr('AUTH-033', 429);
      throw e;
    }
  },

  async updateProfile(input) {
    requireUser();
    try {
      let avatar_url: string | null | undefined;
      let banner_url: string | null | undefined;
      if (input.clear_avatar) {
        avatar_url = null;
      } else if (input.avatar_blob) {
        const { blobToDataUrl } = await import('../avatar');
        avatar_url = await blobToDataUrl(input.avatar_blob);
      }
      if (input.clear_banner) banner_url = null;
      else if (input.banner_blob) {
        const { blobToDataUrl } = await import('../avatar');
        banner_url = await blobToDataUrl(input.banner_blob);
      }
      return mockDb.updateProfile({
        display_name: input.display_name,
        bio: input.bio,
        avatar_url,
        banner_url,
        clear_avatar: input.clear_avatar,
        clear_banner: input.clear_banner,
      });
    } catch (e) {
      if (e instanceof Error && e.message === 'VALIDATION') {
        throw appErr('VAL-011', 400);
      }
      if (e instanceof Error && e.message === 'UNAUTHORIZED') {
        throw appErr('AUTH-003', 401);
      }
      throw e;
    }
  },

  async listWorks(params) {
    let list = [...mockDb.works];
    if (params?.kind) list = list.filter((w) => w.kind === params.kind);
    if (params?.category && params.category !== 'ทั้งหมด') {
      list = list.filter((w) => w.category === params.category || w.tags.includes(params.category!));
    }
    if (params?.q) {
      const q = params.q.trim().toLowerCase();
      list = list.filter(
        (w) =>
          w.title.toLowerCase().includes(q) ||
          w.author_name.toLowerCase().includes(q) ||
          w.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }
    if (params?.popular) list = list.filter((w) => w.popular);
    if (params?.isNew) list = list.filter((w) => w.is_new);
    if (params?.featured) list = list.filter((w) => w.featured);
    if (params?.status) list = list.filter((w) => w.status === params.status);
    const sort = params?.sort;
    if (sort === 'views' || sort === 'daily' || sort === 'weekly' || sort === 'monthly') {
      list.sort((a, b) => b.views - a.views || b.latest_at.localeCompare(a.latest_at));
    } else if (sort === 'rating') list.sort((a, b) => b.score - a.score || b.rating_count - a.rating_count);
    else if (sort === 'new') list.sort((a, b) => Number(!!b.is_new) - Number(!!a.is_new) || b.latest_at.localeCompare(a.latest_at));
    else if (sort === 'updated' || sort) list.sort((a, b) => b.latest_at.localeCompare(a.latest_at));
    const withAv = withAuthorAvatars(list);
    if (getShowAdultCatalog()) return withAv;
    return withAv.filter((w) => !workIsAdult(w.rating));
  },

  async confirmAdult() {
    const u = requireUser();
    return mockDb.updateProfile({
      display_name: u.display_name,
      avatar_url: u.avatar_url,
      is_adult: true,
    });
  },

  async getWorkBySlug(slug) {
    const w = mockDb.works.find((x) => x.slug === slug || x.id === slug);
    if (!w) throw appErr('CNT-001', 404);
    return withAuthorAvatars([w])[0];
  },

  async getWork(id) {
    const w = mockDb.works.find((x) => x.id === id);
    if (!w) throw appErr('CNT-001', 404);
    return withAuthorAvatars([w])[0];
  },

  async listChapters(workId) {
    return mockDb.chapters
      .filter((c) => c.work_id === workId)
      .sort((a, b) => a.number - b.number);
  },

  async getChapter(chapterId) {
    const c = mockDb.chapters.find((x) => x.id === chapterId);
    if (!c) throw appErr('CNT-001', 404);
    return c;
  },

  async getChapterContent(chapterId) {
    const chapter = await this.getChapter(chapterId);
    const user = mockDb.getState().user;
    if (!canReadChapter(user?.id, chapter)) {
      throw appErr('PERM-011', 403);
    }
    const body = mockDb.contents.find((c) => c.chapter_id === chapterId);
    if (!body) throw appErr('CNT-001', 404);
    return body;
  },

  async listPacks() {
    const u = mockDb.getState().user;
    return mockDb.listCoinPacks(true, u?.id);
  },

  async readerTopupPricing() {
    return { ...mockReaderTopupPricing };
  },

  async adminGetReaderTopupPricing() {
    requireUser();
    return { ...mockReaderTopupPricing };
  },

  async adminUpdateReaderTopupPricing(input) {
    requireUser();
    mockReaderTopupPricing = { ...input };
    return { ...mockReaderTopupPricing };
  },

  async adminListCoinPacks() {
    requireUser();
    return mockDb.listCoinPacks(false);
  },

  async adminUpsertCoinPack(input) {
    requireUser();
    try {
      return mockDb.upsertCoinPack(input);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg === 'INVALID_NAME') throw appErr('PAY-308', 400);
      if (msg === 'INVALID_COINS') throw appErr('PAY-308', 400);
      if (msg === 'INVALID_BONUS') throw appErr('PAY-308', 400);
      if (msg === 'INVALID_AMOUNT') throw appErr('PAY-308', 400);
      if (msg === 'NOT_FOUND') throw appErr('PAY-100', 404);
      throw appErr('ADM-025', 400);
    }
  },

  async myWallet() {
    const u = requireUser();
    return mockDb.walletOf(u.id);
  },

  async listLedger() {
    const u = requireUser();
    return mockDb.getState().ledger.filter((e) => !e.user_id || e.user_id === u.id);
  },

  async adminListLedger(limit = 100) {
    requireUser();
    const lim = Math.min(Math.max(limit, 1), 500);
    return mockDb.getState().ledger
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, lim)
      .map((e) => ({
        id: e.id,
        transaction_id: e.transaction_id,
        account: e.currency === 'diamond' ? 'writer_payable' : 'wallet',
        amount: e.amount,
        currency: e.currency ?? 'gold',
        kind: e.kind,
        label: e.label,
        created_at: e.created_at,
        user_id: e.user_id ?? null,
        author_id: null,
        email: '',
        display_name: '',
        author_name: '',
      }));
  },

  async adminListPayments(limit = 100) {
    requireUser();
    const lim = Math.min(Math.max(limit, 1), 500);
    const state = mockDb.getState();
    // Reconstruct soft payment rows from topup ledger when mock_payments store is absent
    return state.ledger
      .filter((e) => e.kind === 'topup' || e.kind === 'admin_grant')
      .slice()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, lim)
      .map((e) => ({
        id: e.id,
        user_id: e.user_id ?? '',
        email: '',
        display_name: '',
        pack_id: null,
        pack_name: e.label,
        provider: e.kind === 'admin_grant' ? 'admin' : 'mock',
        provider_ref: e.transaction_id,
        status: 'succeeded',
        coins: Math.abs(e.coins || e.amount || 0),
        amount_thb: 0,
        transaction_id: e.transaction_id,
        created_at: e.created_at,
      }));
  },

  async getLegalPage(id) {
    return mockDb.getLegalPage(id);
  },

  async adminListLegalPages() {
    requireUser();
    return mockDb.adminListLegalPages();
  },

  async adminUpsertLegalPage(input) {
    requireUser();
    return mockDb.adminUpsertLegalPage(input);
  },

  async getSiteContactLinks() {
    return toContactLinks(readMockContactValues());
  },

  async adminSaveSiteContactLinks(links) {
    requireUser();
    const next = readMockContactValues();
    for (const k of SITE_CONTACT_KEYS) {
      const raw = links[k];
      if (raw === undefined) continue;
      const bad = validateContactUrl(raw);
      if (bad) throw appErr(bad, 400);
      next[k] = raw.trim();
    }
    try {
      localStorage.setItem(MOCK_CONTACT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* โควต้าเต็ม — ไม่กระทบการทำงานของ mock */
    }
    return toContactLinks(next);
  },

  async collectionListDiscoverable(input = {}) {
    return mockCollection.listDiscoverable(input);
  },

  async collectionListOwned(userId) {
    const u = requireUser();
    return mockCollection.listOwned(userId ?? u.id);
  },

  async collectionGetEquipment(userId) {
    const u = requireUser();
    return mockCollection.equipment(userId ?? u.id);
  },

  async collectionGetPublicEquipment(userId) {
    const eq = mockCollection.equipment(userId);
    const owned = mockCollection.listOwned(userId);
    const frame = owned.find((i) => i.item_id === eq.frame_item_id);
    const background = owned.find((i) => i.item_id === eq.background_item_id);
    return {
      user_id: userId,
      frame_item_id: eq.frame_item_id ?? null,
      background_item_id: eq.background_item_id ?? null,
      frame_preview_url: frame?.preview_url ?? null,
      background_preview_url: background?.preview_url ?? null,
    };
  },

  async collectionEquipItem(itemId) {
    const u = requireUser();
    try {
      return mockCollection.equip(u.id, itemId);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg === 'NOT_FOUND') throw appErr('CNT-001', 404);
      if (msg === 'OWNERSHIP_REQUIRED') throw appErr('COL-001', 403);
      if (msg === 'ITEM_NOT_EQUIPPABLE') throw appErr('COL-002', 400);
      throw e;
    }
  },

  async collectionUnequipSlot(slot) {
    const u = requireUser();
    return mockCollection.unequip(u.id, slot);
  },

  async reportQualifiedReadProgress(chapterId, progress, signal = 'progress') {
    const u = requireUser();
    const chapter = mockDb.chapters.find((c) => c.id === chapterId)
      ?? mockDb.getState().writerChapters.find((c) => c.id === chapterId);
    const work = chapter ? mockDb.works.find((w) => w.id === chapter.work_id) : undefined;
    const author = work ? mockDb.getState().authorsRegistry.find((a) => a.id === work.author_id) : undefined;
    const ownerPreview = Boolean(author && author.user_id === u.id);
    return mockCollection.reportQualified({
      user_id: u.id,
      chapter_id: chapterId,
      work_id: work?.id ?? chapter?.work_id ?? 'unknown-work',
      author_id: work?.author_id ?? 'unknown-author',
      content_type: work?.kind === 'manga' ? 'manga' : 'novel',
      work_origin: work?.origin === 'translation' ? 'translation' : 'original',
      progress,
      signal,
      ownerPreview,
      hasAccess: chapter ? mockDb.canRead(u.id, chapter.id) : true,
      published: chapter ? chapter.status === 'published' || !('status' in chapter) : true,
      category_slugs: work?.category ? [work.category] : [],
      tags: work?.tags ?? [],
      bodyLen: typeof (chapter as { body?: string } | undefined)?.body === 'string'
        ? (chapter as { body?: string }).body!.length
        : 2000,
      pageCount: chapter && 'page_count' in chapter ? Number(chapter.page_count ?? 10) : 10,
      hasProgressRow: true,
    });
  },

  async adminListCollectionItems(input = {}) {
    requireUser();
    return mockCollection.listItems(input);
  },

  async adminUpsertCollectionItem(input) {
    requireUser();
    return mockCollection.upsertItem({
      ...input,
      id: input.id ?? undefined,
    });
  },

  async adminGrantCollectionItem(input) {
    const u = requireUser();
    try {
      return mockCollection.grant({ ...input, actor_id: u.id });
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async adminRevokeCollectionGrant(grantId, reason) {
    requireUser();
    try {
      return mockCollection.revokeGrant(grantId, reason);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async adminRevokeCollectionOwnership(userId, itemId, reason) {
    requireUser();
    try {
      return mockCollection.revokeOwnership(userId, itemId, reason);
    } catch (e) {
      if (e instanceof Error && e.message === 'OWNERSHIP_NOT_FOUND') throw appErr('COL-001', 404);
      throw e;
    }
  },

  async adminListCollectionGrants(input = {}) {
    requireUser();
    return mockCollection.listGrants(input.user_id);
  },

  async adminGetCollectionSettings() {
    requireUser();
    return mockCollection.settings();
  },

  async adminUpdateCollectionSettings(patch) {
    requireUser();
    return mockCollection.updateSettings(patch);
  },

  async mockTopup(packId, idempotencyKey) {
    const u = requireUser();
    if (!idempotencyKey || !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) {
      throw appErr('SYS-012', 400);
    }
    const pack = mockDb.packs.find((p) => p.id === packId && p.active);
    if (!pack) throw appErr('PAY-100', 404);

    const key = `${u.id}|${idempotencyKey}`;
    const prev = mockDb.getState().topupKeys[key];
    if (prev) {
      if (prev.pack_id !== packId) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT');
      const w = mockDb.walletOf(u.id);
      return {
        transaction_id: prev.transaction_id,
        balance: w.gold,
        gold: w.gold,
        coins_added: prev.coins,
        replayed: true,
      };
    }

    const result = mockDb.softMockTopupPack(u.id, packId);
    mockDb.getState().topupKeys[key] = {
      pack_id: packId,
      transaction_id: result.transaction_id,
      coins: result.coins_added,
    };
    mockDb.persist();
    return {
      transaction_id: result.transaction_id,
      balance: result.balance,
      gold: result.balance,
      coins_added: result.coins_added,
      bonus_added: result.pack_bonus + result.cycle_bonus,
      replayed: false,
    };
  },

  async unlockChapter(input) {
    const u = requireUser();
    if (input.chapter_id && input.work_id) {
      throw appErr('SYS-012', 400);
    }
    if (!input.chapter_id && !input.work_id) {
      throw appErr('SYS-012', 400);
    }

    if (input.work_id) {
      const work = mockDb.works.find((w) => w.id === input.work_id);
      if (!work || work.price_full_work == null) throw appErr('CNT-001', 404);
      if (input.expected_price !== work.price_full_work) {
        throw new ApiError(409, 'PRICE_CHANGED', undefined, { current_price: work.price_full_work });
      }
      if (mockDb.hasWorkPurchase(u.id, work.id)) {
        return { already: true, balance: mockDb.balanceOf(u.id), work_id: work.id };
      }
      const paidChapters = mockDb.chapters.filter((c) => c.work_id === work.id && c.pricing === 'coin');
      const alreadyPartial = paidChapters.some((c) => mockDb.isUnlocked(u.id, c.id));
      if (alreadyPartial) {
        throw appErr('PAY-005', 409);
      }
      const bal = mockDb.balanceOf(u.id);
      if (bal < work.price_full_work) {
        throw new ApiError(409, 'INSUFFICIENT_COINS', undefined, { balance: bal, price: work.price_full_work });
      }
      const tx = mockDb.newTxId();
      const next = bal - work.price_full_work;
      mockDb.setBalance(u.id, next);
      mockDb.addWorkPurchase(u.id, work.id, tx);
      for (const c of paidChapters) {
        mockDb.addUnlock({ user_id: u.id, chapter_id: c.id, work_id: work.id, transaction_id: tx, free: false });
      }
      mockDb.addLedger({
        kind: 'unlock_work',
        amount: -work.price_full_work,
        coins: work.price_full_work,
        currency: 'gold',
        label: `ซื้อทั้งเล่ม · ${work.title}`,
        transaction_id: tx,
      });
      mockDb.creditWriterSale({
        authorId: work.author_id,
        goldSpent: work.price_full_work,
        kind: 'sales',
        tx,
        label: `ขายทั้งเล่ม · ${work.title}`,
      });
      return { transaction_id: tx, balance: next, gold: next, work_id: work.id };
    }

    const chapter = mockDb.chapters.find((c) => c.id === input.chapter_id);
    if (!chapter) throw appErr('CNT-001', 404);
    const parent = mockDb.findWork(chapter.work_id);
    const withinFree = !!parent && chapter.number <= parent.free_episode_count;
    if (chapter.pricing === 'free' || withinFree) {
      return { free: true, balance: mockDb.balanceOf(u.id), chapter_id: chapter.id };
    }
    if (chapter.follow_free && mockDb.inBookshelf(u.id, chapter.work_id)) {
      return { free: true, balance: mockDb.balanceOf(u.id), chapter_id: chapter.id };
    }
    if (input.expected_price !== chapter.coin_price) {
      throw new ApiError(409, 'PRICE_CHANGED', undefined, { current_price: chapter.coin_price });
    }
    if (mockDb.isUnlocked(u.id, chapter.id)) {
      return { already: true, balance: mockDb.balanceOf(u.id), chapter_id: chapter.id };
    }
    const bal = mockDb.balanceOf(u.id);
    if (bal < chapter.coin_price) {
      throw new ApiError(409, 'INSUFFICIENT_COINS', undefined, { balance: bal, price: chapter.coin_price });
    }
    const tx = mockDb.newTxId();
    const next = bal - chapter.coin_price;
    mockDb.setBalance(u.id, next);
    mockDb.addUnlock({
      user_id: u.id,
      chapter_id: chapter.id,
      work_id: chapter.work_id,
      transaction_id: tx,
      free: false,
    });
    const work = mockDb.works.find((w) => w.id === chapter.work_id);
    mockDb.addLedger({
      kind: 'unlock',
      amount: -chapter.coin_price,
      coins: chapter.coin_price,
      currency: 'gold',
      label: `ปลดล็อกตอนที่ ${chapter.number} · ${work?.title ?? ''}`,
      transaction_id: tx,
    });
    if (work) {
      mockDb.creditWriterSale({
        authorId: work.author_id,
        goldSpent: chapter.coin_price,
        kind: 'sales',
        tx,
        label: `ขายตอนที่ ${chapter.number} · ${work.title}`,
      });
    }
    return { transaction_id: tx, balance: next, gold: next, chapter_id: chapter.id };
  },

  async getMangaPageUrl(chapterId, pageNumber) {
    const pages = await this.getMangaPageUrls(chapterId);
    const hit = pages.find((p) => p.page_number === pageNumber);
    if (!hit) throw appErr('CNT-001', 404);
    return hit;
  },

  async getMangaPageUrls(chapterId) {
    const chapter = mockDb.chapters.find((c) => c.id === chapterId);
    if (!chapter) throw appErr('CNT-001', 404);
    const user = mockDb.getState().user;
    if (!canReadChapter(user?.id, chapter)) {
      throw appErr('PERM-011', 403);
    }
    const work = mockDb.works.find((w) => w.id === chapter.work_id);
    const wm = user?.watermark_id ?? 'guest';
    const pages = mockDb.pages
      .filter((p) => p.chapter_id === chapterId)
      .sort((a, b) => a.page_number - b.page_number);
    if (!pages.length) throw appErr('CNT-001', 404);
    return pages.map((page) => ({
      page_number: page.page_number,
      url: placeholderPageUrl(`${work?.title ?? ''} · ตอน ${chapter.number}`, page.page_number, wm),
      expires_in: 120,
      watermarked: false,
    }));
  },

  async listBookshelf() {
    const u = requireUser();
    return mockDb.getState().bookshelf.filter((b) => b.user_id === u.id);
  },

  async toggleBookshelf(workId) {
    const u = requireUser();
    return mockDb.toggleBookshelf(u.id, workId);
  },

  async inBookshelf(workId) {
    const u = mockDb.getState().user;
    return mockDb.inBookshelf(u?.id, workId);
  },

  async listHistory() {
    const u = requireUser();
    return mockDb
      .getState()
      .progress.filter((p) => p.user_id === u.id)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async saveProgress(workId, chapterId, position) {
    const u = mockDb.getState().user;
    if (!u) return;
    mockDb.setProgress(u.id, workId, chapterId, position);
  },

  async isChapterUnlocked(chapterId) {
    const chapter = mockDb.chapters.find((c) => c.id === chapterId);
    if (!chapter) return false;
    return mockDb.canRead(mockDb.getState().user?.id, chapterId);
  },

  async autoUnlockState() {
    const u = requireUser();
    return mockAutoUnlockState(u.id);
  },

  async setAutoUnlock(input) {
    const u = requireUser();
    const state = mockDb.getState();
    const prev = state.autoUnlock[u.id];
    if (input.enabled) {
      if (!input.consent_version) throw appErr('PAY-010', 400);
      if (input.limit != null && input.limit <= 0) throw appErr('PAY-011', 400);
      state.autoUnlock[u.id] = {
        enabled: true,
        limit: input.limit ?? null,
        spent: 0,
        consent_version: input.consent_version,
        enabled_at: new Date().toISOString(),
      };
    } else {
      state.autoUnlock[u.id] = {
        enabled: false,
        limit: prev?.limit ?? null,
        spent: prev?.spent ?? 0,
        consent_version: prev?.consent_version ?? null,
        enabled_at: prev?.enabled_at ?? null,
      };
    }
    mockDb.persist();
    return mockAutoUnlockState(u.id);
  },

  async autoUnlockChapter(input) {
    const u = requireUser();
    const rec = mockDb.getState().autoUnlock[u.id];
    if (!rec?.enabled) throw new ApiError(409, 'AUTO_UNLOCK_OFF');
    const chapter = mockDb.chapters.find((c) => c.id === input.chapter_id);
    if (!chapter) throw appErr('CNT-001', 404);
    if (mockDb.canRead(u.id, chapter.id)) {
      return { free: true, already: true, balance: mockDb.balanceOf(u.id), chapter_id: chapter.id };
    }
    if (input.expected_price !== chapter.coin_price) {
      throw new ApiError(409, 'PRICE_CHANGED', undefined, { current_price: chapter.coin_price });
    }
    const price = chapter.coin_price;
    if (rec.limit != null && rec.spent + price > rec.limit) {
      throw new ApiError(409, 'AUTO_LIMIT_REACHED', undefined, { limit: rec.limit, spent: rec.spent });
    }
    const bal = mockDb.balanceOf(u.id);
    if (bal < price) {
      throw new ApiError(409, 'INSUFFICIENT_COINS', undefined, { balance: bal, price });
    }
    const tx = mockDb.newTxId();
    const next = bal - price;
    mockDb.setBalance(u.id, next);
    mockDb.addUnlock({
      user_id: u.id,
      chapter_id: chapter.id,
      work_id: chapter.work_id,
      transaction_id: tx,
      free: false,
    });
    const work = mockDb.works.find((w) => w.id === chapter.work_id);
    mockDb.addLedger({
      kind: 'unlock',
      amount: -price,
      coins: price,
      currency: 'gold',
      label: `ปลดล็อกอัตโนมัติ · ตอนที่ ${chapter.number} · ${work?.title ?? ''}`,
      transaction_id: tx,
    });
    if (work) {
      mockDb.creditWriterSale({
        authorId: work.author_id,
        goldSpent: price,
        kind: 'sales',
        tx,
        label: `ขายตอนที่ ${chapter.number} · ${work.title}`,
      });
    }
    rec.spent += price;
    mockDb.persist();
    return { transaction_id: tx, balance: next, gold: next, chapter_id: chapter.id };
  },

  async listRecentUpdates(limit = 10, works) {
    const source = works ?? [...mockDb.works].filter((w) => w.kind === 'manga');
    const selected = [...source]
      .sort((a, b) => b.latest_at.localeCompare(a.latest_at))
      .slice(0, limit);
    return selected.map((work) => {
      const episodes = mockDb.chapters
        .filter((c) => c.work_id === work.id)
        .sort((a, b) => b.number - a.number)
        .slice(0, 2)
        .map((c) => ({ id: c.id, number: c.number, title: c.title, published_at: c.published_at }));
      return { work, episodes };
    });
  },

  async checkInCalendar() {
    const u = requireUser();
    return mockDb.checkInView(u.id);
  },

  async claimCheckIn() {
    requireUser();
    throw appErr('SYS-006', 400);
  },

  async listComments(chapterId) {
    return mockDb.listComments(chapterId, mockDb.getState().user?.id);
  },

  async listWorkComments(workId) {
    return mockDb.listWorkComments(workId, mockDb.getState().user?.id);
  },

  async addWorkComment(workId, body) {
    const u = requireUser();
    try {
      return mockDb.addWorkComment(u.id, workId, body);
    } catch (e) {
      if (e instanceof Error && e.message === 'BLOCKED') {
        throw appErr('PERM-006', 403);
      }
      if (e instanceof Error && e.message === 'VALIDATION') throw appErr('VAL-021', 400);
      throw e;
    }
  },

  async addComment(chapterId, body) {
    const u = requireUser();
    try {
      return mockDb.addComment(u.id, chapterId, body);
    } catch (e) {
      if (e instanceof Error && e.message === 'UNAUTHORIZED') {
        throw appErr('PERM-012', 403);
      }
      if (e instanceof Error && e.message === 'BLOCKED') {
        throw appErr('PERM-006', 403);
      }
      if (e instanceof Error && e.message === 'VALIDATION') throw appErr('VAL-021', 400);
      throw e;
    }
  },

  async listProfilePosts(profileId, opts) {
    return mockProfilePosts.list(profileId, opts);
  },

  async getProfilePost(postId) {
    return mockProfilePosts.get(postId);
  },

  async createProfilePost(input) {
    return mockProfilePosts.create(input.body, input.images ?? []);
  },

  async updateProfilePost(postId, body) {
    return mockProfilePosts.update(postId, body);
  },

  async deleteProfilePost(postId) {
    mockProfilePosts.remove(postId);
  },

  async toggleProfilePostLike(postId) {
    return mockProfilePosts.toggleLike(postId);
  },

  async listProfilePostComments(postId) {
    return mockProfilePosts.listComments(postId);
  },

  async addProfilePostComment(postId, body, parentId) {
    return mockProfilePosts.addComment(postId, body, parentId);
  },

  async deleteProfilePostComment(commentId) {
    mockProfilePosts.removeComment(commentId);
  },

  async reportProfilePost(input) {
    mockProfilePosts.report(input.reason, input.postId, input.commentId);
  },

  async toggleCommentLike(commentId) {
    const u = requireUser();
    try {
      return mockDb.toggleCommentLike(u.id, commentId);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async rateWork(workId, stars) {
    const u = requireUser();
    try {
      return mockDb.rateWork(u.id, workId, stars);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      if (e instanceof Error && e.message === 'VALIDATION') throw appErr('VAL-202', 400);
      throw e;
    }
  },

  async myRating(workId) {
    return mockDb.myStars(mockDb.getState().user?.id, workId);
  },

  async tipWriter(workId, coins) {
    const u = requireUser();
    try {
      return mockDb.tipWriter(u.id, workId, coins);
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code === 'INSUFFICIENT_COINS') throw new ApiError(409, 'INSUFFICIENT_COINS');
      if (code === 'NOT_FOUND') throw appErr('CNT-001', 404);
      if (code === 'VALIDATION') throw appErr('SYS-012', 400);
      throw e;
    }
  },

  async getAuthorPublic(authorId) {
    const registry = mockDb.listAuthorsRegistry().find((a) => a.id === authorId && a.status === 'approved');
    const legacy = mockDb.authors.find((a) => a.id === authorId);
    const me = mockDb.getState().user?.id;
    if (!registry && !legacy) {
      const sample = mockDb.works.find((w) => w.author_id === authorId);
      if (!sample) throw appErr('CNT-001', 404);
      return {
        id: authorId,
        display_name: sample.author_name,
        bio: null,
        avatar_url: sample.author_avatar_url ?? null,
        banner_url: null,
        user_id: null,
        portfolio_url: null,
        profile_display_name: sample.author_name,
        profile_email: '',
        follower_count: mockAuthorFollows.get(authorId)?.size ?? 0,
        following: Boolean(me && mockAuthorFollows.get(authorId)?.has(me)),
      };
    }
    const acc = registry
      ? Object.values(mockDb.getState().accounts).find((a) => a.user.id === registry.user_id)
      : undefined;
    const id = registry?.id ?? legacy!.id;
    const user = acc?.user;
    return {
      id,
      display_name: registry?.display_name ?? legacy!.display_name,
      bio: registry?.bio ?? null,
      avatar_url: user?.avatar_url ?? null,
      banner_url: user?.banner_url?.trim() || registry?.banner_url || null,
      user_id: registry?.user_id ?? null,
      portfolio_url: registry?.portfolio_url ?? null,
      profile_display_name: user?.display_name ?? registry?.display_name ?? legacy!.display_name,
      profile_email: user?.email ?? '',
      follower_count: mockAuthorFollows.get(id)?.size ?? 0,
      following: Boolean(me && mockAuthorFollows.get(id)?.has(me)),
    };
  },

  async updateAuthorBanner(input) {
    const u = requireUser();
    const mine = mockDb.authorForUser(u.id);
    if (!mine || mine.status !== 'approved') {
      throw appErr('PERM-003', 403);
    }
    const state = mockDb.getState();
    const idx = state.authorsRegistry.findIndex((a) => a.id === mine.id);
    if (idx < 0) throw appErr('CNT-001', 404);
    let banner_url: string | null = null;
    if (input.clear_banner) {
      banner_url = null;
    } else if (input.banner_blob) {
      const { blobToDataUrl } = await import('../avatar');
      banner_url = await blobToDataUrl(input.banner_blob);
    } else {
      throw appErr('UPL-023', 400);
    }
    state.authorsRegistry[idx] = { ...state.authorsRegistry[idx], banner_url, banner_path: null };
    mockDb.persist();
    return {
      id: mine.id,
      display_name: mine.display_name,
      bio: mine.bio,
      avatar_url: u.avatar_url ?? null,
      banner_url,
      follower_count: mockAuthorFollows.get(mine.id)?.size ?? 0,
      following: false,
    };
  },

  async updateAuthorProfile(input) {
    const u = requireUser();
    const mine = mockDb.authorForUser(u.id);
    if (!mine || mine.status !== 'approved') {
      throw appErr('PERM-003', 403);
    }
    const state = mockDb.getState();
    const idx = state.authorsRegistry.findIndex((a) => a.id === mine.id);
    if (idx < 0) throw appErr('CNT-001', 404);
    const next = { ...state.authorsRegistry[idx] };
    if (Object.prototype.hasOwnProperty.call(input, 'bio')) {
      const bio = (input.bio ?? '').trim();
      if (bio.length > 2000) throw appErr('VAL-203', 400);
      next.bio = bio;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'display_name')) {
      const display_name = normalizePenName(input.display_name ?? '');
      if (!isValidPenName(display_name)) {
        throw appErr('WRT-015', 400);
      }
      next.display_name = display_name;
    }
    state.authorsRegistry[idx] = next;
    mockDb.persist();
    return next;
  },

  async followAuthor(authorId) {
    const u = requireUser();
    const card = await mockApi.getAuthorPublic!(authorId);
    if (!card) throw appErr('CNT-001', 404);
    let set = mockAuthorFollows.get(authorId);
    if (!set) {
      set = new Set();
      mockAuthorFollows.set(authorId, set);
    }
    if (set.has(u.id)) set.delete(u.id);
    else set.add(u.id);
    return { following: set.has(u.id), follower_count: set.size };
  },

  async requestPasswordReset(email) {
    mockDb.requestPasswordReset(email);
  },

  async requestEmailOtp(email) {
    const normalized = email.trim().toLowerCase();
    if (!normalized) throw appErr('VAL-004', 400);
    // Mock: no real email — UI shows code 123456
    void normalized;
  },

  async verifyEmailOtp(email, token) {
    const normalized = email.trim().toLowerCase();
    const code = token.trim();
    if (!normalized) throw appErr('VAL-004', 400);
    if (!/^\d{6}$/.test(code)) throw appErr('VAL-005', 400);
    if (code !== '123456') throw appErr('AUTH-005', 400);

    const state = mockDb.getState() as {
      accounts: Record<string, { password: string; user: SessionUser; deleted?: boolean }>;
    };
    const acc = state.accounts[normalized];
    if (acc && !acc.deleted) {
      try {
        return mockDb.login(normalized, acc.password);
      } catch {
        throw appErr('AUTH-001', 401);
      }
    }
    // Demo: create account if verifying a new email on /auth/verify
    return mockDb.signup(normalized, 'demo1234', normalized.split('@')[0] || 'ผู้ใช้');
  },

  async updatePassword(_newPassword, currentPassword) {
    if (currentPassword) {
      // mock: accept any non-empty current password when changing while logged in
      if (!currentPassword.trim()) {
        throw appErr('AUTH-009', 401);
      }
    }
  },

  async closeAccount(password) {
    mockDb.deleteAccount(password);
  },

  async submitHelpReport(input) {
    return { id: mockDb.submitHelpReport(input).id };
  },

  async submitTakedown(input) {
    const row = mockDb.submitTakedown({ ...input, sworn: true });
    return { id: row.id, status: row.status };
  },

  async getCopyrightContact() {
    return mockDb.getCopyrightContact();
  },

  async adminUpsertCopyrightContact(input) {
    return mockDb.adminUpsertCopyrightContact(input);
  },

  async listAdminReports(status) {
    const rows = mockDb.getState().helpReports.map((r) => ({
      id: r.id,
      category: r.category,
      subject: r.subject,
      detail: r.detail,
      email: r.email,
      status: r.status as 'open' | 'reviewed',
      created_at: r.created_at,
    }));
    if (!status || status === 'all') return rows;
    if (status === 'resolved' || status === 'reviewed') return rows.filter((r) => r.status === 'reviewed');
    return rows.filter((r) => r.status === status);
  },

  async reviewAdminReport(id, status) {
    if (status === 'resolved' || status === 'reviewed') mockDb.markHelpReviewed(id);
  },

  async listAdminTakedowns(status) {
    const rows = mockDb.getState().takedownRequests.map((r) => ({
      id: r.id,
      reporter_name: r.reporter_name,
      reporter_email: r.reporter_email,
      work_url: r.work_url,
      work_id: r.work_id,
      detail: r.detail,
      status: r.status,
      admin_notes: r.admin_notes,
      created_at: r.created_at,
    }));
    if (!status || status === 'all') return rows;
    return rows.filter((r) => r.status === status);
  },

  async reviewAdminTakedown(id, status, note) {
    if (status === 'reviewing' || status === 'resolved' || status === 'rejected') {
      mockDb.reviewTakedown(id, status, note);
    }
  },

  async adminModerationCounts() {
    const s = mockDb.adminSummary();
    return { reports_open: s.reports_open, takedowns_open: s.takedowns_open };
  },

  async listCategories(activeOnly = true) {
    const cats = mockDb.listCategories(activeOnly);
    if (getShowAdultCatalog()) return cats;
    return cats.filter((c) => !c.requires_adult);
  },

  async listWorkTypes(activeOnly = true) {
    return mockDb.listWorkTypes(activeOnly);
  },

  async upsertWorkType(input) {
    requireUser();
    try {
      return mockDb.upsertWorkType(input);
    } catch (e) {
      if (e instanceof Error && e.message === 'SLUG_TAKEN') {
        throw appErr('VAL-019', 409);
      }
      if (e instanceof Error && e.message === 'NOT_FOUND') {
        throw appErr('CNT-001', 404);
      }
      throw e;
    }
  },

  async deleteWorkType(id) {
    requireUser();
    try {
      mockDb.deleteWorkType(id);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') {
        throw appErr('CNT-001', 404);
      }
      throw e;
    }
  },

  async upsertCategory(input) {
    requireUser();
    try {
      return mockDb.upsertCategory(input);
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code === 'VALIDATION') throw appErr('VAL-011', 400);
      if (code === 'CONFLICT') throw appErr('VAL-019', 409);
      if (code === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async deleteCategory(id) {
    requireUser();
    try {
      mockDb.deleteCategory(id);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async listBanners(activeOnly = true) {
    return mockDb.listBanners(activeOnly);
  },

  async upsertBanner(input) {
    requireUser();
    try {
      return mockDb.upsertBanner(input);
    } catch (e) {
      if (e instanceof Error && e.message === 'VALIDATION') {
        throw appErr('UPL-023', 400);
      }
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async deleteBanner(id) {
    requireUser();
    try {
      mockDb.deleteBanner(id);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async getSiteAssets() {
    return mockDb.getSiteAssets();
  },

  async updateSiteAsset(key, imageUrl) {
    requireUser();
    try {
      return mockDb.updateSiteAsset(key, imageUrl);
    } catch (e) {
      if (e instanceof Error && e.message === 'VALIDATION') {
        throw appErr('VAL-001', 400);
      }
      throw e;
    }
  },

  async resetSiteAsset(key) {
    requireUser();
    try {
      return mockDb.resetSiteAsset(key);
    } catch (e) {
      if (e instanceof Error && e.message === 'VALIDATION') {
        throw appErr('VAL-001', 400);
      }
      throw e;
    }
  },

  async isAdmin() {
    return Boolean(requireUser());
  },

  async getMyAuthor() {
    const u = requireUser();
    return mockDb.authorForUser(u.id) ?? null;
  },

  async applyAuthor(input) {
    requireUser();
    try {
      return mockDb.applyAuthor(input);
    } catch (e) {
      if (e instanceof Error && e.message === 'ALREADY_APPLIED') {
        throw appErr('WRT-008', 409);
      }
      if (e instanceof Error && e.message === 'UNAUTHORIZED') throw appErr('AUTH-003', 401);
      if (e instanceof Error && e.message === 'TERMS_REQUIRED') {
        throw appErr('WRT-006', 400);
      }
      if (e instanceof Error && (e.message === 'CONTENT_TYPES_REQUIRED' || e.message === 'GENRES_REQUIRED')) {
        throw appErr('VAL-201', 400);
      }
      if (e instanceof Error && e.message === 'PORTFOLIO_REQUIRED') {
        throw appErr('VAL-189', 400);
      }
      if (e instanceof Error && e.message === 'MARKETING_CODE_REQUIRED') {
        throw appErr('WRT-006', 400);
      }
      if (e instanceof Error && e.message === 'UNKNOWN_DEAL_CODE') {
        throw appErr('WRT-007', 400);
      }
      throw e;
    }
  },

  async myPayoutIdentity() {
    requireUser();
    return mockPayoutIdentity();
  },

  async uploadPayoutDocument(kind, _file) {
    requireUser();
    return mockUploadPayoutDocument(kind);
  },

  async saveWriterPayoutSettings(input) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author) throw appErr('CNT-006', 404);
    try {
      mockDb.upsertPayoutProfile(author.id, input.profile);
    } catch (e) {
      if (e instanceof Error && e.message === 'AUTHOR_UNAVAILABLE') throw appErr('PERM-003', 403);
      if (e instanceof Error && e.message === 'TERMS_REQUIRED') throw appErr('VAL-186', 400);
      throw e;
    }
    return mockSavePayoutIdentity(input);
  },

  async adminAuthorIdentity(_authorId) {
    requireUser();
    return mockAdminAuthorIdentity();
  },

  async adminReviewPayoutIdentity(_authorId, decision, note) {
    requireUser();
    if (decision === 'rejected' && (note ?? '').trim().length < 5) throw appErr('PAY-206', 400);
    mockReviewPayoutIdentity(decision, note);
  },

  async adminListPayoutIdentities(status = 'pending') {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    return mockAdminListPayoutIdentities(author?.id ?? 'mock-author', status);
  },

  async adminPayoutDocUrl(_path) {
    requireUser();
    return '';
  },

  async upsertPayoutProfile(input) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author) throw appErr('CNT-006', 404);
    try {
      const row = mockDb.upsertPayoutProfile(author.id, input);
      return {
        method: row.method,
        currency: row.currency,
        bank_name: row.bank_name ?? null,
        account_name: row.account_name,
        bank_account_name: row.account_name,
        bank_account_number: row.bank_account_number ?? null,
        crypto_network: row.crypto_network ?? null,
        crypto_address: row.crypto_address ?? null,
        terms_accepted_at: row.terms_accepted_at,
        updated_at: row.updated_at,
      };
    } catch (e) {
      if (e instanceof Error && e.message === 'AUTHOR_UNAVAILABLE') {
        throw appErr('PERM-003', 403);
      }
      if (e instanceof Error && e.message === 'TERMS_REQUIRED') {
        throw appErr('VAL-186', 400);
      }
      throw e;
    }
  },

  async listAuthors(status = 'all') {
    requireUser();
    const list = mockDb.listAuthorsRegistry();
    if (!status || status === 'all') return list;
    return list.filter((a) => a.status === status);
  },

  async adminSetAuthorPenName(authorId, displayName) {
    requireUser();
    const display_name = normalizePenName(displayName);
    if (!isValidPenName(display_name)) throw appErr('WRT-015', 400);
    try {
      return mockDb.setAuthorPenName(authorId, display_name);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async revokeCreator(authorId, reason) {
    requireUser();
    try {
      return mockDb.revokeCreator(authorId, reason);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      if (e instanceof Error && e.message === 'AUTHOR_REVIEW_CONFLICT') {
        throw appErr('ADM-002', 409);
      }
      throw e;
    }
  },

  async setAuthorStatus(authorId, status, reason) {
    requireUser();
    try {
      return mockDb.setAuthorStatus(authorId, status, reason);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      if (e instanceof Error && e.message === 'AUTHOR_REVIEW_CONFLICT') {
        throw appErr('ADM-002', 409);
      }
      throw e;
    }
  },

  async listAuthorWorksForAdmin(authorId) {
    return mockDb.listWriterWorks(authorId).map((w) => ({
      ...w,
      chapter_count: mockDb.listWriterChapters(w.id).length,
    }));
  },

  async setWorkStatus(workId, status, note) {
    requireUser();
    mockDb.setWriterWorkStatus(workId, status, undefined, note);
    return { id: workId, status };
  },

  async listAdminActivity(opts) {
    const rows = mockDb.listActivityLog({
      q: opts?.q,
      action: (opts?.action as never) || 'all',
      limit: opts?.limit ?? 100,
    });
    return rows.map((e) => ({
      id: e.id,
      action: e.action,
      summary: e.summary,
      actor_name: e.actor_name,
      target_table: e.target_type,
      target_id: e.target_id,
      created_at: e.at,
      work_id: e.work_id,
    }));
  },

  async readerAchievement() {
    const u = requireUser();
    return mockDb.readerAchievement(u.id);
  },

  async notifyWriterChapterIssue(input) {
    requireUser();
    try {
      return mockDb.notifyWriterChapterIssue({
        author_id: input.author_id,
        work_id: input.work_id,
        chapter_id: input.chapter_id || undefined,
        message: input.message,
      });
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async listNotifications(limit = 30) {
    const u = requireUser();
    return filterVisibleNotifications(mockDb.listNotifications(u.id)).slice(0, limit);
  },

  async markNotificationsRead() {
    const u = requireUser();
    const before = mockDb.unreadNotificationCount(u.id);
    mockDb.markNotificationsRead(u.id);
    return before;
  },

  async markNotificationRead(id: string) {
    const u = requireUser();
    return mockDb.markNotificationRead(u.id, id);
  },

  async adminCategoryWorkCounts() {
    requireUser();
    const cats = mockDb.listCategories(false);
    const map: Record<string, number> = {};
    for (const c of cats) map[c.id] = 0;
    for (const w of mockDb.getState().writerWorks) {
      const ids = w.category_ids?.length
        ? w.category_ids
        : cats.filter((c) => c.name === w.category || c.name.includes(w.category)).map((c) => c.id);
      for (const id of ids) {
        if (id in map) map[id] += 1;
        else map[id] = 1;
      }
    }
    return map;
  },

  async listAdminComments(opts) {
    requireUser();
    return mockDb.listAdminComments(opts);
  },

  async listAdminProfilePosts(opts) {
    return mockProfilePosts.adminListPosts(opts);
  },

  async setAdminProfilePostStatus(postId, status) {
    return mockProfilePosts.adminSetPost(postId, status);
  },

  async listAdminProfilePostComments(opts) {
    return mockProfilePosts.adminListComments(opts);
  },

  async setAdminProfilePostCommentStatus(commentId, status) {
    return mockProfilePosts.adminSetComment(commentId, status);
  },

  async setAdminCommentStatus(commentId, status, note) {
    requireUser();
    try {
      return mockDb.setCommentStatus(commentId, status, note);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async adminDashboardStats() {
    const s = mockDb.adminSummary();
    const allLedger = [...mockDb.getState().ledger];
    const ledger = allLedger
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 8);
    const works = mockDb.works
      .slice()
      .sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
      .slice(0, 5);

    const TOPUP_KINDS = new Set(['topup', 'topup_bonus', 'admin_grant', 'checkin', 'promo_code']);
    const GMV_KINDS = new Set(['unlock', 'unlock_work', 'tip']);
    const bangkokDay = (iso: string) => {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Bangkok',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(iso));
      } catch {
        return iso.slice(0, 10);
      }
    };
    const today = bangkokDay(new Date().toISOString());
    const sparse = allLedger.length < 8;
    const buildDay = (offsetFromEnd: number, i: number) => {
      const d = new Date(`${today}T12:00:00+07:00`);
      d.setDate(d.getDate() - offsetFromEnd);
      const day = bangkokDay(d.toISOString());
      let topup = 0;
      let gmv = 0;
      let unlocks = 0;
      for (const e of allLedger) {
        if (bangkokDay(e.created_at) !== day) continue;
        if (e.amount > 0 && TOPUP_KINDS.has(e.kind)) topup += e.amount;
        if (e.amount < 0 && GMV_KINDS.has(e.kind)) {
          gmv += -e.amount;
          if (e.kind === 'unlock' || e.kind === 'unlock_work') unlocks += 1;
        }
      }
      if (topup === 0 && gmv === 0 && sparse) {
        topup = Math.round(40 + Math.sin(i / 2.2) * 28 + (i % 5) * 6);
        gmv = Math.round(55 + Math.cos(i / 2.6) * 32 + (i % 4) * 8);
        unlocks = Math.max(0, Math.round(gmv / 80));
      }
      const paid_thb = sparse
        ? Math.round(120 + Math.sin(i / 3) * 80 + (i % 7) * 15)
        : Math.round(topup * 0.7);
      const commission = Math.round(gmv * 0.15);
      const payout_fees = i % 11 === 0 ? 20 : 0;
      return {
        day,
        topup,
        gmv,
        unlocks,
        paid_thb,
        commission,
        payout_fees,
        commission_total: commission + payout_fees,
      };
    };
    const series_90d = Array.from({ length: 90 }, (_, i) => buildDay(89 - i, i));
    const series_30d = series_90d.slice(-30);
    const series_12m = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(`${today}T12:00:00+07:00`);
      d.setDate(1);
      d.setMonth(d.getMonth() - (11 - i));
      const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const paid_thb = Math.round(3500 + Math.sin(i / 1.7) * 900 + i * 120);
      const commission = Math.round(480 + Math.cos(i / 1.9) * 140 + i * 18);
      const payout_fees = Math.round(20 + (i % 3) * 20);
      const gmv = Math.round(commission / 0.15);
      return {
        month,
        topup: Math.round(gmv * 0.9),
        gmv,
        unlocks: Math.max(0, Math.round(gmv / 80)),
        paid_thb,
        commission,
        payout_fees,
        commission_total: commission + payout_fees,
      };
    });
    const topup_paid_thb_total = series_12m.reduce((a, m) => a + m.paid_thb, 0);

    return {
      gold_liability: s.gold_liability,
      diamond_outstanding: s.diamond_outstanding,
      gold_in_circulation: s.gold_in_circulation ?? s.gold_liability,
      diamond_in_circulation: s.diamond_in_circulation ?? s.diamond_outstanding,
      platform_revenue_total: s.platform_revenue_total ?? 0,
      commission_spend: s.commission_spend ?? 0,
      commission_payout_fees: s.commission_payout_fees ?? 0,
      commission_withdraw_side: s.commission_withdraw_side ?? 0,
      lifetime_gmv: s.lifetime_gmv ?? s.gmv_today ?? 0,
      topup_cycles_completed: s.topup_cycles_completed ?? 0,
      topup_margin_assumed_thb: s.topup_margin_assumed_thb ?? 0,
      topup_pg_fee_assumed_thb: s.topup_pg_fee_assumed_thb ?? 0,
      topup_paid_thb_total,
      topup_paid_gold_total: Math.round(topup_paid_thb_total / 1.2),
      topup_paid_thb_today: series_30d[series_30d.length - 1]?.paid_thb ?? 0,
      topup_today: s.topup_today ?? 0,
      gmv_today: s.gmv_today ?? 0,
      works_published: s.works_published,
      works_total: s.works_total ?? s.works_published,
      chapters_published: s.chapters_published,
      views_total: s.views_total,
      categories_active: s.categories_active ?? 0,
      authors_pending: s.authors_pending,
      payouts_pending: s.payouts_pending,
      reports_open: s.reports_open,
      takedowns_open: s.takedowns_open,
      recent: ledger.map((e) => ({
        id: e.id,
        label: e.label,
        kind: e.kind,
        created_at: e.created_at,
        amount: e.amount,
      })),
      top_works: works.map((w) => ({
        id: w.id,
        title: w.title,
        category: w.category || '',
        rating: w.rating || 'general',
        views: w.views ?? 0,
      })),
      series_30d,
      series_90d,
      series_12m,
    };
  },

  async reviewAuthor(authorId, decision, reason) {
    requireUser();
    try {
      return mockDb.reviewAuthor(authorId, decision, reason);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async listWriterWorks() {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author) return [];
    return mockDb.listWriterWorks(author.id).map((w) => ({
      ...w,
      chapter_count: mockDb.listWriterChapters(w.id).length,
      cover_path: null,
    }));
  },

  async deleteWriterWork(workId) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') throw appErr('PERM-003', 403);
    try {
      mockDb.deleteWriterWork(workId, author.id);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      if (e instanceof Error && e.message === 'WORK_RESTRICTED') throw appErr('WRT-021', 403);
      throw e;
    }
  },

  async adminListWorks() {
    requireUser();
    return mockDb.getState().writerWorks.map((w) => ({
      ...w,
      chapter_count: mockDb.listWriterChapters(w.id).length,
      cover_path: null,
    }));
  },

  async getWriterWork(workId) {
    requireUser();
    const w = mockDb.getWriterWork(workId);
    if (!w) throw appErr('CNT-001', 404);
    return {
      ...w,
      chapter_count: mockDb.listWriterChapters(w.id).length,
      cover_path: null,
    };
  },

  async saveWriterWork(input) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') {
      throw appErr('PERM-003', 403);
    }
    try {
      const prev = input.id ? mockDb.getWriterWork(input.id) : undefined;
      const locked = prev?.status === 'published';
      const saved = mockDb.saveWriterWork({
        id: input.id,
        author_id: author.id,
        title: input.title,
        original_title: input.original_title,
        slug: input.slug,
        short_synopsis: input.short_synopsis,
        synopsis: input.synopsis,
        kind: locked ? prev!.kind : input.kind,
        origin: locked
          ? (prev!.origin === 'translation' ? 'translation' : 'original')
          : (input.origin === 'translation' ? 'translation' : 'original'),
        rights_attested_at: input.rights_attested
          ? (prev?.rights_attested_at || new Date().toISOString())
          : prev?.rights_attested_at,
        category_ids: input.category_ids,
        category: input.category,
        age_rating: input.age_rating,
        language: input.language,
        series_status: input.series_status,
        // New works enter admin review; edits keep pipeline status
        status: prev?.status ?? 'pending_review',
        free_episode_count: input.free_episode_count,
        cover_url: input.cover_data_url ?? undefined,
        require_phone_verify: false,
        country_access_mode: input.country_access_mode === 'block' || input.country_access_mode === 'allow'
          ? input.country_access_mode
          : 'none',
        country_codes: input.country_codes ?? [],
      });
      return {
        ...saved,
        origin: saved.origin ?? 'original',
        chapter_count: mockDb.listWriterChapters(saved.id).length,
        cover_path: null,
      };
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },

  async saveWriterWorkAccess(input) {
    requireUser();
    const w = mockDb.getWriterWork(input.work_id);
    if (!w) throw appErr('CNT-001', 404);
    const mode = input.country_access_mode === 'block' || input.country_access_mode === 'allow'
      ? input.country_access_mode
      : 'none';
    const saved = mockDb.saveWriterWork({
      ...w,
      require_phone_verify: false,
      country_access_mode: mode,
      country_codes: mode === 'none' ? [] : input.country_codes,
    });
    return {
      ...saved,
      origin: saved.origin ?? 'original',
      chapter_count: mockDb.listWriterChapters(saved.id).length,
      cover_path: null,
    };
  },

  async listWriterChapters(workId) {
    requireUser();
    return mockDb.listWriterChapters(workId).map(mapMockWriterChapter);
  },

  async listWriterChaptersByWorkIds(workIds) {
    requireUser();
    const out: Record<string, ReturnType<typeof mapMockWriterChapter>[]> = {};
    for (const id of workIds) {
      out[id] = mockDb.listWriterChapters(id).map(mapMockWriterChapter);
    }
    return out;
  },

  async getWriterChapter(chapterId) {
    requireUser();
    const c = mockDb.getWriterChapter(chapterId);
    if (!c) throw appErr('CNT-001', 404);
    return mapMockWriterChapter(c);
  },

  async saveWriterChapter(input) {
    requireUser();
    const author = mockDb.authorForUser(requireUser().id);
    if (!author || author.status !== 'approved') throw appErr('PERM-001', 403);
    const prev = input.id ? mockDb.getWriterChapter(input.id) : undefined;
    const work = mockDb.getWriterWork(input.work_id);
    const slotCount = input.page_slots?.length;
    const imageNames = input.page_slots
      ? input.page_slots.map((slot, i) => (
        'storage_path' in slot ? slot.storage_path.split('/').pop() || `page-${i + 1}.webp` : `page-${i + 1}.webp`
      ))
      : (input.keep_pages ? prev?.image_names : undefined);
    const goingLive = input.publish_mode === 'now' || input.publish_mode === 'schedule';
    const nextStatus = goingLive
      ? (work?.status === 'published' ? 'published' : 'pending_review')
      : (prev?.status === 'pending_review' ? 'pending_review' : (prev?.status === 'published' ? 'published' : (prev?.status ?? 'draft')));
    let publishAt = prev?.publish_at ?? null;
    if (input.publish_mode === 'schedule' && input.schedule_at) {
      publishAt = input.schedule_at;
    } else if (input.publish_mode === 'now') {
      publishAt = new Date().toISOString();
    }
    const saved = mockDb.saveWriterChapter({
      id: input.id,
      work_id: input.work_id,
      title: input.title,
      number: input.number,
      pricing: input.pricing,
      coin_price: input.coin_price,
      follow_free: Boolean(input.follow_free),
      status: nextStatus,
      publish_at: publishAt,
      body: input.body ?? prev?.body ?? '',
      page_count: slotCount ?? imageNames?.length ?? prev?.page_count ?? 0,
      image_names: imageNames ?? prev?.image_names ?? [],
      zip_name: null,
    });
    if (saved.status === 'pending_review' && work && (work.status === 'draft' || work.status === 'pending_review')) {
      mockDb.setWriterWorkStatus(saved.work_id, 'pending_review');
    }
    return mapMockWriterChapter(saved);
  },

  async publishChapter(chapterId) {
    requireUser();
    const c = mockDb.getWriterChapter(chapterId);
    if (!c) throw appErr('CNT-001', 404);
    const work = mockDb.getWriterWork(c.work_id);
    if (work?.status === 'published') {
      return mapMockWriterChapter(mockDb.saveWriterChapter({ ...c, status: 'published' }));
    }
    const saved = mockDb.saveWriterChapter({ ...c, status: 'pending_review' });
    if (work && (work.status === 'draft' || work.status === 'pending_review')) {
      mockDb.setWriterWorkStatus(saved.work_id, 'pending_review');
    }
    return mapMockWriterChapter(saved);
  },

  async submitChapterForReview(chapterId) {
    return this.publishChapter(chapterId);
  },

  async adminApproveWork(workId) {
    requireUser();
    mockDb.setWriterWorkStatus(workId, 'published');
    const chapters = mockDb.listWriterChapters(workId);
    const approved = chapters.filter((c) => c.status === 'published').length;
    return { work_id: workId, status: 'published', chapters_approved: approved };
  },

  async adminRejectWork(workId) {
    requireUser();
    mockDb.setWriterWorkStatus(workId, 'draft');
    return { work_id: workId, status: 'draft' };
  },

  async adminApproveChapter(chapterId) {
    requireUser();
    const c = mockDb.getWriterChapter(chapterId);
    if (!c) throw appErr('CNT-001', 404);
    const saved = mockDb.saveWriterChapter({ ...c, status: 'published' });
    mockDb.setWriterWorkStatus(saved.work_id, 'published');
    return mapMockWriterChapter(saved);
  },

  async adminRejectChapter(chapterId) {
    requireUser();
    const c = mockDb.getWriterChapter(chapterId);
    if (!c) throw appErr('CNT-001', 404);
    const saved = mockDb.saveWriterChapter({ ...c, status: 'draft' });
    const siblings = mockDb.listWriterChapters(saved.work_id);
    const stillBusy = siblings.some((ch) => ch.id !== saved.id && (ch.status === 'published' || ch.status === 'pending_review'));
    if (!stillBusy) mockDb.setWriterWorkStatus(saved.work_id, 'draft');
    return mapMockWriterChapter(saved);
  },

  async hideChapter(chapterId) {
    requireUser();
    const c = mockDb.getWriterChapter(chapterId);
    if (!c) throw appErr('CNT-001', 404);
    const saved = mockDb.saveWriterChapter({ ...c, status: 'draft' });
    return { ...mapMockWriterChapter(saved), status: 'suspended' as const };
  },

  async listChapterEditLog(chapterId) {
    requireUser();
    return [{
      id: `log-${chapterId}`,
      chapter_id: chapterId,
      actor_id: requireUser().id,
      summary: 'mock edit',
      created_at: new Date().toISOString(),
    }];
  },

  async recordChapterView() {
    return 0;
  },

  async recordWorkView(workId) {
    return mockDb.works.find((work) => work.id === workId)?.views ?? 0;
  },

  async adminListGoldPromoCodes() {
    requireUser();
    return mockDb.listGoldPromoCodes();
  },

  async adminUpsertGoldPromoCode(input) {
    requireUser();
    try {
      return mockDb.upsertGoldPromoCode(input);
    } catch (e) {
      if (e instanceof Error && e.message === 'INVALID_CODE') {
        throw appErr('VAL-030', 400);
      }
      if (e instanceof Error && e.message === 'INVALID_TOTAL_LIMIT') {
        throw appErr('PAY-307', 400);
      }
      if (e instanceof Error && e.message === 'TOTAL_BELOW_REDEEMED') {
        throw appErr('PAY-307', 400);
      }
      throw appErr('ADM-025', 400);
    }
  },

  async redeemGoldPromoCode(code) {
    const u = requireUser();
    try {
      return mockDb.redeemGoldPromoCode(u.id, code);
    } catch (e) {
      if (e instanceof Error && e.message === 'CODE_NOT_FOUND') {
        throw appErr('PAY-301', 404);
      }
      if (e instanceof Error && e.message === 'CODE_INACTIVE') {
        throw appErr('PAY-302', 400);
      }
      if (e instanceof Error && e.message === 'CODE_EXHAUSTED') {
        throw appErr('PAY-303', 400);
      }
      if (e instanceof Error && e.message === 'CODE_USER_LIMIT') {
        throw appErr('PAY-304', 400);
      }
      if (e instanceof Error && e.message === 'CODE_NOT_ALLOWED') {
        throw appErr('PAY-306', 403);
      }
      if (e instanceof Error && e.message === 'ALREADY_REDEEMED') {
        throw appErr('PAY-305', 409);
      }
      throw appErr('PAY-300', 400);
    }
  },

  async adminGrantGold(userId, amount, reason, opts) {
    requireUser();
    const r = mockDb.adminGrantGold(userId, amount, reason, opts?.countCycle !== false);
    return {
      transaction_id: r.transaction_id,
      balance: r.balance,
      amount,
      cycle_bonus: r.cycle_bonus,
    };
  },

  async softMockTopupPack(packId, userId) {
    const u = requireUser();
    const target = userId || u.id;
    try {
      return mockDb.softMockTopupPack(target, packId);
    } catch (e) {
      if (e instanceof Error && e.message === 'PACK_NOT_FOUND') {
        throw appErr('PAY-100', 404);
      }
      throw e;
    }
  },

  async readerTopupCycleStatus() {
    const u = requireUser();
    return mockDb.readerTopupCycleStatus(u.id);
  },

  async adminTopupCycleReport() {
    requireUser();
    return mockDb.adminTopupCycleReport();
  },

  async adminListTopupCycles(limit) {
    requireUser();
    return mockDb.adminListTopupCycles(limit);
  },

  async adminSetTopupDeal(userId, deal) {
    requireUser();
    return mockDb.adminSetTopupDeal(userId, deal);
  },

  async adminResetTopupCycle(userId, reason) {
    requireUser();
    if (!reason || reason.trim().length < 5) throw appErr('VAL-027', 400);
    return mockDb.adminResetTopupCycle(userId);
  },

  async adminUpdateTopupCycleSettings(patch) {
    requireUser();
    try {
      return mockDb.adminUpdateTopupCycleSettings(patch);
    } catch {
      throw appErr('ADM-020', 400);
    }
  },

  async adminListReaderRankDefs() {
    requireUser();
    return mockDb.adminListReaderRankDefs();
  },

  async adminUpsertReaderRankDef(input) {
    requireUser();
    try {
      return mockDb.adminUpsertReaderRankDef(input);
    } catch (e) {
      throw e; // token จาก mockDb แปลด้วย translator (เหมือน real rpcErr)
    }
  },

  async adminListNearTopupThreshold(kind) {
    requireUser();
    return mockDb.adminListNearTopupThreshold(kind ?? 'any');
  },

  async listUsersForAdmin() {
    requireUser();
    return mockDb.listAccountsForAdmin().map((a) => {
      const eco = mockDb.ensureReaderEconomy(a.user.id);
      return {
        user_id: a.user.id,
        email: a.user.email,
        display_name: a.user.display_name,
        status: a.status,
        gold: a.gold,
        avatar_url: a.user.avatar_url ?? null,
        comment_frame: eco.comment_frame ?? 'none',
        author_id: a.author?.id ?? null,
        author_status: a.author?.status ?? null,
        author_display_name: a.author?.display_name ?? null,
        author_banner_url: a.author?.banner_url ?? null,
        created_at: a.user.id,
        topup_deal: eco.topup_deal ?? 'special',
        cycle_progress: eco.cycle_progress ?? 0,
        cycle_bonus_lifetime: eco.cycle_lifetime_bonus ?? 0,
        last_read_at: mockDb.lastReadAt(a.user.id),
        crm_notes: eco.crm_notes ?? '',
        crm_tags: eco.crm_tags ?? [],
      };
    });
  },

  async adminSetProfileCosmetics(userId, input) {
    requireUser();
    try {
      return mockDb.adminSetProfileCosmetics(userId, input);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') {
        throw appErr('CNT-001', 404);
      }
      if (e instanceof Error && e.message === 'INVALID_FRAME') {
        throw appErr('ADM-022', 400);
      }
      throw e;
    }
  },

  async adminListReaderCrmCohort(kind, days, limit, minGold) {
    requireUser();
    return mockDb.adminListReaderCrmCohort(kind, days, limit, minGold);
  },

  async adminSetProfileCrm(userId, input) {
    requireUser();
    try {
      return mockDb.adminSetProfileCrm(userId, input);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOTES_TOO_LONG') {
        throw appErr('VAL-013', 400);
      }
      throw e;
    }
  },

  async adminNotifyReader(userId, title, body) {
    requireUser();
    try {
      return mockDb.adminNotifyReader(userId, title, body);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') {
        throw appErr('CNT-001', 404);
      }
      if (e instanceof Error && (e.message === 'INVALID_TITLE' || e.message === 'INVALID_BODY')) {
        throw appErr('ADM-014', 400);
      }
      throw e;
    }
  },

  async adminCrmIssueWinbackCode(userId, gold, label, notify) {
    requireUser();
    try {
      return mockDb.adminCrmIssueWinbackCode(userId, gold, label, notify);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') {
        throw appErr('CNT-001', 404);
      }
      if (e instanceof Error && e.message === 'EMAIL_REQUIRED') {
        throw appErr('ADM-013', 400);
      }
      if (e instanceof Error && e.message === 'INVALID_GOLD') {
        throw appErr('PAY-310', 400);
      }
      throw e;
    }
  },

  async adminSetProfileStatus(userId, status, note) {
    requireUser();
    try {
      return mockDb.setAccountStatus(userId, status, note);
    } catch (e) {
      if (e instanceof Error && e.message === 'CANNOT_MODERATE_SELF') {
        throw appErr('ADM-023', 400);
      }
      if (e instanceof Error && e.message === 'NOT_FOUND') {
        throw appErr('CNT-001', 404);
      }
      throw e;
    }
  },

  async writerAchievement(authorId) {
    const author = authorId
      ? mockDb.listAuthorsRegistry().find((a) => a.id === authorId)
      : mockDb.authorForUser(requireUser().id);
    if (!author) throw appErr('CNT-001', 404);
    return mockDb.writerAchievement(author.user_id);
  },

  async writerUnlockCount() {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author) return 0;
    return mockDb.writerDashboard(author.id).unlock_count;
  },

  async convertDiamondToGold(amount) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') {
      throw appErr('PERM-003', 403);
    }
    try {
      const n = Math.round(Number(amount) * 100) / 100;
      const result = mockDb.convertDiamondToGold(u.id, n);
      return {
        transaction_id: String(result.transaction_id ?? `mock-d2g-${Date.now()}`),
        amount: Number(result.amount ?? n),
        gold_out: Number(result.gold_out ?? n),
        rate: Number(result.rate ?? 1),
        gold_balance: Number(result.gold_balance ?? result.gold ?? 0),
        diamond_available: Number(result.diamond_available ?? 0),
      };
    } catch {
      throw appErr('PAY-012', 400);
    }
  },

  async adminSetWriterTier(authorId, tierId, reason, lockMonths) {
    const author = mockDb.listAuthorsRegistry().find((a) => a.id === authorId);
    if (!author) throw appErr('CNT-001', 404);
    return mockDb.adminSetWriterTier(
      author.user_id,
      tierId as import('../economy/achievements').WriterTierId,
      reason,
      lockMonths,
    );
  },

  async listWriterTierDefs() {
    return mockDb.listWriterTierDefs();
  },

  async adminUpsertWriterTierDef(input) {
    requireUser();
    try {
      return mockDb.adminUpsertWriterTierDef(input);
    } catch (e) {
      throw e;
    }
  },

  async adminCreateWriterTierDef(input) {
    requireUser();
    try {
      return mockDb.adminCreateWriterTierDef(input);
    } catch (e) {
      throw e;
    }
  },

  async adminDeleteWriterTierDef(id) {
    requireUser();
    try {
      return mockDb.adminDeleteWriterTierDef(id);
    } catch (e) {
      throw e;
    }
  },

  async listWriterDealCodes() {
    requireUser();
    return mockDb.listWriterDealCodes();
  },

  async lookupWriterDeal(code) {
    return mockDb.listWriterDealCodes().find((d) => d.status === 'active' && d.code === code.trim().toUpperCase()) ?? null;
  },

  async upsertWriterDealCode(input) {
    requireUser();
    try {
      return mockDb.upsertWriterDealCode(input);
    } catch (e) {
      if (e instanceof Error && e.message === 'DEFAULT_DEAL_LOCKED') {
        throw appErr('ADM-010', 400);
      }
      throw appErr('ADM-025', 400);
    }
  },

  async listWriterTierHistory(authorId) {
    const author = authorId
      ? mockDb.listAuthorsRegistry().find((a) => a.id === authorId)
      : undefined;
    const rows = mockDb.listWriterTierHistory(author?.user_id);
    return rows.map((h) => ({
      id: h.id,
      author_id: authorId ?? h.user_id,
      from_tier: h.from_tier,
      to_tier: h.to_tier,
      reason: h.reason,
      month_key: h.month_key,
      month_sales: h.month_sales,
      note: h.note ?? null,
      created_at: h.created_at,
    }));
  },

  async myWriterFinance() {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author) throw appErr('CNT-001', 404);
    const dash = mockDb.writerDashboard(author.id);
    const ach = mockDb.writerAchievement(u.id);
    const profile = mockDb.getPayoutProfile(author.id);
    const plat = mockDb.adminGetPayoutPlatformSettings();
    return {
      author_id: author.id,
      available: dash.earnings.available,
      diamond_balance: mockDb.diamondOf(u.id),
      achievement: ach,
      bank_document_id: mockDb.BANK_DOC_FIXTURE,
      bank_verified: true,
      payout_profile: profile
        ? {
          method: profile.method,
          currency: profile.currency,
          bank_name: profile.bank_name ?? null,
          account_name: profile.account_name,
          bank_account_name: profile.account_name,
          bank_account_number: profile.bank_account_number ?? null,
          crypto_network: profile.crypto_network ?? null,
          crypto_address: profile.crypto_address ?? null,
          terms_accepted_at: profile.terms_accepted_at,
          updated_at: profile.updated_at,
        }
        : null,
      payout_profile_complete: Boolean(profile?.method && profile.terms_accepted_at),
      platform_minimum_payout: plat.minimum_payout,
      crypto_minimum_payout: plat.crypto_minimum_payout,
      payout_extra_fee: plat.payout_extra_fee,
      hold_days: plat.hold_days,
      diamond_to_gold_rate: plat.diamond_to_gold_rate,
      diamond_to_baht_rate: plat.diamond_to_baht_rate,
    };
  },

  async adminGetPayoutPlatformSettings() {
    requireUser();
    return mockDb.adminGetPayoutPlatformSettings();
  },

  async adminUpdatePayoutPlatformSettings(input) {
    requireUser();
    try {
      return mockDb.adminUpdatePayoutPlatformSettings(input);
    } catch (e) {
      throw e;
    }
  },

  async requestPayout(amount, _bankDocumentId, _requestId) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author) throw appErr('CNT-001', 404);
    try {
      const row = mockDb.requestPayout(author.id, amount, mockDb.BANK_DOC_FIXTURE);
      return row.id;
    } catch (e) {
      if (e instanceof Error && e.message === 'PAYOUT_PROFILE_REQUIRED') {
        throw appErr('PAY-201', 400);
      }
      throw e;
    }
  },

  async upsertBankDocument(storagePath) {
    requireUser();
    return storagePath || mockDb.BANK_DOC_FIXTURE;
  },

  async listPayouts(status = 'all') {
    requireUser();
    const list = mockDb.listPayouts();
    return list
      .filter((p) => status === 'all' || p.status === status)
      .map((p) => {
        const prof = mockDb.getPayoutProfile(p.author_id);
        const acct = prof?.bank_account_number ?? null;
        return {
          id: p.id,
          author_id: p.author_id,
          author_name: mockDb.listAuthorsRegistry().find((a) => a.id === p.author_id)?.display_name ?? p.author_id,
          amount: p.amount,
          fee_amount: p.fee_amount ?? 0,
          baht_rate: p.baht_rate ?? null,
          status: p.status,
          bank_document_id: p.bank_document_id,
          bank_verified: true,
          created_at: p.created_at,
          paid_at: p.status === 'paid' ? (p.reviewed_at ?? null) : null,
          admin_notes: p.note ?? null,
          payout_method: prof?.method ?? null,
          bank_name: prof?.bank_name ?? null,
          account_name: prof?.account_name ?? null,
          account_last4: acct ? acct.slice(-4) : null,
          crypto_network: prof?.crypto_network ?? null,
          has_bank_book: Boolean(prof?.method === 'bank'),
        };
      });
  },

  async adminRevealPayoutAccount(payoutId) {
    requireUser();
    const p = mockDb.listPayouts().find((x) => x.id === payoutId);
    const prof = p ? mockDb.getPayoutProfile(p.author_id) : undefined;
    return {
      payout_method: prof?.method ?? null,
      bank_name: prof?.bank_name ?? null,
      account_name: prof?.account_name ?? null,
      bank_account_number: prof?.bank_account_number ?? null,
      crypto_network: prof?.crypto_network ?? null,
      crypto_address: prof?.crypto_address ?? null,
      bank_book_paths: [],
    };
  },

  async reviewPayout(payoutId, status, _note) {
    requireUser();
    mockDb.reviewPayout(payoutId, status);
  },

  async markPayoutPaid(payoutId, _note) {
    requireUser();
    mockDb.payPayout(payoutId);
  },

  async verifyAuthorBank() {
    requireUser();
  },

  async listMyPayouts() {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author) return [];
    return mockDb.listPayouts(author.id).map((p) => ({
      id: p.id,
      author_id: p.author_id,
      author_name: author.display_name,
      amount: p.amount,
      fee_amount: p.fee_amount ?? 0,
      baht_rate: p.baht_rate ?? null,
      status: p.status,
      bank_document_id: p.bank_document_id,
      bank_verified: true,
      created_at: p.created_at,
      paid_at: p.status === 'paid' ? (p.reviewed_at ?? null) : null,
      admin_notes: p.note ?? null,
    }));
  },

  async writerSalesHistory(opts) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') throw appErr('PERM-001', 403);
    return mockDb.writerSalesHistory(author.id, opts?.limit ?? 100);
  },

  async writerSalesDaily() {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') throw appErr('PERM-001', 403);
    return mockDb.writerSalesDaily(author.id);
  },

  async writerListReports(limit = 100) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') throw appErr('PERM-001', 403);
    return mockDb.writerListReports(author.id, limit);
  },

  async writerListComments(opts) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') throw appErr('PERM-001', 403);
    return mockDb.writerListComments(author.id, opts);
  },

  async writerSetCommentStatus(commentId, status, note) {
    requireUser();
    return mockDb.setCommentStatus(commentId, status, note);
  },

  async writerListBlocks(limit = 200) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') throw appErr('PERM-001', 403);
    return mockDb.writerListBlocks(author.id).slice(0, Math.min(Math.max(limit, 1), 500));
  },

  async writerBlockUser(userId, note) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') throw appErr('PERM-001', 403);
    try {
      return mockDb.writerBlockUser(author.id, userId, note);
    } catch (e) {
      if (e instanceof Error && e.message === 'CANNOT_BLOCK_SELF') {
        throw appErr('WRT-009', 400);
      }
      throw e;
    }
  },

  async writerUnblockUser(userId) {
    const u = requireUser();
    const author = mockDb.authorForUser(u.id);
    if (!author || author.status !== 'approved') throw appErr('PERM-001', 403);
    try {
      return mockDb.writerUnblockUser(author.id, userId);
    } catch (e) {
      if (e instanceof Error && e.message === 'NOT_FOUND') throw appErr('CNT-001', 404);
      throw e;
    }
  },
};

function mapMockWriterChapter(c: {
  id: string;
  work_id: string;
  number: number;
  title: string;
  pricing: 'free' | 'coin';
  coin_price: number;
  follow_free?: boolean;
  status: 'draft' | 'pending_review' | 'published' | 'suspended' | 'takedown';
  publish_at?: string | null;
  page_count: number;
  created_at?: string;
  image_names?: string[];
  body?: string;
}) {
  const created = c.created_at ?? new Date().toISOString();
  return {
    id: c.id,
    work_id: c.work_id,
    number: c.number,
    title: c.title,
    description: '',
    pricing: c.pricing,
    coin_price: c.coin_price,
    follow_free: Boolean(c.follow_free),
    status: c.status,
    reading_format: 'webtoon' as const,
    page_count: c.page_count,
    views: 0,
    buyer_count: mockDb.getState().unlocks.filter((u) => u.chapter_id === c.id && !u.free).length,
    publish_at: c.publish_at ?? (c.status === 'published' ? created : null),
    created_at: created,
    pages: (c.image_names ?? []).map((name, i) => ({
      page_number: i + 1,
      storage_path: name,
      preview_url: null,
    })),
    comment_count: 0,
  };
}
