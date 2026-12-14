import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useApp } from '../../context/AppContext';
import { MockBanner } from '../../components/MockBanner';
import { PRODUCT_NAME } from '../../lib/brand';
import { BrandMascot } from '../../components/BrandAssets';
import { mockDb } from '../../lib/mock/store';
import { profilePathFor } from '../../lib/profileSlug';
import { api } from '../../lib/supabase';
import { ThemeToggle } from '../../components/ThemeToggle';
import { PageLoading } from '../../components/PageLoading';
import { Topbar } from '../../components/Topbar';
import {
  IconBack,
  IconBook,
  IconClock,
  IconCoin,
  IconMail,
  IconLine,
  IconDiamond,
  IconFolder,
  IconGhost,
  IconHome,
  IconImage,
  IconScales,
  IconSearch,
  IconThumbsUp,
  IconUser,
} from '../../components/icons';

type NavItem = {
  to: string;
  end?: boolean;
  label: string;
  icon: ReactNode;
  badgeKey?: 'authors' | 'payouts' | 'reports' | 'takedowns';
};

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'ภาพรวม',
    items: [
      { to: '/admin', end: true, label: 'Dashboard', icon: <IconHome size={16} /> },
      { to: '/admin/activity', label: 'บันทึกอัปเดต', icon: <IconClock size={16} /> },
      { to: '/admin/creator-news', label: 'ข่าวสาร Creator', icon: <IconMail size={16} /> },
    ],
  },
  {
    title: 'เนื้อหา',
    items: [
      { to: '/admin/works', label: 'ผลงาน', icon: <IconBook size={16} /> },
      { to: '/admin/work-types', label: 'ประเภทผลงาน', icon: <IconBook size={16} /> },
      { to: '/admin/categories', label: 'หมวดหมู่', icon: <IconFolder size={16} /> },
      { to: '/admin/banners', label: 'แบนเนอร์', icon: <IconThumbsUp size={16} /> },
      { to: '/admin/assets', label: 'ภาพเริ่มต้น', icon: <IconSearch size={16} /> },
      { to: '/admin/legal', label: 'นโยบาย / Legal', icon: <IconScales size={16} /> },
      { to: '/admin/contact', label: 'ช่องทางติดต่อ', icon: <IconMail size={16} /> },
      // TWILIGHT_COLLECTION_HIDDEN — Twilight Collection suite not ready for ops use
      // { to: '/admin/collection', label: 'Twilight Collection', icon: <IconFolder size={16} /> },
      // { to: '/admin/achievements', label: 'ความสำเร็จ', icon: <IconTrophy size={16} /> },
      // { to: '/admin/creator-rewards', label: 'Creator Rewards', icon: <IconTrophy size={16} /> },
      // { to: '/admin/events', label: 'Events', icon: <IconTrophy size={16} /> },
      // { to: '/admin/identity', label: 'Identity & Wrapped', icon: <IconUser size={16} /> },
    ],
  },
  {
    title: 'คน',
    items: [
      { to: '/admin/users', label: 'จัดการผู้ใช้', icon: <IconCoin size={16} /> },
      { to: '/admin/gold-codes', label: 'โค้ดแจก Gold', icon: <IconCoin size={16} /> },
      { to: '/admin/authors', label: 'จัดการ Creator', icon: <IconUser size={16} />, badgeKey: 'authors' },
      { to: '/admin/tiers', label: 'ระดับ Creator', icon: <IconDiamond size={16} /> },
    ],
  },
  {
    title: 'เงิน',
    items: [
      { to: '/admin/coin-packs', label: 'แพ็กเกจเติม Gold', icon: <IconCoin size={16} /> },
      { to: '/admin/topup-cycle', label: 'หลอดโบนัสเติม', icon: <IconCoin size={16} /> },
      { to: '/admin/ledger', label: 'ธุรกรรม Gold', icon: <IconCoin size={16} /> },
      { to: '/admin/payouts', label: 'ถอน Diamond', icon: <IconDiamond size={16} />, badgeKey: 'payouts' },
      { to: '/admin/refunds', label: 'คืนเงิน', icon: <IconThumbsUp size={16} /> },
      { to: '/admin/topup-slips', label: 'สลิปเติมเงิน', icon: <IconImage size={16} /> },
      { to: '/admin/free-coins', label: 'เหรียญฟรี', icon: <IconCoin size={16} /> },
      { to: '/admin/emails', label: 'เมลแจ้งเตือน', icon: <IconMail size={16} /> },
      { to: '/admin/line', label: 'LINE OA', icon: <IconLine size={16} /> },
    ],
  },
  {
    title: 'ความปลอดภัย',
    items: [
      { to: '/admin/comments', label: 'ลบ/ปิดคอมเมนต์', icon: <IconThumbsUp size={16} /> },
      { to: '/admin/reports', label: 'รายงาน', icon: <IconSearch size={16} />, badgeKey: 'reports' },
      { to: '/admin/takedowns', label: 'Takedown', icon: <IconGhost size={16} />, badgeKey: 'takedowns' },
    ],
  },
];

export function AdminLayout() {
  const { user, isMock, loading: authLoading } = useApp();
  const loc = useLocation();
  const [adminOk, setAdminOk] = useState<boolean | null>(isMock ? true : null);
  const [pendingAuthors, setPendingAuthors] = useState(0);
  const [reportsOpen, setReportsOpen] = useState(0);
  const [takedownsOpen, setTakedownsOpen] = useState(0);
  const [payoutsPending, setPayoutsPending] = useState(0);

  useEffect(() => {
    if (!user) {
      setAdminOk(null);
      return;
    }
    if (isMock) {
      setAdminOk(true);
      const s = mockDb.adminSummary();
      setPendingAuthors(s.authors_pending);
      setReportsOpen(s.reports_open);
      setTakedownsOpen(s.takedowns_open);
      setPayoutsPending(s.payouts_pending);
      return;
    }
    let cancelled = false;
    (async () => {
      const ok = await api.isAdmin().catch(() => false);
      if (cancelled) return;
      setAdminOk(ok);
      if (ok) {
        const [authors, mod, payouts] = await Promise.all([
          api.listAuthors('pending').catch(() => []),
          api.adminModerationCounts?.().catch(() => ({ reports_open: 0, takedowns_open: 0 }))
            ?? Promise.resolve({ reports_open: 0, takedowns_open: 0 }),
          api.listPayouts?.('pending').catch(() => []) ?? Promise.resolve([]),
        ]);
        if (cancelled) return;
        setPendingAuthors(authors.length);
        setReportsOpen(mod.reports_open);
        setTakedownsOpen(mod.takedowns_open);
        setPayoutsPending(payouts.length);
      }
    })();
    return () => { cancelled = true; };
  }, [user, isMock, loc.pathname]);

  const badges = {
    authors: pendingAuthors,
    payouts: payoutsPending,
    reports: reportsOpen,
    takedowns: takedownsOpen,
  };

  if (authLoading) return <PageLoading variant="full" label="กำลังตรวจสอบเซสชัน…" />;

  if (!user) {
    return (
      <div className="desk-wrap">
        <Topbar title="โซนแอดมิน" back="/" showCoin={false} />
        <div className="card pad" style={{ maxWidth: 420, margin: '40px auto' }}>
          <h1 style={{ fontSize: 18, marginBottom: 8 }}>โซนแอดมิน</h1>
          <p className="muted" style={{ marginBottom: 16 }}>เข้าสู่ระบบด้วยบัญชีแอดมิน</p>
          <Link className="btn btn-primary btn-block" to={`/auth/login?next=${encodeURIComponent(loc.pathname)}`}>
            เข้าสู่ระบบ
          </Link>
        </div>
      </div>
    );
  }

  if (adminOk === null) {
    return (
      <div className="desk-wrap">
        <Topbar title="โซนแอดมิน" back={profilePathFor(user)} showCoin={false} />
        <div className="card pad muted" style={{ maxWidth: 420, margin: '40px auto' }}>กำลังตรวจสิทธิ์แอดมิน…</div>
      </div>
    );
  }

  if (!adminOk) {
    return (
      <div className="desk-wrap">
        <Topbar title="โซนแอดมิน" back={profilePathFor(user)} showCoin={false} />
        <div className="card pad" style={{ maxWidth: 420, margin: '40px auto' }}>
          <h1 style={{ fontSize: 18, marginBottom: 8 }}>ไม่มีสิทธิ์แอดมิน</h1>
          <p className="muted" style={{ marginBottom: 16 }}>บัญชีนี้ไม่อยู่ใน app_admins</p>
          <Link className="btn btn-ghost btn-block" to="/me">กลับบัญชีของฉัน</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="desk-wrap creator-shell admin-shell">
      <aside className="creator-side">
        <div className="creator-side-brand">
          <BrandMascot size="sm" className="creator-side-mascot" alt={PRODUCT_NAME} />
          <div>
            <strong>ADMIN</strong>
            <span>{PRODUCT_NAME}</span>
          </div>
        </div>
        <nav className="creator-nav" aria-label="เมนูแอดมิน">
          {NAV_GROUPS.map((g) => (
            <div key={g.title} className="creator-nav-group">
              <div className="creator-nav-label">{g.title}</div>
              {g.items.map((n) => {
                const count = n.badgeKey ? badges[n.badgeKey] : 0;
                return (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    end={n.end}
                    className={({ isActive }) => `creator-nav-link${isActive ? ' on' : ''}`}
                  >
                    <span className="creator-nav-ic">{n.icon}</span>
                    <span className="creator-nav-text">{n.label}</span>
                    {count > 0 && <span className="admin-nav-badge">{count}</span>}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="creator-side-foot">
          <Link to={profilePathFor(user)} className="creator-side-exit">
            <IconBack size={16} />
            <span>กลับผู้อ่าน</span>
          </Link>
        </div>
      </aside>
      <div className="creator-main">
        <header className="creator-top">
          <div>
            <div className="desk-brand">แอดมิน CMS</div>
            <div className="muted" style={{ fontSize: 12 }}>{user.email}{isMock ? ' · mock (local)' : ' · live'}</div>
          </div>
          <div className="creator-top-actions">
            <ThemeToggle compact />
            <Link to="/admin/categories" className="btn btn-ghost btn-sm">หมวดหมู่</Link>
            <Link to="/admin/works" className="btn btn-primary btn-sm">ผลงาน</Link>
          </div>
        </header>
        {isMock && (
          <div className="creator-banner-wrap">
            <MockBanner>mock admin · ไม่ใช่ authorization จริง · บัญชีใดก็เปิดได้เมื่อล็อกอิน</MockBanner>
          </div>
        )}
        <div className="creator-body admin-body">
          <Suspense fallback={<PageLoading variant="inline" />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
