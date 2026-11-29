import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from './Badge';
import { Checkbox } from './Checkbox';
import { ConfirmDialog } from './ConfirmDialog';
import { IdentityCardPreview } from './IdentityCardPreview';
import { Select } from './Select';
import { Switch } from './Switch';
import { TextInput } from './TextInput';
import { toast } from './Toast';
import {
  IconCopy,
  IconDownload,
  IconImage,
  IconLink,
  IconRefresh,
  IconSave,
  IconTrophy,
  IconX,
} from './icons';
import { errMessage } from '../context/AppContext';
import {
  IDENTITY_EXPORT_SIZES,
  IDENTITY_STAT_LABELS,
  buildIdentityCardModel,
  downloadBlob,
  exportIdentityCardPng,
  exportIdentityCardSvg,
  identityExportFilename,
  type IdentityCardKind,
} from '../lib/identityCardExport';
import { api } from '../lib/supabase';
import type { CollectionOwnershipRow } from '../lib/types';

type Rec = Record<string, unknown>;

const MAX_FEATURED = 6;

const FIELD_LABELS: Record<IdentityCardKind, Array<{ key: string; label: string; hint?: string }>> = {
  reader: [
    { key: 'display_name', label: 'ชื่อที่แสดง' },
    { key: 'avatar', label: 'รูปโปรไฟล์' },
    { key: 'identity_label', label: 'Identity Label (คำอธิบายสไตล์การอ่าน)' },
    { key: 'cosmetics', label: 'กรอบ / พื้นหลังจากคลังของสะสม' },
    { key: 'member_since', label: 'สมาชิกตั้งแต่' },
    { key: 'stats', label: 'สถิติการอ่าน', hint: 'ต้องเปิด “แสดงสถิติสาธารณะ” ในความเป็นส่วนตัวด้วย' },
    { key: 'top_categories', label: 'หมวดที่ชอบ', hint: 'ต้องเปิด “แสดงความชอบสาธารณะ” ในความเป็นส่วนตัวด้วย' },
    { key: 'achievements', label: 'ความสำเร็จเด่น', hint: 'ต้องเปิด “แสดงความสำเร็จสาธารณะ” ในความเป็นส่วนตัวด้วย' },
  ],
  creator: [
    { key: 'display_name', label: 'ชื่อ Creator' },
    { key: 'avatar', label: 'รูปโปรไฟล์' },
    { key: 'bio', label: 'คำแนะนำตัว (Bio)' },
    { key: 'cosmetics', label: 'คอลเลกชันเด่น (กรอบ / พื้นหลัง)' },
    { key: 'member_since', label: 'เป็น Creator ตั้งแต่' },
    { key: 'stats', label: 'สถิติผลงาน' },
    { key: 'top_categories', label: 'หมวดที่เผยแพร่' },
    { key: 'achievements', label: 'ความสำเร็จเด่น' },
  ],
};

const STAT_KEYS: Record<IdentityCardKind, string[]> = {
  reader: ['unique_chapters', 'unique_works', 'completed_works', 'creators_read'],
  creator: ['published_works', 'published_chapters', 'completed_works', 'followers', 'unique_readers'],
};

const RARITY_TH: Record<string, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

function rec(v: unknown): Rec {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {};
}

function boolMap(v: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const r = rec(v);
  for (const k of Object.keys(r)) out[k] = r[k] === true;
  return out;
}

/** Optional side data must never block the card itself. */
async function safe<T>(p: Promise<T> | undefined, fallback: T): Promise<T> {
  if (!p) return fallback;
  try {
    return await p;
  } catch {
    return fallback;
  }
}

function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.map(String) : [];
}

type Draft = {
  templateId: string;
  frameId: string;
  backgroundId: string;
  fields: Record<string, boolean>;
  stats: Record<string, boolean>;
  featured: string[];
};

function snap(d: Draft): string {
  return JSON.stringify({
    t: d.templateId,
    f: d.frameId,
    b: d.backgroundId,
    fields: Object.keys(d.fields).sort().map((k) => [k, d.fields[k]]),
    stats: Object.keys(d.stats).sort().map((k) => [k, d.stats[k]]),
    featured: [...d.featured].sort(),
  });
}

const EMPTY_DRAFT: Draft = { templateId: '', frameId: '', backgroundId: '', fields: {}, stats: {}, featured: [] };

type Props = {
  kind: IdentityCardKind;
  /** Used only if the server preview omits the display name. */
  fallbackName?: string;
};

/**
 * Shared Identity Card editor for BOTH audiences (reader: /me/identity, creator: /writer/identity).
 * Preview = last saved card (server-side privacy-filtered render) drawn by the same canvas
 * renderer as PNG export. No wallet / payout / transaction data ever enters this component.
 */
export function IdentityCardEditor({ kind, fallbackName }: Props) {
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [view, setView] = useState<Rec | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [savedSnap, setSavedSnap] = useState('');
  const [templates, setTemplates] = useState<Rec[]>([]);
  const [owned, setOwned] = useState<CollectionOwnershipRow[]>([]);
  const [achievements, setAchievements] = useState<Rec[]>([]);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sizeId, setSizeId] = useState<string>(IDENTITY_EXPORT_SIZES[0].id);
  const [confirmRegen, setConfirmRegen] = useState(false);

  const size = IDENTITY_EXPORT_SIZES.find((s) => s.id === sizeId) ?? IDENTITY_EXPORT_SIZES[0];

  const applyView = useCallback((c: Rec, tpls: Rec[]) => {
    const card = rec(c.card);
    const preview = rec(c.preview);
    let templateId = card.card_template_id ? String(card.card_template_id) : '';
    if (!templateId) {
      const slug = rec(preview.card_template).slug;
      const hit = tpls.find((t) => t.slug === slug);
      templateId = hit ? String(hit.id) : '';
    }
    const fields: Record<string, boolean> = {};
    const fv = boolMap(card.field_visibility);
    for (const f of FIELD_LABELS[kind]) fields[f.key] = fv[f.key] === true;
    const stats: Record<string, boolean> = {};
    const st = boolMap(card.stats_toggles);
    for (const k of STAT_KEYS[kind]) stats[k] = st[k] !== false;
    const next: Draft = {
      templateId,
      frameId: card.frame_item_id ? String(card.frame_item_id) : '',
      backgroundId: card.background_item_id ? String(card.background_item_id) : '',
      fields,
      stats,
      featured: strArr(card.featured_achievement_ids),
    };
    setView(c);
    setDraft(next);
    setSavedSnap(snap(next));
  }, [kind]);

  const load = useCallback(async () => {
    if (!api.collectionGetMyIdentityCard) {
      setUnavailable('ระบบยังไม่รองรับ Identity Card ในโหมดนี้');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const achPromise = kind === 'creator'
        ? api.collectionListMyCreatorAchievements?.()
        : api.collectionListMyAchievements?.();
      const [c, tpls, own, ach] = await Promise.all([
        api.collectionGetMyIdentityCard(kind),
        safe<Rec[]>(api.collectionListCardTemplates?.(kind), []),
        safe<CollectionOwnershipRow[]>(api.collectionListOwned?.(), []),
        safe<Rec[]>(achPromise, []),
      ]);
      setTemplates(tpls);
      setOwned(own);
      setAchievements(ach);
      setUnavailable(null);
      applyView(c, tpls);
    } catch (err) {
      const msg = errMessage(err);
      if (/FEATURE_DISABLED/i.test(msg)) setUnavailable('ฟีเจอร์ Identity Card ยังไม่เปิดใช้งาน');
      else if (/AUTHOR_NOT_FOUND/i.test(msg)) setUnavailable('ไม่พบข้อมูล Creator ของบัญชีนี้');
      else {
        setUnavailable('โหลดการ์ดไม่สำเร็จ');
        toast.error(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [kind, applyView]);

  useEffect(() => { void load(); }, [load]);

  const dirty = snap(draft) !== savedSnap;
  const card = rec(view?.card);
  const preview = rec(view?.preview);
  const visibility = String(card.visibility ?? 'private');
  const shareToken = view?.share_token ? String(view.share_token) : '';
  const published = visibility !== 'private' && Boolean(shareToken);
  const shareUrl = shareToken ? `${window.location.origin}/share/identity/${shareToken}` : '';
  const suppressed = strArr(view?.suppressed_fields);

  const activeOwned = useMemo(
    () => owned.filter((o) => o.ownership_status === 'active' && o.asset_status === 'equippable' && o.visibility === 'public'),
    [owned],
  );
  const frames = useMemo(() => activeOwned.filter((o) => o.item_type === 'profile_frame'), [activeOwned]);
  const backgrounds = useMemo(() => activeOwned.filter((o) => o.item_type === 'profile_background'), [activeOwned]);

  const featuredPool = useMemo(
    () => achievements.filter((a) => a.unlocked === true && a.is_hidden !== true && a.id),
    [achievements],
  );

  // cosmetics actually rendered on the saved card -> resolve a URL from the owner's own collection
  const cos = rec(preview.cosmetics);
  const frameSlug = rec(cos.frame).slug;
  const bgSlug = rec(cos.background).slug;
  const frameUrl = useMemo(() => {
    const hit = activeOwned.find((o) => o.slug === frameSlug && o.item_type === 'profile_frame');
    return hit ? (hit.preview_url ?? hit.asset_url ?? hit.thumbnail_url ?? null) : null;
  }, [activeOwned, frameSlug]);
  const backgroundUrl = useMemo(() => {
    const hit = activeOwned.find((o) => o.slug === bgSlug && o.item_type === 'profile_background');
    return hit ? (hit.preview_url ?? hit.asset_url ?? hit.thumbnail_url ?? null) : null;
  }, [activeOwned, bgSlug]);

  const model = useMemo(
    () => buildIdentityCardModel(view ? preview : null, { kind, fallbackName, frameUrl, backgroundUrl }),
    // preview derives from view
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, kind, fallbackName, frameUrl, backgroundUrl],
  );

  async function save() {
    if (!api.collectionUpsertIdentityCard) return;
    setBusy(true);
    try {
      const res = await api.collectionUpsertIdentityCard(kind, {
        card_template_id: draft.templateId || null,
        field_visibility: draft.fields,
        stats_toggles: draft.stats,
        featured_achievement_ids: draft.featured,
        frame_item_id: draft.frameId || null,
        background_item_id: draft.backgroundId || null,
      });
      applyView(res, templates);
      toast.ok('บันทึกการ์ดแล้ว');
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!api.collectionPublishIdentityCard) return;
    setBusy(true);
    try {
      const res = await api.collectionPublishIdentityCard(kind);
      applyView(res, templates);
      toast.ok('เผยแพร่ลิงก์การ์ดแล้ว (ผู้ที่มีลิงก์เท่านั้นที่เปิดดูได้)');
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function unpublish() {
    if (!api.collectionUnpublishIdentityCard) return;
    setBusy(true);
    try {
      const res = await api.collectionUnpublishIdentityCard(kind);
      applyView(res, templates);
      toast.ok('ยกเลิกลิงก์สาธารณะแล้ว');
      toast.info('การยกเลิกลิงก์ไม่ลบภาพที่ผู้อื่นเคยบันทึกไว้');
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    if (!api.collectionRegenerateIdentityShareToken) return;
    setBusy(true);
    try {
      const res = await api.collectionRegenerateIdentityShareToken(kind);
      applyView(res, templates);
      setConfirmRegen(false);
      toast.ok('สร้างลิงก์ใหม่แล้ว — ลิงก์เดิมใช้ไม่ได้อีก');
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.ok('คัดลอกลิงก์แล้ว');
    } catch {
      toast.error('คัดลอกไม่สำเร็จ — เลือกข้อความในช่องลิงก์แล้วคัดลอกเอง');
    }
  }

  async function exportPng() {
    setExporting(true);
    try {
      const blob = await exportIdentityCardPng(model, size);
      downloadBlob(blob, identityExportFilename(model, size, 'png'));
      toast.ok(`ดาวน์โหลดภาพ PNG ${size.label} แล้ว`);
    } catch (err) {
      toast.error(`ส่งออก PNG ไม่สำเร็จ${err instanceof Error && err.message ? ` (${err.message})` : ''}`);
      toast.info('ลองดาวน์โหลด SVG (สำรอง) หรือแคปหน้าจอแทน');
    } finally {
      setExporting(false);
    }
  }

  function exportSvg() {
    try {
      downloadBlob(exportIdentityCardSvg(model, size), identityExportFilename(model, size, 'svg'));
      toast.ok('ดาวน์โหลด SVG (สำรอง) แล้ว');
    } catch (err) {
      toast.error(errMessage(err));
    }
  }

  function toggleFeatured(id: string, on: boolean) {
    setDraft((d) => {
      if (on) {
        if (d.featured.includes(id)) return d;
        if (d.featured.length >= MAX_FEATURED) {
          toast.error(`เลือกความสำเร็จเด่นได้สูงสุด ${MAX_FEATURED} รายการ`);
          return d;
        }
        return { ...d, featured: [...d.featured, id] };
      }
      return { ...d, featured: d.featured.filter((x) => x !== id) };
    });
  }

  if (loading) return <div className="card pad muted">กำลังโหลด...</div>;
  if (unavailable || !view) {
    return (
      <div className="card pad center">
        <IconX size={24} />
        <p>{unavailable || 'ไม่พบข้อมูลการ์ด'}</p>
        <button type="button" className="btn btn-ghost" onClick={() => void load()}>
          <IconRefresh size={16} /><span>ลองใหม่</span>
        </button>
      </div>
    );
  }

  const templateOptions = templates.length
    ? templates.map((t) => ({ value: String(t.id), label: `${String(t.name)} · ${String(t.kind)}` }))
    : [{ value: draft.templateId, label: String(rec(preview.card_template).name ?? 'Twilight Default') }];

  const frameOptions = [
    { value: '', label: 'ใช้กรอบที่สวมใส่อยู่ (ค่าเริ่มต้น)' },
    ...frames.map((f) => ({ value: f.item_id, label: `${f.name} · ${RARITY_TH[f.rarity] ?? f.rarity}` })),
  ];
  const bgOptions = [
    { value: '', label: 'ใช้พื้นหลังที่สวมใส่อยู่ (ค่าเริ่มต้น)' },
    ...backgrounds.map((b) => ({ value: b.item_id, label: `${b.name} · ${RARITY_TH[b.rarity] ?? b.rarity}` })),
  ];

  const publishBlocked = busy || dirty;
  const suppressedLabels = suppressed
    .map((k) => FIELD_LABELS[kind].find((f) => f.key === k)?.label)
    .filter(Boolean) as string[];

  return (
    <div className="identity-editor">
      <div className="identity-editor-col">
        <div className="card pad collection-page">
          <div className="collection-card-head">
            <strong>ตัวอย่างการ์ด</strong>
            <Badge kind={published ? 'ok' : 'note'}>
              {published ? (visibility === 'public' ? 'Public' : 'Unlisted (มีลิงก์)') : 'Private'}
            </Badge>
          </div>
          <p className="field-hint">ตัวอย่างนี้วาดด้วยตัวเดียวกับไฟล์ที่ดาวน์โหลด และตรงกับสิ่งที่ผู้เปิดลิงก์จะเห็น (จากข้อมูลที่บันทึกแล้ว)</p>
          <label className="field">
            <span>ขนาดภาพ</span>
            <Select
              value={sizeId}
              onChange={(v) => setSizeId(String(v))}
              options={IDENTITY_EXPORT_SIZES.map((s) => ({ value: s.id, label: `${s.label} — ${s.hint}` }))}
              aria-label="ขนาดภาพส่งออก"
            />
          </label>
          <IdentityCardPreview model={model} size={size} />
          {dirty ? <p className="field-hint danger">มีการเปลี่ยนแปลงที่ยังไม่บันทึก — กด “บันทึก” เพื่ออัปเดตตัวอย่างและลิงก์</p> : null}
          <div className="collection-actions" style={{ justifyContent: 'flex-start' }}>
            <button type="button" className="btn btn-primary" disabled={exporting} onClick={() => void exportPng()}>
              <IconDownload size={16} /><span>{exporting ? 'กำลังสร้างภาพ…' : `ดาวน์โหลด PNG ${size.label}`}</span>
            </button>
            <button type="button" className="btn btn-ghost" onClick={exportSvg}>
              <IconImage size={16} /><span>SVG (สำรอง)</span>
            </button>
          </div>
        </div>

        <div className="card pad">
          <div className="collection-card-head">
            <strong>ลิงก์แชร์</strong>
          </div>
          <p className="field-hint">ค่าเริ่มต้นเป็น Private · ผู้เปิดลิงก์เห็นเฉพาะฟิลด์ที่คุณเปิดไว้ และไม่เห็นข้อมูลกระเป๋าเงิน/ธุรกรรม</p>
          {published ? (
            <label className="field">
              <span>ลิงก์สาธารณะ</span>
              <TextInput
                readOnly
                value={shareUrl}
                leadingIcon={<IconLink size={16} />}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="ลิงก์การ์ด"
              />
            </label>
          ) : null}
          {dirty ? <p className="field-hint">บันทึกการเปลี่ยนแปลงก่อนเผยแพร่หรือสร้างลิงก์ใหม่</p> : null}
          <div className="collection-actions" style={{ justifyContent: 'flex-start' }}>
            {!published ? (
              <button type="button" className="btn btn-primary" disabled={publishBlocked} onClick={() => void publish()}>
                <IconLink size={16} /><span>Publish ลิงก์</span>
              </button>
            ) : (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => void copyLink()}>
                  <IconCopy size={16} /><span>คัดลอกลิงก์</span>
                </button>
                <button type="button" className="btn btn-ghost" disabled={publishBlocked} onClick={() => setConfirmRegen(true)}>
                  <IconRefresh size={16} /><span>สร้างลิงก์ใหม่</span>
                </button>
                <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void unpublish()}>
                  <IconX size={16} /><span>Unpublish</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="identity-editor-col">
        <div className="card pad">
          <strong>ลักษณะการ์ด</strong>
          <label className="field" style={{ marginTop: 12 }}>
            <span>เทมเพลตการ์ด</span>
            <Select
              value={draft.templateId}
              onChange={(v) => setDraft((d) => ({ ...d, templateId: String(v) }))}
              options={templateOptions}
              disabled={templates.length === 0}
              aria-label="เทมเพลตการ์ด"
            />
            {templates.length === 0 ? <span className="field-hint">ใช้เทมเพลตเริ่มต้นของระบบ</span> : null}
          </label>
          <label className="field">
            <span>{kind === 'creator' ? 'กรอบ (คอลเลกชันเด่น)' : 'กรอบโปรไฟล์ที่มี'}</span>
            <Select
              value={draft.frameId}
              onChange={(v) => setDraft((d) => ({ ...d, frameId: String(v) }))}
              options={frameOptions}
              aria-label="กรอบ"
            />
          </label>
          <label className="field">
            <span>{kind === 'creator' ? 'พื้นหลัง (คอลเลกชันเด่น)' : 'พื้นหลังโปรไฟล์ที่มี'}</span>
            <Select
              value={draft.backgroundId}
              onChange={(v) => setDraft((d) => ({ ...d, backgroundId: String(v) }))}
              options={bgOptions}
              aria-label="พื้นหลัง"
            />
          </label>
          {frames.length + backgrounds.length === 0 ? (
            <p className="field-hint">
              ยังไม่มีกรอบ/พื้นหลังในคลัง — <Link to="/me/collection">ดูคลังของสะสม</Link>
            </p>
          ) : null}
        </div>

        <div className="card pad">
          <strong>ฟิลด์ที่แสดงบนการ์ด</strong>
          {FIELD_LABELS[kind].map((f) => (
            <div key={f.key} className="field collection-switch-row" style={{ marginBottom: 8, marginTop: 10 }}>
              <span>
                {f.label}
                {kind === 'reader' && f.hint ? <span className="field-hint" style={{ display: 'block' }}>{f.hint}</span> : null}
              </span>
              <Switch
                checked={draft.fields[f.key] === true}
                onChange={(on) => setDraft((d) => ({ ...d, fields: { ...d.fields, [f.key]: on } }))}
                aria-label={f.label}
              />
            </div>
          ))}
          {kind === 'reader' && suppressedLabels.length ? (
            <p className="field-hint danger">
              ยังไม่แสดงบนการ์ดเพราะความเป็นส่วนตัวปิดอยู่: {suppressedLabels.join(', ')} —{' '}
              <Link to="/me/stats">ไปตั้งค่าความเป็นส่วนตัว</Link>
            </p>
          ) : null}
        </div>

        <div className="card pad">
          <strong>สถิติที่แสดง</strong>
          {!draft.fields.stats ? <p className="field-hint">เปิดฟิลด์ “สถิติ” ด้านบนก่อนเพื่อแสดงตัวเลขบนการ์ด</p> : null}
          {STAT_KEYS[kind].map((k) => (
            <div key={k} className="field collection-switch-row" style={{ marginBottom: 8, marginTop: 10 }}>
              <span>{IDENTITY_STAT_LABELS[k] ?? k}</span>
              <Switch
                checked={draft.stats[k] !== false}
                disabled={!draft.fields.stats}
                onChange={(on) => setDraft((d) => ({ ...d, stats: { ...d.stats, [k]: on } }))}
                aria-label={IDENTITY_STAT_LABELS[k] ?? k}
              />
            </div>
          ))}
        </div>

        <div className="card pad">
          <div className="collection-card-head">
            <strong>ความสำเร็จเด่น</strong>
            <span className="muted" style={{ fontSize: 13 }}>{draft.featured.length}/{MAX_FEATURED}</span>
          </div>
          {!draft.fields.achievements ? <p className="field-hint">เปิดฟิลด์ “ความสำเร็จเด่น” ด้านบนก่อนเพื่อแสดงบนการ์ด</p> : null}
          {featuredPool.length === 0 ? (
            <p className="muted" style={{ marginTop: 10 }}>
              <IconTrophy size={16} /> ยังไม่มีความสำเร็จที่ปลดล็อก
              {kind === 'reader' ? <> — <Link to="/me/achievements">ดูความสำเร็จ</Link></> : null}
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
              {featuredPool.map((a) => {
                const id = String(a.id);
                const checked = draft.featured.includes(id);
                return (
                  <Checkbox
                    key={id}
                    checked={checked}
                    disabled={!checked && draft.featured.length >= MAX_FEATURED}
                    onChange={(on) => toggleFeatured(id, on)}
                  >
                    {String(a.title ?? a.code ?? id)}
                  </Checkbox>
                );
              })}
            </div>
          )}
        </div>

        <div className="collection-actions" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => void save()}>
            <IconSave size={16} /><span>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</span>
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRegen}
        title="สร้างลิงก์ใหม่?"
        description="ลิงก์เดิมจะใช้งานไม่ได้ทันที (ภาพที่ผู้อื่นบันทึกไว้แล้วจะไม่ถูกลบ)"
        confirmLabel="สร้างลิงก์ใหม่"
        busy={busy}
        onConfirm={() => void regenerate()}
        onCancel={() => setConfirmRegen(false)}
      />
    </div>
  );
}

const ERROR_TH: Array<[RegExp, string]> = [
  [/SHARING_DISABLED/i, 'การแชร์ลิงก์ถูกปิดโดยระบบชั่วคราว'],
  [/FEATURE_DISABLED/i, 'ฟีเจอร์ Identity Card ยังไม่เปิดใช้งาน'],
  [/AUTHOR_NOT_APPROVED/i, 'บัญชี Creator ต้องได้รับอนุมัติก่อนจึงจะเผยแพร่ลิงก์ได้'],
  [/ACCOUNT_INACTIVE/i, 'บัญชีนี้ไม่พร้อมใช้งาน'],
  [/NOT_PUBLISHED/i, 'การ์ดนี้ยังไม่ได้เผยแพร่'],
  [/OWNERSHIP_REQUIRED/i, 'ไม่พบสิทธิ์ครอบครองไอเท็มที่เลือก'],
  [/ACHIEVEMENT_NOT_OWNED/i, 'ความสำเร็จที่เลือกยังไม่ปลดล็อก หรือใช้กับการ์ดนี้ไม่ได้'],
  [/TOO_MANY_FEATURED/i, `เลือกความสำเร็จเด่นได้สูงสุด ${MAX_FEATURED} รายการ`],
  [/CARD_TEMPLATE_NOT_AVAILABLE/i, 'เทมเพลตนี้ใช้ไม่ได้แล้ว'],
  [/UNKNOWN_FIELD|UNKNOWN_STAT/i, 'พบฟิลด์ที่ระบบไม่รองรับ'],
];

function describeError(err: unknown): string {
  const msg = errMessage(err);
  for (const [re, th] of ERROR_TH) if (re.test(msg)) return th;
  return msg;
}
