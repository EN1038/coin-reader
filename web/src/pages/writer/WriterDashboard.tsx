import { Link, useOutletContext } from 'react-router-dom';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CoinAmount } from '../../components/CoinAmount';
import { AnnouncementPopup } from '../../components/AnnouncementPopup';
import {
  DateRangePicker,
  inDateRange,
  type DateRangeValue,
} from '../../components/DateRangePicker';
import { PageLoading } from '../../components/PageLoading';
import { SearchInput } from '../../components/TextInput';
import { Select } from '../../components/Select';
import { UserAvatar } from '../../components/UserAvatar';
import {
  IconCash,
  IconChevronRight,
  IconClock,
  IconExternalLink,
  IconHome,
  IconTrophy,
  IconX,
} from '../../components/icons';
import type { WriterFinanceInfo, WriterSaleRow, WriterSalesDayRow } from '../../lib/api';
import { isPopupActive, listCreatorAnnouncements, listReadCreatorAnnouncementIds, markCreatorAnnouncementRead, type CreatorAnnouncement } from '../../lib/creatorAnnouncements';
import { learnCategoryLabel, learnCoverUrl, learnExcerpt, listCreatorLearnPosts, type CreatorLearnPost } from '../../lib/creatorLearn';
import { relativeTime } from '../../lib/format';
import { profilePathFor } from '../../lib/profileSlug';
import { api } from '../../lib/supabase';
import type { AuthorRecord, WriterChapter, WriterWork } from '../../lib/types';
import { useApp } from '../../context/AppContext';
import { requireApprovedAuthor } from './WriterLayout';
import { notifyError } from '../../lib/errors';

const MONTHS = [
  { value: '1', label: 'มกราคม' },
  { value: '2', label: 'กุมภาพันธ์' },
  { value: '3', label: 'มีนาคม' },
  { value: '4', label: 'เมษายน' },
  { value: '5', label: 'พฤษภาคม' },
  { value: '6', label: 'มิถุนายน' },
  { value: '7', label: 'กรกฎาคม' },
  { value: '8', label: 'สิงหาคม' },
  { value: '9', label: 'กันยายน' },
  { value: '10', label: 'ตุลาคม' },
  { value: '11', label: 'พฤศจิกายน' },
  { value: '12', label: 'ธันวาคม' },
];

type Grain = 'day' | 'month';

function daysInMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function monthLabel(month: number, year: number) {
  const m = MONTHS.find((x) => x.value === String(month))?.label ?? String(month);
  return `${m} ${year}`;
}

function buyerProfilePath(row: WriterSaleRow) {
  return profilePathFor({
    id: row.buyer_id,
    email: '',
    display_name: row.buyer_name,
  });
}

function histPageItems(current: number, total: number): Array<number | '…'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: Array<number | '…'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push('…');
  for (let p = start; p <= end; p += 1) items.push(p);
  if (end < total - 1) items.push('…');
  items.push(total);
  return items;
}

function formatChartValue(n: number) {
  if (Number.isInteger(n)) return n.toLocaleString('th-TH');
  return n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function DashLineChart({
  values,
  labels,
  color,
  metric,
  grain,
  month,
  year,
}: {
  values: number[];
  labels: string[];
  color: string;
  metric: string;
  grain: Grain;
  month: string;
  year: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const w = 520;
  const h = 200;
  const padX = 10;
  const padY = 16;
  const series = values.length ? values : [0];
  const seriesLabels = values.length ? labels : ['—'];
  const max = Math.max(1, ...series);
  const chartTop = padY;
  const chartBottom = h - padY;
  const chartH = chartBottom - chartTop;
  const viewH = h + 22;
  const pts = series.map((v, i) => {
    const x = padX + (i / Math.max(series.length - 1, 1)) * (w - padX * 2);
    const y = chartBottom - (v / max) * chartH;
    return { x, y };
  });
  const line = pts.map((p) => `${p.x},${p.y}`).join(' ');
  const area = `${padX},${chartBottom} ${line} ${w - padX},${chartBottom}`;
  const tickEvery = series.length > 20 ? 5 : series.length > 12 ? 2 : 1;
  const gridYs = Array.from({ length: 5 }, (_, i) => chartTop + (chartH * i) / 4);
  const fillId = `wdFill-${color.replace(/[^a-zA-Z0-9]/g, '') || 'theme'}-${metric.length}`;
  const active = hover != null ? pts[hover] : null;

  function nearestIndex(clientX: number, svg: SVGSVGElement) {
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(rect.width, 1)) * w;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i += 1) {
      const d = Math.abs(pts[i].x - x);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  const tipCaption = (() => {
    if (hover == null) return '';
    const label = seriesLabels[hover] ?? '';
    if (grain === 'day') {
      return `${metric} - ${label} ${MONTHS.find((x) => x.value === month)?.label ?? month} ${year}`;
    }
    const mName = MONTHS.find((x) => x.label.startsWith(label))?.label ?? label;
    return `${metric} - ${mName} ${year}`;
  })();

  return (
    <div className="ww-ov-chart-plot">
      <svg
        className="ww-ov-chart-svg"
        viewBox={`0 0 ${w} ${viewH}`}
        role="img"
        onMouseMove={(e) => setHover(nearestIndex(e.clientX, e.currentTarget))}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.3" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {gridYs.map((y, i) => (
          <line key={i} x1={padX} y1={y} x2={w - padX} y2={y} className="ww-ov-chart-grid" />
        ))}
        <polygon points={area} fill={`url(#${fillId})`} />
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2.4"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={line}
        />
        {active && (
          <>
            <line
              x1={active.x}
              y1={chartTop}
              x2={active.x}
              y2={chartBottom}
              className="ww-ov-chart-cross"
              stroke={color}
            />
            <circle cx={active.x} cy={active.y} r={6} fill={color} stroke="#fff" strokeWidth={2.5} />
          </>
        )}
        {pts.map((p, i) => (
          seriesLabels[i] && (i % tickEvery === 0 || i === series.length - 1) ? (
            <text key={i} x={p.x} y={h + 16} textAnchor="middle" className="ww-ov-chart-tick">
              {seriesLabels[i]}
            </text>
          ) : null
        ))}
      </svg>
      {hover != null && active && (
        <div
          className="ww-ov-chart-tip"
          style={{
            left: `${(active.x / w) * 100}%`,
            top: `${(active.y / viewH) * 100}%`,
            ['--ov-accent' as string]: color,
          }}
        >
          <strong>{formatChartValue(series[hover])}</strong>
          <span>{tipCaption}</span>
        </div>
      )}
    </div>
  );
}

function DashChartCard({
  title,
  icon,
  accent,
  grain,
  onGrain,
  month,
  year,
  onMonth,
  onYear,
  yearOptions,
  values,
  labels,
}: {
  title: string;
  icon: ReactNode;
  accent: string;
  grain: Grain;
  onGrain: (g: Grain) => void;
  month: string;
  year: string;
  onMonth: (m: string) => void;
  onYear: (y: string) => void;
  yearOptions: { value: string; label: string }[];
  values: number[];
  labels: string[];
}) {
  return (
    <section className="ww-ov-chart-card wd-chart-card" style={{ ['--ov-accent' as string]: accent }}>
      <header className="ww-ov-chart-head">
        <div className="ww-ov-chart-title">
          <span className="ww-ov-chart-ic" style={{ color: accent }}>{icon}</span>
          <div>
            <strong>{title}</strong>
            <span className="muted">{monthLabel(Number(month), Number(year))}</span>
          </div>
        </div>
      </header>
      <div className="ww-ov-chart-tools">
        <div className="ww-ov-grain" role="group" aria-label="ช่วงกราฟ">
          <button type="button" className={grain === 'day' ? 'on' : ''} onClick={() => onGrain('day')}>รายวัน</button>
          <button type="button" className={grain === 'month' ? 'on' : ''} onClick={() => onGrain('month')}>รายเดือน</button>
        </div>
        <Select size="sm" value={month} onChange={onMonth} options={MONTHS} aria-label="เดือน" />
        <Select size="sm" value={year} onChange={onYear} options={yearOptions} aria-label="ปี" />
      </div>
      <DashLineChart
        values={values}
        labels={labels}
        color={accent}
        metric={title}
        grain={grain}
        month={month}
        year={year}
      />
    </section>
  );
}

export function WriterDashboard() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const { diamond, user } = useApp();
  const gate = requireApprovedAuthor(author);
  const now = new Date();

  const [works, setWorks] = useState<WriterWork[]>([]);
  const [chapters, setChapters] = useState<WriterChapter[]>([]);
  const [finance, setFinance] = useState<WriterFinanceInfo | null>(null);
  const [sales, setSales] = useState<WriterSaleRow[]>([]);
  const [daily, setDaily] = useState<WriterSalesDayRow[]>([]);
  const [viewsTotal, setViewsTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [unreadNews, setUnreadNews] = useState<CreatorAnnouncement[]>([]);
  const [learnPosts, setLearnPosts] = useState<CreatorLearnPost[]>([]);

  useEffect(() => {
    if (gate || !user) return;
    let cancelled = false;
    Promise.all([listCreatorAnnouncements({ audience: 'creator' }), listReadCreatorAnnouncementIds(user.id)])
      .then(([rows, read]) => { if (!cancelled) setUnreadNews(rows.filter((row) => !read.has(row.id) && isPopupActive(row))); })
      .catch(notifyError);
    listCreatorLearnPosts()
      .then((rows) => { if (!cancelled) setLearnPosts(rows.slice(0, 3)); })
      .catch(() => { if (!cancelled) setLearnPosts([]); });
    return () => { cancelled = true; };
  }, [gate, user?.id]);

  async function closeNews() {
    const row = unreadNews[0];
    if (!row || !user) return;
    setUnreadNews((current) => current.filter((item) => item.id !== row.id));
    try { await markCreatorAnnouncementRead(row.id, user.id); }
    catch (error) { notifyError(error); }
  }

  const [saleGrain, setSaleGrain] = useState<Grain>('day');
  const [commGrain, setCommGrain] = useState<Grain>('day');
  const [saleMonth, setSaleMonth] = useState(String(now.getMonth() + 1));
  const [saleYear, setSaleYear] = useState(String(now.getFullYear()));
  const [commMonth, setCommMonth] = useState(String(now.getMonth() + 1));
  const [commYear, setCommYear] = useState(String(now.getFullYear()));

  const [saleQ, setSaleQ] = useState('');
  const [saleRange, setSaleRange] = useState<DateRangeValue>({ from: null, to: null });
  const [salePage, setSalePage] = useState(1);
  const [salePageSize, setSalePageSize] = useState('10');

  const [commQ, setCommQ] = useState('');
  const [commRange, setCommRange] = useState<DateRangeValue>({ from: null, to: null });

  useEffect(() => {
    if (gate || !author) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [list, fin, hist, days] = await Promise.all([
          api.listWriterWorks(),
          api.myWriterFinance?.().catch(() => null) ?? Promise.resolve(null),
          api.writerSalesHistory?.({ limit: 500 }).catch(() => []) ?? Promise.resolve([]),
          api.writerSalesDaily?.().catch(() => []) ?? Promise.resolve([]),
        ]);
        if (cancelled) return;
        setWorks(list);
        setFinance(fin);
        setSales(hist);
        setDaily(days);

        const ids = list.map((w) => w.id);
        const chMap = ids.length
          ? await api.listWriterChaptersByWorkIds?.(ids).catch(() => ({} as Record<string, WriterChapter[]>)) ?? {}
          : {};
        if (cancelled) return;
        setChapters(Object.values(chMap).flat());

        const published = list.filter((w) => w.status === 'published');
        const viewSums = await Promise.all(
          published.slice(0, 40).map((w) =>
            api.getWork(w.id).then((x) => Number(x.views || 0)).catch(() => 0),
          ),
        );
        if (!cancelled) setViewsTotal(viewSums.reduce((a, b) => a + b, 0));
      } catch (e) {
        if (!cancelled) notifyError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [author, gate]);

  const yearOptions = useMemo(() => {
    const y = now.getFullYear();
    return [y, y - 1, y - 2].map((n) => ({ value: String(n), label: String(n) }));
  }, [now]);

  const kpi = useMemo(() => {
    const feePct = finance?.achievement ? finance.achievement.fee_bps / 100 : 15;
    const sharePct = Math.max(0, Math.round(100 - feePct));
    const salesIncome = sales.reduce((s, r) => s + r.writer_amount, 0);
    const salesGross = sales.reduce((s, r) => s + r.sale_amount, 0);
    const commissionIncome = 0;
    const paidCh = chapters.filter((c) => c.coin_price > 0 && c.pricing !== 'free').length;
    const freeCh = Math.max(0, chapters.length - paidCh);
    return {
      sharePct,
      totalIncome: salesIncome + commissionIncome,
      salesGross,
      salesIncome,
      commissionIncome,
      balance: finance?.available ?? finance?.diamond_balance ?? diamond,
      salesCount: sales.length,
      paidChapters: paidCh,
      freeChapters: freeCh,
      works: works.length,
      views: viewsTotal,
    };
  }, [finance, sales, chapters, works.length, viewsTotal, diamond]);

  function salesSeries(grain: Grain, month: string, year: string) {
    const m = Number(month);
    const y = Number(year);
    if (grain === 'day') {
      const dim = daysInMonth(y, m);
      const buckets = Array.from({ length: dim }, () => 0);
      for (const row of sales) {
        const d = new Date(row.created_at);
        if (d.getFullYear() !== y || d.getMonth() + 1 !== m) continue;
        buckets[d.getDate() - 1] += row.writer_amount;
      }
      // Prefer daily RPC when available for denser accuracy
      for (const day of daily) {
        const d = new Date(day.day);
        if (d.getFullYear() !== y || d.getMonth() + 1 !== m) continue;
        buckets[d.getDate() - 1] = day.writer_amount;
      }
      return {
        values: buckets,
        labels: buckets.map((_, i) => {
          const day = i + 1;
          return day % 3 === 1 || day === dim ? `${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}` : String(day);
        }),
      };
    }
    const buckets = Array.from({ length: 12 }, () => 0);
    for (const row of sales) {
      const d = new Date(row.created_at);
      if (d.getFullYear() !== y) continue;
      buckets[d.getMonth()] += row.writer_amount;
    }
    return {
      values: buckets,
      labels: MONTHS.map((x) => x.label.slice(0, 3)),
    };
  }

  const saleSeries = useMemo(
    () => salesSeries(saleGrain, saleMonth, saleYear),
    // salesSeries closes over sales + daily
    [sales, daily, saleGrain, saleMonth, saleYear],
  );
  const commSeries = useMemo(() => {
    const m = Number(commMonth);
    const y = Number(commYear);
    if (commGrain === 'day') {
      const dim = daysInMonth(y, m);
      return {
        values: Array.from({ length: dim }, () => 0),
        labels: Array.from({ length: dim }, (_, i) => {
          const day = i + 1;
          return day % 3 === 1 || day === dim
            ? `${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}`
            : String(day);
        }),
      };
    }
    return {
      values: Array.from({ length: 12 }, () => 0),
      labels: MONTHS.map((x) => x.label.slice(0, 3)),
    };
  }, [commGrain, commMonth, commYear]);

  const filteredSales = useMemo(() => {
    const q = saleQ.trim().toLowerCase();
    return sales.filter((s) => {
      if (!inDateRange(s.created_at, saleRange)) return false;
      if (!q) return true;
      return `${s.buyer_name} ${s.work_title} ${s.chapter_title} ${s.chapter_number}`.toLowerCase().includes(q);
    });
  }, [sales, saleQ, saleRange]);

  const saleSize = Number(salePageSize) || 10;
  const salePages = Math.max(1, Math.ceil(filteredSales.length / saleSize));
  const saleSafe = Math.min(salePage, salePages);
  const saleRows = filteredSales.slice((saleSafe - 1) * saleSize, saleSafe * saleSize);

  useEffect(() => { setSalePage(1); }, [saleQ, saleRange, salePageSize]);

  if (gate) return gate;
  if (loading) return <PageLoading label="กำลังโหลดแดชบอร์ด…" />;

  const accent = 'var(--primary)';

  return (
    <div className="writer-studio wd-dash">
      {unreadNews[0] && (
        <AnnouncementPopup
          row={unreadNews[0]}
          remaining={unreadNews.length}
          archiveTo={`/writer/news?id=${unreadNews[0].id}`}
          onClose={() => { void closeNews(); }}
        />
      )}
      <header className="writer-page-head">
        <div className="writer-page-head-copy wd-dash-title">
          <IconHome size={22} />
          <h1 className="writer-page-title">แดชบอร์ด</h1>
        </div>
        <div className="wd-dash-links">
          <Link className="btn btn-ghost btn-sm" to="/writer/learn">เรียนรู้</Link>
          <Link className="btn btn-ghost btn-sm" to="/writer/news">ข่าวสาร Creator</Link>
        </div>
      </header>

      <section className="wd-kpi-panel" aria-label="สรุปตัวเลข">
        <div className="wd-kpi-grid">
          {([
            { key: 'share', label: 'ส่วนแบ่งรายได้', value: `${kpi.sharePct}%` },
            { key: 'total', label: 'รายได้ ทั้งหมด (รวม)', value: <CoinAmount value={kpi.totalIncome} currency="diamond" size={16} /> },
            { key: 'gross', label: 'ยอดขาย ทั้งหมด', value: <CoinAmount value={kpi.salesGross} currency="diamond" size={16} /> },
            { key: 'saleInc', label: 'รายได้ ทั้งหมด (ขาย)', value: <CoinAmount value={kpi.salesIncome} currency="diamond" size={16} /> },
            { key: 'commInc', label: 'รายได้ ทั้งหมด (คอม)', value: <CoinAmount value={kpi.commissionIncome} currency="diamond" size={16} /> },
            { key: 'bal', label: 'ยอดเงิน คงเหลือ', value: <CoinAmount value={kpi.balance} currency="diamond" size={16} /> },
            { key: 'salesN', label: 'จำนวน การขาย', value: kpi.salesCount.toLocaleString('th-TH') },
            { key: 'paid', label: 'จำนวน ตอนขาย', value: kpi.paidChapters.toLocaleString('th-TH') },
            { key: 'free', label: 'จำนวน ตอนฟรี', value: kpi.freeChapters.toLocaleString('th-TH') },
            { key: 'works', label: 'จำนวน เนื้อหา', value: kpi.works.toLocaleString('th-TH') },
            { key: 'views', label: 'ยอดวิว', value: kpi.views.toLocaleString('th-TH') },
          ] as const).map((item) => (
            <div key={item.key} className="wd-kpi">
              <span className="muted">{item.label}</span>
              <strong>{item.value}</strong>
            </div>
          ))}
        </div>
      </section>

      <div className="wd-charts">
        <DashChartCard
          title="รายได้ (ขาย)"
          icon={<IconCash size={22} />}
          accent="var(--primary)"
          grain={saleGrain}
          onGrain={setSaleGrain}
          month={saleMonth}
          year={saleYear}
          onMonth={setSaleMonth}
          onYear={setSaleYear}
          yearOptions={yearOptions}
          values={saleSeries.values}
          labels={saleSeries.labels}
        />
        <DashChartCard
          title="รายได้ (คอมมิชชั่น)"
          icon={<IconTrophy size={22} />}
          accent="var(--primary)"
          grain={commGrain}
          onGrain={setCommGrain}
          month={commMonth}
          year={commYear}
          onMonth={setCommMonth}
          onYear={setCommYear}
          yearOptions={yearOptions}
          values={commSeries.values}
          labels={commSeries.labels}
        />
      </div>

      <section className="ww-ov-history wd-hist">
        <h2>ประวัติรายได้ (ขาย)</h2>
        <div className="ww-ov-hist-tools">
          <SearchInput
            size="sm"
            value={saleQ}
            onChange={(e) => setSaleQ(e.target.value)}
            onClear={() => setSaleQ('')}
            placeholder="ค้นหาด้วย อีเมล, ชื่อผู้ใช้, ชื่อเล่น..."
            aria-label="ค้นหาประวัติขาย"
            shellClassName="ww-ov-hist-search wd-hist-search"
          />
          <DateRangePicker
            value={saleRange}
            onChange={setSaleRange}
            triggerClassName="ww-ov-hist-range"
            aria-label="ช่วงวันที่"
          />
          {(saleRange.from || saleRange.to) && (
            <button
              type="button"
              className="ww-ov-hist-clear-date"
              onClick={() => setSaleRange({ from: null, to: null })}
              aria-label="ล้างช่วงวันที่"
            >
              <IconX size={14} />
              <span>ล้างวันที่</span>
            </button>
          )}
        </div>

        <div className="ww-ov-hist-table-wrap">
          <table className="ww-ov-hist-table wd-hist-table">
            <thead>
              <tr>
                <th>วันที่</th>
                <th>ผู้ใช้</th>
                <th>เนื้อหา</th>
                <th>ตอน</th>
                <th>จำนวนเงิน</th>
                <th aria-label="เปิด" />
              </tr>
            </thead>
            <tbody>
              {saleRows.map((row) => (
                <tr key={row.id}>
                  <td className="muted">{relativeTime(row.created_at)}</td>
                  <td>
                    <Link to={buyerProfilePath(row)} className="ww-ov-buyer" title={`ดูโปรไฟล์ ${row.buyer_name}`}>
                      <UserAvatar name={row.buyer_name} size={32} />
                      <div>
                        <strong>{row.buyer_name}</strong>
                      </div>
                    </Link>
                  </td>
                  <td>
                    <Link to={`/writer/works/${row.work_id}`} className="wd-hist-work">
                      {row.work_title}
                    </Link>
                  </td>
                  <td>{row.chapter_number}</td>
                  <td>
                    <CoinAmount value={row.writer_amount} currency="diamond" size={14} />
                  </td>
                  <td>
                    <Link
                      to={`/writer/works/${row.work_id}`}
                      className="wd-hist-open"
                      aria-label="เปิดเนื้อหา"
                    >
                      <IconExternalLink size={16} />
                    </Link>
                  </td>
                </tr>
              ))}
              {!saleRows.length && (
                <tr>
                  <td colSpan={6} className="ww-ov-hist-empty">ยังไม่มีประวัติการขาย</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <footer className="ww-ov-hist-foot">
          <span className="ww-ov-hist-count">
            แสดง {saleRows.length} จาก {filteredSales.length.toLocaleString('th-TH')} รายการ
          </span>
          <div className="ww-ov-hist-pager">
            <button
              type="button"
              className="ww-ov-hist-nav"
              disabled={saleSafe <= 1}
              onClick={() => setSalePage((p) => Math.max(1, p - 1))}
            >
              ก่อนหน้า
            </button>
            {histPageItems(saleSafe, salePages).map((item, i) => (
              item === '…' ? (
                <span key={`e-${i}`} className="ww-ov-hist-ellipsis">…</span>
              ) : (
                <button
                  key={item}
                  type="button"
                  className={`ww-ov-hist-page${item === saleSafe ? ' on' : ''}`}
                  onClick={() => setSalePage(item)}
                >
                  {item}
                </button>
              )
            ))}
            <button
              type="button"
              className="ww-ov-hist-nav"
              disabled={saleSafe >= salePages}
              onClick={() => setSalePage((p) => Math.min(salePages, p + 1))}
            >
              <span>ถัดไป</span>
              <IconChevronRight size={14} />
            </button>
            <Select
              size="sm"
              value={salePageSize}
              onChange={setSalePageSize}
              options={[
                { value: '10', label: '10' },
                { value: '25', label: '25' },
                { value: '50', label: '50' },
              ]}
              aria-label="จำนวนต่อหน้า"
            />
          </div>
        </footer>
      </section>

      <section className="ww-ov-history wd-hist">
        <h2>ประวัติรายได้ (คอมมิชชั่น)</h2>
        <div className="ww-ov-hist-tools">
          <SearchInput
            size="sm"
            value={commQ}
            onChange={(e) => setCommQ(e.target.value)}
            onClear={() => setCommQ('')}
            placeholder="ค้นหาด้วย อีเมล, ชื่อผู้ใช้, ชื่อเล่น..."
            aria-label="ค้นหาประวัติคอมมิชชั่น"
            shellClassName="ww-ov-hist-search wd-hist-search"
          />
          <DateRangePicker
            value={commRange}
            onChange={setCommRange}
            triggerClassName="ww-ov-hist-range"
            aria-label="ช่วงวันที่คอมมิชชั่น"
          />
          {(commRange.from || commRange.to) && (
            <button
              type="button"
              className="ww-ov-hist-clear-date"
              onClick={() => setCommRange({ from: null, to: null })}
              aria-label="ล้างช่วงวันที่"
            >
              <IconX size={14} />
              <span>ล้างวันที่</span>
            </button>
          )}
        </div>
        <div className="wd-hist-empty">
          <IconClock size={36} />
          <p>ไม่พบข้อมูล</p>
        </div>
      </section>

      <section className="wd-learn" aria-label="เรียนรู้">
        <div className="row-between">
          <h2>เรียนรู้</h2>
          <Link className="btn btn-ghost btn-sm" to="/writer/learn">ดูทั้งหมด</Link>
        </div>
        {learnPosts.length === 0 ? (
          <p className="muted">ยังไม่มีบทความใหม่</p>
        ) : (
          <div className="wd-learn-list">
            {learnPosts.map((post) => (
              <Link key={post.id} className="wd-learn-card" to={`/writer/learn/${post.id}`}>
                {learnCoverUrl(post) ? <img src={learnCoverUrl(post)} alt="" /> : null}
                <span>
                  <small>{learnCategoryLabel(post.category)}</small>
                  <strong>{post.title}</strong>
                  <span>{learnExcerpt(post)}</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <p className="writer-foot-note">
        <Link to="/writer/commission">เกณฑ์ระดับคอมมิชชั่น</Link>
        {' · '}
        {user ? <Link to={profilePathFor(user)}>โปรไฟล์ของฉัน</Link> : null}
        {' · '}
        <span style={{ color: accent }}>{monthLabel(now.getMonth() + 1, now.getFullYear())}</span>
      </p>
    </div>
  );
}
