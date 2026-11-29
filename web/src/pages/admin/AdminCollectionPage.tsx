import { useEffect, useMemo, useState } from 'react';
import { SearchInput, TextInput } from '../../components/TextInput';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import { api, getSupabase } from '../../lib/supabase';
import { acceptCollectionAssetFromStorage, prepareCollectionAsset, registerValidatedCollectionAsset } from '../../lib/collectionAssets';
import type {
  CollectionAssetStatus,
  CollectionDistributionStatus,
  CollectionGrantHistoryRow,
  CollectionItem,
  CollectionItemType,
  CollectionRarity,
  CollectionReviewStatus,
  CollectionSettingsInfo,
  CollectionVisibility,
} from '../../lib/types';

type Tab = 'items' | 'users' | 'history' | 'settings';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'items', label: 'Collection Management' },
  { id: 'users', label: 'User Collection' },
  { id: 'history', label: 'Reward History' },
  { id: 'settings', label: 'Collection Settings' },
];

const TYPE_OPTIONS: Array<{ value: CollectionItemType; label: string }> = [
  { value: 'profile_frame', label: 'Profile Frame' },
  { value: 'profile_background', label: 'Profile Background' },
  { value: 'achievement_badge', label: 'Achievement Badge' },
  { value: 'profile_title', label: 'Profile Title' },
];

const RARITY_OPTIONS: Array<{ value: CollectionRarity; label: string }> = [
  { value: 'common', label: 'Common' },
  { value: 'uncommon', label: 'Uncommon' },
  { value: 'rare', label: 'Rare' },
  { value: 'epic', label: 'Epic' },
  { value: 'legendary', label: 'Legendary' },
];

const VISIBILITY_OPTIONS: Array<{ value: CollectionVisibility; label: string }> = [
  { value: 'public', label: 'Public' },
  { value: 'hidden', label: 'Hidden' },
  { value: 'private_legacy', label: 'Private Legacy' },
];

const REVIEW_OPTIONS: Array<{ value: CollectionReviewStatus; label: string }> = [
  { value: 'approved', label: 'Approved' },
  { value: 'draft', label: 'Draft' },
  { value: 'pending_review', label: 'Pending Review' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'suspended', label: 'Suspended' },
];

const DIST_OPTIONS: Array<{ value: CollectionDistributionStatus; label: string }> = [
  { value: 'distributing', label: 'Distributing' },
  { value: 'not_started', label: 'Not Started' },
  { value: 'stopped', label: 'Stopped' },
  { value: 'ended', label: 'Ended' },
];

const ASSET_STATUS_OPTIONS: Array<{ value: CollectionAssetStatus; label: string }> = [
  { value: 'equippable', label: 'Equippable' },
  { value: 'unequippable', label: 'Unequippable' },
  { value: 'revoked_display', label: 'Revoked Display' },
];

type Draft = {
  id?: string | null;
  slug: string;
  name: string;
  description: string;
  item_type: CollectionItemType;
  rarity: CollectionRarity;
  is_limited: boolean;
  visibility: CollectionVisibility;
  review_status: CollectionReviewStatus;
  distribution_status: CollectionDistributionStatus;
  asset_status: CollectionAssetStatus;
  source_kind: string;
  related_category_slugs: string;
  preview_object_path: string;
  thumbnail_object_path: string;
  asset_object_path: string;
};

function defaultDraft(): Draft {
  return {
    id: null,
    slug: '',
    name: '',
    description: '',
    item_type: 'profile_frame',
    rarity: 'common',
    is_limited: false,
    visibility: 'public',
    review_status: 'approved',
    distribution_status: 'distributing',
    asset_status: 'equippable',
    source_kind: 'admin',
    related_category_slugs: '',
    preview_object_path: '',
    thumbnail_object_path: '',
    asset_object_path: '',
  };
}

export function AdminCollectionPage() {
  const [tab, setTab] = useState<Tab>('items');
  const [items, setItems] = useState<CollectionItem[]>([]);
  const [history, setHistory] = useState<CollectionGrantHistoryRow[]>([]);
  const [settings, setSettings] = useState<CollectionSettingsInfo | null>(null);
  const [draft, setDraft] = useState<Draft>(defaultDraft());
  const [q, setQ] = useState('');
  const [userId, setUserId] = useState('');
  const [grantItemId, setGrantItemId] = useState('');
  const [grantReason, setGrantReason] = useState('มอบของสะสมโดยผู้ดูแลระบบ');
  const [revokeReason, setRevokeReason] = useState('เพิกถอนโดยผู้ดูแลระบบ');
  const [historyUserId, setHistoryUserId] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadItems() {
    if (!api.adminListCollectionItems) return;
    setItems(await api.adminListCollectionItems({ q }));
  }

  async function loadHistory() {
    if (!api.adminListCollectionGrants) return;
    setHistory(await api.adminListCollectionGrants({ user_id: historyUserId.trim() || null, limit: 200 }));
  }

  async function loadSettings() {
    if (!api.adminGetCollectionSettings) return;
    setSettings(await api.adminGetCollectionSettings());
  }

  async function loadAll() {
    try {
      await Promise.all([loadItems(), loadHistory(), loadSettings()]);
    } catch (err) {
      toast.error(errMessage(err));
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function uploadAsset(file: File, kind: 'preview' | 'thumbnail' | 'asset') {
    const client = getSupabase();
    if (!client) throw new Error('Supabase client ไม่พร้อม');
    const maxEdge = draft.item_type === 'profile_background' ? 2048 : 1024;
    const prepared = await prepareCollectionAsset(file, { maxEdge, maxBytes: settings?.max_asset_bytes ?? 5_242_880 });
    if (draft.item_type === 'profile_frame' && (prepared.width > (settings?.frame_max_width ?? 1024) || prepared.height > (settings?.frame_max_height ?? 1024))) {
      throw new Error('ขนาดกรอบเกินกว่าที่ระบบอนุญาต');
    }
    if (draft.item_type === 'profile_background' && (prepared.width > (settings?.background_max_width ?? 2048) || prepared.height > (settings?.background_max_height ?? 2048))) {
      throw new Error('ขนาดพื้นหลังเกินกว่าที่ระบบอนุญาต');
    }
    const itemSlug = draft.slug.trim() || `draft-${Date.now()}`;
    const path = `published/${itemSlug}/${kind}-${Date.now()}.webp`;
    const { error } = await client.storage.from('collection-assets').upload(path, prepared.blob, {
      upsert: false,
      contentType: prepared.mime || 'image/webp',
      cacheControl: '3600',
    });
    if (error) throw error;
    await registerValidatedCollectionAsset({
      object_path: path,
      purpose: 'collection_item',
      mime_declared: prepared.mime,
      mime_detected: prepared.mime,
      byte_size: prepared.blob.size,
      width: prepared.width,
      height: prepared.height,
      has_alpha: prepared.hasAlpha,
    });
    await acceptCollectionAssetFromStorage(path, 'collection_item');
    return path;
  }

  async function saveItem() {
    if (!api.adminUpsertCollectionItem) return;
    setBusy(true);
    try {
      const saved = await api.adminUpsertCollectionItem({
        ...draft,
        related_category_slugs: draft.related_category_slugs.split(',').map((v) => v.trim()).filter(Boolean),
      });
      toast.ok('บันทึกรายการของสะสมแล้ว');
      setDraft({
        ...defaultDraft(),
        id: saved.id,
        slug: saved.slug,
        name: saved.name,
        description: saved.description,
        item_type: saved.item_type,
        rarity: saved.rarity,
        is_limited: saved.is_limited,
        visibility: saved.visibility,
        review_status: saved.review_status,
        distribution_status: saved.distribution_status,
        asset_status: saved.asset_status,
        source_kind: saved.source_kind,
        related_category_slugs: saved.related_category_slugs.join(', '),
        preview_object_path: saved.preview_object_path ?? '',
        thumbnail_object_path: saved.thumbnail_object_path ?? '',
        asset_object_path: saved.asset_object_path ?? '',
      });
      await loadItems();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function grantItem() {
    if (!api.adminGrantCollectionItem) return;
    if (!userId.trim() || !grantItemId) {
      toast.error('กรอก user id และเลือกของสะสมก่อน');
      return;
    }
    setBusy(true);
    try {
      await api.adminGrantCollectionItem({
        user_id: userId.trim(),
        item_id: grantItemId,
        reason: grantReason.trim() || null,
      });
      toast.ok('มอบของสะสมแล้ว');
      await loadHistory();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function revokeGrant(grantId: string) {
    if (!api.adminRevokeCollectionGrant) return;
    if (revokeReason.trim().length < 3) {
      toast.error('ระบุเหตุผลการเพิกถอนอย่างน้อย 3 ตัวอักษร');
      return;
    }
    setBusy(true);
    try {
      await api.adminRevokeCollectionGrant(grantId, revokeReason.trim());
      toast.ok('เพิกถอนการมอบแล้ว');
      await loadHistory();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function revokeOwnership() {
    if (!api.adminRevokeCollectionOwnership) return;
    if (!userId.trim() || !grantItemId) {
      toast.error('กรอก user id และเลือกของสะสมก่อนเพิกถอนสิทธิ์');
      return;
    }
    if (revokeReason.trim().length < 3) {
      toast.error('ระบุเหตุผลการเพิกถอนอย่างน้อย 3 ตัวอักษร');
      return;
    }
    setBusy(true);
    try {
      await api.adminRevokeCollectionOwnership(userId.trim(), grantItemId, revokeReason.trim());
      toast.ok('เพิกถอนสิทธิ์ครอบครองแล้ว');
      await loadHistory();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveSettings() {
    if (!api.adminUpdateCollectionSettings || !settings) return;
    setBusy(true);
    try {
      setSettings(await api.adminUpdateCollectionSettings(settings));
      toast.ok('บันทึกการตั้งค่าแล้ว');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const itemOptions = useMemo(
    () => items.map((item) => ({ value: item.id, label: `${item.name} · ${item.item_type} · ${item.rarity}` })),
    [items],
  );

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <h1>Twilight Collection</h1>
          <p className="muted">Phase 1: Catalog, ownership, grant history, storage, picker, และ qualified reading settings</p>
        </div>
      </div>

      <div className="pill-menu" style={{ marginBottom: 16 }}>
        {TABS.map((row) => (
          <button
            key={row.id}
            type="button"
            className={`pill${tab === row.id ? ' active' : ''}`}
            onClick={() => setTab(row.id)}
          >
            {row.label}
          </button>
        ))}
      </div>

      {tab === 'items' && (
        <div className="admin-grid-2">
          <section className="card pad">
            <div className="admin-section-head">
              <h2>Collection Management</h2>
            </div>
            <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อหรือ slug..." />
            <div style={{ marginTop: 10 }}>
              <button type="button" className="btn btn-ghost" onClick={() => void loadItems()}>รีเฟรชรายการ</button>
            </div>
            <div className="admin-table-wrap" style={{ marginTop: 12 }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>ชื่อ</th>
                    <th>ประเภท</th>
                    <th>Rarity</th>
                    <th>สถานะ</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.name}</strong>
                        <div className="muted">{item.slug}</div>
                      </td>
                      <td>{item.item_type}</td>
                      <td>{item.rarity}{item.is_limited ? ' · Limited' : ''}</td>
                      <td>{item.review_status} / {item.distribution_status}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setDraft({
                            id: item.id,
                            slug: item.slug,
                            name: item.name,
                            description: item.description,
                            item_type: item.item_type,
                            rarity: item.rarity,
                            is_limited: item.is_limited,
                            visibility: item.visibility,
                            review_status: item.review_status,
                            distribution_status: item.distribution_status,
                            asset_status: item.asset_status,
                            source_kind: item.source_kind,
                            related_category_slugs: item.related_category_slugs.join(', '),
                            preview_object_path: item.preview_object_path ?? '',
                            thumbnail_object_path: item.thumbnail_object_path ?? '',
                            asset_object_path: item.asset_object_path ?? '',
                          })}
                        >
                          แก้ไข
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card pad">
            <div className="admin-section-head">
              <h2>{draft.id ? 'แก้ไขของสะสม' : 'สร้างของสะสม'}</h2>
            </div>
            <div className="field">
              <span>Slug</span>
              <TextInput value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} />
            </div>
            <div className="field">
              <span>ชื่อ</span>
              <TextInput value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </div>
            <div className="field">
              <span>รายละเอียด</span>
              <textarea className="textarea" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </div>
            <div className="admin-grid-2">
              <label className="field">
                <span>ประเภท</span>
                <Select value={draft.item_type} onChange={(v) => setDraft({ ...draft, item_type: v as CollectionItemType })} options={TYPE_OPTIONS} aria-label="ประเภทของสะสม" />
              </label>
              <label className="field">
                <span>Rarity</span>
                <Select value={draft.rarity} onChange={(v) => setDraft({ ...draft, rarity: v as CollectionRarity })} options={RARITY_OPTIONS} aria-label="Rarity" />
              </label>
            </div>
            <div className="admin-grid-2">
              <label className="field">
                <span>Visibility</span>
                <Select value={draft.visibility} onChange={(v) => setDraft({ ...draft, visibility: v as CollectionVisibility })} options={VISIBILITY_OPTIONS} aria-label="Visibility" />
              </label>
              <label className="field">
                <span>Review Status</span>
                <Select value={draft.review_status} onChange={(v) => setDraft({ ...draft, review_status: v as CollectionReviewStatus })} options={REVIEW_OPTIONS} aria-label="Review status" />
              </label>
            </div>
            <div className="admin-grid-2">
              <label className="field">
                <span>Distribution Status</span>
                <Select value={draft.distribution_status} onChange={(v) => setDraft({ ...draft, distribution_status: v as CollectionDistributionStatus })} options={DIST_OPTIONS} aria-label="Distribution status" />
              </label>
              <label className="field">
                <span>Asset Status</span>
                <Select value={draft.asset_status} onChange={(v) => setDraft({ ...draft, asset_status: v as CollectionAssetStatus })} options={ASSET_STATUS_OPTIONS} aria-label="Asset status" />
              </label>
            </div>
            <label className="field collection-switch-row">
              <span>Limited Edition</span>
              <Switch checked={draft.is_limited} onChange={(v) => setDraft({ ...draft, is_limited: v })} aria-label="Limited edition" />
            </label>
            <div className="field">
              <span>Related Categories (comma separated slugs)</span>
              <TextInput value={draft.related_category_slugs} onChange={(e) => setDraft({ ...draft, related_category_slugs: e.target.value })} />
            </div>
            <div className="field">
              <span>Published Asset Path</span>
              <TextInput value={draft.asset_object_path} onChange={(e) => setDraft({ ...draft, asset_object_path: e.target.value })} />
            </div>
            <div className="field">
              <span>Preview Path</span>
              <TextInput value={draft.preview_object_path} onChange={(e) => setDraft({ ...draft, preview_object_path: e.target.value })} />
            </div>
            <div className="field">
              <span>Thumbnail Path</span>
              <TextInput value={draft.thumbnail_object_path} onChange={(e) => setDraft({ ...draft, thumbnail_object_path: e.target.value })} />
            </div>
            <div className="collection-actions">
              <label className="btn btn-ghost">
                อัปโหลด Preview
                <input
                  hidden
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const path = await uploadAsset(file, 'preview');
                      setDraft((prev) => ({ ...prev, preview_object_path: path }));
                      toast.ok('อัปโหลด preview แล้ว');
                    } catch (err) {
                      toast.error(errMessage(err));
                    } finally {
                      e.currentTarget.value = '';
                    }
                  }}
                />
              </label>
              <label className="btn btn-ghost">
                อัปโหลด Asset
                <input
                  hidden
                  type="file"
                  accept="image/png,image/webp,image/jpeg"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const path = await uploadAsset(file, 'asset');
                      setDraft((prev) => ({ ...prev, asset_object_path: path, preview_object_path: prev.preview_object_path || path }));
                      toast.ok('อัปโหลด asset แล้ว');
                    } catch (err) {
                      toast.error(errMessage(err));
                    } finally {
                      e.currentTarget.value = '';
                    }
                  }}
                />
              </label>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveItem()}>
                {busy ? 'กำลังบันทึก...' : 'บันทึกรายการ'}
              </button>
            </div>
          </section>
        </div>
      )}

      {tab === 'users' && (
        <div className="card pad">
          <h2>User Collection Management</h2>
          <div className="admin-grid-3">
            <label className="field">
              <span>User ID</span>
              <TextInput value={userId} onChange={(e) => setUserId(e.target.value)} />
            </label>
            <label className="field">
              <span>Collection Item</span>
              <Select value={grantItemId} onChange={(v) => setGrantItemId(String(v ?? ''))} options={[{ value: '', label: 'เลือกของสะสม' }, ...itemOptions]} aria-label="เลือกของสะสม" />
            </label>
            <label className="field">
              <span>Reason</span>
              <TextInput value={grantReason} onChange={(e) => setGrantReason(e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span>Revoke Reason</span>
            <TextInput value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} />
          </label>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void grantItem()}>
              มอบของสะสม
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void revokeOwnership()}>
              เพิกถอนสิทธิ์ครอบครอง
            </button>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="card pad">
          <h2>Reward History</h2>
          <div className="admin-grid-2">
            <label className="field">
              <span>Filter by User ID</span>
              <TextInput value={historyUserId} onChange={(e) => setHistoryUserId(e.target.value)} />
            </label>
            <div className="field" style={{ justifyContent: 'end', display: 'flex', alignItems: 'end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => void loadHistory()}>รีเฟรชประวัติ</button>
            </div>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ผู้ได้รับ</th>
                  <th>ของสะสม</th>
                  <th>แหล่งที่มา</th>
                  <th>วันที่ได้รับ</th>
                  <th>สถานะ</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {history.map((row) => (
                  <tr key={row.grant_id}>
                    <td>{row.user_id}</td>
                    <td>
                      <strong>{row.item_name}</strong>
                      <div className="muted">{row.item_slug}</div>
                    </td>
                    <td>{row.source_kind}</td>
                    <td>{new Date(row.granted_at).toLocaleString('th-TH')}</td>
                    <td>{row.revoked_at ? `revoked: ${row.revoke_reason || '-'}` : 'active'}</td>
                    <td>
                      {!row.revoked_at && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => void revokeGrant(row.grant_id)}
                        >
                          เพิกถอน
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'settings' && !settings && (
        <div className="card pad muted">ยังโหลด Collection Settings ไม่ได้ — ตรวจว่า migration 0083 ถูก apply บน development database แล้ว</div>
      )}

      {tab === 'settings' && settings && (
        <div className="card pad">
          <h2>Collection Settings</h2>
          <div className="admin-grid-2">
            <label className="field collection-switch-row">
              <span>Collection Enabled</span>
              <Switch checked={settings.collection_enabled} onChange={(v) => setSettings({ ...settings, collection_enabled: v })} aria-label="Collection enabled" />
            </label>
            <label className="field collection-switch-row">
              <span>Profile Picker Enabled</span>
              <Switch checked={settings.profile_collection_picker_enabled} onChange={(v) => setSettings({ ...settings, profile_collection_picker_enabled: v })} aria-label="Profile picker enabled" />
            </label>
            <label className="field collection-switch-row">
              <span>Qualified Reads Enabled</span>
              <Switch checked={settings.qualified_reads_enabled} onChange={(v) => setSettings({ ...settings, qualified_reads_enabled: v })} aria-label="Qualified reads enabled" />
            </label>
          </div>
          <div className="admin-grid-3">
            <label className="field"><span>Manga Threshold</span><TextInput value={String(settings.manga_threshold)} onChange={(e) => setSettings({ ...settings, manga_threshold: Number(e.target.value) || 0 })} /></label>
            <label className="field"><span>Novel Threshold</span><TextInput value={String(settings.novel_threshold)} onChange={(e) => setSettings({ ...settings, novel_threshold: Number(e.target.value) || 0 })} /></label>
            <label className="field"><span>Rule Version</span><TextInput value={String(settings.qualification_rule_version)} onChange={(e) => setSettings({ ...settings, qualification_rule_version: Number(e.target.value) || 1 })} /></label>
          </div>
          <div className="admin-grid-3">
            <label className="field"><span>Max Asset Bytes</span><TextInput value={String(settings.max_asset_bytes)} onChange={(e) => setSettings({ ...settings, max_asset_bytes: Number(e.target.value) || settings.max_asset_bytes })} /></label>
            <label className="field"><span>Frame Max Width</span><TextInput value={String(settings.frame_max_width)} onChange={(e) => setSettings({ ...settings, frame_max_width: Number(e.target.value) || settings.frame_max_width })} /></label>
            <label className="field"><span>Background Max Width</span><TextInput value={String(settings.background_max_width)} onChange={(e) => setSettings({ ...settings, background_max_width: Number(e.target.value) || settings.background_max_width })} /></label>
          </div>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveSettings()}>
              บันทึกการตั้งค่า
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
