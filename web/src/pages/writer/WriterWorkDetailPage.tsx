import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '../../components/Badge';
import { Checkbox } from '../../components/Checkbox';
import { CoinAmount } from '../../components/CoinAmount';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SearchInput } from '../../components/TextInput';
import { Select } from '../../components/Select';
import { PageLoading } from '../../components/PageLoading';
import { toast } from '../../components/Toast';
import { UserAvatar } from '../../components/UserAvatar';
import {
  IconBack,
  IconBook,
  IconChevronLeft,
  IconChevronRight,
  IconCart,
  IconCoin,
  IconExternalLink,
  IconEye,
  IconPencil,
  IconPlus,
  IconSettings,
  IconTrash,
  IconX,
} from '../../components/icons';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/supabase';
import { relativeTime } from '../../lib/format';
import type { AuthorRecord, WriterChapter, WriterWork } from '../../lib/types';
import { contentStatusBadgeKind, contentStatusLabel } from '../../lib/mock/store';
import { requireApprovedAuthor } from './WriterLayout';
import { WriterWorkForm } from './WriterWorkForm';
import { WriterWorkOverview } from './WriterWorkOverview';
import { notifyError, notifyCode } from '../../lib/errors';

type BulkPanel = 'price' | 'status' | null;
type BulkStatusChoice = 'published' | 'hidden';

const PAGE_SIZE_OPTIONS = [
  { value: '10', label: '10 รายการ' },
  { value: '25', label: '25 รายการ' },
  { value: '50', label: '50 รายการ' },
  { value: '100', label: '100 รายการ' },
] as const;

function formatChapterStamp(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function authorHandle(email: string | undefined, displayName: string) {
  const local = email?.split('@')[0]?.trim();
  if (local) return `@${local}`;
  const slug = displayName.trim().toLowerCase().replace(/\s+/g, '').slice(0, 18);
  return slug ? `@${slug}` : '@creator';
}

type DetailTab = 'overview' | 'content' | 'chapters';

function parseTab(raw: string | null): DetailTab {
  if (raw === 'content' || raw === 'chapters' || raw === 'overview') return raw;
  return 'content';
}

export function WriterWorkDetailPage() {
  const { workId = '' } = useParams();
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const { user } = useApp();
  const gate = requireApprovedAuthor(author);
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseTab(searchParams.get('tab'));
  const [work, setWork] = useState<WriterWork | null>(null);
  const [chapters, setChapters] = useState<WriterChapter[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [pageSize, setPageSize] = useState('25');
  const [page, setPage] = useState(1);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkPanel, setBulkPanel] = useState<BulkPanel>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkPriceMode, setBulkPriceMode] = useState<'free' | 'coin'>('coin');
  const [bulkPrice, setBulkPrice] = useState('1');
  const [bulkStatus, setBulkStatus] = useState<BulkStatusChoice>('published');
  const bulkMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!author || author.status !== 'approved' || !workId) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [w, chs] = await Promise.all([
          api.getWriterWork(workId),
          api.listWriterChapters(workId),
        ]);
        if (cancelled) return;
        setWork(w);
        setChapters(chs.slice().sort((a, b) => b.number - a.number));
        setSelected([]);
      } catch (e) {
        if (!cancelled) {
          notifyError(e);
          setWork(null);
          setChapters([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [author, workId, reloadKey]);

  const filtered = useMemo(() => {
    const hay = q.trim().toLowerCase();
    if (!hay) return chapters;
    return chapters.filter((c) =>
      `${c.number} ${c.title} ${c.status}`.toLowerCase().includes(hay),
    );
  }, [chapters, q]);

  const pageSizeN = Number(pageSize) || 25;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSizeN));
  const safePage = Math.min(page, pageCount);
  const paged = useMemo(() => {
    const start = (safePage - 1) * pageSizeN;
    return filtered.slice(start, start + pageSizeN);
  }, [filtered, safePage, pageSizeN]);

  useEffect(() => {
    setPage(1);
  }, [q, pageSize]);

  useEffect(() => {
    if (!bulkOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (!bulkMenuRef.current?.contains(e.target as Node)) setBulkOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [bulkOpen]);

  function setTab(next: DetailTab) {
    setSearchParams(next === 'content' ? {} : { tab: next }, { replace: true });
  }

  function selectedChapters() {
    return chapters.filter((c) => selected.includes(c.id));
  }

  async function applyBulkPrice() {
    const rows = selectedChapters();
    if (!rows.length || !work) return;
    const price = Math.max(0.01, Math.round(Number(bulkPrice) * 100) / 100);
    if (bulkPriceMode === 'coin' && !(price > 0)) {
      notifyCode('VAL-179');
      return;
    }
    setBulkBusy(true);
    try {
      for (const c of rows) {
        await api.saveWriterChapter({
          id: c.id,
          work_id: work.id,
          number: c.number,
          title: c.title,
          description: c.description,
          pricing: bulkPriceMode === 'free' ? 'free' : 'coin',
          coin_price: bulkPriceMode === 'free' ? 0 : price,
          follow_free: c.follow_free,
          reading_format: c.reading_format,
          keep_pages: true,
          publish_mode: 'draft',
        });
      }
      toast.ok(`ตั้งราคา ${rows.length} ตอนแล้ว`);
      setBulkPanel(null);
      setSelected([]);
      setReloadKey((k) => k + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBulkBusy(false);
    }
  }

  async function applyBulkStatus() {
    const rows = selectedChapters();
    if (!rows.length) return;
    setBulkBusy(true);
    try {
      for (const c of rows) {
        if (bulkStatus === 'published') {
          await api.publishChapter(c.id);
        } else {
          await api.hideChapter(c.id);
        }
      }
      toast.ok(
        bulkStatus === 'published'
          ? `เผยแพร่ ${rows.length} ตอนแล้ว`
          : `ซ่อน ${rows.length} ตอนแล้ว`,
      );
      setBulkPanel(null);
      setSelected([]);
      setReloadKey((k) => k + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBulkBusy(false);
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectPage() {
    const ids = paged.map((c) => c.id);
    const allOn = ids.length > 0 && ids.every((id) => selected.includes(id));
    setSelected((prev) => (
      allOn ? prev.filter((id) => !ids.includes(id)) : [...new Set([...prev, ...ids])]
    ));
  }

  async function confirmDeleteChapters() {
    if (!deleteIds?.length) return;
    setDeleteBusy(true);
    try {
      for (const id of deleteIds) {
        await api.hideChapter(id);
      }
      toast.ok(deleteIds.length > 1 ? `ซ่อน ${deleteIds.length} ตอนแล้ว` : 'ซ่อนตอนแล้ว');
      setDeleteIds(null);
      setSelected([]);
      setReloadKey((k) => k + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (gate) return gate;

  if (loading) {
    return (
      <div className="writer-studio">
        <PageLoading label="กำลังโหลดเรื่อง…" />
      </div>
    );
  }

  if (!work) {
    return (
      <div className="writer-studio">
        <div className="writer-empty">
          <p>ไม่พบเรื่องนี้</p>
          <Link to="/writer/works" className="btn btn-ghost btn-sm">กลับรายการผลงาน</Link>
        </div>
      </div>
    );
  }

  const publicPath = `/works/${work.slug}`;
  const publicUrl = `${window.location.origin}${publicPath}`;

  return (
    <div className="writer-studio ww-studio">
      <header className="ww-studio-head">
        <div className="ww-studio-head-copy">
          <h1 className="ww-studio-title">{work.title}</h1>
          <Badge kind={contentStatusBadgeKind(work.status)}>
            {contentStatusLabel(work.status)}
          </Badge>
        </div>
        <Link to="/writer/works" className="btn btn-ghost ww-studio-back" aria-label="กลับรายการผลงาน">
          <IconBack size={18} />
        </Link>
      </header>

      <div className="ww-studio-tabs" role="tablist" aria-label="จัดการเรื่อง">
        {(
          [
            ['overview', 'ภาพรวม'],
            ['content', 'เนื้อหา'],
            ['chapters', 'ตอน'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`ww-studio-tab${tab === id ? ' on' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'content' && (
        <div className="ww-studio-url">
          <a href={publicPath} target="_blank" rel="noreferrer" className="ww-studio-url-link">
            <span>{publicUrl}</span>
            <IconExternalLink size={16} />
          </a>
        </div>
      )}

      {tab === 'overview' && (
        <WriterWorkOverview work={work} chapters={chapters} />
      )}

      {tab === 'content' && (
        <WriterWorkForm
          embedded
          embeddedWorkId={workId}
          onSaved={() => {
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      {tab === 'chapters' && (
        <div className="ww-chapters-tab">
          <header className="ww-ch-toolbar">
            <div className="ww-ch-toolbar-title">
              <h2>ตอน</h2>
              <span className="muted">{chapters.length.toLocaleString()} รายการ</span>
            </div>
            <Link className="btn btn-primary btn-sm" to={`/writer/works/${work.id}/chapters/new`}>
              <IconPlus size={16} />
              <span>ตอนใหม่</span>
            </Link>
          </header>

          <div className="ww-ch-tools">
            <SearchInput
              size="sm"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onClear={() => setQ('')}
              placeholder="ค้นหา"
              aria-label="ค้นหาตอน"
              shellClassName="ww-chapter-search"
            />
            <div className={`ww-ch-bulk${bulkOpen ? ' open' : ''}`} ref={bulkMenuRef}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!selected.length}
                aria-expanded={bulkOpen}
                aria-haspopup="menu"
                onClick={() => setBulkOpen((v) => !v)}
              >
                <IconSettings size={16} />
                <span>จัดการที่เลือก ({selected.length})</span>
              </button>
              {bulkOpen && selected.length > 0 && (
                <div className="ww-ch-bulk-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="ww-ch-bulk-item"
                    onClick={() => {
                      setBulkOpen(false);
                      setBulkPriceMode('coin');
                      setBulkPrice('1');
                      setBulkPanel('price');
                    }}
                  >
                    <IconCoin size={16} className="ww-ch-bulk-ic-coin" />
                    <span>ตั้งราคา</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ww-ch-bulk-item"
                    onClick={() => {
                      setBulkOpen(false);
                      setBulkStatus('published');
                      setBulkPanel('status');
                    }}
                  >
                    <IconPencil size={16} />
                    <span>เปลี่ยนสถานะ</span>
                  </button>
                  <div className="ww-ch-bulk-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="ww-ch-bulk-item is-danger"
                    onClick={() => {
                      setBulkOpen(false);
                      setDeleteIds(selected.slice());
                    }}
                  >
                    <IconTrash size={16} />
                    <span>ลบที่เลือก</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {chapters.length === 0 ? (
            <div className="writer-empty">
              <p>ยังไม่มีตอน — เพิ่มตอนแรกของเรื่องนี้</p>
              <Link to={`/writer/works/${work.id}/chapters/new`} className="btn btn-primary btn-sm">
                <IconBook size={16} />
                <span>เพิ่มตอน</span>
              </Link>
            </div>
          ) : (
            <div className="ww-ch-table-wrap">
              <table className="ww-ch-table">
                <thead>
                  <tr>
                    <th className="ww-ch-check">
                      <Checkbox
                        checked={paged.length > 0 && paged.every((c) => selected.includes(c.id))}
                        onChange={toggleSelectPage}
                        aria-label="เลือกทั้งหน้า"
                      />
                    </th>
                    <th>Creator</th>
                    <th>ตอนที่</th>
                    <th>ชื่อตอน</th>
                    <th>ราคา</th>
                    <th>ยอดดู</th>
                    <th>คนซื้อ</th>
                    <th>สถานะ</th>
                    <th>เผยแพร่เมื่อ</th>
                    <th>สร้างเมื่อ</th>
                    <th className="ww-ch-actions-h">จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((c) => {
                    const readHref = `/read/${work.kind === 'novel' ? 'novel' : 'manga'}/${work.id}/${c.id}`;
                    const editHref = `/writer/works/${work.id}/chapters/${c.id}/edit`;
                    const pen = author?.display_name || user?.display_name || 'Creator';
                    return (
                      <tr key={c.id} className={selected.includes(c.id) ? 'is-selected' : undefined}>
                        <td className="ww-ch-check">
                          <Checkbox
                            checked={selected.includes(c.id)}
                            onChange={() => toggleSelect(c.id)}
                            aria-label={`เลือกตอน ${c.number}`}
                          />
                        </td>
                        <td>
                          <div className="ww-ch-author">
                            <UserAvatar name={pen} src={user?.avatar_url} size={28} />
                            <div className="ww-ch-author-meta">
                              <strong>{pen}</strong>
                              <span>{authorHandle(user?.email, pen)}</span>
                            </div>
                          </div>
                        </td>
                        <td className="ww-ch-num">{c.number}</td>
                        <td className="ww-ch-title-cell">
                          <Link to={editHref} className="ww-ch-title-link">{c.title}</Link>
                        </td>
                        <td>
                          {c.pricing === 'free' || !(c.coin_price > 0) ? (
                            <Badge>ฟรี</Badge>
                          ) : (
                            <span className="ww-ch-price">
                              <CoinAmount value={c.coin_price} size={14} />
                            </span>
                          )}
                        </td>
                        <td>
                          <span className="ww-ch-views">
                            <IconEye size={14} />
                            {Number(c.views || 0).toLocaleString()}
                          </span>
                        </td>
                        <td>
                          {c.pricing === 'free' || !(c.coin_price > 0) ? (
                            <span className="ww-ch-buyers muted" title="ตอนฟรีไม่มียอดซื้อ">—</span>
                          ) : (
                            <span className="ww-ch-buyers" title="จำนวนคนที่ปลดล็อกตอนนี้">
                              <IconCart size={14} />
                              {Number(c.buyer_count || 0).toLocaleString()}
                            </span>
                          )}
                        </td>
                        <td>
                          <Badge kind={contentStatusBadgeKind(c.status)}>
                            {contentStatusLabel(c.status)}
                          </Badge>
                        </td>
                        <td className="ww-ch-time">
                          {c.status === 'published'
                            ? formatChapterStamp(c.publish_at || c.created_at)
                            : '—'}
                        </td>
                        <td className="ww-ch-time" title={formatChapterStamp(c.created_at)}>
                          {relativeTime(c.created_at)}
                        </td>
                        <td>
                          <div className="ww-ch-row-actions">
                            <button
                              type="button"
                              className="ww-icon-btn ww-icon-danger"
                              aria-label={`ลบตอน ${c.number}`}
                              title="ลบ / ซ่อน"
                              onClick={() => setDeleteIds([c.id])}
                            >
                              <IconTrash size={16} />
                            </button>
                            <Link
                              to={editHref}
                              className="ww-icon-btn ww-icon-edit"
                              aria-label={`แก้ไขตอน ${c.number}`}
                              title="แก้ไข"
                            >
                              <IconPencil size={16} />
                            </Link>
                            <Link
                              to={readHref}
                              className="ww-icon-btn ww-icon-view"
                              aria-label={`ดูตอน ${c.number}`}
                              title="ดู"
                            >
                              <IconEye size={16} />
                            </Link>
                            <a
                              href={readHref}
                              target="_blank"
                              rel="noreferrer"
                              className="ww-icon-btn ww-icon-view"
                              aria-label={`เปิดตอน ${c.number} ในแท็บใหม่`}
                              title="เปิดแท็บใหม่"
                            >
                              <IconExternalLink size={16} />
                            </a>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!paged.length && (
                    <tr>
                      <td colSpan={11} className="ww-ch-empty">ไม่พบตอนที่ตรงกับคำค้น</td>
                    </tr>
                  )}
                </tbody>
              </table>

              <footer className="ww-ch-foot">
                <div className="ww-ch-foot-size">
                  <span>แสดง:</span>
                  <Select
                    size="sm"
                    value={pageSize}
                    onChange={setPageSize}
                    options={[...PAGE_SIZE_OPTIONS]}
                    aria-label="จำนวนต่อหน้า"
                  />
                </div>
                <div className="ww-ch-pager">
                  <button
                    type="button"
                    className="ww-ch-page-btn"
                    disabled={safePage <= 1}
                    aria-label="หน้าก่อน"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <IconChevronLeft size={16} />
                  </button>
                  <span className="ww-ch-page-label">หน้า {safePage} จาก {pageCount}</span>
                  <button
                    type="button"
                    className="ww-ch-page-btn"
                    disabled={safePage >= pageCount}
                    aria-label="หน้าถัดไป"
                    onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                  >
                    <IconChevronRight size={16} />
                  </button>
                </div>
              </footer>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteIds?.length)}
        title={deleteIds && deleteIds.length > 1 ? `ลบ/ซ่อน ${deleteIds.length} ตอนที่เลือก?` : 'ลบ/ซ่อนตอนนี้?'}
        description="ตอนจะถูกซ่อนจากสาธารณะ (สถานะระงับ) — ยืนยันก่อนดำเนินการ"
        confirmLabel="ลบที่เลือก"
        cancelLabel="ยกเลิก"
        danger
        busy={deleteBusy}
        onCancel={() => {
          if (!deleteBusy) setDeleteIds(null);
        }}
        onConfirm={() => { void confirmDeleteChapters(); }}
      />

      {bulkPanel && (
        <div
          className="swal-overlay"
          role="presentation"
          onClick={() => {
            if (!bulkBusy) setBulkPanel(null);
          }}
        >
          <div
            className="swal-card confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ww-bulk-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="confirm-dialog-x"
              disabled={bulkBusy}
              aria-label="ปิด"
              onClick={() => setBulkPanel(null)}
            >
              <IconX size={16} />
            </button>
            <h2 id="ww-bulk-title">
              {bulkPanel === 'price' ? 'ตั้งราคาตอนที่เลือก' : 'เปลี่ยนสถานะตอนที่เลือก'}
            </h2>
            <p>เลือกแล้ว {selected.length} ตอน</p>

            {bulkPanel === 'price' ? (
              <div className="ww-bulk-form">
                <label>
                  โหมดราคา
                  <Select
                    value={bulkPriceMode}
                    onChange={(v) => setBulkPriceMode(v === 'free' ? 'free' : 'coin')}
                    options={[
                      { value: 'free', label: 'ฟรี' },
                      { value: 'coin', label: 'เก็บ Gold' },
                    ]}
                    aria-label="โหมดราคา"
                  />
                </label>
                {bulkPriceMode === 'coin' && (
                  <label>
                    ราคา (Gold)
                    <input
                      type="number"
                      min={0.01}
                      step={0.01}
                      inputMode="decimal"
                      value={bulkPrice}
                      onChange={(e) => setBulkPrice(e.target.value)}
                    />
                  </label>
                )}
              </div>
            ) : (
              <div className="ww-bulk-form">
                <label>
                  สถานะใหม่
                  <Select
                    value={bulkStatus}
                    onChange={(v) => setBulkStatus(v === 'hidden' ? 'hidden' : 'published')}
                    options={[
                      { value: 'published', label: 'เผยแพร่' },
                      { value: 'hidden', label: 'ซ่อน / ระงับ' },
                    ]}
                    aria-label="สถานะใหม่"
                  />
                </label>
              </div>
            )}

            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={bulkBusy}
                onClick={() => setBulkPanel(null)}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={bulkBusy}
                onClick={() => {
                  void (bulkPanel === 'price' ? applyBulkPrice() : applyBulkStatus());
                }}
              >
                {bulkBusy ? 'กำลังบันทึก…' : 'บันทึก'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
