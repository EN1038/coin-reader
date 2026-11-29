import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { TextInput } from '../../components/TextInput';
import { Topbar } from '../../components/Topbar';
import { toast } from '../../components/Toast';
import { CollectionAssetImage } from '../../components/CollectionAssetImage';
import { IconBack, IconChevronRight } from '../../components/icons';
import { errMessage } from '../../context/AppContext';
import { prepareCollectionAsset, registerValidatedCollectionAsset } from '../../lib/collectionAssets';
import { api, getSupabase } from '../../lib/supabase';

const STEPS = [
  { id: 1, label: 'ข้อมูลรางวัล' },
  { id: 2, label: 'อัปโหลดภาพ' },
  { id: 3, label: 'เงื่อนไข' },
  { id: 4, label: 'สิทธิ์และตรวจ' },
] as const;

const RULES = [
  { value: 'qualified_work_chapters', label: 'อ่านตอนของผลงานครบจำนวน' },
  { value: 'qualified_work_completed', label: 'อ่านผลงานจบ' },
  { value: 'qualified_creator_works', label: 'อ่านผลงานของฉันครบจำนวนเรื่อง' },
  { value: 'follow_work', label: 'ติดตามผลงาน' },
  { value: 'follow_creator', label: 'ติดตาม Creator' },
  { value: 'follow_creator_before', label: 'ติดตาม Creator ก่อนวันที่กำหนด' },
  { value: 'qualified_category_chapters', label: 'อ่านหมวดหมู่ครบจำนวน' },
  { value: 'paid_unlock_work_chapters', label: 'ปลดล็อกตอน (จ่ายเงิน) ของผลงาน' },
  { value: 'paid_unlock_creator_chapters', label: 'ปลดล็อกตอนของ Creator' },
  { value: 'work_purchase', label: 'ซื้อผลงานทั้งเรื่อง' },
  { value: 'paid_gold_spent_on_creator', label: 'ใช้ Gold สนับสนุน Creator' },
];

type Draft = {
  id?: string;
  title: string;
  description: string;
  item_type: string;
  proposed_rarity: string;
  is_limited: boolean;
  scope: string;
  work_id: string;
  audience: string;
  eligibility_rule: string;
  target_count: string;
  target_category_slug: string;
  follow_before: string;
  count_historical: boolean;
  starts_counting_at: string;
  distribution_starts_at: string;
  distribution_ends_at: string;
  rights_attested: boolean;
  rights_source: string;
  rights_evidence_path: string;
  preview_object_path: string;
  asset_object_path: string;
  thumbnail_object_path: string;
  preview_url?: string | null;
  review_status?: string;
};

const emptyDraft = (): Draft => ({
  title: '',
  description: '',
  item_type: 'profile_frame',
  proposed_rarity: 'common',
  is_limited: false,
  scope: 'work',
  work_id: '',
  audience: 'free_reader',
  eligibility_rule: 'qualified_work_chapters',
  target_count: '1',
  target_category_slug: '',
  follow_before: '',
  count_historical: true,
  starts_counting_at: '',
  distribution_starts_at: '',
  distribution_ends_at: '',
  rights_attested: false,
  rights_source: '',
  rights_evidence_path: '',
  preview_object_path: '',
  asset_object_path: '',
  thumbnail_object_path: '',
});

export function WriterRewardsPage() {
  const [dash, setDash] = useState<Record<string, unknown> | null>(null);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [works, setWorks] = useState<Array<{ id: string; title: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(1);
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');
  const [draft, setDraft] = useState<Draft>(emptyDraft());

  const isRevision = draft.review_status === 'approved' || draft.review_status === 'suspended';

  async function load() {
    if (!api.creatorRewardDashboard || !api.creatorListMyRewards) return;
    try {
      setDash(await api.creatorRewardDashboard());
      setRows(await api.creatorListMyRewards());
      if (api.listWriterWorks) {
        const w = await api.listWriterWorks();
        setWorks(w.map((x) => ({ id: x.id, title: x.title })));
      }
    } catch (err) {
      toast.error(errMessage(err));
    }
  }

  useEffect(() => { void load(); }, []);

  const workTitle = useMemo(
    () => works.find((w) => w.id === draft.work_id)?.title || '—',
    [works, draft.work_id],
  );

  function editRow(r: Record<string, unknown>) {
    setDraft({
      id: String(r.id),
      title: String(r.title || ''),
      description: String(r.description || ''),
      item_type: String(r.item_type || 'profile_frame'),
      proposed_rarity: String(r.proposed_rarity || 'common'),
      is_limited: Boolean(r.is_limited),
      scope: String(r.scope || 'work'),
      work_id: r.work_id ? String(r.work_id) : '',
      audience: String(r.audience || 'free_reader'),
      eligibility_rule: String(r.eligibility_rule || 'qualified_work_chapters'),
      target_count: String(r.target_count ?? '1'),
      target_category_slug: String(r.target_category_slug || ''),
      follow_before: r.follow_before ? String(r.follow_before).slice(0, 16) : '',
      count_historical: r.count_historical !== false,
      starts_counting_at: r.starts_counting_at ? String(r.starts_counting_at).slice(0, 16) : '',
      distribution_starts_at: r.distribution_starts_at ? String(r.distribution_starts_at).slice(0, 16) : '',
      distribution_ends_at: r.distribution_ends_at ? String(r.distribution_ends_at).slice(0, 16) : '',
      rights_attested: Boolean(r.rights_attested),
      rights_source: String(r.rights_source || ''),
      rights_evidence_path: String(r.rights_evidence_path || ''),
      preview_object_path: String(r.preview_object_path || ''),
      asset_object_path: String(r.asset_object_path || ''),
      thumbnail_object_path: String(r.thumbnail_object_path || ''),
      preview_url: r.preview_url ? String(r.preview_url) : null,
      review_status: String(r.review_status || 'draft'),
    });
    setStep(1);
  }

  async function upload(kind: 'preview' | 'asset' | 'evidence', file: File) {
    const client = getSupabase();
    if (!client) throw new Error('Supabase client ไม่พร้อม');
    const prepared = await prepareCollectionAsset(file, {
      maxEdge: draft.item_type === 'profile_background' ? 2048 : 1024,
      maxBytes: 5_242_880,
    });
    const slug = (draft.title || 'draft').replace(/[^\w\u0E00-\u0E7F-]+/g, '-').slice(0, 40) || 'draft';
    const path = `creator/${Date.now()}-${kind}-${slug}.webp`;
    const { error } = await client.storage.from('collection-assets').upload(path, prepared.blob, {
      upsert: false,
      contentType: prepared.mime || 'image/webp',
      cacheControl: '3600',
    });
    if (error) throw error;
    await registerValidatedCollectionAsset({
      object_path: path,
      purpose: 'creator_reward',
      mime_declared: prepared.mime,
      mime_detected: prepared.mime,
      byte_size: prepared.blob.size,
      width: prepared.width,
      height: prepared.height,
      has_alpha: prepared.hasAlpha,
    });
    // Client register → pending_server only. Node asset worker inspects Storage bytes then accepts.
    const { data: signed } = await client.storage.from('collection-assets').createSignedUrl(path, 1800);
    if (kind === 'preview') {
      setDraft((d) => ({
        ...d,
        preview_object_path: path,
        thumbnail_object_path: path,
        preview_url: signed?.signedUrl ?? null,
      }));
    } else if (kind === 'asset') {
      setDraft((d) => ({ ...d, asset_object_path: path }));
    } else {
      setDraft((d) => ({ ...d, rights_evidence_path: path }));
    }
    toast.ok('อัปโหลดแล้ว — รอ Server Validation ก่อนส่งตรวจ');
  }

  function patchPayload() {
    return {
      title: draft.title.trim(),
      description: draft.description,
      item_type: draft.item_type,
      proposed_rarity: draft.proposed_rarity,
      is_limited: draft.is_limited,
      scope: draft.scope,
      work_id: draft.scope === 'work' ? draft.work_id || null : null,
      audience: draft.audience,
      eligibility_rule: draft.eligibility_rule,
      target_count: draft.target_count ? Number(draft.target_count) : 1,
      target_category_slug: draft.target_category_slug || null,
      follow_before: draft.follow_before || null,
      count_historical: draft.count_historical,
      starts_counting_at: draft.starts_counting_at || null,
      distribution_starts_at: draft.distribution_starts_at || null,
      distribution_ends_at: draft.distribution_ends_at || null,
      rights_attested: draft.rights_attested,
      rights_source: draft.rights_source,
      rights_evidence_path: draft.rights_evidence_path || null,
      preview_object_path: draft.preview_object_path || null,
      asset_object_path: draft.asset_object_path || null,
      thumbnail_object_path: draft.thumbnail_object_path || null,
    };
  }

  async function saveDraft() {
    if (!api.creatorUpsertReward) return;
    if (!draft.title.trim()) {
      toast.error('กรอกชื่อของรางวัล');
      return;
    }
    if (draft.scope === 'work' && !draft.work_id) {
      toast.error('เลือกผลงานของคุณเท่านั้น');
      return;
    }
    setBusy(true);
    try {
      if (isRevision && draft.id && api.creatorSubmitRewardRevision) {
        toast.info('ของรางวัลที่อนุมัติแล้วต้องส่งเป็น Revision — ใช้ปุ่มส่ง Revision ในขั้นตอนสุดท้าย');
        setBusy(false);
        return;
      }
      const saved = await api.creatorUpsertReward({
        id: draft.id,
        ...patchPayload(),
      });
      setDraft((d) => ({ ...d, id: String(saved.id), review_status: String(saved.review_status || 'draft') }));
      toast.ok('บันทึก Draft แล้ว');
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitReview() {
    if (!draft.id) {
      toast.error('บันทึก Draft ก่อนส่งตรวจ');
      return;
    }
    if (!draft.rights_attested || !draft.rights_source.trim()) {
      toast.error('ต้องยืนยันสิทธิ์และระบุแหล่งที่มาของภาพ');
      return;
    }
    setBusy(true);
    try {
      if (isRevision && api.creatorSubmitRewardRevision) {
        await api.creatorSubmitRewardRevision(draft.id, patchPayload());
        toast.ok('ส่ง Revision ใหม่แล้ว — Revision ที่เผยแพร่ยังไม่ถูกทับ');
      } else if (api.creatorSubmitReward) {
        await api.creatorSubmitReward(draft.id);
        toast.ok('ส่งตรวจแล้ว');
      }
      setDraft(emptyDraft());
      setStep(1);
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Topbar title="ของขวัญแฟนคลับ" back="/writer" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad muted">
          ของตกแต่งเท่านั้น — ไม่แลก Gold/Diamond/เงินจริง · ต้องผ่าน Admin ก่อนแจก · แก้ไขของที่อนุมัติแล้วใช้ Revision
        </div>
        {dash ? (
          <div className="admin-grid-2">
            <div className="card pad"><strong>ทั้งหมด</strong><div style={{ fontSize: 28 }}>{Number(dash.total ?? 0)}</div></div>
            <div className="card pad"><strong>เผยแพร่แล้ว</strong><div style={{ fontSize: 28 }}>{Number(dash.published ?? 0)}</div></div>
            <div className="card pad"><strong>รอตรวจ</strong><div style={{ fontSize: 28 }}>{Number(dash.pending ?? 0)}</div></div>
            <div className="card pad"><strong>ถูกปฏิเสธ</strong><div style={{ fontSize: 28 }}>{Number(dash.rejected ?? 0)}</div></div>
          </div>
        ) : null}

        <div className="card pad">
          <div className="collection-wizard-steps" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
            {STEPS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`btn ${step === s.id ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setStep(s.id)}
              >
                {s.id}. {s.label}
              </button>
            ))}
          </div>

          {step === 1 ? (
            <div className="stack-gap">
              <h2>1. Reward Information</h2>
              <label className="field"><span>ชื่อ</span>
                <TextInput value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
              </label>
              <label className="field"><span>รายละเอียด</span>
                <textarea className="textarea" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </label>
              <label className="field"><span>ประเภท</span>
                <Select
                  value={draft.item_type}
                  onChange={(v) => setDraft({ ...draft, item_type: String(v) })}
                  options={[
                    { value: 'profile_frame', label: 'Profile Frame' },
                    { value: 'profile_background', label: 'Profile Background' },
                    { value: 'achievement_badge', label: 'Achievement Badge' },
                    { value: 'profile_title', label: 'Profile Title' },
                  ]}
                  aria-label="type"
                />
              </label>
              <label className="field"><span>Rarity ที่เสนอ</span>
                <Select
                  value={draft.proposed_rarity}
                  onChange={(v) => setDraft({ ...draft, proposed_rarity: String(v) })}
                  options={[
                    { value: 'common', label: 'Common' },
                    { value: 'uncommon', label: 'Uncommon' },
                    { value: 'rare', label: 'Rare' },
                    { value: 'epic', label: 'Epic' },
                    { value: 'legendary', label: 'Legendary' },
                  ]}
                  aria-label="rarity"
                />
              </label>
              <label className="field collection-switch-row">
                <span>Limited Edition</span>
                <Switch checked={draft.is_limited} onChange={(v) => setDraft({ ...draft, is_limited: v })} aria-label="limited" />
              </label>
              <label className="field"><span>ขอบเขต</span>
                <Select
                  value={draft.scope}
                  onChange={(v) => setDraft({ ...draft, scope: String(v) })}
                  options={[
                    { value: 'work', label: 'Work Reward' },
                    { value: 'creator', label: 'Creator Reward' },
                  ]}
                  aria-label="scope"
                />
              </label>
              {draft.scope === 'work' ? (
                <label className="field"><span>ผลงานของคุณเท่านั้น</span>
                  <Select
                    value={draft.work_id}
                    onChange={(v) => setDraft({ ...draft, work_id: String(v ?? '') })}
                    options={[{ value: '', label: 'เลือกผลงาน' }, ...works.map((w) => ({ value: w.id, label: w.title }))]}
                    aria-label="work"
                  />
                </label>
              ) : null}
              <label className="field"><span>กลุ่มเป้าหมาย</span>
                <Select
                  value={draft.audience}
                  onChange={(v) => setDraft({ ...draft, audience: String(v) })}
                  options={[
                    { value: 'free_reader', label: 'Free Reader Reward' },
                    { value: 'supporter', label: 'Supporter Reward' },
                  ]}
                  aria-label="audience"
                />
              </label>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="stack-gap">
              <h2>2. Artwork Upload</h2>
              <label className="field">
                <span>Preview / Thumbnail</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload('preview', f).catch((err) => toast.error(errMessage(err)));
                  }}
                />
              </label>
              <label className="field">
                <span>Asset (Frame / Background)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload('asset', f).catch((err) => toast.error(errMessage(err)));
                  }}
                />
              </label>
              <div className="collection-preview-board" data-theme={previewTheme} style={{
                marginTop: 12,
                padding: 16,
                borderRadius: 12,
                background: previewTheme === 'dark' ? '#12141a' : '#f4f6fb',
                color: previewTheme === 'dark' ? '#f2f4f8' : '#1a1d24',
                border: '1px solid var(--border)',
              }}
              >
                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  <button type="button" className={`btn ${previewTheme === 'light' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPreviewTheme('light')}>Light</button>
                  <button type="button" className={`btn ${previewTheme === 'dark' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPreviewTheme('dark')}>Dark</button>
                </div>
                <div style={{
                  position: 'relative',
                  width: draft.item_type === 'profile_background' ? '100%' : 160,
                  height: draft.item_type === 'profile_background' ? 180 : 160,
                  margin: '0 auto',
                  borderRadius: draft.item_type === 'profile_frame' ? '50%' : 12,
                  overflow: 'hidden',
                  background: 'linear-gradient(135deg, #2a6df4, #7eb6ff)',
                  boxShadow: 'inset 0 0 0 2px rgba(255,255,255,.2)',
                }}
                >
                  <div style={{
                    position: 'absolute', inset: 12, borderRadius: 'inherit',
                    border: '1px dashed rgba(255,255,255,.55)',
                    pointerEvents: 'none',
                  }}
                    title="Safe Area"
                  />
                  <CollectionAssetImage
                    src={draft.preview_url}
                    alt="preview"
                    className="collection-thumb"
                    fallbackLabel="ยังไม่มี Preview"
                  />
                </div>
                <p className="muted" style={{ fontSize: 12, textAlign: 'center', marginTop: 8 }}>
                  Frame / Background Preview · Safe Area ด้านใน · {draft.item_type} · {workTitle}
                </p>
              </div>
              <p className="muted" style={{ fontSize: 12 }}>
                Server ต้องตรวจไฟล์จริงก่อน Publish — การลงทะเบียนจาก Client เป็น pending เท่านั้น
              </p>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="stack-gap">
              <h2>3. Eligibility Configuration</h2>
              <label className="field"><span>เงื่อนไข</span>
                <Select value={draft.eligibility_rule} onChange={(v) => setDraft({ ...draft, eligibility_rule: String(v) })} options={RULES} aria-label="rule" />
              </label>
              <label className="field"><span>เป้าหมาย (Target)</span>
                <TextInput value={draft.target_count} onChange={(e) => setDraft({ ...draft, target_count: e.target.value })} />
              </label>
              {draft.eligibility_rule === 'qualified_category_chapters' ? (
                <label className="field"><span>Category slug</span>
                  <TextInput value={draft.target_category_slug} onChange={(e) => setDraft({ ...draft, target_category_slug: e.target.value })} />
                </label>
              ) : null}
              {draft.eligibility_rule === 'follow_creator_before' ? (
                <label className="field"><span>Follow before</span>
                  <TextInput type="datetime-local" value={draft.follow_before} onChange={(e) => setDraft({ ...draft, follow_before: e.target.value })} />
                </label>
              ) : null}
              <label className="field collection-switch-row">
                <span>Historical Eligibility (นับย้อนหลัง)</span>
                <Switch checked={draft.count_historical} onChange={(v) => setDraft({ ...draft, count_historical: v })} aria-label="historical" />
              </label>
              {!draft.count_historical ? (
                <label className="field"><span>เริ่มนับตั้งแต่</span>
                  <TextInput type="datetime-local" value={draft.starts_counting_at} onChange={(e) => setDraft({ ...draft, starts_counting_at: e.target.value })} />
                </label>
              ) : null}
              <label className="field"><span>Distribution Start</span>
                <TextInput type="datetime-local" value={draft.distribution_starts_at} onChange={(e) => setDraft({ ...draft, distribution_starts_at: e.target.value })} />
              </label>
              <label className="field"><span>Distribution End</span>
                <TextInput type="datetime-local" value={draft.distribution_ends_at} onChange={(e) => setDraft({ ...draft, distribution_ends_at: e.target.value })} />
              </label>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="stack-gap">
              <h2>4. Rights & Review</h2>
              <label className="field collection-switch-row">
                <span>Rights Attestation — ยืนยันว่ามีสิทธิ์ใช้ภาพ</span>
                <Switch checked={draft.rights_attested} onChange={(v) => setDraft({ ...draft, rights_attested: v })} aria-label="rights" />
              </label>
              <label className="field"><span>แหล่งที่มา / หลักฐานสิทธิ์</span>
                <TextInput value={draft.rights_source} onChange={(e) => setDraft({ ...draft, rights_source: e.target.value })} />
              </label>
              <label className="field">
                <span>อัปโหลดหลักฐานสิทธิ์ใช้ภาพ</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload('evidence', f).catch((err) => toast.error(errMessage(err)));
                  }}
                />
              </label>
              {draft.rights_evidence_path ? <p className="muted" style={{ fontSize: 12 }}>Evidence: {draft.rights_evidence_path}</p> : null}
              <div className="card pad muted" style={{ fontSize: 13 }}>
                นโยบาย Revision: ผู้ที่เคยได้รับรางวัลแล้วจะไม่สูญเสีย Ownership เมื่อเงื่อนไขเปลี่ยน
                · ภาพ Revision ใหม่มีผลต่อรายการที่เผยแพร่หลังอนุมัติ แต่สิทธิ์เดิมยังคงอยู่บน collection_item เดิม
              </div>
            </div>
          ) : null}

          <div className="collection-actions" style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {step > 1 ? (
              <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}>
                <IconBack size={18} /><span>ย้อนกลับ</span>
              </button>
            ) : null}
            {step < 4 ? (
              <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>
                <span>ถัดไป</span><IconChevronRight size={18} />
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void saveDraft()}>Save Draft</button>
            {step === 4 ? (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submitReview()}>
                {isRevision ? 'ส่ง Revision ใหม่' : 'ส่งตรวจ'}
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost" onClick={() => { setDraft(emptyDraft()); setStep(1); }}>ล้างฟอร์ม</button>
          </div>
        </div>

        <div className="card pad">
          <h2>รายการของฉัน</h2>
          {rows.length === 0 ? <p className="muted">ยังไม่มีของรางวัล</p> : (
            <ul>
              {rows.map((r) => (
                <li key={String(r.id)} style={{ marginBottom: 12 }}>
                  <strong>{String(r.title)}</strong>
                  <span className="muted"> — {String(r.review_status)} / {String(r.eligibility_rule)}</span>
                  {r.reject_reason ? <div className="muted">เหตุผล: {String(r.reject_reason)}</div> : null}
                  <div className="collection-actions" style={{ marginTop: 4 }}>
                    <button type="button" className="btn btn-ghost" onClick={() => editRow(r)}>แก้ไข</button>
                    {(r.review_status === 'draft' || r.review_status === 'rejected') && api.creatorSubmitReward ? (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busy}
                        onClick={() => {
                          setBusy(true);
                          void api.creatorSubmitReward!(String(r.id))
                            .then(async () => { toast.ok('ส่งตรวจแล้ว'); await load(); })
                            .catch((err) => toast.error(errMessage(err)))
                            .finally(() => setBusy(false));
                        }}
                      >
                        ส่งตรวจ
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Link to="/writer/stats" className="btn btn-ghost">กลับสถิติ</Link>
      </div>
    </>
  );
}
