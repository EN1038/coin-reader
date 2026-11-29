import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { Select } from '../../components/Select';
import { SearchInput } from '../../components/TextInput';
import { UserAvatar } from '../../components/UserAvatar';
import { CollectionAssetImage } from '../../components/CollectionAssetImage';
import { toast } from '../../components/Toast';
import { errMessage, useApp } from '../../context/AppContext';
import { api } from '../../lib/supabase';
import type { CollectionEquipSlot, CollectionOwnershipRow, CollectionRarity, CollectionItemType } from '../../lib/types';
import { profilePathFor } from '../../lib/profileSlug';

const TYPE_OPTIONS: Array<{ value: CollectionItemType | ''; label: string }> = [
  { value: '', label: 'ทุกประเภท' },
  { value: 'profile_frame', label: 'กรอบโปรไฟล์' },
  { value: 'profile_background', label: 'พื้นหลังโปรไฟล์' },
  { value: 'achievement_badge', label: 'Achievement Badge' },
  { value: 'profile_title', label: 'Profile Title' },
];

const RARITY_OPTIONS: Array<{ value: CollectionRarity | ''; label: string }> = [
  { value: '', label: 'ทุกความหายาก' },
  { value: 'common', label: 'Common' },
  { value: 'uncommon', label: 'Uncommon' },
  { value: 'rare', label: 'Rare' },
  { value: 'epic', label: 'Epic' },
  { value: 'legendary', label: 'Legendary' },
];

function slotLabel(slot: CollectionEquipSlot | null | undefined) {
  if (slot === 'frame') return 'กำลังใช้เป็นกรอบ';
  if (slot === 'background') return 'กำลังใช้เป็นพื้นหลัง';
  if (slot === 'badge') return 'กำลังใช้เป็นแบดจ์';
  if (slot === 'title') return 'กำลังใช้เป็นฉายา';
  return '';
}

function previewStyle(item: CollectionOwnershipRow, bgFailed: boolean) {
  if (item.item_type === 'profile_background' && item.preview_url && !bgFailed) {
    return { backgroundImage: `url(${JSON.stringify(item.preview_url)})` };
  }
  return undefined;
}

function assetNote(item: CollectionOwnershipRow) {
  if (item.asset_status === 'unequippable') return 'สินทรัพย์ถูกระงับ — ไม่สามารถสวมใส่ได้';
  if (item.asset_status === 'revoked_display') return 'สินทรัพย์ถูกเพิกถอนการแสดงผล — ใช้ค่าเริ่มต้นแทน';
  if (item.asset_status !== 'equippable') return `สถานะสินทรัพย์: ${item.asset_status}`;
  if (!item.preview_url && !item.thumbnail_url && !item.asset_url) return 'ยังไม่มีไฟล์ภาพ หรือลิงก์หมดอายุ';
  return null;
}

export function MyCollectionPage() {
  const { user } = useApp();
  const [items, setItems] = useState<CollectionOwnershipRow[]>([]);
  const [q, setQ] = useState('');
  const [type, setType] = useState<CollectionItemType | ''>('');
  const [rarity, setRarity] = useState<CollectionRarity | ''>('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedBg, setFailedBg] = useState<Record<string, true>>({});

  async function load() {
    if (!api.collectionListOwned) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setItems(await api.collectionListOwned());
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const hay = q.trim().toLowerCase();
    return items.filter((item) => {
      if (type && item.item_type !== type) return false;
      if (rarity && item.rarity !== rarity) return false;
      if (!hay) return true;
      return `${item.name} ${item.slug} ${item.description}`.toLowerCase().includes(hay);
    });
  }, [items, q, type, rarity]);

  async function equip(item: CollectionOwnershipRow) {
    if (!api.collectionEquipItem) return;
    setBusyId(item.item_id);
    try {
      await api.collectionEquipItem(item.item_id);
      toast.ok('บันทึกการใช้งานแล้ว');
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function unequip(slot: CollectionEquipSlot) {
    if (!api.collectionUnequipSlot) return;
    setBusyId(slot);
    try {
      await api.collectionUnequipSlot(slot);
      toast.ok('กลับไปใช้ค่าเริ่มต้นแล้ว');
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (!user) {
    return (
      <>
        <Topbar title="My Collection" back="/" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">เข้าสู่ระบบก่อนเพื่อดูของสะสมของคุณ</p>
            <Link to="/auth/login?next=/me/collection" className="btn btn-primary btn-block">เข้าสู่ระบบ</Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Topbar title="My Collection" back={profilePathFor(user)} showCoin={false} />
      <div className="pad collection-page">
        <div className="collection-toolbar card">
          <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาของสะสม..." />
          <Select
            value={type}
            onChange={(v) => setType((v as CollectionItemType | '') ?? '')}
            options={TYPE_OPTIONS}
            aria-label="ประเภทของสะสม"
          />
          <Select
            value={rarity}
            onChange={(v) => setRarity((v as CollectionRarity | '') ?? '')}
            options={RARITY_OPTIONS}
            aria-label="ความหายาก"
          />
          <Link to="/me/collection/discover" className="btn btn-ghost">Discover / Fan Rewards</Link>
          <Link to="/me/settings/collection" className="btn btn-primary">Collection Picker</Link>
        </div>
        <div className="card pad muted" style={{ fontSize: 13 }}>
          รวมของสะสมจาก Achievement และ Creator Fan Rewards ที่คุณได้รับแล้ว — Draft/Pending ไม่แสดง
        </div>

        {loading ? (
          <div className="card pad muted">กำลังโหลดของสะสม...</div>
        ) : filtered.length === 0 ? (
          <div className="card pad center">
            <strong>ยังไม่มีของสะสมในเงื่อนไขนี้</strong>
            <p className="muted" style={{ marginTop: 8 }}>เมื่อได้รับกรอบหรือพื้นหลังแล้ว ของจะมาแสดงที่หน้านี้</p>
          </div>
        ) : (
          <div className="collection-grid">
            {filtered.map((item) => {
              const equipped = item.equipped_slot;
              const canEquip = item.asset_status === 'equippable' && (item.item_type === 'profile_frame' || item.item_type === 'profile_background');
              const bgBroken = Boolean(failedBg[item.ownership_id]);
              const note = assetNote(item) || (bgBroken ? 'โหลดภาพพื้นหลังไม่สำเร็จ — แสดงค่าเริ่มต้น' : null);
              const showFrame = item.item_type === 'profile_frame' && item.asset_status === 'equippable';
              return (
                <article key={item.ownership_id} className={`collection-card${equipped ? ' is-equipped' : ''}`}>
                  <div
                    className={`collection-preview type-${item.item_type}${item.item_type === 'profile_background' && (bgBroken || !item.preview_url || item.asset_status !== 'equippable') ? ' is-missing-bg' : ''}`}
                    style={previewStyle(item, bgBroken || item.asset_status !== 'equippable')}
                  >
                    {item.item_type === 'profile_background' && item.preview_url && item.asset_status === 'equippable' && !bgBroken ? (
                      <img
                        src={item.preview_url}
                        alt=""
                        hidden
                        onError={() => setFailedBg((prev) => ({ ...prev, [item.ownership_id]: true }))}
                      />
                    ) : null}
                    <div className="collection-preview-shell">
                      <UserAvatar name={user.display_name} src={user.avatar_url ?? null} size={56} />
                      {showFrame ? (
                        <CollectionAssetImage
                          src={item.preview_url}
                          alt={item.name}
                          className="collection-frame-overlay"
                          fallbackLabel="ไม่มีกรอบ"
                        />
                      ) : null}
                    </div>
                  </div>
                  <div className="collection-card-body">
                    <div className="collection-card-head">
                      <strong>{item.name}</strong>
                      <span className={`collection-rarity rarity-${item.rarity}`}>{item.rarity}</span>
                    </div>
                    <div className="muted" style={{ fontSize: 13 }}>{item.description || 'ไม่มีรายละเอียด'}</div>
                    {note ? <div className="collection-asset-note">{note}</div> : null}
                    <div className="collection-meta-row">
                      <span>{item.item_type}</span>
                      {item.is_limited && <span className="collection-limited">Limited</span>}
                    </div>
                    {equipped && <div className="collection-equipped">{slotLabel(equipped)}</div>}
                    <div className="collection-actions">
                      {canEquip && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busyId === item.item_id}
                          onClick={() => equip(item)}
                        >
                          {busyId === item.item_id ? 'กำลังบันทึก...' : 'Equip'}
                        </button>
                      )}
                      {equipped && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busyId === equipped}
                          onClick={() => unequip(equipped)}
                        >
                          Default
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
