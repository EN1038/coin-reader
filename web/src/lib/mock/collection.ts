import type {
  CollectionAssetStatus,
  CollectionDistributionStatus,
  CollectionEquipmentInfo,
  CollectionGrantHistoryRow,
  CollectionItem,
  CollectionItemType,
  CollectionOwnershipRow,
  CollectionRarity,
  CollectionReviewStatus,
  CollectionSettingsInfo,
  CollectionVisibility,
  QualifiedReadResult,
} from '../types';

const KEY = 'twilight-collection-mock-v1';

type Grant = {
  grant_id: string;
  user_id: string;
  item_id: string;
  source_kind: string;
  source_ref?: string | null;
  actor_id?: string | null;
  reason?: string | null;
  granted_at: string;
  idempotency_key: string;
  revoked_at?: string | null;
  revoke_reason?: string | null;
};

type Ownership = {
  ownership_id: string;
  user_id: string;
  item_id: string;
  ownership_status: 'active' | 'revoked';
  active_grant_count: number;
  is_private_legacy: boolean;
  acquired_at: string;
  last_granted_at: string;
  revoke_reason?: string | null;
};

type Qualified = {
  user_id: string;
  work_id: string;
  chapter_id: string;
  author_id: string;
  content_type: 'manga' | 'novel';
  work_origin: 'original' | 'translation';
  category_slugs: string[];
  tags_normalized: string[];
  qualified_progress: number;
  qualification_rule_version: number;
  qualified_at: string;
  last_read_at: string;
};

type Period = Qualified & { year: number; month: number; read_count: number };

type State = {
  settings: CollectionSettingsInfo;
  items: CollectionItem[];
  grants: Grant[];
  ownership: Ownership[];
  equipment: Record<string, CollectionEquipmentInfo>;
  qualified: Qualified[];
  periods: Period[];
  sessions: Record<string, { first: number; max: number; touches: number }>;
};

function now() {
  return new Date().toISOString();
}

function uid(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function seedItems(): CollectionItem[] {
  const mk = (
    id: string,
    slug: string,
    name: string,
    item_type: CollectionItemType,
    rarity: CollectionRarity,
    extra?: Partial<CollectionItem>,
  ): CollectionItem => ({
    id,
    slug,
    name,
    description: extra?.description ?? '',
    item_type,
    rarity,
    is_limited: extra?.is_limited ?? false,
    source_kind: extra?.source_kind ?? 'admin',
    related_category_slugs: extra?.related_category_slugs ?? [],
    visibility: extra?.visibility ?? 'public',
    review_status: extra?.review_status ?? 'approved',
    distribution_status: extra?.distribution_status ?? 'distributing',
    asset_status: extra?.asset_status ?? 'equippable',
    metadata: {},
    preview_url: extra?.preview_url ?? null,
    thumbnail_url: extra?.thumbnail_url ?? null,
    asset_url: extra?.asset_url ?? null,
    created_at: now(),
    updated_at: now(),
  });
  return [
    mk('col-legacy-bronze', 'legacy-frame-bronze', 'กรอบ Bronze เดิม', 'profile_frame', 'uncommon', {
      source_kind: 'legacy',
      visibility: 'private_legacy',
      distribution_status: 'ended',
      description: 'Private Legacy Collection',
    }),
    mk('col-legacy-silver', 'legacy-frame-silver', 'กรอบ Silver เดิม', 'profile_frame', 'rare', {
      source_kind: 'legacy',
      visibility: 'private_legacy',
      distribution_status: 'ended',
    }),
    mk('col-legacy-gold', 'legacy-frame-gold', 'กรอบ Gold เดิม', 'profile_frame', 'epic', {
      source_kind: 'legacy',
      visibility: 'private_legacy',
      distribution_status: 'ended',
      is_limited: true,
    }),
    mk('col-legacy-platinum', 'legacy-frame-platinum', 'กรอบ Platinum เดิม', 'profile_frame', 'legendary', {
      source_kind: 'legacy',
      visibility: 'private_legacy',
      distribution_status: 'ended',
      is_limited: true,
    }),
    mk('col-frame-dawn', 'frame-dawn', 'กรอบรุ่งอรุณ', 'profile_frame', 'rare', {
      description: 'กรอบโปรไฟล์สำหรับนักอ่าน',
    }),
    mk('col-bg-night', 'bg-night-library', 'พื้นหลังห้องสมุดกลางคืน', 'profile_background', 'epic', {
      is_limited: true,
      description: 'พื้นหลังโปรไฟล์ Limited Edition',
    }),
  ];
}

function defaultState(): State {
  return {
    settings: {
      collection_enabled: true,
      profile_collection_picker_enabled: true,
      qualified_reads_enabled: true,
      max_asset_bytes: 5_242_880,
      frame_max_width: 1024,
      frame_max_height: 1024,
      background_max_width: 2048,
      background_max_height: 2048,
      manga_threshold: 0.7,
      novel_threshold: 0.8,
      short_novel_chars: 1200,
      short_manga_pages: 3,
      min_session_seconds_manga: 6,
      min_session_seconds_novel: 12,
      min_session_seconds_short: 4,
      qualification_rule_version: 1,
      updated_at: now(),
    },
    items: seedItems(),
    grants: [],
    ownership: [],
    equipment: {},
    qualified: [],
    periods: [],
    sessions: {},
  };
}

function load(): State {
  try {
    const raw = storage().getItem(KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<State>;
    const base = defaultState();
    return {
      ...base,
      ...parsed,
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      items: parsed.items?.length ? parsed.items : base.items,
      grants: parsed.grants ?? [],
      ownership: parsed.ownership ?? [],
      equipment: parsed.equipment ?? {},
      qualified: parsed.qualified ?? [],
      periods: parsed.periods ?? [],
      sessions: parsed.sessions ?? {},
    };
  } catch {
    return defaultState();
  }
}

function save(state: State) {
  storage().setItem(KEY, JSON.stringify(state));
}

function storage() {
  const s = globalThis.localStorage;
  if (!s) {
    throw new Error('localStorage unavailable');
  }
  return s;
}

export function resetMockCollection() {
  storage().removeItem(KEY);
}

function itemById(state: State, id: string) {
  return state.items.find((i) => i.id === id);
}

function toOwned(state: State, o: Ownership): CollectionOwnershipRow {
  const item = itemById(state, o.item_id);
  if (!item) throw new Error('NOT_FOUND');
  const eq = state.equipment[o.user_id];
  const equipped_slot =
    eq?.frame_item_id === o.item_id ? 'frame'
      : eq?.background_item_id === o.item_id ? 'background'
        : eq?.badge_item_id === o.item_id ? 'badge'
          : eq?.title_item_id === o.item_id ? 'title'
            : null;
  return {
    ...item,
    ownership_id: o.ownership_id,
    item_id: o.item_id,
    ownership_status: o.ownership_status,
    active_grant_count: o.active_grant_count,
    is_private_legacy: o.is_private_legacy,
    acquired_at: o.acquired_at,
    last_granted_at: o.last_granted_at,
    equipped_slot,
  };
}

export const mockCollection = {
  clientFlags() {
    const s = load().settings;
    return {
      collection_enabled: s.collection_enabled,
      profile_collection_picker_enabled: s.profile_collection_picker_enabled,
      qualified_reads_enabled: s.qualified_reads_enabled,
    };
  },

  settings(): CollectionSettingsInfo {
    return load().settings;
  },

  updateSettings(patch: Partial<CollectionSettingsInfo>): CollectionSettingsInfo {
    const state = load();
    state.settings = { ...state.settings, ...patch, updated_at: now() };
    save(state);
    return state.settings;
  },

  listDiscoverable(input?: { q?: string; item_type?: string; rarity?: string }) {
    const state = load();
    const q = input?.q?.trim().toLowerCase() ?? '';
    return state.items.filter((i) => {
      if (i.visibility !== 'public' || i.review_status !== 'approved' || i.asset_status === 'revoked_display') return false;
      if (input?.item_type && i.item_type !== input.item_type) return false;
      if (input?.rarity && i.rarity !== input.rarity) return false;
      if (q && !`${i.name} ${i.slug}`.toLowerCase().includes(q)) return false;
      return true;
    });
  },

  listOwned(userId: string): CollectionOwnershipRow[] {
    const state = load();
    return state.ownership
      .filter((o) => o.user_id === userId)
      .map((o) => toOwned(state, o))
      .sort((a, b) => b.last_granted_at.localeCompare(a.last_granted_at));
  },

  listItems(input?: { q?: string; item_type?: string }) {
    const state = load();
    const q = input?.q?.trim().toLowerCase() ?? '';
    return state.items.filter((i) => {
      if (input?.item_type && i.item_type !== input.item_type) return false;
      if (q && !`${i.name} ${i.slug}`.toLowerCase().includes(q)) return false;
      return true;
    });
  },

  upsertItem(input: Partial<CollectionItem> & { slug: string; name: string; item_type: CollectionItemType; rarity: CollectionRarity }) {
    const state = load();
    const existing = input.id ? state.items.find((i) => i.id === input.id) : state.items.find((i) => i.slug === input.slug);
    const next: CollectionItem = {
      id: existing?.id ?? uid('col'),
      slug: input.slug,
      name: input.name,
      description: input.description ?? '',
      item_type: input.item_type,
      rarity: input.rarity,
      is_limited: input.is_limited ?? false,
      source_kind: input.source_kind ?? 'admin',
      related_category_slugs: input.related_category_slugs ?? [],
      visibility: (input.visibility ?? 'public') as CollectionVisibility,
      review_status: (input.review_status ?? 'approved') as CollectionReviewStatus,
      distribution_status: (input.distribution_status ?? 'distributing') as CollectionDistributionStatus,
      asset_status: (input.asset_status ?? 'equippable') as CollectionAssetStatus,
      metadata: input.metadata ?? {},
      preview_object_path: input.preview_object_path ?? null,
      thumbnail_object_path: input.thumbnail_object_path ?? null,
      asset_object_path: input.asset_object_path ?? null,
      preview_url: input.preview_url ?? input.preview_object_path ?? null,
      thumbnail_url: input.thumbnail_url ?? null,
      asset_url: input.asset_url ?? input.asset_object_path ?? null,
      created_at: existing?.created_at ?? now(),
      updated_at: now(),
    };
    state.items = [...state.items.filter((i) => i.id !== next.id && i.slug !== next.slug), next];
    if (next.asset_status === 'revoked_display') {
      for (const [userId, eq] of Object.entries(state.equipment)) {
        const cleared = { ...eq };
        if (cleared.frame_item_id === next.id) cleared.frame_item_id = null;
        if (cleared.background_item_id === next.id) cleared.background_item_id = null;
        state.equipment[userId] = cleared;
      }
    }
    save(state);
    return next;
  },

  grant(input: {
    user_id: string;
    item_id: string;
    source_kind?: string;
    source_ref?: string | null;
    reason?: string | null;
    idempotency_key?: string | null;
    is_private_legacy?: boolean;
    actor_id?: string | null;
  }) {
    const state = load();
    const item = itemById(state, input.item_id);
    if (!item) throw new Error('NOT_FOUND');
    const key = input.idempotency_key || uid('idem');
    const existing = state.grants.find((g) => g.idempotency_key === key);
    if (existing) {
      const own = state.ownership.find((o) => o.user_id === input.user_id && o.item_id === input.item_id && o.ownership_status === 'active');
      return {
        grant_id: existing.grant_id,
        ownership_id: own?.ownership_id ?? '',
        user_id: input.user_id,
        item_id: input.item_id,
        active_grant_count: own?.active_grant_count ?? 0,
        replayed: true,
      };
    }
    const grant: Grant = {
      grant_id: uid('grant'),
      user_id: input.user_id,
      item_id: input.item_id,
      source_kind: input.source_kind ?? 'admin_manual',
      source_ref: input.source_ref ?? null,
      actor_id: input.actor_id ?? null,
      reason: input.reason ?? null,
      granted_at: now(),
      idempotency_key: key,
    };
    state.grants.push(grant);
    const own = state.ownership.find((o) => o.user_id === input.user_id && o.item_id === input.item_id && o.ownership_status === 'active');
    if (own) {
      own.active_grant_count += 1;
      own.last_granted_at = now();
      own.is_private_legacy = own.is_private_legacy || Boolean(input.is_private_legacy);
    } else {
      state.ownership.push({
        ownership_id: uid('own'),
        user_id: input.user_id,
        item_id: input.item_id,
        ownership_status: 'active',
        active_grant_count: 1,
        is_private_legacy: Boolean(input.is_private_legacy),
        acquired_at: now(),
        last_granted_at: now(),
      });
    }
    save(state);
    const latest = state.ownership.find((o) => o.user_id === input.user_id && o.item_id === input.item_id && o.ownership_status === 'active')!;
    return {
      grant_id: grant.grant_id,
      ownership_id: latest.ownership_id,
      user_id: input.user_id,
      item_id: input.item_id,
      active_grant_count: latest.active_grant_count,
      replayed: false,
    };
  },

  revokeGrant(grantId: string, reason: string) {
    const state = load();
    const grant = state.grants.find((g) => g.grant_id === grantId);
    if (!grant) throw new Error('NOT_FOUND');
    if (grant.revoked_at) {
      return { grant_id: grant.grant_id, user_id: grant.user_id, item_id: grant.item_id, ownership_status: 'already_revoked' };
    }
    grant.revoked_at = now();
    grant.revoke_reason = reason;
    const own = state.ownership.find((o) => o.user_id === grant.user_id && o.item_id === grant.item_id && o.ownership_status === 'active');
    if (own) {
      own.active_grant_count = Math.max(own.active_grant_count - 1, 0);
      if (own.active_grant_count === 0) {
        own.ownership_status = 'revoked';
        own.revoke_reason = reason;
        const eq = state.equipment[grant.user_id];
        if (eq) {
          if (eq.frame_item_id === grant.item_id) eq.frame_item_id = null;
          if (eq.background_item_id === grant.item_id) eq.background_item_id = null;
        }
      }
    }
    save(state);
    return {
      grant_id: grant.grant_id,
      user_id: grant.user_id,
      item_id: grant.item_id,
      ownership_status: own?.ownership_status ?? 'missing',
    };
  },

  revokeOwnership(userId: string, itemId: string, reason: string): CollectionOwnershipRow {
    const state = load();
    const own = state.ownership.find((o) => o.user_id === userId && o.item_id === itemId && o.ownership_status === 'active');
    if (!own) throw new Error('OWNERSHIP_NOT_FOUND');
    own.ownership_status = 'revoked';
    own.active_grant_count = 0;
    own.revoke_reason = reason;
    const eq = state.equipment[userId];
    if (eq) {
      if (eq.frame_item_id === itemId) eq.frame_item_id = null;
      if (eq.background_item_id === itemId) eq.background_item_id = null;
    }
    save(state);
    return toOwned(state, own);
  },

  listGrants(userId?: string | null): CollectionGrantHistoryRow[] {
    const state = load();
    return state.grants
      .filter((g) => !userId || g.user_id === userId)
      .map((g) => {
        const item = itemById(state, g.item_id);
        return {
          grant_id: g.grant_id,
          user_id: g.user_id,
          item_id: g.item_id,
          item_name: item?.name ?? '',
          item_slug: item?.slug ?? '',
          source_kind: g.source_kind,
          source_ref: g.source_ref,
          actor_id: g.actor_id,
          reason: g.reason,
          granted_at: g.granted_at,
          revoked_at: g.revoked_at,
          revoke_reason: g.revoke_reason,
        };
      })
      .sort((a, b) => b.granted_at.localeCompare(a.granted_at));
  },

  equipment(userId: string): CollectionEquipmentInfo {
    const state = load();
    return state.equipment[userId] ?? {
      user_id: userId,
      frame_item_id: null,
      background_item_id: null,
      badge_item_id: null,
      title_item_id: null,
    };
  },

  equip(userId: string, itemId: string): CollectionEquipmentInfo {
    const state = load();
    const item = itemById(state, itemId);
    if (!item) throw new Error('NOT_FOUND');
    if (item.asset_status !== 'equippable') throw new Error('ITEM_NOT_EQUIPPABLE');
    const own = state.ownership.find((o) => o.user_id === userId && o.item_id === itemId && o.ownership_status === 'active');
    if (!own) throw new Error('OWNERSHIP_REQUIRED');
    const eq = state.equipment[userId] ?? { user_id: userId };
    if (item.item_type === 'profile_frame') eq.frame_item_id = itemId;
    else if (item.item_type === 'profile_background') eq.background_item_id = itemId;
    else if (item.item_type === 'achievement_badge') eq.badge_item_id = itemId;
    else if (item.item_type === 'profile_title') eq.title_item_id = itemId;
    else throw new Error('UNSUPPORTED_ITEM_TYPE');
    eq.updated_at = now();
    state.equipment[userId] = eq;
    save(state);
    return eq;
  },

  unequip(userId: string, slot: 'frame' | 'background' | 'badge' | 'title'): CollectionEquipmentInfo {
    const state = load();
    const eq = state.equipment[userId] ?? { user_id: userId };
    if (slot === 'frame') eq.frame_item_id = null;
    if (slot === 'background') eq.background_item_id = null;
    if (slot === 'badge') eq.badge_item_id = null;
    if (slot === 'title') eq.title_item_id = null;
    eq.updated_at = now();
    state.equipment[userId] = eq;
    save(state);
    return eq;
  },

  bridgeLegacy(userId: string, commentFrame?: string | null, profileFrame?: string | null) {
    const ranks = [commentFrame, profileFrame].filter((v, i, arr) => v && v !== 'none' && arr.indexOf(v) === i) as string[];
    const results = [];
    for (const rank of ranks) {
      const item = load().items.find((i) => i.slug === `legacy-frame-${rank}`);
      if (!item) continue;
      results.push(this.grant({
        user_id: userId,
        item_id: item.id,
        source_kind: 'legacy_migrate',
        source_ref: rank === commentFrame ? 'comment_frame' : 'profile_frame',
        idempotency_key: `legacy:${userId}:${item.id}:${rank === commentFrame ? 'comment_frame' : 'profile_frame'}`,
        is_private_legacy: true,
      }));
    }
    return results;
  },

  reportQualified(input: {
    user_id: string;
    chapter_id: string;
    work_id: string;
    author_id: string;
    content_type: 'manga' | 'novel';
    work_origin: 'original' | 'translation';
    progress: number;
    signal?: string;
    ownerPreview?: boolean;
    hasAccess?: boolean;
    published?: boolean;
    category_slugs?: string[];
    tags?: string[];
    bodyLen?: number;
    pageCount?: number;
    hasProgressRow?: boolean;
  }): QualifiedReadResult {
    const state = load();
    if (!state.settings.qualified_reads_enabled) {
      return { accepted: false, qualified: false, reason: 'DISABLED' };
    }
    if (input.ownerPreview) return { accepted: false, qualified: false, reason: 'OWNER_PREVIEW' };
    if (input.hasAccess === false) return { accepted: false, qualified: false, reason: 'NO_ACCESS' };
    if (input.published === false) return { accepted: false, qualified: false, reason: 'NOT_PUBLISHED' };
    const progress = Math.min(0.99, Math.max(0, input.progress));
    const key = `${input.user_id}:${input.chapter_id}`;
    const sess = state.sessions[key] ?? { first: Date.now(), max: 0, touches: 0 };
    sess.max = Math.max(sess.max, progress);
    sess.touches += 1;
    state.sessions[key] = sess;
    if (input.hasProgressRow === false) {
      save(state);
      return { accepted: true, qualified: false, reason: 'NO_PROGRESS_ROW', max_progress: sess.max };
    }
    const elapsed = Math.floor((Date.now() - sess.first) / 1000);
    const isManga = input.content_type === 'manga';
    const isShort = isManga
      ? (input.pageCount ?? 99) <= state.settings.short_manga_pages
      : (input.bodyLen ?? 99999) <= state.settings.short_novel_chars;
    const minSec = isShort
      ? state.settings.min_session_seconds_short
      : (isManga ? state.settings.min_session_seconds_manga : state.settings.min_session_seconds_novel);
    if (elapsed < minSec && input.signal !== 'threshold') {
      save(state);
      return { accepted: true, qualified: false, reason: 'MIN_DURATION_NOT_MET', elapsed_seconds: elapsed, required_seconds: minSec, max_progress: sess.max };
    }
    const threshold = isManga ? state.settings.manga_threshold : state.settings.novel_threshold;
    const shortThreshold = isManga ? 0.55 : 0.6;
    if (!(sess.max >= threshold || (isShort && sess.max >= shortThreshold))) {
      save(state);
      return { accepted: true, qualified: false, reason: 'THRESHOLD_NOT_MET', max_progress: sess.max, threshold };
    }
    const tags = [...new Set((input.tags ?? []).map((t) => t.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean))];
    const cats = [...new Set(input.category_slugs ?? [])];
    const existing = state.qualified.find((q) => q.user_id === input.user_id && q.chapter_id === input.chapter_id);
    if (existing) {
      existing.last_read_at = now();
      existing.qualified_progress = Math.max(existing.qualified_progress, sess.max);
    } else {
      state.qualified.push({
        user_id: input.user_id,
        work_id: input.work_id,
        chapter_id: input.chapter_id,
        author_id: input.author_id,
        content_type: input.content_type,
        work_origin: input.work_origin,
        category_slugs: cats,
        tags_normalized: tags,
        qualified_progress: sess.max,
        qualification_rule_version: state.settings.qualification_rule_version,
        qualified_at: now(),
        last_read_at: now(),
      });
    }
    const d = new Date();
    const periodKey = (p: Period) => `${p.user_id}:${p.chapter_id}:${p.year}:${p.month}`;
    const period: Period = {
      user_id: input.user_id,
      work_id: input.work_id,
      chapter_id: input.chapter_id,
      author_id: input.author_id,
      content_type: input.content_type,
      work_origin: input.work_origin,
      category_slugs: cats,
      tags_normalized: tags,
      qualified_progress: sess.max,
      qualification_rule_version: state.settings.qualification_rule_version,
      qualified_at: now(),
      last_read_at: now(),
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      read_count: 1,
    };
    const found = state.periods.find((p) => periodKey(p) === periodKey(period));
    if (found) {
      found.read_count += 1;
      found.last_read_at = now();
    } else {
      state.periods.push(period);
    }
    save(state);
    return {
      accepted: true,
      qualified: true,
      chapter_id: input.chapter_id,
      work_id: input.work_id,
      content_type: input.content_type,
      work_origin: input.work_origin,
      rule_version: state.settings.qualification_rule_version,
      max_progress: sess.max,
    };
  },

  uniqueChapterCount(userId: string) {
    return load().qualified.filter((q) => q.user_id === userId).length;
  },
};
