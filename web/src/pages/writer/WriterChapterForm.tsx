import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import type {
  AuthorRecord,
  ChapterEditLogEntry,
  PublishMode,
  WriterChapter,
  WriterWork,
} from '../../lib/types';
import { useSiteAsset } from '../../context/SiteAssetsContext';
import { api } from '../../lib/supabase';
import {
  CHAPTER_ARCHIVE_ACCEPT,
  chaptersFromArchive,
  collectChapterImages,
  isChapterArchive,
  prepareChapterPages,
  type PreparedPage,
} from '../../lib/chapterUpload';
import {
  IconBook,
  IconCalendar,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconClock,
  IconFolder,
  IconPlus,
  IconTrash,
} from '../../components/icons';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { TextInput } from '../../components/TextInput';
import { contentStatusBadgeKind, contentStatusLabel } from '../../lib/mock/store';
import { toast } from '../../components/Toast';
import { PageLoading } from '../../components/PageLoading';
import { requireApprovedAuthor } from './WriterLayout';
import { notifyError, notifyCode } from '../../lib/errors';

const ARCHIVE_MAX = 100 * 1024 * 1024;
const LOG_PAGE_SIZE = 10;

type ChapterPageTab = 'edit' | 'log';

function logDayKey(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

type PageItem =
  | { kind: 'existing'; key: string; storage_path: string; preview_url: string | null; name: string }
  | { kind: 'new'; key: string; page: PreparedPage };

type UploadMode = 'single' | 'multi';

type MultiDraft = {
  key: string;
  title: string;
  number: number;
  pages: PreparedPage[];
};

export function WriterChapterForm() {
  const { workId, chapterId } = useParams();
  const isNew = !chapterId || chapterId === 'new';
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const nav = useNavigate();
  const goldIcon = useSiteAsset('currency_gold');
  const fileRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const multiZipRef = useRef<HTMLInputElement>(null);

  const [work, setWork] = useState<WriterWork | null>(null);
  const [existing, setExisting] = useState<WriterChapter | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [number, setNumber] = useState(1);
  const [price, setPrice] = useState(0);
  const [followFree, setFollowFree] = useState(false);
  const [publishMode, setPublishMode] = useState<PublishMode>('draft');
  const [scheduleAt, setScheduleAt] = useState('');
  const [body, setBody] = useState('');
  const [pages, setPages] = useState<PageItem[]>([]);
  const [pagesDirty, setPagesDirty] = useState(false);
  const [editLog, setEditLog] = useState<ChapterEditLogEntry[]>([]);
  const [progress, setProgress] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [uploadMode, setUploadMode] = useState<UploadMode>('single');
  const [pageTab, setPageTab] = useState<ChapterPageTab>('edit');
  const [logDay, setLogDay] = useState('');
  const [logPage, setLogPage] = useState(0);
  const [multiDrafts, setMultiDrafts] = useState<MultiDraft[]>([]);
  const [multiZipName, setMultiZipName] = useState('');
  const [multiOpenKeys, setMultiOpenKeys] = useState<string[]>([]);
  const [nextNumberBase, setNextNumberBase] = useState(1);
  /** Opt-in white-margin trim; default off so speech bubbles near edges stay intact */
  const [trimBleed, setTrimBleed] = useState(false);
  const [trimBusy, setTrimBusy] = useState(false);

  useEffect(() => {
    if (!workId || !author || author.status !== 'approved') return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const w = await api.getWriterWork(workId);
        if (cancelled) return;
        setWork(w);
        const siblings = await api.listWriterChapters(workId);
        if (cancelled) return;
        const nextNum = siblings.reduce((m, c) => Math.max(m, c.number), 0) + 1;
        setNextNumberBase(nextNum);
        if (isNew) {
          setNumber(nextNum);
        } else if (chapterId) {
          const c = await api.getWriterChapter(chapterId);
          if (cancelled) return;
          setExisting(c);
          setTitle(c.title);
          setDescription(c.description || '');
          setNumber(c.number);
          setPrice(c.pricing === 'coin' ? c.coin_price : 0);
          setFollowFree(!!c.follow_free);
          // Save-only by default when already live / in review (avoids accidental re-publish)
          setPublishMode('draft');
          setScheduleAt(c.publish_at && new Date(c.publish_at) > new Date()
            ? c.publish_at.slice(0, 16)
            : '');
          setPages(
            c.pages.map((p, i) => ({
              kind: 'existing' as const,
              key: `ex-${p.storage_path}-${i}`,
              storage_path: p.storage_path,
              preview_url: p.preview_url ?? null,
              name: p.storage_path.split('/').pop() || `page-${p.page_number}`,
            })),
          );
          setPagesDirty(false);
          if (w.kind === 'novel') {
            try {
              const content = await api.getChapterContent(c.id);
              if (!cancelled) setBody(content.body || '');
            } catch {
              if (!cancelled) setBody('');
            }
          }
          const log = await api.listChapterEditLog(c.id).catch(() => []);
          if (!cancelled) setEditLog(log);
        }
      } catch (e) {
        if (!cancelled) notifyError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [workId, chapterId, isNew, author]);

  const filteredLog = useMemo(
    () => (logDay ? editLog.filter((row) => logDayKey(row.created_at) === logDay) : editLog),
    [editLog, logDay],
  );
  const logPageCount = Math.max(1, Math.ceil(filteredLog.length / LOG_PAGE_SIZE));
  const logPageSafe = Math.min(logPage, logPageCount - 1);
  const logSlice = filteredLog.slice(logPageSafe * LOG_PAGE_SIZE, (logPageSafe + 1) * LOG_PAGE_SIZE);

  if (gate) return gate;
  if (loading) return <PageLoading label="กำลังโหลดตอน…" />;
  if (!work || work.author_id !== author!.id) {
    return <div className="card">ไม่พบเรื่อง</div>;
  }

  async function ingestFiles(fileList: FileList | File[] | null) {
    if (!fileList) return;
    setProgress('กำลังเตรียมรูป…');
    try {
      const collected = await collectChapterImages(fileList);
      if (!collected.length) {
        notifyCode('VAL-156');
        setProgress('');
        return;
      }
      const prepared = await prepareChapterPages(
        collected,
        (done, total, name) => {
          setProgress(total ? `แปลงรูป ${done}/${total}${name ? ` · ${name}` : ''}` : '');
        },
        { trimBleed },
      );
      setPages((prev) => [
        ...prev,
        ...prepared.map((page, i) => ({
          kind: 'new' as const,
          key: `new-${Date.now()}-${i}-${page.name}`,
          page,
        })),
      ]);
      setPagesDirty(true);
    } catch (e) {
      notifyError(e);
    } finally {
      setProgress('');
    }
  }

  async function onTrimBleedChange(next: boolean) {
    setTrimBleed(next);
    const singleSources = pages
      .filter((p): p is Extract<PageItem, { kind: 'new' }> => p.kind === 'new')
      .map((p) => ({ key: p.key, file: p.page.sourceFile }));
    const hasMulti = multiDrafts.some((d) => d.pages.some((p) => p.sourceFile));
    if (!singleSources.length && !hasMulti) return;

    setTrimBusy(true);
    setProgress(next ? 'กำลังตัดขอบขาวตามสวิตช์…' : 'กำลังคืนรูปเต็มตามสวิตช์…');
    try {
      if (singleSources.length) {
        const prepared = await prepareChapterPages(
          singleSources.map((s) => s.file),
          (done, total, name) => {
            setProgress(total ? `แปลงรูป ${done}/${total}${name ? ` · ${name}` : ''}` : '');
          },
          { trimBleed: next, allowDuplicates: true },
        );
        const byKey = new Map(singleSources.map((s, i) => [s.key, prepared[i]!]));
        setPages((prev) => prev.map((p) => {
          if (p.kind !== 'new') return p;
          const page = byKey.get(p.key);
          return page ? { ...p, page } : p;
        }));
        setPagesDirty(true);
      }

      if (hasMulti) {
        const nextDrafts: MultiDraft[] = [];
        for (let i = 0; i < multiDrafts.length; i += 1) {
          const d = multiDrafts[i]!;
          const files = d.pages.map((p) => p.sourceFile);
          setProgress(`แปลงพรีวิวตอน ${i + 1}/${multiDrafts.length} · ${d.title}`);
          const prepared = await prepareChapterPages(
            files,
            undefined,
            { trimBleed: next, allowDuplicates: true },
          );
          nextDrafts.push({ ...d, pages: prepared });
        }
        setMultiDrafts(nextDrafts);
      }
      toast.ok(next ? 'ตัดขอบขาวแล้ว — ดูพรีวิวด้านล่าง' : 'ใช้รูปเต็มแล้ว — ดูพรีวิวด้านล่าง');
    } catch (e) {
      notifyError(e);
      setTrimBleed(!next);
    } finally {
      setTrimBusy(false);
      setProgress('');
    }
  }

  async function onZip(file: File | undefined) {
    if (!file) return;
    if (!isChapterArchive(file)) {
      notifyCode('VAL-157');
      return;
    }
    if (file.size > ARCHIVE_MAX) {
      notifyCode('VAL-158');
      return;
    }
    await ingestFiles([file]);
  }

  async function onMultiZip(file: File | undefined) {
    if (!file) return;
    if (!isChapterArchive(file)) {
      notifyCode('VAL-157');
      return;
    }
    if (file.size > ARCHIVE_MAX) {
      notifyCode('VAL-158');
      return;
    }
    const kind = file.name.toLowerCase().endsWith('.rar') ? 'RAR' : 'ZIP';
    setProgress(`กำลังอ่าน ${kind}…`);
    try {
      const groups = await chaptersFromArchive(file);
      if (groups.length < 2) {
        toast.info('พบโฟลเดอร์ตอนเดียว — จะสร้างเป็น 1 ตอน (หรือสลับไปโหมดตอนเดียว)');
      }
      const drafts: MultiDraft[] = [];
      let doneGroups = 0;
      for (const g of groups) {
        doneGroups += 1;
        setProgress(`แปลงรูปตอน ${doneGroups}/${groups.length} · ${g.title}`);
        const prepared = await prepareChapterPages(
          g.files,
          (done, total, name) => {
            setProgress(
              `แปลงรูปตอน ${doneGroups}/${groups.length} · ${g.title} · ${done}/${total}${name ? ` · ${name}` : ''}`,
            );
          },
          { trimBleed },
        );
        if (!prepared.length) continue;
        drafts.push({
          key: `${g.key || 'root'}-${doneGroups}`,
          title: g.title,
          number: nextNumberBase + drafts.length,
          pages: prepared,
        });
      }
      if (!drafts.length) {
        notifyCode('VAL-159', { n: kind });
        setMultiDrafts([]);
        setMultiZipName('');
        return;
      }
      setMultiDrafts(drafts);
      setMultiOpenKeys(drafts.map((d) => d.key));
      setMultiZipName(file.name);
      toast.ok(`เตรียม ${drafts.length} ตอนแล้ว · ตรวจพรีวิวก่อนสร้าง`);
    } catch (e) {
      notifyError(e);
      setMultiDrafts([]);
      setMultiOpenKeys([]);
      setMultiZipName('');
    } finally {
      setProgress('');
    }
  }

  function clearMultiDrafts() {
    setMultiDrafts([]);
    setMultiOpenKeys([]);
    setMultiZipName('');
  }

  function renumberMultiDrafts(drafts: MultiDraft[]): MultiDraft[] {
    return drafts.map((d, i) => ({ ...d, number: nextNumberBase + i }));
  }

  function toggleMultiOpen(key: string) {
    setMultiOpenKeys((prev) => (
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    ));
  }

  function moveMultiChapter(index: number, dir: -1 | 1) {
    setMultiDrafts((prev) => {
      const j = index + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[j]] = [next[j], next[index]];
      return renumberMultiDrafts(next);
    });
  }

  function removeMultiChapter(index: number) {
    setMultiDrafts((prev) => {
      const removed = prev[index];
      if (removed) {
        queueMicrotask(() => {
          setMultiOpenKeys((keys) => keys.filter((k) => k !== removed.key));
        });
      }
      return renumberMultiDrafts(prev.filter((_, i) => i !== index));
    });
  }

  function setMultiChapterTitle(index: number, title: string) {
    setMultiDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, title } : d)));
  }

  function moveMultiPage(chIndex: number, pageIndex: number, dir: -1 | 1) {
    setMultiDrafts((prev) => prev.map((d, i) => {
      if (i !== chIndex) return d;
      const j = pageIndex + dir;
      if (j < 0 || j >= d.pages.length) return d;
      const pages = [...d.pages];
      [pages[pageIndex], pages[j]] = [pages[j], pages[pageIndex]];
      return { ...d, pages };
    }));
  }

  function removeMultiPage(chIndex: number, pageIndex: number) {
    setMultiDrafts((prev) => {
      const next = prev.map((d, i) => {
        if (i !== chIndex) return d;
        return { ...d, pages: d.pages.filter((_, pi) => pi !== pageIndex) };
      });
      const cleaned = renumberMultiDrafts(next.filter((d) => d.pages.length > 0));
      const keep = new Set(cleaned.map((d) => d.key));
      queueMicrotask(() => {
        setMultiOpenKeys((keys) => keys.filter((k) => keep.has(k)));
      });
      return cleaned;
    });
  }

  function movePage(index: number, dir: -1 | 1) {
    setPages((prev) => {
      const next = [...prev];
      const j = index + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
    setPagesDirty(true);
  }

  function removePage(index: number) {
    setPages((prev) => prev.filter((_, i) => i !== index));
    setPagesDirty(true);
  }

  async function onSubmitMulti(e: React.FormEvent) {
    e.preventDefault();
    if (!multiDrafts.length) {
      notifyCode('VAL-160');
      return;
    }
    if (multiDrafts.some((d) => d.pages.length === 0)) {
      notifyCode('VAL-161');
      return;
    }
    if (publishMode === 'schedule' && !scheduleAt) {
      notifyCode('VAL-162');
      return;
    }
    const ordered = renumberMultiDrafts(multiDrafts);
    const total = ordered.length;
    setSaving(true);
    let ok = 0;
    try {
      for (let i = 0; i < total; i += 1) {
        const draft = ordered[i];
        setProgress(`กำลังบันทึกตอน ${i + 1}/${total} · ${draft.title}`);
        await api.saveWriterChapter({
          work_id: work!.id,
          title: draft.title.trim() || `ตอนที่ ${draft.number}`,
          description: '',
          number: draft.number,
          pricing: price > 0 ? 'coin' : 'free',
          coin_price: price,
          follow_free: price > 0 && followFree,
          reading_format: 'webtoon',
          page_slots: draft.pages.map((p) => ({ blob: p.blob })),
          keep_pages: false,
          publish_mode: publishMode,
          schedule_at: publishMode === 'schedule' ? new Date(scheduleAt).toISOString() : null,
        });
        ok += 1;
      }
      toast.ok(`สร้าง ${ok} ตอนแล้ว`);
      nav(`/writer/works/${work!.id}`);
    } catch (err) {
      notifyError(err, { scope: 'chapterBatch' });
      if (ok > 0) toast.info(`สำเร็จไปแล้ว ${ok}/${total} ตอน`);
    } finally {
      setProgress('');
      setSaving(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isNew && work!.kind === 'manga' && uploadMode === 'multi') {
      await onSubmitMulti(e);
      return;
    }
    if (work!.kind === 'manga' && pages.length === 0 && (isNew || publishMode !== 'draft')) {
      notifyCode('VAL-163');
      return;
    }
    if (work!.kind === 'novel' && !body.trim() && publishMode !== 'draft') {
      notifyCode('VAL-164');
      return;
    }
    if (publishMode === 'schedule' && !scheduleAt) {
      notifyCode('VAL-162');
      return;
    }

    setSaving(true);
    setProgress('กำลังบันทึก…');
    try {
      const shouldWritePages = work!.kind === 'manga'
        && pages.length > 0
        && (pagesDirty || pages.some((p) => p.kind === 'new') || isNew);
      const page_slots = shouldWritePages
        ? pages.map((p) => (
          p.kind === 'new'
            ? { blob: p.page.blob }
            : { storage_path: p.storage_path }
        ))
        : undefined;

      const saved = await api.saveWriterChapter({
        id: isNew ? undefined : chapterId,
        work_id: work!.id,
        title: title.trim() || `ตอนที่ ${number}`,
        description: description.trim(),
        number,
        pricing: price > 0 ? 'coin' : 'free',
        coin_price: price,
        follow_free: price > 0 && followFree,
        reading_format: existing?.reading_format || 'webtoon',
        body: work!.kind === 'novel' ? body : undefined,
        page_slots,
        keep_pages: work!.kind === 'manga' && !page_slots,
        publish_mode: publishMode,
        schedule_at: publishMode === 'schedule' ? new Date(scheduleAt).toISOString() : null,
      });
      nav(`/writer/works/${work!.id}/chapters/${saved.id}/edit`);
      setExisting(saved);
      setPages(
        saved.pages.map((p, i) => ({
          kind: 'existing' as const,
          key: `ex-${p.storage_path}-${i}`,
          storage_path: p.storage_path,
          preview_url: p.preview_url ?? null,
          name: p.storage_path.split('/').pop() || `page-${p.page_number}`,
        })),
      );
      setPagesDirty(false);
      setEditLog(await api.listChapterEditLog(saved.id).catch(() => []));
      setProgress('');
      toast.ok(
        publishMode === 'now'
          ? (work!.status === 'published' ? 'เผยแพร่ตอนแล้ว' : 'ส่งตรวจเรื่องแล้ว')
          : publishMode === 'schedule'
            ? 'ตั้งเวลาเผยแพร่แล้ว'
            : 'บันทึกตอนแล้ว',
      );
    } catch (err) {
      notifyError(err);
      setProgress('');
    } finally {
      setSaving(false);
    }
  }

  async function onHide() {
    if (!chapterId || isNew) return;
    if (!confirm('ซ่อนตอนนี้จากผู้อ่าน?')) return;
    setSaving(true);
    try {
      const c = await api.hideChapter(chapterId);
      setExisting(c);
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  }

  const previewHref = !isNew && chapterId
    ? `/read/${work.kind === 'novel' ? 'novel' : 'manga'}/${work.id}/${chapterId}`
    : null;

  const chapterLive = existing?.status === 'published';
  const chapterPending = existing?.status === 'pending_review';
  const showModeToggle = isNew && work.kind === 'manga';
  const multiMode = showModeToggle && uploadMode === 'multi';
  const publishOptions =
    work.status === 'published'
      ? [
          {
            value: 'draft' as const,
            label: chapterLive
              ? 'บันทึกอย่างเดียว (คงสถานะเผยแพร่)'
              : chapterPending
                ? 'บันทึกอย่างเดียว (รออนุมัติ)'
                : 'ยังไม่เผยแพร่',
          },
          { value: 'now' as const, label: chapterLive ? 'เผยแพร่ใหม่ / รีเฟรช' : 'เผยแพร่เลย' },
          { value: 'schedule' as const, label: 'ตั้งเวลาเผยแพร่' },
        ]
      : [
          {
            value: 'draft' as const,
            label: chapterPending ? 'บันทึกอย่างเดียว (รออนุมัติ)' : 'ยังไม่เผยแพร่',
          },
          { value: 'now' as const, label: 'ส่งตรวจเรื่อง' },
          { value: 'schedule' as const, label: 'ตั้งเวลาแล้วส่งตรวจเรื่อง' },
        ];

  return (
    <div className="wf-form wf-chapter-form">
      <header className="wf-form-head">
        <div className="wf-form-head-copy">
          <h1 className="wf-form-title">{isNew ? 'เพิ่มตอนใหม่' : 'แก้ไขตอน'}</h1>
          <p className="wf-form-sub muted">
            {work.title}
            {existing && (
              <>
                {' · '}ดู {existing.views.toLocaleString()}
                {' · '}ความเห็น {existing.comment_count ?? 0}
              </>
            )}
          </p>
        </div>
        <Link to={workId ? `/writer/works/${workId}` : '/writer/works'} className="btn btn-ghost">กลับจัดการตอน</Link>
      </header>

      {!isNew && (
        <div className="ww-studio-tabs wf-chapter-tabs" role="tablist" aria-label="แก้ไขตอน">
          <button
            type="button"
            role="tab"
            aria-selected={pageTab === 'edit'}
            className={`ww-studio-tab${pageTab === 'edit' ? ' on' : ''}`}
            onClick={() => setPageTab('edit')}
          >
            แก้ไขตอน
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={pageTab === 'log'}
            className={`ww-studio-tab${pageTab === 'log' ? ' on' : ''}`}
            onClick={() => setPageTab('log')}
          >
            <IconClock size={16} />
            ประวัติแก้ไข
            {editLog.length > 0 ? ` (${editLog.length})` : ''}
          </button>
        </div>
      )}

      {pageTab === 'log' && !isNew ? (
        <section className="wf-card">
          <div className="wf-log-head">
            <h2 className="wf-card-h">ประวัติแก้ไข</h2>
            <div className="wf-log-filter">
              <IconCalendar size={16} />
              <TextInput
                type="date"
                size="sm"
                leadingIcon={false}
                value={logDay}
                aria-label="กรองประวัติตามวัน"
                onChange={(e) => {
                  setLogDay(e.target.value);
                  setLogPage(0);
                }}
              />
              {logDay ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => { setLogDay(''); setLogPage(0); }}
                >
                  ทั้งหมด
                </button>
              ) : null}
            </div>
          </div>
          {filteredLog.length === 0 ? (
            <p className="muted">{logDay ? 'ไม่มีประวัติในวันที่เลือก' : 'ยังไม่มีประวัติแก้ไข'}</p>
          ) : (
            <ul className="wf-edit-log">
              {logSlice.map((row) => (
                <li key={row.id}>
                  <span>{row.summary}</span>
                  <span className="muted">{new Date(row.created_at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}</span>
                </li>
              ))}
            </ul>
          )}
          {filteredLog.length > LOG_PAGE_SIZE && (
            <div className="wf-log-pager">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={logPageSafe === 0}
                onClick={() => setLogPage(logPageSafe - 1)}
                aria-label="หน้าก่อน"
              >
                <IconChevronLeft size={16} />
              </button>
              <span>{logPageSafe + 1} / {logPageCount}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={logPageSafe >= logPageCount - 1}
                onClick={() => setLogPage(logPageSafe + 1)}
                aria-label="หน้าถัดไป"
              >
                <IconChevronRight size={16} />
              </button>
            </div>
          )}
        </section>
      ) : null}

      {pageTab === 'edit' && showModeToggle && (
        <div className="wf-mode-toggle" role="tablist" aria-label="โหมดอัปโหลด">
          <button
            type="button"
            role="tab"
            aria-selected={uploadMode === 'single'}
            className={uploadMode === 'single' ? 'active' : ''}
            onClick={() => setUploadMode('single')}
          >
            <IconBook size={16} />
            <span>ตอนเดียว</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={uploadMode === 'multi'}
            className={uploadMode === 'multi' ? 'active' : ''}
            onClick={() => setUploadMode('multi')}
          >
            <IconFolder size={16} />
            <span>หลายตอน</span>
          </button>
        </div>
      )}

      {pageTab === 'edit' && (
      <form onSubmit={(e) => { void onSubmit(e); }} className="wf-stack">
        <div className="wf-split">
          <section className="wf-card">
            <h2 className="wf-card-h">{multiMode ? 'ตั้งค่าร่วมทั้งชุด' : 'ข้อมูลตอน'}</h2>
            {!multiMode && (
              <>
                <div className="wf-grid-chapter">
                  <div className="field wf-field-num">
                    <label>ลำดับตอน</label>
                    <input
                      type="number"
                      min={1}
                      value={number}
                      onChange={(e) => setNumber(Number(e.target.value) || 1)}
                      required
                    />
                  </div>
                  <div className="field wf-field-title">
                    <label>ชื่อตอน</label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="ใส่ชื่อตอน (ว่างได้)"
                    />
                  </div>
                </div>
                <div className="field">
                  <label>คำอธิบาย</label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="สรุปสั้น ๆ (ไม่บังคับ)"
                  />
                </div>
              </>
            )}
            {multiMode && (
              <p className="hint" style={{ marginTop: 0 }}>
                ชื่อตอนดึงจากชื่อโฟลเดอร์ใน ZIP/RAR · ลำดับเริ่มที่ {nextNumberBase}
              </p>
            )}
            <div className="wf-grid-2">
              <div className="field">
                <label className="wf-label-row">
                  <span>ราคา (0 = ฟรี){multiMode ? ' · ทั้งชุด' : ''}</span>
                  <img src={goldIcon} alt="" width={18} height={18} className="coin-amount-img" />
                </label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setPrice(Math.max(0, Number.isFinite(n) ? Math.round(n * 100) / 100 : 0));
                  }}
                />
              </div>
              <div className="field wf-follow-field">
                {price > 0 ? (
                  <>
                    <label>สิทธิ์ติดตาม</label>
                    <div className="wf-switch-row">
                      <Switch
                        checked={followFree}
                        onChange={setFollowFree}
                        aria-label="ติดตามแล้วอ่านตอนนี้ฟรี"
                        className="ui-switch-sm"
                      />
                      <span>ติดตามแล้วอ่านฟรี</span>
                    </div>
                  </>
                ) : (
                  <p className="hint wf-follow-hint">ตั้งราคา &gt; 0 เพื่อเปิดตัวเลือกติดตามแล้วอ่านฟรี</p>
                )}
              </div>
            </div>
          </section>
        </div>

        {work.kind === 'novel' ? (
          <section className="wf-card">
            <h2 className="wf-card-h">เนื้อหา</h2>
            <textarea
              className="wf-chapter-body"
              rows={16}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="เขียนเนื้อหาตอน…"
            />
          </section>
        ) : multiMode ? (
          <section className="wf-card">
            <h2 className="wf-card-h">อัปโหลดหลายตอน (ZIP/RAR)</h2>
            <p className="wf-zip-lead">อัปโหลดไฟล์ ZIP หรือ RAR โดยมีโครงสร้างดังนี้:</p>
            <div className="wf-zip-guide">
              <div>
                <strong className="wf-zip-h">ตอนเดียว</strong>
                <pre>{`1.jpg\n2.jpg\n…\n(หรือตั้งชื่อไฟล์ตามชื่อตอน)`}</pre>
              </div>
              <div>
                <strong className="wf-zip-h">หลายตอน</strong>
                <pre>{`ตอนที่ 1/\n  1.jpg\n  2.jpg\nตอนที่ 2/\n  1.jpg\n  2.jpg`}</pre>
              </div>
            </div>
            <p className="wf-zip-note">รองรับ .zip / .rar สูงสุด 100MB · รูปถูกย่ออัตโนมัติ · RAR ที่มีรหัสผ่านหรือแยกหลายวอลุ่มยังไม่รองรับ · ถ้า RAR อ่านไม่ได้ลองเซฟเป็น ZIP</p>
            <p className="wf-zip-note">ขนาดภาพแต่ละหน้าที่แนะนำ: กว้าง 800 × สูง 1280 px (ไม่บังคับขนาด)</p>
            <div className="row" style={{ gap: 10, alignItems: 'flex-start', margin: '10px 0 4px' }}>
              <Switch
                checked={trimBleed}
                disabled={saving || trimBusy || Boolean(progress)}
                onChange={(on) => { void onTrimBleedChange(on); }}
                aria-label="ตัดขอบขาวของหน้า"
                className="ui-switch-sm"
              />
              <div style={{ fontSize: 13, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>ตัดขอบขาว (PDF / ขอบหน้า)</div>
                <p className="hint" style={{ margin: '2px 0 0' }}>
                  ปิดเป็นค่าเริ่มต้น · เปิดเมื่อต้องการตัดขอบขาว · พรีวิวด้านล่างตรงกับสวิตช์ทันที
                </p>
              </div>
            </div>
            <div
              className={`wf-dropzone${dragOver ? ' drag' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => { if (!trimBusy) multiZipRef.current?.click(); }}
              onKeyDown={(e) => { if (!trimBusy && (e.key === 'Enter' || e.key === ' ')) multiZipRef.current?.click(); }}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (trimBusy) return;
                const f = e.dataTransfer.files?.[0];
                void onMultiZip(f);
              }}
            >
              <span className="wf-drop-ic" aria-hidden>
                <IconFolder size={22} />
              </span>
              <span>คลิกเลือก ZIP/RAR หรือลากไฟล์มาวางที่นี่</span>
            </div>
            <input
              ref={multiZipRef}
              type="file"
              accept={CHAPTER_ARCHIVE_ACCEPT}
              hidden
              onChange={(e) => { void onMultiZip(e.target.files?.[0]); e.target.value = ''; }}
            />
            {multiZipName && (
              <div className="wf-zip-pick" style={{ marginTop: 10 }}>
                <span className="muted" style={{ fontSize: 13 }}>ไฟล์: {multiZipName}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearMultiDrafts} disabled={saving}>
                  ล้าง
                </button>
              </div>
            )}
            {multiDrafts.length > 0 && (
              <ul className="wf-multi-list">
                {multiDrafts.map((d, chIndex) => {
                  const open = multiOpenKeys.includes(d.key);
                  return (
                    <li key={d.key} className={`wf-multi-item${open ? ' is-open' : ''}`}>
                      <div className="wf-multi-head">
                        <div className="wf-multi-thumb">
                          {d.pages[0] ? <img src={d.pages[0].previewUrl} alt="" /> : null}
                        </div>
                        <div className="wf-multi-meta">
                          <strong>ตอนที่ {d.number}</strong>
                          <input
                            className="wf-multi-title"
                            value={d.title}
                            onChange={(e) => setMultiChapterTitle(chIndex, e.target.value)}
                            placeholder={`ตอนที่ ${d.number}`}
                            aria-label={`ชื่อตอนที่ ${d.number}`}
                            disabled={saving}
                          />
                          <span className="muted">{d.pages.length} หน้า · ย่อแล้ว</span>
                        </div>
                        <div className="wf-multi-actions">
                          <button
                            type="button"
                            className="btn btn-ghost wf-icon-action"
                            disabled={saving || chIndex === 0}
                            onClick={() => moveMultiChapter(chIndex, -1)}
                            aria-label="เลื่อนตอนขึ้น"
                          >
                            <IconChevronUp size={16} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost wf-icon-action"
                            disabled={saving || chIndex === multiDrafts.length - 1}
                            onClick={() => moveMultiChapter(chIndex, 1)}
                            aria-label="เลื่อนตอนลง"
                          >
                            <IconChevronDown size={16} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={saving}
                            onClick={() => toggleMultiOpen(d.key)}
                            aria-expanded={open}
                          >
                            {open ? 'ซ่อนหน้า' : 'พรีวิวหน้า'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost wf-icon-action wf-icon-danger"
                            disabled={saving}
                            onClick={() => removeMultiChapter(chIndex)}
                            aria-label="ลบตอน"
                          >
                            <IconTrash size={16} />
                          </button>
                        </div>
                      </div>
                      {open && (
                        <ul className="wf-page-sort wf-multi-pages">
                          {d.pages.map((p, pageIndex) => (
                            <li key={`${d.key}-p-${pageIndex}-${p.name}`} className="wf-page-item">
                              <div className="wf-page-thumb">
                                <img src={p.previewUrl} alt="" />
                              </div>
                              <div className="wf-page-meta">
                                <strong>{pageIndex + 1}.</strong>{' '}
                                {p.name}
                                {p.width > 0 && (
                                  <span className="muted"> · {p.width}×{p.height}</span>
                                )}
                              </div>
                              <div className="wf-page-actions">
                                <button
                                  type="button"
                                  className="btn btn-ghost wf-icon-action"
                                  disabled={saving || pageIndex === 0}
                                  onClick={() => moveMultiPage(chIndex, pageIndex, -1)}
                                  aria-label="เลื่อนหน้าขึ้น"
                                >
                                  <IconChevronUp size={16} />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost wf-icon-action"
                                  disabled={saving || pageIndex === d.pages.length - 1}
                                  onClick={() => moveMultiPage(chIndex, pageIndex, 1)}
                                  aria-label="เลื่อนหน้าลง"
                                >
                                  <IconChevronDown size={16} />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost wf-icon-action wf-icon-danger"
                                  disabled={saving}
                                  onClick={() => removeMultiPage(chIndex, pageIndex)}
                                  aria-label="ลบหน้า"
                                >
                                  <IconTrash size={16} />
                                </button>
                              </div>
                            </li>
                          ))}
                          {!d.pages.length && (
                            <li className="muted" style={{ padding: '8px 4px', fontSize: 13 }}>
                              ไม่มีหน้าในตอนนี้
                            </li>
                          )}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : (
          <section className="wf-card">
            <h2 className="wf-card-h">หน้าภาพ ({pages.length})</h2>
            <p className="wf-zip-note">ขนาดภาพที่แนะนำ: กว้าง 800 × สูง 1280 px (ไม่บังคับขนาด)</p>
            <div className="row" style={{ gap: 10, alignItems: 'flex-start', margin: '10px 0 4px' }}>
              <Switch
                checked={trimBleed}
                disabled={saving || trimBusy || Boolean(progress)}
                onChange={(on) => { void onTrimBleedChange(on); }}
                aria-label="ตัดขอบขาวของหน้า"
                className="ui-switch-sm"
              />
              <div style={{ fontSize: 13, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>ตัดขอบขาว (PDF / ขอบหน้า)</div>
                <p className="hint" style={{ margin: '2px 0 0' }}>
                  ปิดเป็นค่าเริ่มต้น · เปิดเมื่อต้องการตัดขอบขาว · พรีวิวด้านล่างตรงกับสวิตช์ทันที
                </p>
              </div>
            </div>
            <div
              className={`wf-dropzone${dragOver ? ' drag' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => { if (!trimBusy) fileRef.current?.click(); }}
              onKeyDown={(e) => { if (!trimBusy && (e.key === 'Enter' || e.key === ' ')) fileRef.current?.click(); }}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (trimBusy) return;
                void ingestFiles(e.dataTransfer.files);
              }}
            >
              <span className="wf-drop-ic" aria-hidden>
                <IconPlus size={22} />
              </span>
              <span>ลากรูปหรือ ZIP/RAR มาวาง · หรือคลิกเลือกไฟล์</span>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept={`image/*,${CHAPTER_ARCHIVE_ACCEPT}`}
              multiple
              hidden
              onChange={(e) => { void ingestFiles(e.target.files); e.target.value = ''; }}
            />
            <div className="wf-zip-pick">
              <button type="button" className="btn btn-ghost" onClick={() => zipRef.current?.click()}>
                เลือก ZIP/RAR
              </button>
              <span className="muted" style={{ fontSize: 12 }}>สูงสุด 100MB · ZIP/RAR · รูปถูกย่ออัตโนมัติ · เรียงชื่อแบบธรรมชาติ</span>
              <input
                ref={zipRef}
                type="file"
                accept={CHAPTER_ARCHIVE_ACCEPT}
                hidden
                onChange={(e) => { void onZip(e.target.files?.[0]); e.target.value = ''; }}
              />
            </div>

            {pages.length > 0 && (
              <ul className="wf-page-sort">
                {pages.map((p, i) => (
                  <li key={p.key} className="wf-page-item">
                    <div className="wf-page-thumb">
                      {p.kind === 'new' ? (
                        <img src={p.page.previewUrl} alt="" />
                      ) : p.preview_url ? (
                        <img src={p.preview_url} alt="" />
                      ) : (
                        <span className="muted">#{i + 1}</span>
                      )}
                    </div>
                    <div className="wf-page-meta">
                      <strong>{i + 1}.</strong>{' '}
                      {p.kind === 'new' ? p.page.name : p.name}
                      {p.kind === 'new' && p.page.width > 0 && (
                        <span className="muted"> · {p.page.width}×{p.page.height}</span>
                      )}
                    </div>
                    <div className="wf-page-actions">
                      <button
                        type="button"
                        className="btn btn-ghost wf-icon-action"
                        disabled={i === 0}
                        onClick={() => movePage(i, -1)}
                        aria-label="เลื่อนขึ้น"
                      >
                        <IconChevronUp size={16} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost wf-icon-action"
                        disabled={i === pages.length - 1}
                        onClick={() => movePage(i, 1)}
                        aria-label="เลื่อนลง"
                      >
                        <IconChevronDown size={16} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost wf-icon-action wf-icon-danger"
                        onClick={() => removePage(i)}
                        aria-label="ลบหน้า"
                      >
                        <IconTrash size={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {progress ? <p className="muted wf-progress">{progress}</p> : null}

        <section className="wf-card wf-publish-card">
          <div className="wf-log-head">
            <h2 className="wf-card-h">การเผยแพร่</h2>
            {existing ? <ChapterStatusMark status={existing.status} /> : null}
          </div>
          <div className="field">
            <label>เมื่อกดบันทึก</label>
            <Select
              value={publishMode}
              onChange={(v) => setPublishMode(v)}
              aria-label="การเผยแพร่เมื่อบันทึก"
              options={publishOptions}
            />
            <div className="hint">
              {work.status === 'published'
                ? 'เรื่องอนุมัติแล้ว — เผยแพร่ตอนเองได้ทันที โดยไม่ต้องรอตรวจทีละตอน'
                : 'แอดมินอนุมัติเป็นรายเรื่องครั้งเดียว · ตอนที่รอตรวจจะขึ้นพร้อมเรื่อง'}
            </div>
          </div>
          {publishMode === 'schedule' && (
            <div className="field">
              <label>วันเวลาเผยแพร่</label>
              <input
                type="datetime-local"
                value={scheduleAt}
                onChange={(e) => setScheduleAt(e.target.value)}
                required
              />
            </div>
          )}
        </section>

        <div className="wf-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || (multiMode && multiDrafts.length === 0)}
          >
            {saving
              ? 'กำลังบันทึก…'
              : multiMode
                ? `สร้าง ${multiDrafts.length || ''} ตอน`.trim()
                : 'บันทึก'}
          </button>
          {previewHref && (
            <Link className="btn btn-ghost" to={previewHref} target="_blank" rel="noreferrer">
              ดูตัวอย่าง
            </Link>
          )}
          {existing && existing.status === 'published' && (
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => void onHide()}>
              ซ่อนตอน
            </button>
          )}
        </div>
      </form>
      )}
    </div>
  );
}

function ChapterStatusMark({ status }: { status: string }) {
  const kind = contentStatusBadgeKind(status);
  return (
    <span className={`wf-status wf-status-${kind}`}>
      <span className="wf-status-dot" aria-hidden />
      {contentStatusLabel(status)}
    </span>
  );
}
