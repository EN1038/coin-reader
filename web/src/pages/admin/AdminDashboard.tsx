import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import {
  AdminChartCard,
  AdminViewsBars,
  type AdminChartGrain,
} from '../../components/AdminDashChart';
import { PillMenu } from '../../components/PillMenu';
import { PageLoading } from '../../components/PageLoading';
import { api, isMockMode } from '../../lib/supabase';
import type {
  AdminDashboardDay, AdminDashboardMonth, AdminDashboardStats, AdminFreeCoinSummary,
} from '../../lib/api';
import type { CategoryIconKey } from '../../lib/types';
import { CategoryIcon, IconCoin, IconDiamond, IconTrend, IconCash } from '../../components/icons';
import { useApp } from '../../context/AppContext';
import { useSiteAsset } from '../../context/SiteAssetsContext';
import { mockDb } from '../../lib/mock/store';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { notifyError } from '../../lib/errors';

const ICON_KEYS: CategoryIconKey[] = ['book', 'zap', 'sparkles', 'heart', 'ghost', 'masks', 'rocket', 'search'];

function Stat({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon?: string;
}) {
  return (
    <div className="card stat">
      <div className="lbl" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {icon && <img src={icon} alt="" width={14} height={14} />}
        {label}
      </div>
      <div className="val">{typeof value === 'number' ? value.toLocaleString('th-TH') : value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

const EMPTY: AdminDashboardStats = {
  gold_liability: 0,
  diamond_outstanding: 0,
  gold_in_circulation: 0,
  diamond_in_circulation: 0,
  platform_revenue_total: 0,
  commission_spend: 0,
  commission_payout_fees: 0,
  commission_withdraw_side: 0,
  lifetime_gmv: 0,
  topup_cycles_completed: 0,
  topup_margin_assumed_thb: 0,
  topup_pg_fee_assumed_thb: 0,
  topup_paid_thb_total: 0,
  topup_paid_gold_total: 0,
  topup_paid_thb_today: 0,
  topup_today: 0,
  gmv_today: 0,
  works_published: 0,
  works_total: 0,
  chapters_published: 0,
  views_total: 0,
  categories_active: 0,
  authors_pending: 0,
  payouts_pending: 0,
  reports_open: 0,
  takedowns_open: 0,
  recent: [],
  top_works: [],
  series_30d: [],
  series_90d: [],
  series_12m: [],
};

function emptySeries(days = 30): AdminDashboardDay[] {
  const out: AdminDashboardDay[] = [];
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const base = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(base);
    d.setDate(d.getDate() - i);
    out.push({
      day: fmt.format(d),
      topup: 0,
      gmv: 0,
      unlocks: 0,
      paid_thb: 0,
      commission: 0,
      payout_fees: 0,
      commission_total: 0,
    });
  }
  return out;
}

function emptyMonths(count = 12): AdminDashboardMonth[] {
  const out: AdminDashboardMonth[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push({
      month,
      topup: 0,
      gmv: 0,
      unlocks: 0,
      paid_thb: 0,
      commission: 0,
      payout_fees: 0,
      commission_total: 0,
    });
  }
  return out;
}

function dayTick(isoDay: string) {
  const parts = isoDay.split('-');
  if (parts.length !== 3) return isoDay;
  return `${Number(parts[2])}/${Number(parts[1])}`;
}

function monthTick(ym: string) {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  return `${Number(parts[1])}/${parts[0].slice(2)}`;
}

export function AdminDashboard() {
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const goldIcon = useSiteAsset('currency_gold');
  const diamondIcon = useSiteAsset('currency_diamond');
  const [dash, setDash] = useState<AdminDashboardStats>(EMPTY);
  const [free, setFree] = useState<AdminFreeCoinSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [catOpen, setCatOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [iconKey, setIconKey] = useState<CategoryIconKey>('book');
  const [topupRange, setTopupRange] = useState(30);
  const [gmvRange, setGmvRange] = useState(30);
  const [econGrain, setEconGrain] = useState<AdminChartGrain>('day');
  const [paidRange, setPaidRange] = useState(30);
  const [commRange, setCommRange] = useState(30);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        if (api.adminDashboardStats) {
          const s = await api.adminDashboardStats();
          if (cancelled) return;
          const days90 = s.series_90d?.length
            ? s.series_90d
            : s.series_30d?.length
              ? s.series_30d
              : emptySeries(90);
          setDash({
            ...s,
            series_30d: s.series_30d?.length ? s.series_30d : days90.slice(-30),
            series_90d: days90,
            series_12m: s.series_12m?.length ? s.series_12m : emptyMonths(12),
          });
          return;
        }
        const summary = useMock ? mockDb.adminSummary() : null;
        if (cancelled) return;
        setDash({
          ...EMPTY,
          gold_liability: summary?.gold_liability ?? 0,
          diamond_outstanding: summary?.diamond_outstanding ?? 0,
          topup_today: summary?.topup_today ?? 0,
          gmv_today: summary?.gmv_today ?? 0,
          works_published: summary?.works_published ?? 0,
          works_total: summary?.works_total ?? 0,
          chapters_published: summary?.chapters_published ?? 0,
          views_total: summary?.views_total ?? 0,
          categories_active: summary?.categories_active ?? 0,
          authors_pending: summary?.authors_pending ?? 0,
          payouts_pending: summary?.payouts_pending ?? 0,
          reports_open: summary?.reports_open ?? 0,
          takedowns_open: summary?.takedowns_open ?? 0,
          series_30d: emptySeries(30),
          series_90d: emptySeries(90),
          series_12m: emptyMonths(12),
        });
      } catch (e) {
        if (!cancelled) {
          setDash({
            ...EMPTY,
            series_30d: emptySeries(30),
            series_90d: emptySeries(90),
            series_12m: emptyMonths(12),
          });
          notifyError(e);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [useMock]);

  useEffect(() => {
    if (!api.adminFreeCoinSummary) return;
    let cancelled = false;
    api.adminFreeCoinSummary()
      .then((s) => { if (!cancelled) setFree(s); })
      .catch(() => { if (!cancelled) setFree(null); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setPaidRange(econGrain === 'month' ? 6 : 30);
    setCommRange(econGrain === 'month' ? 6 : 30);
  }, [econGrain]);

  const series = dash.series_30d?.length ? dash.series_30d : emptySeries(30);
  const series90 = dash.series_90d?.length ? dash.series_90d : series;
  const series12 = dash.series_12m?.length ? dash.series_12m : emptyMonths(12);

  const topupSlice = useMemo(() => series.slice(-topupRange), [series, topupRange]);
  const gmvSlice = useMemo(() => series.slice(-gmvRange), [series, gmvRange]);

  const topupValues = topupSlice.map((d) => d.topup);
  const topupLabels = topupSlice.map((d) => dayTick(d.day));
  const gmvValues = gmvSlice.map((d) => d.gmv);
  const gmvLabels = gmvSlice.map((d) => dayTick(d.day));

  const topupTotal = topupValues.reduce((a, b) => a + b, 0);
  const gmvTotal = gmvValues.reduce((a, b) => a + b, 0);
  const topupAvg = topupValues.length ? topupTotal / topupValues.length : 0;
  const gmvAvg = gmvValues.length ? gmvTotal / gmvValues.length : 0;

  const paidSlice = useMemo(() => {
    if (econGrain === 'month') return series12.slice(-paidRange);
    return series90.slice(-paidRange);
  }, [econGrain, series12, series90, paidRange]);

  const commSlice = useMemo(() => {
    if (econGrain === 'month') return series12.slice(-commRange);
    return series90.slice(-commRange);
  }, [econGrain, series12, series90, commRange]);

  function pointLabel(d: AdminDashboardDay | AdminDashboardMonth) {
    if ('day' in d && d.day) return dayTick(d.day);
    if ('month' in d && d.month) return monthTick(d.month);
    return '—';
  }

  const paidValues = paidSlice.map((d) => Number(d.paid_thb ?? 0));
  const paidLabels = paidSlice.map(pointLabel);
  const paidTotal = paidValues.reduce((a, b) => a + b, 0);
  const paidAvg = paidValues.length ? paidTotal / paidValues.length : 0;

  const commValues = commSlice.map((d) => Number(d.commission_total ?? ((d.commission ?? 0) + (d.payout_fees ?? 0))));
  const commLabels = commSlice.map(pointLabel);
  const commTotal = commValues.reduce((a, b) => a + b, 0);
  const commAvg = commValues.length ? commTotal / commValues.length : 0;

  const todos = [
    { to: '/admin/users', label: 'เติม Gold', n: 0 },
    { to: '/admin/authors', label: 'คิวอนุมัติ Creator', n: dash.authors_pending },
    { to: '/admin/tiers', label: 'ระดับสมาชิก Creator', n: 0 },
    { to: '/admin/payouts', label: 'ถอน Diamond รอตรวจ', n: dash.payouts_pending },
    { to: '/admin/reports', label: 'รายงานรอตรวจ', n: dash.reports_open },
    { to: '/admin/takedowns', label: 'Takedown เปิด', n: dash.takedowns_open },
  ];

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.upsertCategory({
        name: name.trim(),
        slug: slug.trim() || name.trim(),
        icon_key: iconKey,
        sort_order: 99,
        active: true,
      });
      setCatOpen(false);
      setName('');
      setSlug('');
      setIconKey('book');
      toast.ok('สร้างหมวดแล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <PageLoading label="กำลังโหลดแดชบอร์ด…" />;
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="Dashboard"
        desc={useMock ? 'ภาพรวม mock · กราฟจาก ledger จำลอง' : 'ภาพรวมจาก Supabase · กราฟรายวันจริง'}
        action={
          <button type="button" className="btn btn-primary" onClick={() => setCatOpen(true)}>
            + สร้างหมวด
          </button>
        }
      />

      <div className="admin-section-h" style={{ marginTop: 0 }}>เศรษฐกิจ (สำคัญ)</div>
      <div className="stat-grid admin-stat-4">
        <Stat
          label="ยอดลูกค้าเติมเข้า"
          value={`${(dash.topup_paid_thb_total ?? 0).toLocaleString('th-TH')} ฿`}
          sub={`วันนี้ ${(dash.topup_paid_thb_today ?? 0).toLocaleString('th-TH')} ฿ · Stripe สำเร็จเท่านั้น · Gold จ่าย ${(dash.topup_paid_gold_total ?? 0).toLocaleString('th-TH')}`}
        />
        <Stat
          label="Gold ทั้งหมดในระบบ"
          value={dash.gold_in_circulation ?? dash.gold_liability}
          icon={goldIcon}
          sub="ยอดใน wallet นักอ่านตอนนี้"
        />
        <Stat
          label="Diamond ทั้งหมดในระบบ"
          value={dash.diamond_in_circulation ?? dash.diamond_outstanding}
          icon={diamondIcon}
          sub="ค้างจ่าย Creator (ยังไม่ถอน)"
        />
        <Stat
          label="ค่าคอมที่หักเข้าแพลตฟอร์ม"
          value={dash.commission_withdraw_side ?? ((dash.commission_spend ?? 0) + (dash.commission_payout_fees ?? 0))}
          icon={diamondIcon}
          sub={`ปลดล็อก/ทิป ${(dash.commission_spend ?? 0).toLocaleString('th-TH')} D · ถอนเกินลิมิต ${(dash.commission_payout_fees ?? 0).toLocaleString('th-TH')} D`}
        />
      </div>

      {free && (
        <>
          <div className="admin-section-h row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
            <span>เหรียญฟรี (แยกจากการเงินหลัก · ไม่นับเป็นกำไร)</span>
            <Link to="/admin/free-coins" className="btn btn-ghost btn-sm">ดูรายละเอียด / ประวัติผู้ใช้</Link>
          </div>
          <div className="stat-grid admin-stat-4">
            <Stat
              label="แจกเหรียญฟรีไปแล้ว"
              value={`${free.granted_total.toLocaleString('th-TH')} G`}
              sub={`${free.granted_users.toLocaleString('th-TH')} คน · หมดอายุ ${free.expiry_days} วันหลังได้รับ`}
            />
            <Stat
              label="ลูกค้าใช้เหรียญฟรีแล้ว"
              value={`${free.spent_total.toLocaleString('th-TH')} G`}
              sub={`${free.spent_users.toLocaleString('th-TH')} คน · ${free.spent_count.toLocaleString('th-TH')} รายการ · หมดอายุไป ${free.expired_total.toLocaleString('th-TH')} G · คงเหลือ ${free.outstanding_total.toLocaleString('th-TH')} G`}
            />
            <Stat
              label="ต้นทุนจ่ายครีเอเตอร์ (หักจากกำไร)"
              value={`${free.creator_cost_total.toLocaleString('th-TH')} D`}
              icon={diamondIcon}
              sub="Diamond ที่ครีเอเตอร์ได้จากเหรียญฟรี = เงินจริงที่ต้องจ่าย"
            />
            <Stat
              label="กำไรหลังหักต้นทุนเหรียญฟรี"
              value={`${free.profit_after_free_cost.toLocaleString('th-TH')}`}
              icon={diamondIcon}
              sub={`platform_revenue ${free.platform_revenue_total.toLocaleString('th-TH')} − ต้นทุนครีเอเตอร์ ${free.creator_cost_total.toLocaleString('th-TH')} · ค่าคอมเหรียญฟรี ${free.fee_not_counted_total.toLocaleString('th-TH')} ไม่ถูกนับเป็นรายได้`}
            />
          </div>
        </>
      )}

      <div className="admin-dash-charts">
        <AdminChartCard
          title="ยอดเติมเงินลูกค้า"
          subtitle="Stripe PromptPay สำเร็จ (฿)"
          icon={<IconCash size={18} />}
          accent="var(--ok, #2f9e68)"
          total={paidTotal}
          avg={paidAvg}
          grain={econGrain}
          onGrain={setEconGrain}
          range={paidRange}
          onRange={setPaidRange}
          dayRanges={[7, 14, 30, 90]}
          monthRanges={[3, 6, 12]}
          values={paidValues}
          labels={paidLabels}
          metric="เติม ฿"
          totalSuffix="฿"
        />
        <AdminChartCard
          title="ค่าคอมแพลตฟอร์ม"
          subtitle="ปลดล็อก/ทิป + ค่าธรรมเนียมถอนเกินลิมิต (D)"
          icon={<IconDiamond size={18} />}
          accent="var(--primary)"
          total={commTotal}
          avg={commAvg}
          grain={econGrain}
          onGrain={setEconGrain}
          range={commRange}
          onRange={setCommRange}
          dayRanges={[7, 14, 30, 90]}
          monthRanges={[3, 6, 12]}
          values={commValues}
          labels={commLabels}
          metric="ค่าคอม D"
          totalSuffix="D"
        />
      </div>

      <div className="admin-section-h">กระแสเหรียญวันนี้</div>
      <div className="stat-grid admin-stat-4">
        <Stat label="เติม Gold วันนี้" value={dash.topup_today} icon={goldIcon} sub="รวม Stripe / admin / promo" />
        <Stat
          label="GMV วันนี้"
          value={dash.gmv_today}
          icon={goldIcon}
          sub={`สะสม ${(dash.lifetime_gmv ?? 0).toLocaleString('th-TH')} G`}
        />
        <Stat
          label="มาร์จิ้นหลอด (฿ สมมติ)"
          value={`${(dash.topup_margin_assumed_thb ?? 0).toLocaleString('th-TH')} ฿`}
          sub={`จาก ${(dash.topup_cycles_completed ?? 0).toLocaleString('th-TH')} รอบ · ดูที่หน้า หลอดโบนัสเติม`}
        />
        <Stat
          label="platform_revenue"
          value={dash.platform_revenue_total ?? 0}
          icon={diamondIcon}
          sub="ผลรวม ledger ฝั่งแพลตฟอร์ม"
        />
      </div>

      <div className="admin-dash-charts">
        <AdminChartCard
          title="เติม Gold"
          subtitle="กระแสเข้า wallet (Stripe / admin / promo…)"
          icon={<IconCoin size={18} />}
          accent="var(--accent-coin, #F5B942)"
          total={topupTotal}
          avg={topupAvg}
          range={topupRange}
          onRange={setTopupRange}
          values={topupValues}
          labels={topupLabels}
          metric="เติม Gold"
        />
        <AdminChartCard
          title="GMV"
          subtitle="ปลดล็อกตอน / เรื่อง + ทิป"
          icon={<IconTrend size={18} />}
          accent="var(--primary)"
          total={gmvTotal}
          avg={gmvAvg}
          range={gmvRange}
          onRange={setGmvRange}
          values={gmvValues}
          labels={gmvLabels}
          metric="GMV"
        />
      </div>

      <div className="admin-dash-grid">
        <div>
          <div className="admin-section-h">การใช้งาน</div>
          <div className="stat-grid admin-stat-4">
            <Stat label="เรื่องเผยแพร่" value={dash.works_published} sub={`ทั้งหมด ${dash.works_total}`} />
            <Stat label="ตอนเผยแพร่" value={dash.chapters_published} />
            <Stat label="วิวรวม" value={dash.views_total} />
            <Stat label="หมวดที่เปิด" value={dash.categories_active} />
          </div>

          <div className="admin-section-h">ต้องทำวันนี้</div>
          <div className="admin-todo">
            {todos.map((t) => (
              <Link key={t.to} to={t.to} className={t.n ? undefined : 'is-clear'}>
                <span>{t.label}</span>
                <span className="n">{t.n}</span>
              </Link>
            ))}
          </div>
        </div>

        <div className="admin-dash-side">
          <div className="admin-panel">
            <div className="admin-panel-h">
              <span>เรื่องยอดวิวสูง</span>
              <Link to="/admin/works">จัดการ</Link>
            </div>
            <div className="admin-panel-pad">
              <AdminViewsBars items={dash.top_works} />
            </div>
          </div>

          <div className="admin-panel">
            <div className="admin-panel-h">
              <span>ธุรกรรมล่าสุด</span>
              <Link to="/admin/ledger">ดูทั้งหมด</Link>
            </div>
            <ul className="admin-feed">
              {dash.recent.map((e) => (
                <li key={e.id}>
                  <div>
                    <strong>{e.label}</strong>
                    <span className="muted">{e.kind} · {new Date(e.created_at).toLocaleString('th-TH')}</span>
                  </div>
                  <em style={{ color: e.amount >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                    {e.amount >= 0 ? '+' : ''}{e.amount}
                  </em>
                </li>
              ))}
              {!dash.recent.length && <li className="muted">ยังไม่มีรายการ</li>}
            </ul>
          </div>

          <div className="admin-panel">
            <div className="admin-panel-h"><span>ทางลัด</span></div>
            <div className="admin-quick">
              <Link className="btn btn-ghost btn-sm" to="/admin/users">ผู้ใช้ / เติม Gold</Link>
              <Link className="btn btn-ghost btn-sm" to="/admin/authors">จัดการ Creator</Link>
              <Link className="btn btn-ghost btn-sm" to="/admin/payouts">ถอนเงิน</Link>
              <Link className="btn btn-ghost btn-sm" to="/admin/works">ผลงาน</Link>
            </div>
          </div>
        </div>
      </div>

      <AdminModal open={catOpen} title="สร้างหมวดหมู่" onClose={() => setCatOpen(false)}>
        <form className="admin-modal-form" onSubmit={createCategory}>
          <label className="field">
            <span>ชื่อที่แสดง</span>
            <TextInput
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="ชื่อหมวดหมู่"
            />
          </label>
          <label className="field">
            <span>Slug</span>
            <TextInput
              value={slug}
              placeholder="auto จากชื่อได้"
              onChange={(e) => setSlug(e.target.value)}
              aria-label="slug หมวดหมู่"
            />
          </label>
          <div className="field">
            <span>ไอคอน</span>
            <div className="admin-modal-row">
              <PillMenu
                value={iconKey}
                options={ICON_KEYS.map((k) => ({
                  value: k,
                  label: k,
                  icon: <CategoryIcon name={k} size={15} />,
                }))}
                onChange={setIconKey}
                ariaLabel="เลือกไอคอน"
              />
              <span className="admin-cat-preview"><CategoryIcon name={iconKey} size={22} /></span>
            </div>
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setCatOpen(false)}>ยกเลิก</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? '…' : 'บันทึก'}</button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}

