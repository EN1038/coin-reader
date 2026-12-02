import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminModal } from './AdminModal';
import { CollectionAssetImage } from './CollectionAssetImage';
import { Select } from './Select';
import { toast } from './Toast';
import { UserAvatar } from './UserAvatar';
import { useApp } from '../context/AppContext';
import { api } from '../lib/supabase';
import type { CollectionEquipmentInfo, CollectionItemType, CollectionOwnershipRow } from '../lib/types';
import { notifyError } from '../lib/errors';

function ownedOfType(items: CollectionOwnershipRow[], type: CollectionItemType) {
  return items.filter(
    (item) =>
      item.item_type === type
      && item.asset_status === 'equippable'
      && item.ownership_status === 'active',
  );
}

export function ProfileLookPickerModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { user } = useApp();
  const [items, setItems] = useState<CollectionOwnershipRow[]>([]);
  const [equipment, setEquipment] = useState<CollectionEquipmentInfo | null>(null);
  const [frameId, setFrameId] = useState('');
  const [backgroundId, setBackgroundId] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bgFailed, setBgFailed] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    const listOwned = api.collectionListOwned;
    const getEquipment = api.collectionGetEquipment;
    if (!listOwned || !getEquipment) {
      toast.info('ยังไม่รองรับการเลือกของตกแต่งในโหมดนี้');
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const [owned, eq] = await Promise.all([
          listOwned(),
          getEquipment(),
        ]);
        if (cancelled) return;
        setItems(owned);
        setEquipment(eq);
        setFrameId(eq.frame_item_id ?? '');
        setBackgroundId(eq.background_item_id ?? '');
        setBgFailed(false);
      } catch (err) {
        if (!cancelled) notifyError(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, user]);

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
      onSaved?.();
      onClose();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminModal open={open} title="เลือกรูปโปรไฟล์" onClose={onClose} wide>
      {!user ? (
        <p className="muted">เข้าสู่ระบบก่อนเพื่อเลือกของตกแต่ง</p>
      ) : loading ? (
        <p className="muted">กำลังโหลด…</p>
      ) : (
        <div className="profile-look-picker">
          <div
            className={`collection-profile-preview${background?.preview_url && !bgFailed ? ' has-bg' : ''}${(!background?.preview_url || bgFailed) ? ' is-missing-bg' : ''}`}
            style={
              background?.preview_url && !bgFailed
                ? { backgroundImage: `url(${JSON.stringify(background.preview_url)})` }
                : undefined
            }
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
              <small>
                {(background && !bgFailed ? background.name : null) || 'Default Background'}
                {' · '}
                {frame?.name || 'Default Frame'}
              </small>
            </div>
          </div>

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

          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            ยังไม่มีของที่ต้องการ? ไปที่{' '}
            <Link to="/me/collection" onClick={onClose}>My Collection</Link>
          </p>

          <div className="admin-modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={saving}
              onClick={() => {
                setFrameId(equipment?.frame_item_id ?? '');
                setBackgroundId(equipment?.background_item_id ?? '');
                onClose();
              }}
            >
              ยกเลิก
            </button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
          </div>
        </div>
      )}
    </AdminModal>
  );
}
