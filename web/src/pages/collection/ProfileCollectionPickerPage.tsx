import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { Select } from '../../components/Select';
import { UserAvatar } from '../../components/UserAvatar';
import { CollectionAssetImage } from '../../components/CollectionAssetImage';
import { toast } from '../../components/Toast';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/supabase';
import type { CollectionEquipmentInfo, CollectionItemType, CollectionOwnershipRow } from '../../lib/types';
import { notifyError } from '../../lib/errors';

function ownedOfType(items: CollectionOwnershipRow[], type: CollectionItemType) {
  return items.filter((item) => item.item_type === type && item.asset_status === 'equippable' && item.ownership_status === 'active');
}

export function ProfileCollectionPickerPage() {
  const { user } = useApp();
  const [items, setItems] = useState<CollectionOwnershipRow[]>([]);
  const [equipment, setEquipment] = useState<CollectionEquipmentInfo | null>(null);
  const [frameId, setFrameId] = useState<string>('');
  const [backgroundId, setBackgroundId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bgFailed, setBgFailed] = useState(false);

  async function load() {
    if (!api.collectionListOwned || !api.collectionGetEquipment) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [owned, eq] = await Promise.all([
        api.collectionListOwned(),
        api.collectionGetEquipment(),
      ]);
      setItems(owned);
      setEquipment(eq);
      setFrameId(eq.frame_item_id ?? '');
      setBackgroundId(eq.background_item_id ?? '');
      setBgFailed(false);
    } catch (err) {
      notifyError(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const frames = useMemo(() => ownedOfType(items, 'profile_frame'), [items]);
  const backgrounds = useMemo(() => ownedOfType(items, 'profile_background'), [items]);
  const frame = frames.find((item) => item.item_id === frameId) ?? null;
  const background = backgrounds.find((item) => item.item_id === backgroundId) ?? null;

  async function save() {
    if (!api.collectionEquipItem || !api.collectionUnequipSlot) return;
    setSaving(true);
    try {
      if (frameId) await api.collectionEquipItem(frameId);
      else await api.collectionUnequipSlot('frame');
      if (backgroundId) await api.collectionEquipItem(backgroundId);
      else await api.collectionUnequipSlot('background');
      toast.ok('อัปเดตของตกแต่งโปรไฟล์แล้ว');
      await load();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  }

  if (!user) {
    return (
      <>
        <Topbar title="Collection Picker" back="/" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">เข้าสู่ระบบก่อนเพื่อเลือกกรอบและพื้นหลัง</p>
            <Link to="/auth/login?next=/me/settings/collection" className="btn btn-primary btn-block">เข้าสู่ระบบ</Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Topbar title="Collection Picker" back="/me/settings" showCoin={false} />
      <div className="pad collection-picker-page">
        {loading ? (
          <div className="card pad muted">กำลังโหลด collection picker...</div>
        ) : (
          <>
            <div className="collection-picker-preview card">
              <div
                className={`collection-profile-preview${background?.preview_url && !bgFailed ? ' has-bg' : ''}${(!background?.preview_url || bgFailed) ? ' is-missing-bg' : ''}`}
                style={background?.preview_url && !bgFailed ? { backgroundImage: `url(${JSON.stringify(background.preview_url)})` } : undefined}
              >
                {background?.preview_url && !bgFailed ? (
                  <img src={background.preview_url} alt="" hidden onError={() => setBgFailed(true)} />
                ) : null}
                <div className="collection-profile-preview-inner">
                  <div className="collection-profile-avatar-shell">
                    <UserAvatar name={user.display_name} src={user.avatar_url ?? null} size={72} />
                    {frame ? (
                      <CollectionAssetImage
                        src={frame.preview_url}
                        alt={frame.name}
                        className="collection-frame-overlay large"
                        fallbackLabel="Default Frame"
                      />
                    ) : null}
                  </div>
                  <strong>{user.display_name}</strong>
                  <small>{(background && !bgFailed ? background.name : null) || 'Default Background'} · {frame?.name || 'Default Frame'}</small>
                </div>
              </div>
            </div>

            <div className="collection-picker-form card">
              <label className="field">
                <span>กรอบโปรไฟล์</span>
                <Select
                  value={frameId}
                  onChange={(v) => setFrameId(String(v ?? ''))}
                  options={[
                    { value: '', label: 'Default Frame' },
                    ...frames.map((item) => ({ value: item.item_id, label: item.name })),
                  ]}
                  aria-label="เลือกกรอบโปรไฟล์"
                />
              </label>

              <label className="field">
                <span>พื้นหลังโปรไฟล์</span>
                <Select
                  value={backgroundId}
                  onChange={(v) => setBackgroundId(String(v ?? ''))}
                  options={[
                    { value: '', label: 'Default Background' },
                    ...backgrounds.map((item) => ({ value: item.item_id, label: item.name })),
                  ]}
                  aria-label="เลือกพื้นหลังโปรไฟล์"
                />
              </label>

              <div className="collection-actions">
                <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
                  {saving ? 'กำลังบันทึก...' : 'บันทึก'}
                </button>
                <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => {
                  setFrameId(equipment?.frame_item_id ?? '');
                  setBackgroundId(equipment?.background_item_id ?? '');
                }}>
                  ยกเลิก
                </button>
              </div>
            </div>

            <div className="card pad">
              <div className="muted">ถ้ายังไม่มีกรอบหรือพื้นหลังที่ต้องการ ให้ไปที่ <Link to="/me/collection">My Collection</Link></div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
