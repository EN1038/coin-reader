import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { AdminChartCard, AdminViewsBars } from '../../components/AdminDashChart';
import { PillMenu } from '../../components/PillMenu';
import { PageLoading } from '../../components/PageLoading';
import { api, isMockMode } from '../../lib/supabase';
import type { AdminDashboardDay, AdminDashboardStats } from '../../lib/api';
import type { CategoryIconKey } from '../../lib/types';
import { CategoryIcon, IconCoin, IconTrend } from '../../components/icons';
import { errMessage, useApp } from '../../context/AppContext';
import { useSiteAsset } from '../../context/SiteAssetsContext';
import { mockDb } from '../../lib/mock/store';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';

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
    out.push({ day: fmt.format(d), topup: 0, gmv: 0, unlocks: 0 });
  }
  return out;
}

function dayTick(isoDay: string) {
  const parts = isoDay.split('-');
  if (parts.length !== 3) return isoDay;
  return `${Number(parts[2])}/${Number(parts[1])}`;
}

export function AdminDashboard() {
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const goldIcon = useSiteAsset('currency_gold');
  const diamondIcon = useSiteAsset('currency_diamond');
  const [dash, setDash] = useState<AdminDashboardStats>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [catOpen, setCatOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [iconKey, setIconKey] = useState<CategoryIconKey>('book');
  const [topupRange, setTopupRange] = useState<7 | 14 | 30>(30);
  const [gmvRange, setGmvRange] = useState<7 | 14 | 30>(30);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        if (api.adminDashboardStats) {
          const s = await api.adminDashboardStats();
          if (cancelled) return;
          setDash({
            ...s,
            series_30d: s.series_30d?.length ? s.series_30d : emptySeries(30),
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
        });
      } catch (e) {
        if (!cancelled) {
          setDash({ ...EMPTY, series_30d: emptySeries(30) });
          toast.error(errMessage(e));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [useMock]);

  const series = dash.series_30d?.length ? dash.series_30d : emptySeries(30);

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
      toast.error(errMessage(err));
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

      <div className="admin-section-h" style={{ marginTop: 0 }}>กระแสเหรียญในระบบ</div>
      <div className="stat-grid admin-stat-4">
        <Stat
          label="Gold หมุนเวียน"
          value={dash.gold_in_circulation ?? dash.gold_liability}
          icon={goldIcon}
          sub="ยอดใน wallet นักอ่านตอนนี้"
        />
        <Stat
          label="Diamond หมุนเวียน"
          value={dash.diamond_in_circulation ?? dash.diamond_outstanding}
          icon={diamondIcon}
          sub="ค้างจ่าย Creator (ยังไม่ถอน)"
        />
        <Stat label="เติมวันนี้" value={dash.topup_today} icon={goldIcon} />
        <Stat
          label="GMV วันนี้"
          value={dash.gmv_today}
          icon={goldIcon}
          sub={`สะสม ${(dash.lifetime_gmv ?? 0).toLocaleString('th-TH')} G`}
        />
      </div>

      <div className="admin-section-h">กำไรค่าคอม</div>
      <div className="stat-grid admin-stat-4">
        <Stat
          label="ฝั่งเติม (฿ สมมติ)"
          value={`${(dash.topup_margin_assumed_thb ?? 0).toLocaleString('th-TH')} ฿`}
          sub={`จาก ${(dash.topup_cycles_completed ?? 0).toLocaleString('th-TH')} รอบหลอด · PG สมมติ ${(dash.topup_pg_fee_assumed_thb ?? 0).toLocaleString('th-TH')} ฿`}
        />
        <Stat
          label="ฝั่งปลดล็อก / ทิป (D)"
          value={dash.commission_spend ?? 0}
          icon={diamondIcon}
          sub="ค่าคอมหักตอนใช้ Gold"
        />
        <Stat
          label="ฝั่งถอน (D)"
          value={dash.commission_payout_fees ?? 0}
          icon={diamondIcon}
          sub="ค่าธรรมเนียมเกินโควต้าถอน"
        />
        <Stat
          label="รวมฝั่งถอน/ใช้จ่าย (D)"
          value={dash.commission_withdraw_side ?? ((dash.commission_spend ?? 0) + (dash.commission_payout_fees ?? 0))}
          icon={diamondIcon}
          sub={`platform_revenue ${(dash.platform_revenue_total ?? 0).toLocaleString('th-TH')} D`}
        />
      </div>
      <p className="muted" style={{ fontSize: 12, margin: '0 0 14px', lineHeight: 1.45 }}>
        ฝั่งเติมใช้มาร์จิ้นสมมติต่อรอบหลอด (ตั้งที่หน้า{' '}
        <Link to="/admin/topup-cycle">หลอดโบนัสเติม</Link>
        ) · ฝั่งถอนรวมค่าคอมปลดล็อก/ทิป + ค่าธรรมเนียมถอน
      </p>

      <div className="admin-dash-charts">
        <AdminChartCard
          title="เติม Gold"
          subtitle="กระแสเข้า wallet (admin / promo / เช็คอิน…)"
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
