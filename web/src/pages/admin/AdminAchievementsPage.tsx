import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import { acceptCollectionAssetFromStorage, prepareCollectionAsset, registerValidatedCollectionAsset } from '../../lib/collectionAssets';
import { api, getSupabase } from '../../lib/supabase';

const RULE_OPTIONS = [
  { value: 'first_qualified_read', label: 'อ่านตอนแรก' },
  { value: 'qualified_chapters_count', label: 'อ่านครบจำนวนตอน' },
  { value: 'qualified_works_count', label: 'อ่านครบจำนวนเรื่อง' },
  { value: 'qualified_completed_works', label: 'อ่านเรื่องจบครบจำนวน' },
  { value: 'qualified_manga_chapters', label: 'อ่านตอน Manga' },
  { value: 'qualified_novel_chapters', label: 'อ่านตอน Novel' },
  { value: 'qualified_category_chapters', label: 'อ่านตามหมวดหมู่' },
  { value: 'qualified_canvas_works', label: 'อ่านผลงาน Canvas' },
  { value: 'qualified_translation_works', label: 'อ่านผลงาน Translation' },
  { value: 'followed_works_count', label: 'ติดตามเรื่องครบจำนวน' },
  { value: 'collection_items_owned', label: 'ครอบครองของสะสม' },
  { value: 'membership_days', label: 'เป็นสมาชิกครบระยะเวลา' },
  { value: 'membership_founders', label: 'สมาชิกช่วงเปิดตัว' },
  { value: 'creator_first_published_work', label: 'เผยแพร่เรื่องแรก' },
  { value: 'creator_published_works', label: 'เผยแพร่ครบจำนวนเรื่อง' },
  { value: 'creator_published_chapters', label: 'เผยแพร่ครบจำนวนตอน' },
  { value: 'creator_completed_works', label: 'เผยแพร่เรื่องจบ' },
  { value: 'creator_published_category_works', label: 'เผยแพร่ตามหมวดหมู่' },
  { value: 'creator_translation_works', label: 'เผยแพร่ Translation' },
  { value: 'creator_canvas_works', label: 'เผยแพร่ Canvas' },
  { value: 'creator_unique_readers', label: 'ผู้อ่านไม่ซ้ำครบจำนวน' },
  { value: 'creator_followers_count', label: 'ผู้ติดตามครบจำนวน' },
  { value: 'creator_supporters_count', label: 'ผู้สนับสนุนครบจำนวน' },
];

type Draft = {
  id?: string;
  code: string;
  title: string;
  description: string;
  audience: 'reader' | 'creator' | 'both';
  rule_kind: string;
  target_count: string;
  target_category_slug: string;
  reward_item_ids: string;
  is_hidden: boolean;
  is_active: boolean;
  accept_new_grants: boolean;
  published_rule_frozen: boolean;
  count_historical: boolean;
  icon_object_path: string;
};

function emptyDraft(): Draft {
  return {
    code: '',
    title: '',
    description: '',
    audience: 'reader',
    rule_kind: 'first_qualified_read',
    target_count: '',
    target_category_slug: '',
    reward_item_ids: '',
    is_hidden: false,
    is_active: true,
    accept_new_grants: true,
    published_rule_frozen: false,
    count_historical: true,
    icon_object_path: '',
  };
}

export function AdminAchievementsPage() {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [grantUserId, setGrantUserId] = useState('');
  const [grantAchievementId, setGrantAchievementId] = useState('');
  const [outbox, setOutbox] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);

  async function load() {
    if (!api.adminListAchievements) return;
    try {
      setRows(await api.adminListAchievements());
      if (api.adminListCollectionOutbox) {
        setOutbox(await api.adminListCollectionOutbox(null, 50));
      }
    } catch (err) {
      toast.error(errMessage(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function save() {
    if (!api.adminUpsertAchievement) return;
    if (!draft.code.trim() || !draft.title.trim()) {
      toast.error('กรอก code และชื่อความสำเร็จ');
      return;
    }
    setBusy(true);
    try {
      const rewardIds = draft.reward_item_ids
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      await api.adminUpsertAchievement({
        id: draft.id ?? null,
        code: draft.code.trim(),
        title: draft.title.trim(),
        description: draft.description,
        audience: draft.audience,
        rule_kind: draft.rule_kind,
        target_count: draft.target_count ? Number(draft.target_count) : null,
        target_category_slug: draft.target_category_slug || null,
        reward_item_ids: rewardIds,
        is_hidden: draft.is_hidden,
        is_active: draft.is_active,
        accept_new_grants: draft.accept_new_grants,
        published_rule_frozen: draft.published_rule_frozen,
        count_historical: draft.count_historical,
        icon_object_path: draft.icon_object_path || null,
        rule_params: {
          target_count: draft.target_count ? Number(draft.target_count) : null,
          category_slug: draft.target_category_slug || null,
        },
      });
      toast.ok('บันทึกความสำเร็จแล้ว');
      setDraft(emptyDraft());
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function grant() {
    if (!api.adminGrantAchievement) return;
    if (!grantUserId.trim() || !grantAchievementId) {
      toast.error('เลือกความสำเร็จและกรอก user id');
      return;
    }
    setBusy(true);
    try {
      await api.adminGrantAchievement(grantUserId.trim(), grantAchievementId, 'admin-manual');
      toast.ok('มอบความสำเร็จแล้ว');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function runHistorical() {
    if (!api.adminEvaluateAchievementHistorical) return;
    if (!grantAchievementId) {
      toast.error('เลือกความสำเร็จก่อน');
      return;
    }
    setBusy(true);
    try {
      const res = await api.adminEvaluateAchievementHistorical(grantAchievementId, 500);
      toast.ok(`Historical: scanned ${Number(res.scanned ?? 0)}, granted ${Number(res.granted ?? 0)}`);
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function retryOutbox() {
    if (!api.adminRetryCollectionOutbox) return;
    setBusy(true);
    try {
      const res = await api.adminRetryCollectionOutbox(50);
      toast.ok(`Retry outbox: ${Number(res.ok ?? 0)}/${Number(res.processed ?? 0)}`);
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function uploadIcon(file: File | null) {
    if (!file) return;
    const client = getSupabase();
    if (!client) {
      toast.error('Supabase client ไม่พร้อม');
      return;
    }
    setBusy(true);
    try {
      const prepared = await prepareCollectionAsset(file, { maxEdge: 512, maxBytes: 1_048_576 });
      const code = draft.code.trim() || `ach-${Date.now()}`;
      const path = `achievements/${code}/icon-${Date.now()}.webp`;
      const { error } = await client.storage.from('collection-assets').upload(path, prepared.blob, {
        upsert: false,
        contentType: prepared.mime || 'image/webp',
      });
      if (error) throw error;
      await registerValidatedCollectionAsset({
        object_path: path,
        purpose: 'achievement_icon',
        mime_declared: prepared.mime,
        mime_detected: prepared.mime,
        byte_size: prepared.blob.size,
        width: prepared.width,
        height: prepared.height,
        has_alpha: prepared.hasAlpha,
      });
      await acceptCollectionAssetFromStorage(path, 'achievement_icon');
      setDraft({ ...draft, icon_object_path: path });
      toast.ok('อัปโหลดไอคอนแล้ว');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pad">
      <div className="admin-section-head">
        <div>
          <h1>ความสำเร็จ (Twilight Collection)</h1>
          <p className="muted">กำหนดเงื่อนไขแบบ declarative เท่านั้น — ห้ามใส่ SQL/executable logic</p>
        </div>
        <Link to="/admin/collection" className="btn btn-ghost">กลับ Collection</Link>
      </div>

      <div className="admin-grid-2">
        <div className="card pad">
          <h2>{draft.id ? 'แก้ไขความสำเร็จ' : 'สร้างความสำเร็จ'}</h2>
          <label className="field">
            <span>Code</span>
            <TextInput value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} />
          </label>
          <label className="field">
            <span>ชื่อ</span>
            <TextInput value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label className="field">
            <span>รายละเอียด</span>
            <textarea className="textarea" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </label>
          <label className="field">
            <span>ไอคอนความสำเร็จ</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void uploadIcon(e.target.files?.[0] ?? null)}
            />
            {draft.icon_object_path ? (
              <span className="muted" style={{ fontSize: 12 }}>อัปโหลดแล้ว: {draft.icon_object_path}</span>
            ) : (
              <span className="muted" style={{ fontSize: 12 }}>อัปโหลดผ่าน Storage — ไม่ต้องกรอก path เอง</span>
            )}
          </label>
          <label className="field">
            <span>กลุ่มเป้าหมาย</span>
            <Select
              value={draft.audience}
              onChange={(v) => setDraft({ ...draft, audience: (v as Draft['audience']) ?? 'reader' })}
              options={[
                { value: 'reader', label: 'Reader' },
                { value: 'creator', label: 'Creator' },
                { value: 'both', label: 'Both' },
              ]}
              aria-label="audience"
            />
          </label>
          <label className="field">
            <span>ประเภทเงื่อนไข</span>
            <Select
              value={draft.rule_kind}
              onChange={(v) => setDraft({ ...draft, rule_kind: String(v ?? 'first_qualified_read') })}
              options={RULE_OPTIONS}
              aria-label="rule kind"
            />
          </label>
          <label className="field">
            <span>จำนวนเป้าหมาย</span>
            <TextInput value={draft.target_count} onChange={(e) => setDraft({ ...draft, target_count: e.target.value })} />
          </label>
          <label className="field">
            <span>หมวดหมู่ (ถ้ามี)</span>
            <TextInput value={draft.target_category_slug} onChange={(e) => setDraft({ ...draft, target_category_slug: e.target.value })} />
          </label>
          <label className="field">
            <span>Reward item IDs (คั่นด้วยคอมมา, ว่างได้)</span>
            <TextInput value={draft.reward_item_ids} onChange={(e) => setDraft({ ...draft, reward_item_ids: e.target.value })} />
          </label>
          <label className="field collection-switch-row">
            <span>Hidden</span>
            <Switch checked={draft.is_hidden} onChange={(v) => setDraft({ ...draft, is_hidden: v })} aria-label="hidden" />
          </label>
          <label className="field collection-switch-row">
            <span>Active</span>
            <Switch checked={draft.is_active} onChange={(v) => setDraft({ ...draft, is_active: v })} aria-label="active" />
          </label>
          <label className="field collection-switch-row">
            <span>รับผู้เล่นใหม่</span>
            <Switch checked={draft.accept_new_grants} onChange={(v) => setDraft({ ...draft, accept_new_grants: v })} aria-label="accept new" />
          </label>
          <label className="field collection-switch-row">
            <span>แช่แข็งเงื่อนไขที่เผยแพร่แล้ว</span>
            <Switch checked={draft.published_rule_frozen} onChange={(v) => setDraft({ ...draft, published_rule_frozen: v })} aria-label="freeze" />
          </label>
          <label className="field collection-switch-row">
            <span>นับข้อมูล Qualified Reading ย้อนหลัง</span>
            <Switch checked={draft.count_historical} onChange={(v) => setDraft({ ...draft, count_historical: v })} aria-label="historical" />
          </label>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
              {busy ? 'กำลังบันทึก...' : 'บันทึก'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setDraft(emptyDraft())}>ล้างฟอร์ม</button>
          </div>
        </div>

        <div className="card pad">
          <h2>มอบ / Historical / Outbox</h2>
          <label className="field">
            <span>User ID</span>
            <TextInput value={grantUserId} onChange={(e) => setGrantUserId(e.target.value)} />
          </label>
          <label className="field">
            <span>Achievement</span>
            <Select
              value={grantAchievementId}
              onChange={(v) => setGrantAchievementId(String(v ?? ''))}
              options={[
                { value: '', label: 'เลือกความสำเร็จ' },
                ...rows.map((r) => ({ value: String(r.id), label: `${String(r.code)} — ${String(r.title)}` })),
              ]}
              aria-label="achievement"
            />
          </label>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void grant()}>มอบ</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void runHistorical()}>Historical Eval</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void retryOutbox()}>Retry Outbox</button>
          </div>

          <h2 style={{ marginTop: 24 }}>รายการ</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {rows.map((r) => (
              <button
                key={String(r.id)}
                type="button"
                className="btn btn-ghost"
                style={{ justifyContent: 'flex-start', textAlign: 'left' }}
                onClick={() => setDraft({
                  id: String(r.id),
                  code: String(r.code ?? ''),
                  title: String(r.title ?? ''),
                  description: String(r.description ?? ''),
                  audience: (String(r.audience ?? 'reader') as Draft['audience']),
                  rule_kind: String(r.rule_kind ?? 'first_qualified_read'),
                  target_count: r.target_count != null ? String(r.target_count) : '',
                  target_category_slug: String(r.target_category_slug ?? ''),
                  reward_item_ids: '',
                  is_hidden: Boolean(r.is_hidden),
                  is_active: Boolean(r.is_active),
                  accept_new_grants: Boolean(r.accept_new_grants),
                  published_rule_frozen: Boolean(r.published_rule_frozen),
                  count_historical: r.count_historical !== false,
                  icon_object_path: String(r.icon_object_path ?? ''),
                })}
              >
                <span>
                  <strong>{String(r.title)}</strong>
                  <span className="muted"> — {String(r.code)} / {String(r.rule_kind)} / v{String(r.rule_version ?? 1)}</span>
                </span>
              </button>
            ))}
          </div>

          <h2 style={{ marginTop: 24 }}>Outbox / รายการล้มเหลว</h2>
          {outbox.length === 0 ? (
            <p className="muted">ไม่มีคิวค้าง</p>
          ) : (
            <ul>
              {outbox.slice(0, 20).map((job) => (
                <li key={String(job.id)}>
                  {String(job.kind)} — {String(job.status)}
                  {job.last_error ? ` — ${String(job.last_error)}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
