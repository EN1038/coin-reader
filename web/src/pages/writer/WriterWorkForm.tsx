import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { AGE_RATING_OPTIONS, normalizeAgeRating } from '../../lib/mock/store';
import type {
  AgeRating,
  AuthorRecord,
  Category,
  ContentLanguage,
  CountryAccessMode,
  SeriesStatus,
  WorkAdminStatus,
  WorkOrigin,
} from '../../lib/types';
import { Badge } from '../../components/Badge';
import { Checkbox } from '../../components/Checkbox';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { RichTextEditor } from '../../components/RichTextEditor';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { SearchInput } from '../../components/TextInput';
import {
  IconArchive,
  IconBook,
  IconCalendar,
  IconClock,
  IconExternalLink,
  IconFolder,
  IconImage,
  IconInfo,
  IconPencil,
  IconSave,
  IconSettings,
  IconTrash,
} from '../../components/icons';
import { useSiteAsset } from '../../context/SiteAssetsContext';

import { api } from '../../lib/supabase';
import { kindLabel, relativeTime } from '../../lib/format';
import { sanitizeRichHtml } from '../../lib/richText';
import { requireApprovedAuthor } from './WriterLayout';
import { toast } from '../../components/Toast';
import { notifyError, notifyCode } from '../../lib/errors';

function formatSideDate(iso: string) {
  return new Date(iso).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function slugify(raw: string) {
  return raw.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

const MAX_SLUG_ATTEMPTS = 20;

/** Postgres unique violation on works.slug (message comes from supabase RPC / insert). */
function isSlugTakenError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /works_slug_key|duplicate key value.*slug/i.test(msg);
}

const WORK_STATUS_OPTIONS: { value: WorkAdminStatus; label: string }[] = [
  { value: 'draft', label: 'แบบร่าง' },
  { value: 'pending_review', label: 'รออนุมัติ' },
  { value: 'published', label: 'เผยแพร่แล้ว' },
  { value: 'suspended', label: 'ระงับชั่วคราว' },
  { value: 'takedown', label: 'ถอดออก' },
];

export function WriterWorkForm({
  embedded = false,
  embeddedWorkId,
  onSaved,
}: {
  embedded?: boolean;
  embeddedWorkId?: string;
  onSaved?: () => void;
} = {}) {
  const params = useParams();
  const workId = embeddedWorkId || params.workId;
  const isNew = !workId || workId === 'new';
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const nav = useNavigate();
  const coverInput = useRef<HTMLInputElement>(null);
  const coverDefault = useSiteAsset('cover_default');

  const [categories, setCategories] = useState<Category[]>([]);
  const [title, setTitle] = useState('');
  const [originalTitle, setOriginalTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [shortSynopsis, setShortSynopsis] = useState('');
  const [synopsis, setSynopsis] = useState('');
  /** Legacy novels kept for edit; new works are always manga (phase 2 may reopen). */
  const [kind, setKind] = useState<'novel' | 'manga'>('manga');
  const [origin, setOrigin] = useState<WorkOrigin>('original');
  const [rightsAttested, setRightsAttested] = useState(false);
  const [ageRating, setAgeRating] = useState<AgeRating>('all');
  const [language, setLanguage] = useState<ContentLanguage>('th');
  const [seriesStatus, setSeriesStatus] = useState<SeriesStatus>('ongoing');
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [catQuery, setCatQuery] = useState('');
  const [coverUrl, setCoverUrl] = useState<string>('');
  const [coverBlob, setCoverBlob] = useState<Blob | null>(null);
  const [coverThumbBlob, setCoverThumbBlob] = useState<Blob | null>(null);
  const [coverDirty, setCoverDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [workStatus, setWorkStatus] = useState<WorkAdminStatus>(
    isNew ? 'pending_review' : 'draft',
  );
  const [savedWorkStatus, setSavedWorkStatus] = useState<WorkAdminStatus>(isNew ? 'pending_review' : 'draft');
  const [countryMode, setCountryMode] = useState<CountryAccessMode>('none');
  const [countryCodes, setCountryCodes] = useState<string[]>([]);
  const [confirmAction, setConfirmAction] = useState<'delete' | 'archive' | null>(null);

  useEffect(() => {
    api.listCategories(false).then(setCategories).catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    if (isNew || !workId) return;
    let cancelled = false;
    api.getWriterWork(workId)
      .then((w) => {
        if (cancelled) return;
        setTitle(w.title);
        setOriginalTitle(w.original_title || w.title);
        setSlug(w.slug);
        setSlugTouched(true);
        setShortSynopsis(w.short_synopsis || '');
        setSynopsis(w.synopsis);
        setKind(w.kind);
        setOrigin(w.origin === 'translation' ? 'translation' : 'original');
        setRightsAttested(Boolean(w.rights_attested_at));
        setWorkStatus(w.status || 'draft');
        setSavedWorkStatus(w.status || 'draft');
        setAgeRating(normalizeAgeRating(w.age_rating));
        setLanguage(w.language || 'th');
        setSeriesStatus(w.series_status || 'ongoing');
        setCategoryIds(w.category_ids?.length ? w.category_ids : []);
        setCreatedAt(w.created_at);
        setUpdatedAt(w.updated_at);
        // Edit: show existing cover only — never inject site default as if it were uploaded
        setCoverUrl(w.cover_url && w.cover_url !== coverDefault ? w.cover_url : (w.cover_url || ''));
        setCoverDirty(false);
        setCoverBlob(null);
        setCoverThumbBlob(null);
        setCountryMode(
          w.country_access_mode === 'block' || w.country_access_mode === 'allow'
            ? w.country_access_mode
            : 'none',
        );
        setCountryCodes(w.country_codes ?? []);
      })
      .catch((e) => {
        if (!cancelled) notifyError(e);
      });
    return () => { cancelled = true; };
  }, [isNew, workId, coverDefault]);

  useEffect(() => {
    if (!slugTouched && title) setSlug(slugify(title));
  }, [title, slugTouched]);

  const filteredCats = useMemo(() => {
    const q = catQuery.trim().toLowerCase();
    return categories.filter((c) => !q || c.name.toLowerCase().includes(q) || c.slug.includes(q));
  }, [categories, catQuery]);

  if (gate) return gate;

  function toggleCat(id: string) {
    setCategoryIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function onCover(file: File | undefined) {
    if (!file) return;
    try {
      const { optimizeImageFile } = await import('../../lib/optimizeImage');
      const out = await optimizeImageFile(file, {
        maxEdge: 1200,
        maxBytes: 700_000,
        quality: 0.82,
      });
      const thumb = await optimizeImageFile(file, {
        maxEdge: 1600,
        maxWidth: 360,
        maxBytes: 120_000,
        quality: 0.76,
      });
      setCoverUrl(out.dataUrl);
      setCoverBlob(out.blob);
      setCoverThumbBlob(thumb.animated ? null : thumb.blob);
      setCoverDirty(true);
    } catch (e) {
      notifyError(e);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!originalTitle.trim()) {
      notifyCode('VAL-180');
      return;
    }
    if (!categoryIds.length) {
      notifyCode('VAL-181');
      return;
    }
    const cleanSlug = slugify(slug || title);
    if (!cleanSlug) {
      notifyCode('VAL-182');
      return;
    }
    if (origin === 'original' && !rightsAttested) {
      notifyCode('VAL-183');
      return;
    }
    if (isNew && (!coverDirty || !coverBlob)) {
      notifyCode('VAL-184');
      return;
    }
    setBusy(true);
    try {
      const baseSave = {
        id: isNew ? undefined : workId,
        title: title.trim(),
        original_title: originalTitle.trim(),
        short_synopsis: shortSynopsis.trim().slice(0, 140),
        synopsis: sanitizeRichHtml(synopsis),
        kind: isNew ? 'manga' : kind,
        origin,
        rights_attested: rightsAttested,
        category_ids: categoryIds,
        age_rating: ageRating,
        language,
        series_status: seriesStatus,
        free_episode_count: 0,
        cover_blob: coverDirty ? coverBlob : null,
        cover_thumb_blob: coverDirty ? coverThumbBlob : null,
        cover_data_url: coverDirty && !coverBlob ? coverUrl : null,
        keep_cover: !isNew && !coverDirty,
        country_access_mode: countryMode,
        country_codes: countryMode === 'none' ? [] : countryCodes,
      };

      // Slug is globally unique. When it was generated from the title (user never edited it),
      // retry with -2, -3, ... so a title that is already used elsewhere still saves.
      let attemptSlug = cleanSlug;
      let saved: Awaited<ReturnType<typeof api.saveWriterWork>> | null = null;
      for (let attempt = 1; ; attempt++) {
        try {
          saved = await api.saveWriterWork({ ...baseSave, slug: attemptSlug });
          break;
        } catch (err) {
          if (!isSlugTakenError(err)) throw err;
          if (slugTouched || attempt >= MAX_SLUG_ATTEMPTS) {
            throw new Error('ลิงก์ URL นี้ถูกใช้แล้ว กรุณาเปลี่ยนเป็นลิงก์อื่น');
          }
          attemptSlug = `${cleanSlug}-${attempt + 1}`;
        }
      }
      if (attemptSlug !== cleanSlug) {
        setSlug(attemptSlug);
        toast.info(`ลิงก์ /works/${cleanSlug} ถูกใช้แล้ว จึงใช้ /works/${attemptSlug} แทน`);
      }
      if (!isNew && workId && workStatus !== savedWorkStatus) {
        if (!api.setWriterWorkPublication) throw new Error('ไม่สามารถเปลี่ยนสถานะเผยแพร่ได้ กรุณาลองใหม่ภายหลัง');
        if (workStatus !== 'draft' && workStatus !== 'pending_review') throw new Error('สถานะเผยแพร่ไม่ถูกต้อง');
        await api.setWriterWorkPublication(workId, workStatus);
        setSavedWorkStatus(workStatus);
      }
      toast.ok(isNew ? 'ส่งการ์ตูนเข้าคิวรอตรวจสอบแล้ว' : 'บันทึกเรื่องแล้ว');
      if (embedded) {
        onSaved?.();
      } else {
        nav(saved?.id ? `/writer/works/${saved.id}` : '/writer/works');
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function archiveWork() {
    if (!workId || isNew || busy) return;
    setBusy(true);
    try {
      if (!api.setWriterWorkPublication) throw new Error('ไม่สามารถเก็บผลงานได้ กรุณาลองใหม่ภายหลัง');
      await api.setWriterWorkPublication(workId, 'draft');
      setWorkStatus('draft');
      setSavedWorkStatus('draft');
      setConfirmAction(null);
      toast.ok('เก็บงานเป็นแบบร่างและหยุดเผยแพร่แล้ว');
      if (embedded) onSaved?.();
      else nav('/writer/works');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function deleteWork() {
    if (!workId || isNew || busy) return;
    setBusy(true);
    try {
      if (!api.deleteWriterWork) throw new Error('ยังลบผลงานไม่ได้ กรุณาลองใหม่ภายหลัง');
      await api.deleteWriterWork(workId);
      setConfirmAction(null);
      toast.ok('ลบผลงานแล้ว');
      if (embedded) onSaved?.();
      else nav('/writer/works');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  const cancelTo = isNew || !workId ? '/writer/works' : `/writer/works/${workId}`;

  return (
    <div className={`wf-form${embedded ? ' wf-form-embedded' : ''}`}>
      {!embedded && (
        <header className="wf-form-head">
          <h1 className="wf-form-title">{isNew ? 'สร้างเรื่อง' : 'แก้ไขเรื่อง'}</h1>
          <Link to={cancelTo} className="btn btn-ghost">กลับ</Link>
        </header>
      )}
      <form onSubmit={(e) => { void onSubmit(e); }} className="wf-desk">
        <div className="wf-desk-main">
          <section className="wf-card wf-info-card">
            <h2 className="wf-card-h"><IconBook size={18} className="wf-card-ic" />ข้อมูลเนื้อหา</h2>

            <div className="field">
              <label>ชื่อเรื่อง <span className="hint">(แสดงภาษาไทย / อังกฤษ)</span></label>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="ชื่อเรื่อง" />
            </div>
            <div className="field">
              <label>ชื่ออื่นๆ (ต้นฉบับ) <span className="req">*</span></label>
              <input
                required
                value={originalTitle}
                onChange={(e) => setOriginalTitle(e.target.value)}
                placeholder="ชื่อต้นฉบับ เช่น 俺だけレベルアップ"
              />
              <div className="hint">ชื่อเรื่องต้นฉบับ หรือชื่ออื่นๆ ที่ใช้ค้นหาได้</div>
            </div>

            <div className="field">
              <label>เรทอายุ <span className="req">*</span></label>
              <Select
                value={ageRating}
                onChange={(v) => setAgeRating(v)}
                options={AGE_RATING_OPTIONS}
                aria-label="เรทอายุ"
              />
              <p className="wf-warn">หากตั้งไม่ตรงกับเนื้อหามีโอกาสโดนระงับบัญชี</p>
            </div>

            <div className="field">
              <label>ลิงก์ URL</label>
              <div className="wf-slug">
                <span className="wf-slug-prefix">/works/</span>
                <input
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(slugify(e.target.value));
                  }}
                  placeholder="my-series"
                />
                <a
                  className="wf-slug-open"
                  href={slug ? `/works/${slug}` : undefined}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="เปิดหน้าเนื้อหา"
                  aria-disabled={!slug}
                  onClick={(e) => {
                    if (!slug) e.preventDefault();
                  }}
                  title={slug ? `เปิด /works/${slug}` : 'กรอกลิงก์ URL ก่อน'}
                >
                  <IconExternalLink size={16} />
                </a>
              </div>
              <div className="hint">URL ที่ใช้เข้าถึงเนื้อหา (ตัวพิมพ์เล็กและขีดกลางเท่านั้น)</div>
            </div>

            <div className="field">
              <label>รายละเอียดแบบย่อ ({shortSynopsis.length}/140)</label>
              <textarea
                rows={3}
                maxLength={140}
                value={shortSynopsis}
                onChange={(e) => setShortSynopsis(e.target.value.slice(0, 140))}
                placeholder="คำอธิบายแบบย่อ"
              />
            </div>

            <div className="field wf-synopsis-field">
              <label className="wf-field-h">
                <IconPencil size={16} className="wf-card-ic" />
                รายละเอียด
              </label>
              <RichTextEditor
                value={synopsis}
                onChange={setSynopsis}
                placeholder="เขียนรายละเอียดฉบับเต็ม…"
                ariaLabel="รายละเอียด"
              />
              <p className="hint wf-synopsis-hint">รายละเอียดฉบับเต็มที่จะแสดงในหน้าเนื้อหา</p>
            </div>
          </section>

          <section className="wf-card">
            <h2 className="wf-card-h"><IconFolder size={18} className="wf-card-ic" />หมวดหมู่</h2>
            <div className="wf-cat-tools">
              <SearchInput
                value={catQuery}
                onChange={(e) => setCatQuery(e.target.value)}
                onClear={() => setCatQuery('')}
                placeholder="ค้นหาหมวดหมู่..."
                aria-label="ค้นหาหมวดหมู่"
                size="sm"
              />
            </div>
            <ul className="wf-cat-list">
              {filteredCats.map((c) => {
                const on = categoryIds.includes(c.id);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      className={`wf-cat-row${on ? ' is-on' : ''}`}
                      onClick={() => toggleCat(c.id)}
                      aria-pressed={on}
                    >
                      <span className="wf-cat-row-name">{c.name}</span>
                      <Switch
                        checked={on}
                        onChange={() => toggleCat(c.id)}
                        aria-label={`เลือกหมวด ${c.name}`}
                        className="ui-switch-sm"
                      />
                    </button>
                  </li>
                );
              })}
              {!filteredCats.length && <li className="muted" style={{ padding: 12 }}>ไม่พบหมวดหมู่</li>}
            </ul>
            <div className="wf-cat-foot">
              <span>เลือกแล้ว {categoryIds.length} หมวดหมู่</span>
            </div>
          </section>

          <section className="wf-card">
            <h2 className="wf-card-h"><IconSettings size={18} className="wf-card-ic" />คุณสมบัติเพิ่มเติม</h2>
            <div className="field">
              <label>ที่มาของผลงาน</label>
              <Select
                value={origin}
                onChange={(v) => setOrigin(v)}
                disabled={savedWorkStatus === 'published'}
                options={[
                  { value: 'original', label: 'ต้นฉบับของฉัน (Original)' },
                  { value: 'translation', label: 'งานแปล/แฟนฟิค/โดจินชิ' },
                ]}
                aria-label="ประเภทสิทธิ์"
              />
            </div>
            {origin === 'original' && (
              <Checkbox
                checked={rightsAttested}
                onChange={setRightsAttested}
                className="writer-terms auth-adult-check"
                aria-label="รับรองสิทธิ์เผยแพร่"
              >
                ฉันรับรองว่าเป็นเจ้าของลิขสิทธิ์หรือมีสิทธิ์เผยแพร่งานนี้บนแพลตฟอร์ม
              </Checkbox>
            )}
            <div className="field">
              <label>ภาษา</label>
              <Select
                value={language}
                onChange={(v) => setLanguage(v)}
                options={[
                  { value: 'th', label: 'ภาษาไทย' },
                  { value: 'en', label: 'English' },
                ]}
                aria-label="ภาษา"
              />
            </div>
            <div className="field">
              <label>สถานะเรื่อง</label>
              <Select
                value={seriesStatus}
                onChange={(v) => setSeriesStatus(v)}
                options={[
                  { value: 'ongoing', label: 'ยังไม่จบ' },
                  { value: 'completed', label: 'จบแล้ว' },
                ]}
                aria-label="สถานะเรื่อง"
              />
            </div>
            <div className="field">
              <label>สถานะเผยแพร่</label>
              <Select
                value={workStatus}
                onChange={setWorkStatus}
                disabled={isNew || busy || savedWorkStatus === 'suspended' || savedWorkStatus === 'takedown'}
                options={WORK_STATUS_OPTIONS
                  .filter((option) => option.value === savedWorkStatus
                    || option.value === 'draft'
                    || (savedWorkStatus === 'draft' && option.value === 'pending_review'))
                  .map((option) => option.value === 'draft'
                    ? { ...option, label: 'หยุดเผยแพร่ / แบบร่าง' }
                    : option)}
                aria-label="สถานะเผยแพร่"
              />
              <div className="hint">
                {workStatus === 'published'
                  ? 'แอดมินอนุมัติแล้ว · อัปตอนเองได้โดยไม่ต้องรอตรวจทีละตอน'
                  : workStatus === 'pending_review' || isNew
                    ? 'บันทึกแล้วเข้าคิวรอแอดมินตรวจสอบ · ยังไม่โชว์สาธารณะจนกว่าจะอนุมัติ'
                    : workStatus === 'suspended' || workStatus === 'takedown'
                      ? 'ถูกระงับ · ติดต่อแอดมินหากต้องการอุทธรณ์'
                      : 'เก็บเป็นแบบร่างและไม่แสดงสาธารณะ · เลือกรออนุมัติแล้วบันทึกเพื่อขอเผยแพร่อีกครั้ง'}
              </div>
            </div>
          </section>
        </div>

        <aside className="wf-desk-side">
          <section className="wf-card wf-cover-card">
            <h2 className="wf-card-h">
              <IconImage size={18} className="wf-card-ic" />
              รูปปก {isNew ? <span className="req">*</span> : null}
            </h2>
            <div className="wf-cover-warn">
              <IconInfo size={16} />
              <span>ห้ามใช้ภาพปกที่มีเนื้อหาสื่อไปทางลามก อนาจาร หรือเปลือยกาย</span>
            </div>
            <button
              type="button"
              className={`wf-cover-box${!coverUrl ? ' is-placeholder' : ''}`}
              onClick={() => coverInput.current?.click()}
              style={{ backgroundImage: `url(${coverUrl || coverDefault})` }}
            >
              {!coverUrl ? (
                <span className="wf-cover-empty">คลิกอัปโหลดปก</span>
              ) : (
                <span className="wf-cover-change">เปลี่ยนปก</span>
              )}
            </button>
            {isNew && (
              <div className="hint">ต้องอัปโหลดปกเองก่อนบันทึก — รูปด้านบนเป็นตัวอย่างเมื่อยังไม่มีปก</div>
            )}
            <input
              ref={coverInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => { void onCover(e.target.files?.[0]); }}
            />
          </section>

          <section className="wf-card wf-kind-card">
            <div className="wf-kind-row">
              <h2 className="wf-card-h wf-kind-h">ประเภท</h2>
              <Badge kind={kind === 'manga' ? 'lock' : 'ok'}>{kindLabel(kind)}</Badge>
            </div>
          </section>

          <section className="wf-card wf-meta-card">
            <h2 className="wf-card-h">
              <IconInfo size={18} className="wf-card-ic" />
              ข้อมูล
            </h2>
            {!isNew && (createdAt || updatedAt) ? (
              <div className="wf-meta-grid">
                <div className="wf-meta-cell">
                  <IconCalendar size={16} className="wf-meta-ic" />
                  <div>
                    <span className="muted">สร้างเมื่อ</span>
                    <strong>{createdAt ? formatSideDate(createdAt) : '—'}</strong>
                    {createdAt ? <span className="hint">{relativeTime(createdAt)}</span> : null}
                  </div>
                </div>
                <div className="wf-meta-cell">
                  <IconClock size={16} className="wf-meta-ic" />
                  <div>
                    <span className="muted">แก้ไขล่าสุด</span>
                    <strong>{updatedAt ? formatSideDate(updatedAt) : '—'}</strong>
                    {updatedAt ? <span className="hint">{relativeTime(updatedAt)}</span> : null}
                  </div>
                </div>
              </div>
            ) : (
              <p className="hint" style={{ margin: '0 0 10px' }}>บันทึกครั้งแรกเพื่อดูวันที่สร้างและอัปเดต</p>
            )}
            <div className="wf-meta-actions">
              {!isNew && (
                <>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy || savedWorkStatus === 'suspended' || savedWorkStatus === 'takedown'}
                    onClick={() => setConfirmAction('delete')}
                  >
                    <IconTrash size={16} />
                    <span>ลบ</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy || savedWorkStatus === 'suspended' || savedWorkStatus === 'takedown'}
                    onClick={() => setConfirmAction('archive')}
                  >
                    <IconArchive size={16} />
                    <span>เก็บถาวร</span>
                  </button>
                </>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <IconSave size={16} />
                <span>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</span>
              </button>
            </div>
            {!embedded && (
              <Link to={cancelTo} className="btn btn-ghost wf-side-btn">ยกเลิก</Link>
            )}
          </section>
        </aside>
      </form>

      <ConfirmDialog
        open={confirmAction === 'delete'}
        title="ลบผลงานนี้?"
        description="การลบจะเอาผลงานออกจากรายการของคุณและหยุดเผยแพร่สาธารณะ กู้คืนจากหน้านี้ไม่ได้"
        confirmLabel="ลบ"
        cancelLabel="ยกเลิก"
        danger
        busy={busy}
        onCancel={() => { if (!busy) setConfirmAction(null); }}
        onConfirm={() => { void deleteWork(); }}
      />
      <ConfirmDialog
        open={confirmAction === 'archive'}
        title="เก็บถาวรผลงานนี้?"
        description="เก็บผลงานเป็นแบบร่างและหยุดแสดงบนหน้าสาธารณะ คุณยังแก้ไขได้จากรายการผลงาน และส่งตรวจเพื่อขอเผยแพร่อีกครั้งได้"
        confirmLabel="เก็บถาวร"
        cancelLabel="ยกเลิก"
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => { void archiveWork(); }}
      />
    </div>
  );
}
