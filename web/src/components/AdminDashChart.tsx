import { useState, type ReactNode } from 'react';

function formatChartValue(n: number) {
  if (Number.isInteger(n)) return n.toLocaleString('th-TH');
  return n.toLocaleString('th-TH', { maximumFractionDigits: 1 });
}

/** Interactive area/line chart — same visual language as Creator overview charts */
export function AdminLineChart({
  values,
  labels,
  color,
  metric,
  emptyHint = 'ยังไม่มีข้อมูลในช่วงนี้',
}: {
  values: number[];
  labels: string[];
  color: string;
  metric: string;
  emptyHint?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const w = 560;
  const h = 200;
  const padX = 12;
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
  const gridYs = Array.from({ length: 5 }, (_, i) => chartTop + (chartH * i) / 4);
  const fillId = `adminFill-${metric.replace(/[^a-zA-Z0-9]/g, '') || 'm'}`;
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

  if (!values.length) {
    return <div className="ww-ov-chart-empty">{emptyHint}</div>;
  }

  return (
    <div className="ww-ov-chart-plot">
      <svg
        className="ww-ov-chart-svg"
        viewBox={`0 0 ${w} ${viewH}`}
        role="img"
        aria-label={metric}
        onMouseMove={(e) => setHover(nearestIndex(e.clientX, e.currentTarget))}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) setHover(nearestIndex(t.clientX, e.currentTarget));
        }}
      >
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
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
          <span>{metric} · {seriesLabels[hover]}</span>
        </div>
      )}
    </div>
  );
}

export function AdminChartCard({
  title,
  subtitle,
  icon,
  accent,
  total,
  avg,
  range,
  onRange,
  values,
  labels,
  metric,
}: {
  title: string;
  subtitle?: string;
  icon: ReactNode;
  accent: string;
  total: number;
  avg: number;
  range: 7 | 14 | 30;
  onRange: (n: 7 | 14 | 30) => void;
  values: number[];
  labels: string[];
  metric: string;
}) {
  return (
    <section className="ww-ov-chart-card admin-dash-chart" style={{ ['--ov-accent' as string]: accent }}>
      <header className="ww-ov-chart-head">
        <div className="ww-ov-chart-title">
          <span className="ww-ov-chart-ic" style={{ color: accent }}>{icon}</span>
          <div>
            <strong>{title}</strong>
            {subtitle && <span className="muted">{subtitle}</span>}
          </div>
        </div>
        <div className="ww-ov-chart-sums" style={{ color: accent }}>
          <div className="ww-ov-chart-sum">
            <span className="ww-ov-chart-sum-lbl">รวม</span>
            <span className="ww-ov-chart-sum-val">{formatChartValue(total)}</span>
          </div>
          <div className="ww-ov-chart-sum">
            <span className="ww-ov-chart-sum-lbl">เฉลี่ย/วัน</span>
            <span className="ww-ov-chart-sum-val">{formatChartValue(avg)}</span>
          </div>
        </div>
      </header>
      <div className="ww-ov-chart-tools">
        <div className="ww-ov-grain" role="group" aria-label="ช่วงกราฟ">
          {([7, 14, 30] as const).map((n) => (
            <button
              key={n}
              type="button"
              className={range === n ? 'on' : ''}
              onClick={() => onRange(n)}
            >
              {n} วัน
            </button>
          ))}
        </div>
      </div>
      <AdminLineChart values={values} labels={labels} color={accent} metric={metric} />
    </section>
  );
}

export function AdminViewsBars({
  items,
}: {
  items: { id: string; title: string; views: number; category?: string }[];
}) {
  const max = Math.max(1, ...items.map((i) => i.views));
  if (!items.length) {
    return <div className="ww-ov-chart-empty">ยังไม่มีผลงาน</div>;
  }
  return (
    <div className="admin-views-bars" role="list">
      {items.map((w, i) => (
        <div key={w.id} className="admin-views-bar" role="listitem">
          <div className="admin-views-bar-meta">
            <span className="admin-views-bar-rank">{i + 1}</span>
            <div className="admin-views-bar-copy">
              <strong title={w.title}>{w.title}</strong>
              {w.category ? <span className="muted">{w.category}</span> : null}
            </div>
            <em>{w.views.toLocaleString('th-TH')}</em>
          </div>
          <div className="admin-views-bar-track" aria-hidden>
            <div
              className="admin-views-bar-fill"
              style={{ width: `${Math.max(4, (w.views / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
