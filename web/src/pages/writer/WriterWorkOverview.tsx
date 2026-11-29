import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CoinAmount } from '../../components/CoinAmount';
import {
  DateRangePicker,
  inDateRange,
  type DateRangeValue,
} from '../../components/DateRangePicker';
import { SearchInput } from '../../components/TextInput';
import { Select } from '../../components/Select';
import { UserAvatar } from '../../components/UserAvatar';
import {
  IconBookmark,
  IconBook,
  IconCart,
  IconCash,
  IconChevronRight,
  IconCoin,
  IconEye,
  IconStar,
  IconThumbsDown,
  IconThumbsUp,
  IconTrend,
  IconX,
} from '../../components/icons';
import type { WriterSaleRow } from '../../lib/api';
import { profilePathFor } from '../../lib/profileSlug';
import { api } from '../../lib/supabase';
import type { WriterChapter, WriterWork } from '../../lib/types';
import { errMessage } from '../../context/AppContext';
import { toast } from '../../components/Toast';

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

function formatSaleStamp(iso: string) {
  return new Date(iso).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buyerHandle(name: string) {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '').slice(0, 16);
  return slug ? `@${slug}` : '@reader';
}

function buyerProfilePath(row: WriterSaleRow) {
  return profilePathFor({
    id: row.buyer_id,
    email: '',
    display_name: row.buyer_name,
  });
}

/** Page numbers with ellipsis: 1 2 … last */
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
  return n.toLocaleString('th-TH', { maximumFractionDigits: 3 });
}

function chartHoverCaption(
  metric: string,
  grain: Grain,
  month: string,
  year: string,
  label: string,
) {
  const y = Number(year);
  if (grain === 'day') {
    const mName = MONTHS.find((x) => x.value === month)?.label ?? month;
    return `${metric} - ${label} ${mName} ${y}`;
  }
  const mName = MONTHS.find((x) => x.value === String(Number(label) || label))?.label
    ?? MONTHS.find((x) => x.label.startsWith(label))?.label
    ?? label;
  return `${metric} - ${mName} ${y}`;
}

function LineChart({
  values,
  color,
  labels,
  metric,
  grain,
  month,
  year,
}: {
  values: number[];
  color: string;
  labels: string[];
  metric: string;
  grain: Grain;
  month: string;
  year: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const w = 520;
  const h = 220;
  const padX = 10;
  const padY = 18;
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
  const gridCount = 4;
  const gridYs = Array.from({ length: gridCount + 1 }, (_, i) => chartTop + (chartH * i) / gridCount);
  const fillId = `ovFill-${color.replace('#', '')}`;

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

  const active = hover != null ? pts[hover] : null;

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
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {gridYs.map((y, i) => (
          <line
            key={`g-${i}`}
            x1={padX}
            y1={y}
            x2={w - padX}
            y2={y}
            className="ww-ov-chart-grid"
          />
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
            <circle
              cx={active.x}
              cy={active.y}
              r={6}
              fill={color}
              stroke="#fff"
              strokeWidth={2.5}
            />
          </>
        )}
        {pts.map((p, i) => (
          seriesLabels[i] && (i % tickEvery === 0 || i === series.length - 1) ? (
            <text
              key={`t-${i}`}
              x={p.x}
              y={h + 16}
              textAnchor="middle"
              className="ww-ov-chart-tick"
            >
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
          <span>
            {chartHoverCaption(metric, grain, month, year, seriesLabels[hover] ?? '')}
          </span>
        </div>
      )}
    </div>
  );
}

function emptySeries(grain: Grain, month: string, year: string) {
  const m = Number(month);
  const y = Number(year);
  if (grain === 'day') {
    const dim = daysInMonth(y, m);
    return {
      values: Array.from({ length: dim }, () => 0),
      labels: Array.from({ length: dim }, (_, i) => String(i + 1)),
      total: 0,
    };
  }
  return {
    values: Array.from({ length: 12 }, () => 0),
    labels: MONTHS.map((x) => x.label.slice(0, 3)),
    total: 0,
  };
}

function ChartCard({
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
  totalLabel,
  avgLabel,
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
  totalLabel: ReactNode;
  avgLabel: ReactNode;
  values: number[];
  labels: string[];
}) {
  return (
    <section className="ww-ov-chart-card" style={{ ['--ov-accent' as string]: accent }}>
      <header className="ww-ov-chart-head">
        <div className="ww-ov-chart-title">
          <span className="ww-ov-chart-ic" style={{ color: accent }}>{icon}</span>
          <div>
            <strong>{title}</strong>
            <span className="muted">{monthLabel(Number(month), Number(year))}</span>
          </div>
        </div>
        <div className="ww-ov-chart-sums" style={{ color: accent }}>
          <div className="ww-ov-chart-sum">
            <span className="ww-ov-chart-sum-lbl">รวม</span>
            <span className="ww-ov-chart-sum-val">{totalLabel}</span>
          </div>
          <div className="ww-ov-chart-sum">
            <span className="ww-ov-chart-sum-lbl">เฉลี่ย</span>
            <span className="ww-ov-chart-sum-val">{avgLabel}</span>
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
      <LineChart
        values={values}
        color={accent}
        labels={labels}
        metric={title}
        grain={grain}
        month={month}
        year={year}
      />
    </section>
  );
}

export function WriterWorkOverview({
  work,
  chapters,
}: {
  work: WriterWork;
  chapters: WriterChapter[];
}) {
  const now = new Date();
  const [sales, setSales] = useState<WriterSaleRow[]>([]);
  const [pubStats, setPubStats] = useState<{ views: number; bookmarks: number; score: number } | null>(null);
  const [incomeGrain, setIncomeGrain] = useState<Grain>('day');
  const [viewsGrain, setViewsGrain] = useState<Grain>('day');
  const [bmGrain, setBmGrain] = useState<Grain>('day');
  const [scoreGrain, setScoreGrain] = useState<Grain>('day');
  const [incomeMonth, setIncomeMonth] = useState(String(now.getMonth() + 1));
  const [incomeYear, setIncomeYear] = useState(String(now.getFullYear()));
  const [viewsMonth, setViewsMonth] = useState(String(now.getMonth() + 1));
  const [viewsYear, setViewsYear] = useState(String(now.getFullYear()));
  const [bmMonth, setBmMonth] = useState(String(now.getMonth() + 1));
  const [bmYear, setBmYear] = useState(String(now.getFullYear()));
  const [scoreMonth, setScoreMonth] = useState(String(now.getMonth() + 1));
  const [scoreYear, setScoreYear] = useState(String(now.getFullYear()));
  const [buyerQ, setBuyerQ] = useState('');
  const [chapterFilter, setChapterFilter] = useState('all');
  const [dateRange, setDateRange] = useState<DateRangeValue>({ from: null, to: null });
  const [histPage, setHistPage] = useState(1);
  const [histPageSize, setHistPageSize] = useState('10');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const hist = await api.writerSalesHistory?.({ limit: 500 }) ?? [];
        if (!cancelled) setSales(hist.filter((s) => s.work_id === work.id));
      } catch (e) {
        if (!cancelled) {
          setSales([]);
          toast.error(errMessage(e));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [work.id]);

  useEffect(() => {
    if (work.status !== 'published') {
      setPubStats(null);
      return;
    }
    let cancelled = false;
    api.getWork(work.id)
      .then((w) => {
        if (cancelled) return;
        setPubStats({
          views: Number(w.views || 0),
          bookmarks: Number(w.bookmark_count || 0),
          score: Number(w.score || 0),
        });
      })
      .catch(() => {
        if (!cancelled) setPubStats(null);
      });
    return () => { cancelled = true; };
  }, [work.id, work.status]);

  const chapterViews = useMemo(
    () => chapters.reduce((sum, c) => sum + (c.views || 0), 0),
    [chapters],
  );

  const kpi = useMemo(() => {
    const totalSales = sales.reduce((s, r) => s + r.sale_amount, 0);
    const totalIncome = sales.reduce((s, r) => s + r.writer_amount, 0);
    const buyers = new Set(sales.map((r) => r.buyer_id)).size;
    return {
      views: pubStats?.views || chapterViews,
      bookmarks: pubStats?.bookmarks ?? 0,
      score: pubStats?.score ?? 0,
      chapters: chapters.length,
      likes: 0,
      dislikes: 0,
      sales: totalSales,
      income: totalIncome,
      buyers,
    };
  }, [sales, chapters.length, chapterViews, pubStats]);

  const yearOptions = useMemo(() => {
    const y = now.getFullYear();
    return [y, y - 1, y - 2].map((n) => ({ value: String(n), label: String(n) }));
  }, [now]);

  function seriesFor(
    grain: Grain,
    month: string,
    year: string,
    pick: (row: WriterSaleRow) => number,
  ) {
    const m = Number(month);
    const y = Number(year);
    if (grain === 'day') {
      const dim = daysInMonth(y, m);
      const buckets = Array.from({ length: dim }, () => 0);
      for (const row of sales) {
        const d = new Date(row.created_at);
        if (d.getFullYear() !== y || d.getMonth() + 1 !== m) continue;
        buckets[d.getDate() - 1] += pick(row);
      }
      return {
        values: buckets,
        labels: buckets.map((_, i) => String(i + 1)),
        total: buckets.reduce((a, b) => a + b, 0),
      };
    }
    const buckets = Array.from({ length: 12 }, () => 0);
    for (const row of sales) {
      const d = new Date(row.created_at);
      if (d.getFullYear() !== y) continue;
      buckets[d.getMonth()] += pick(row);
    }
    return {
      values: buckets,
      labels: MONTHS.map((x) => x.label.slice(0, 3)),
      total: buckets.reduce((a, b) => a + b, 0),
    };
  }

  const incomeSeries = useMemo(
    () => seriesFor(incomeGrain, incomeMonth, incomeYear, (r) => r.writer_amount),
    [sales, incomeGrain, incomeMonth, incomeYear],
  );
  const viewsSeries = useMemo(() => {
    // Daily chapter views are not stored — show unlock/sale counts as activity proxy on the views chart.
    const base = seriesFor(viewsGrain, viewsMonth, viewsYear, () => 1);
    if (viewsGrain === 'day' && base.total === 0 && kpi.views > 0) {
      // Keep chart readable: put lifetime views only in KPI; chart stays empty until daily data exists.
      return base;
    }
    return base;
  }, [sales, viewsGrain, viewsMonth, viewsYear, kpi.views]);

  const chapterOptions = useMemo(() => ([
    { value: 'all', label: 'ทุกตอน' },
    ...chapters.map((c) => ({
      value: c.id,
      label: `ตอนที่ ${c.number} — ${c.title}`,
    })),
  ]), [chapters]);

  const filteredSales = useMemo(() => {
    const q = buyerQ.trim().toLowerCase();
    return sales.filter((s) => {
      if (chapterFilter !== 'all' && s.chapter_id !== chapterFilter) return false;
      if (!inDateRange(s.created_at, dateRange)) return false;
      if (!q) return true;
      return `${s.buyer_name} ${s.chapter_title} ${s.chapter_number}`.toLowerCase().includes(q);
    });
  }, [sales, buyerQ, chapterFilter, dateRange]);

  const histSize = Number(histPageSize) || 10;
  const histPages = Math.max(1, Math.ceil(filteredSales.length / histSize));
  const histSafe = Math.min(histPage, histPages);
  const histRows = filteredSales.slice((histSafe - 1) * histSize, histSafe * histSize);

  useEffect(() => { setHistPage(1); }, [buyerQ, chapterFilter, dateRange, histPageSize]);

  // No per-day bookshelf history for writers yet — show zero series; total uses current bookmark count.
  const bmSeries = useMemo(
    () => emptySeries(bmGrain, bmMonth, bmYear),
    [bmGrain, bmMonth, bmYear],
  );
  const scoreSeries = useMemo(() => {
    const base = emptySeries(scoreGrain, scoreMonth, scoreYear);
    // No daily score history yet — keep a flat line at current score (including 0.00).
    const flat = kpi.score;
    return {
      values: base.values.map(() => flat),
      labels: base.labels,
      total: flat,
    };
  }, [scoreGrain, scoreMonth, scoreYear, kpi.score]);

  const incomeAvg = incomeSeries.values.length
    ? incomeSeries.total / incomeSeries.values.filter((v) => v > 0).length || incomeSeries.total / incomeSeries.values.length
    : 0;
  const viewsAvg = viewsSeries.values.length
    ? viewsSeries.total / Math.max(1, viewsSeries.values.filter((v) => v > 0).length || viewsSeries.values.length)
    : 0;
  const bmAvg = 0;
  const scoreAvg = kpi.score;

  return (
    <div className="ww-overview ww-ov">
      <section className="ww-ov-kpis-panel">
        <div className="ww-ov-kpis">
          {([
            { key: 'views', label: 'ยอดวิว', value: kpi.views.toLocaleString(), icon: <IconEye size={18} />, tone: 'blue' },
            { key: 'bm', label: 'บันทึก', value: kpi.bookmarks.toLocaleString(), icon: <IconBookmark size={18} />, tone: 'orange' },
            { key: 'score', label: 'คะแนน', value: kpi.score.toFixed(2), icon: <IconStar size={18} />, tone: 'yellow' },
            { key: 'ch', label: 'จำนวนตอน', value: kpi.chapters.toLocaleString(), icon: <IconBook size={18} />, tone: 'violet' },
            { key: 'like', label: 'ถูกใจ', value: kpi.likes.toLocaleString(), icon: <IconThumbsUp size={18} />, tone: 'green' },
            { key: 'dislike', label: 'ไม่ถูกใจ', value: kpi.dislikes.toLocaleString(), icon: <IconThumbsDown size={18} />, tone: 'rose' },
            { key: 'sales', label: 'ยอดขาย', value: <CoinAmount value={kpi.sales} size={16} />, icon: <IconTrend size={18} />, tone: 'green' },
            { key: 'income', label: 'รายได้', value: <CoinAmount value={kpi.income} size={16} />, icon: <IconCash size={18} />, tone: 'teal' },
            { key: 'buyers', label: 'จำนวนผู้ซื้อ', value: kpi.buyers.toLocaleString(), icon: <IconCart size={18} />, tone: 'blue' },
          ] as const).map((item) => (
            <div key={item.key} className={`ww-ov-kpi tone-${item.tone}`}>
              <span className="ww-ov-kpi-ic">{item.icon}</span>
              <div>
                <span className="muted">{item.label}</span>
                <strong>{item.value}</strong>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="ww-ov-charts">
        <ChartCard
          title="รายได้"
          icon={<IconCash size={22} />}
          accent="#3ecf8e"
          grain={incomeGrain}
          onGrain={setIncomeGrain}
          month={incomeMonth}
          year={incomeYear}
          onMonth={setIncomeMonth}
          onYear={setIncomeYear}
          yearOptions={yearOptions}
          totalLabel={<CoinAmount value={incomeSeries.total} size={14} />}
          avgLabel={<CoinAmount value={Number(incomeAvg.toFixed(2))} size={14} />}
          values={incomeSeries.values}
          labels={incomeSeries.labels}
        />
        <ChartCard
          title="ยอดวิว"
          icon={<IconEye size={22} />}
          accent="#5b8cff"
          grain={viewsGrain}
          onGrain={setViewsGrain}
          month={viewsMonth}
          year={viewsYear}
          onMonth={setViewsMonth}
          onYear={setViewsYear}
          yearOptions={yearOptions}
          totalLabel={<span>{viewsSeries.total.toLocaleString()}</span>}
          avgLabel={<span>{viewsAvg.toFixed(2)}</span>}
          values={viewsSeries.values}
          labels={viewsSeries.labels}
        />
        <ChartCard
          title="บันทึก"
          icon={<IconBookmark size={22} />}
          accent="#f5a524"
          grain={bmGrain}
          onGrain={setBmGrain}
          month={bmMonth}
          year={bmYear}
          onMonth={setBmMonth}
          onYear={setBmYear}
          yearOptions={yearOptions}
          totalLabel={<span>{kpi.bookmarks.toLocaleString()}</span>}
          avgLabel={<span>{bmAvg.toFixed(2)}</span>}
          values={bmSeries.values}
          labels={bmSeries.labels}
        />
        <ChartCard
          title="คะแนน"
          icon={<IconStar size={22} />}
          accent="#9b7bff"
          grain={scoreGrain}
          onGrain={setScoreGrain}
          month={scoreMonth}
          year={scoreYear}
          onMonth={setScoreMonth}
          onYear={setScoreYear}
          yearOptions={yearOptions}
          totalLabel={<span>{scoreSeries.total.toFixed(2)}</span>}
          avgLabel={<span>{scoreAvg.toFixed(2)}</span>}
          values={scoreSeries.values}
          labels={scoreSeries.labels}
        />
      </div>

      <section className="ww-ov-history">
        <h2>ประวัติการซื้อ</h2>
        <div className="ww-ov-hist-tools">
          <SearchInput
            size="sm"
            value={buyerQ}
            onChange={(e) => setBuyerQ(e.target.value)}
            onClear={() => setBuyerQ('')}
            placeholder="ค้นหาชื่อผู้ซื้อ..."
            aria-label="ค้นหาชื่อผู้ซื้อ"
            shellClassName="ww-ov-hist-search"
          />
          <Select
            size="sm"
            value={chapterFilter}
            onChange={setChapterFilter}
            options={chapterOptions}
            aria-label="กรองตอน"
          />
          <DateRangePicker
            value={dateRange}
            onChange={setDateRange}
            triggerClassName="ww-ov-hist-range"
            aria-label="ช่วงวันที่"
          />
          {(dateRange.from || dateRange.to) && (
            <button
              type="button"
              className="ww-ov-hist-clear-date"
              onClick={() => setDateRange({ from: null, to: null })}
              aria-label="ล้างช่วงวันที่"
            >
              <IconX size={14} />
              <span>ล้างวันที่</span>
            </button>
          )}
        </div>

        <div className="ww-ov-hist-table-wrap">
          <table className="ww-ov-hist-table">
            <thead>
              <tr>
                <th>ผู้ซื้อ</th>
                <th>ตอนที่</th>
                <th>เหรียญ</th>
                <th>วันที่</th>
              </tr>
            </thead>
            <tbody>
              {histRows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link
                      to={buyerProfilePath(row)}
                      className="ww-ov-buyer"
                      title={`ดูโปรไฟล์ ${row.buyer_name}`}
                    >
                      <UserAvatar name={row.buyer_name} size={36} />
                      <div>
                        <strong>{row.buyer_name}</strong>
                        <span>{buyerHandle(row.buyer_name)}</span>
                      </div>
                    </Link>
                  </td>
                  <td>ตอนที่ {row.chapter_number} - {row.chapter_title}</td>
                  <td>
                    <span className="ww-ov-coin">
                      <IconCoin size={14} />
                      {row.sale_amount.toLocaleString()}
                    </span>
                  </td>
                  <td>{formatSaleStamp(row.created_at)}</td>
                </tr>
              ))}
              {!histRows.length && (
                <tr>
                  <td colSpan={4} className="ww-ov-hist-empty">ยังไม่มีประวัติการซื้อ</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <footer className="ww-ov-hist-foot">
          <span className="ww-ov-hist-count">
            แสดง {histRows.length} จาก {filteredSales.length.toLocaleString()} รายการ
          </span>
          <div className="ww-ov-hist-pager">
            <button
              type="button"
              className="ww-ov-hist-nav"
              disabled={histSafe <= 1}
              onClick={() => setHistPage((p) => Math.max(1, p - 1))}
            >
              ก่อนหน้า
            </button>
            {histPageItems(histSafe, histPages).map((item, i) => (
              item === '…' ? (
                <span key={`e-${i}`} className="ww-ov-hist-ellipsis">…</span>
              ) : (
                <button
                  key={item}
                  type="button"
                  className={`ww-ov-hist-page${item === histSafe ? ' on' : ''}`}
                  aria-current={item === histSafe ? 'page' : undefined}
                  onClick={() => setHistPage(item)}
                >
                  {item}
                </button>
              )
            ))}
            <button
              type="button"
              className="ww-ov-hist-nav"
              disabled={histSafe >= histPages}
              onClick={() => setHistPage((p) => Math.min(histPages, p + 1))}
            >
              <span>ถัดไป</span>
              <IconChevronRight size={14} />
            </button>
            <Select
              size="sm"
              value={histPageSize}
              onChange={setHistPageSize}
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
    </div>
  );
}
