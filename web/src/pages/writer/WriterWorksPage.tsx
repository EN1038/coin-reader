import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { CoinAmount } from '../../components/CoinAmount';
import { IconBook, IconChevronRight, IconEye, IconPlus } from '../../components/icons';
import { SearchInput } from '../../components/TextInput';
import { Select } from '../../components/Select';
import { UserAvatar } from '../../components/UserAvatar';
import type { AgeRating, AuthorRecord, Category, WriterChapter, WriterWork, WorkKind } from '../../lib/types';
import {
  AGE_RATING_OPTIONS,
  ageRatingShort,
  contentStatusBadgeKind,
  contentStatusLabel,
} from '../../lib/mock/store';
import { useSiteAsset } from '../../context/SiteAssetsContext';
import { requireApprovedAuthor } from './WriterLayout';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/supabase';
import { errMessage, useApp } from '../../context/AppContext';
import { toast } from '../../components/Toast';
import { PageLoading } from '../../components/PageLoading';

type StatusFilter = 'all' | 'published' | 'draft' | 'pending_review' | 'suspended';
type KindFilter = 'all' | WorkKind;
type SortKey = 'latest_chapter' | 'created' | 'title' | 'sales';

type WorkRow = WriterWork & {
  views: number;
  latest_chapter: number;
  sales_gold: number;
  sales_count: number;
};

const PAGE_SIZE = 10;

function relativeTh(iso: string): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '—';
  const days = Math.floor((Date.now() - t) / 86400000);
  if (days <= 0) return 'วันนี้';
  if (days === 1) return '1 วันที่ผ่านมา';
  if (days < 30) return `${days} วันที่ผ่านมา`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} เดือนที่ผ่านมา`;
  return `${Math.floor(months / 12)} ปีที่ผ่านมา`;
}

export function WriterWorksPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const { user } = useApp();
  const nav = useNavigate();
  const gate = requireApprovedAuthor(author);
  const coverDefault = useSiteAsset('cover_default');
  const [rows, setRows] = useState<WorkRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [categoryId, setCategoryId] = useState('all');
  const [age, setAge] = useState<'all' | AgeRating>('all');
  const [sort, setSort] = useState<SortKey>('latest_chapter');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!author || author.status !== 'approved') return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [list, cats, sales] = await Promise.all([
          api.listWriterWorks(),
          api.listCategories(false).catch(() => [] as Category[]),
          api.writerSalesHistory?.({ limit: 500 }).catch(() => []) ?? Promise.resolve([]),
        ]);
        if (cancelled) return;

        const chapterMap = api.listWriterChaptersByWorkIds
          ? await api.listWriterChaptersByWorkIds(list.map((w) => w.id)).catch(() => ({} as Record<string, WriterChapter[]>))
          : {};

        const salesByWork = new Map<string, { gold: number; count: number }>();
        for (const s of sales) {
          const cur = salesByWork.get(s.work_id) ?? { gold: 0, count: 0 };
          cur.gold += Number(s.sale_amount ?? 0);
          cur.count += 1;
          salesByWork.set(s.work_id, cur);
        }

        const enriched: WorkRow[] = list.map((w) => {
          const chs = chapterMap[w.id] ?? [];
          const views = chs.reduce((sum, c) => sum + (c.views ?? 0), 0);
          const latest = chs.reduce((max, c) => Math.max(max, c.number ?? 0), 0);
          const sale = salesByWork.get(w.id);
          return {
            ...w,
            chapter_count: chs.length || w.chapter_count,
            views,
            latest_chapter: latest,
            sales_gold: sale?.gold ?? 0,
            sales_count: sale?.count ?? 0,
          };
        });

        setRows(enriched);
        setCategories(cats.filter((c) => c.active !== false));
      } catch (e) {
        if (!cancelled) toast.error(errMessage(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [author]);

  useEffect(() => {
    setPage(1);
  }, [q, kind, status, categoryId, age, sort]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = rows.filter((w) => {
      if (kind !== 'all' && w.kind !== kind) return false;
      if (status !== 'all' && w.status !== status) return false;
      if (age !== 'all' && w.age_rating !== age) return false;
      if (categoryId !== 'all' && !(w.category_ids ?? []).includes(categoryId)) {
        const cat = categories.find((c) => c.id === categoryId);
        if (!cat || w.category !== cat.name) return false;
      }
      if (!needle) return true;
      return (
        w.title.toLowerCase().includes(needle)
        || (w.short_synopsis || '').toLowerCase().includes(needle)
        || (w.category || '').toLowerCase().includes(needle)
      );
    });

    list = [...list].sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title, 'th');
      if (sort === 'sales') return b.sales_gold - a.sales_gold || b.sales_count - a.sales_count;
      if (sort === 'created') return b.created_at.localeCompare(a.created_at);
      return b.latest_chapter - a.latest_chapter || b.updated_at.localeCompare(a.updated_at);
    });
    return list;
  }, [rows, q, kind, status, categoryId, age, sort, categories]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const pageRows = filtered.slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE);

  if (gate) return gate;

  const categoryOptions = [
    { value: 'all', label: 'หมวดหมู่' },
    ...categories.map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <div className="writer-studio">
      <header className="writer-page-head">
        <div className="writer-page-head-copy">
          <h1 className="writer-page-title writer-page-title-ic">
            <IconBook size={22} />
            <span>เนื้อหา</span>
          </h1>
        </div>
        <Link to="/writer/works/new" className="btn btn-primary">
          <IconPlus size={18} />
          <span>สร้างเนื้อหาใหม่</span>
        </Link>
      </header>

      <div className="creator-works-filters">
        <div className="creator-works-search-row">
          <SearchInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นหา…"
            aria-label="ค้นหาเรื่อง"
            shellClassName="creator-works-search"
          />
          <Select
            value={sort}
            onChange={setSort}
            options={[
              { value: 'latest_chapter', label: 'ตอนล่าสุด' },
              { value: 'created', label: 'วันที่สร้าง' },
              { value: 'sales', label: 'ยอดขาย' },
              { value: 'title', label: 'ชื่อเรื่อง' },
            ]}
            aria-label="เรียงลำดับ"
            size="sm"
            className="creator-works-sort"
          />
        </div>
        <div className="creator-works-filter-row">
          <Select
            value={kind}
            onChange={setKind}
            options={[
              { value: 'all', label: 'ประเภท' },
              { value: 'manga', label: 'คอมิก' },
              { value: 'novel', label: 'นิยาย' },
            ]}
            aria-label="ประเภท"
            size="sm"
          />
          <Select
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: 'สถานะ' },
              { value: 'published', label: 'เผยแพร่' },
              { value: 'draft', label: 'ฉบับร่าง' },
              { value: 'pending_review', label: 'รอตรวจ' },
              { value: 'suspended', label: 'ระงับ' },
            ]}
            aria-label="สถานะ"
            size="sm"
          />
          <Select
            value={categoryId}
            onChange={setCategoryId}
            options={categoryOptions}
            aria-label="หมวดหมู่"
            size="sm"
          />
          <Select
            value={age}
            onChange={setAge}
            options={[
              { value: 'all', label: 'เรทอายุ' },
              ...AGE_RATING_OPTIONS.map((o) => ({ value: o.value, label: ageRatingShort(o.value) })),
            ]}
            aria-label="เรทอายุ"
            size="sm"
          />
        </div>
      </div>

      {loading ? (
        <PageLoading label="กำลังโหลดผลงาน…" />
      ) : filtered.length === 0 ? (
        <div className="writer-empty">
          <p>{rows.length === 0 ? 'ยังไม่มีผลงาน — เริ่มสร้างเรื่องแรกได้เลย' : 'ไม่พบเรื่องที่ตรงเงื่อนไข'}</p>
          {rows.length === 0 && (
            <Link to="/writer/works/new" className="btn btn-primary btn-sm">สร้างเนื้อหาใหม่</Link>
          )}
        </div>
      ) : (
        <>
          <div className="creator-panel admin-table-card creator-works-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ชื่อ</th>
                  <th>ยอดขาย</th>
                  <th>จำนวนตอน</th>
                  <th>จำนวนเข้าชม</th>
                  <th>ตอนล่าสุด</th>
                  <th>ผู้สร้าง</th>
                  <th>ประเภท</th>
                  <th>สถานะ</th>
                  <th>วันที่สร้าง</th>
                  <th className="creator-works-go-h"><span className="sr-only">เปิด</span></th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((w) => {
                  const cover = w.cover_url?.trim() || coverDefault;
                  const pen = author?.display_name || user?.display_name || 'Creator';
                  const href = `/writer/works/${w.id}`;
                  return (
                    <tr
                      key={w.id}
                      className="creator-works-row"
                      tabIndex={0}
                      role="link"
                      aria-label={`เปิดเรื่อง ${w.title}`}
                      onClick={() => nav(href)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          nav(href);
                        }
                      }}
                    >
                      <td>
                        <span className="creator-works-title">
                          <img
                            className="ww-cover-sm"
                            src={cover}
                            alt=""
                            width={40}
                            height={56}
                            loading="lazy"
                            decoding="async"
                            aria-hidden
                            onError={(e) => {
                              const el = e.currentTarget;
                              if (el.dataset.fallback === '1') return;
                              el.dataset.fallback = '1';
                              el.src = coverDefault;
                            }}
                          />
                          <span className="creator-works-title-copy">
                            <strong>{w.title}</strong>
                            <small>
                              {(w.short_synopsis || w.category || ageRatingShort(w.age_rating)).slice(0, 80)}
                              {(w.short_synopsis || '').length > 80 ? '…' : ''}
                            </small>
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className="creator-works-sales">
                          <CoinAmount value={w.sales_gold} currency="gold" size={14} />
                        </span>
                      </td>
                      <td>{w.chapter_count.toLocaleString()}</td>
                      <td>
                        <span className="creator-works-views">
                          <IconEye size={14} />
                          {w.views.toLocaleString()}
                        </span>
                      </td>
                      <td>
                        {w.latest_chapter > 0
                          ? `${w.latest_chapter}/${w.chapter_count || w.latest_chapter}`
                          : '—'}
                      </td>
                      <td>
                        <span className="creator-works-creator">
                          <UserAvatar name={pen} src={user?.avatar_url} size={28} />
                          <span>{pen}</span>
                        </span>
                      </td>
                      <td>
                        <Badge kind={w.kind === 'manga' ? 'lock' : 'ok'}>
                          {w.kind === 'manga' ? 'คอมิก' : 'นิยาย'}
                        </Badge>
                      </td>
                      <td>
                        <Badge kind={contentStatusBadgeKind(w.status)}>
                          {contentStatusLabel(w.status)}
                        </Badge>
                      </td>
                      <td>
                        <div className="creator-works-date">
                          <strong>
                            {new Date(w.created_at).toLocaleDateString('th-TH', {
                              day: 'numeric',
                              month: 'short',
                              year: '2-digit',
                            })}
                          </strong>
                          <small>{relativeTh(w.created_at)}</small>
                        </div>
                      </td>
                      <td className="creator-works-go">
                        <IconChevronRight size={18} aria-hidden />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="creator-works-pager">
            <span className="muted">
              แสดง {pageRows.length} จาก {filtered.length} รายการ
            </span>
            <div className="creator-works-pager-controls">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pageSafe <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ก่อนหน้า
              </button>
              <span className="creator-works-page-num">{pageSafe}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={pageSafe >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                ถัดไป
                <IconChevronRight size={14} />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
