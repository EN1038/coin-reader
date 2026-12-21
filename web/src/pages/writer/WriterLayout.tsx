import { Link, NavLink, Outlet, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../../context/AppContext';
import { MockBanner } from '../../components/MockBanner';
import { PRODUCT_NAME } from '../../lib/brand';
import { BrandLogo, BrandMascot } from '../../components/BrandAssets';
import {
  IconBack,
  IconBell,
  IconBook,
  // TWILIGHT_COLLECTION_HIDDEN — restore with /writer/yearly nav
  // IconCalendar,
  IconChevronsUpDown,
  IconDiamond,
  IconFlag,
  IconHome,
  IconLogOut,
  IconMore,
  IconScales,
  IconSparkles,
  IconSettings,
  IconThumbsUp,
  IconTrophy,
  IconUser,
  IconX,
} from '../../components/icons';
import { PageLoading } from '../../components/PageLoading';
import { Portal } from '../../components/Portal';
import { ThemeToggle } from '../../components/ThemeToggle';
import { Topbar } from '../../components/Topbar';
import { UserAvatar } from '../../components/UserAvatar';
import { CoinAmount } from '../../components/CoinAmount';
import { profilePathFor } from '../../lib/profileSlug';
import { api } from '../../lib/supabase';
import type { AuthorRecord } from '../../lib/types';
import { notifyError } from '../../lib/errors';

const CREATOR_BRAND = 'Stock Comic Creator';

type NavItem = {
  to: string;
  end?: boolean;
  label: string;
  shortLabel?: string;
  icon: ReactNode;
};

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'เมนูหลัก',
    items: [
      { to: '/writer', end: true, label: 'แดชบอร์ด', icon: <IconHome size={16} /> },
      { to: '/writer/news', label: 'ข่าวสาร Creator', icon: <IconBell size={16} /> },
      { to: '/writer/learn', label: 'เรียนรู้', icon: <IconSparkles size={16} /> },
      { to: '/writer/works', label: 'เนื้อหา', icon: <IconBook size={16} /> },
      { to: '/writer/commission', label: 'อัตราส่วนแบ่ง', shortLabel: 'ส่วนแบ่ง', icon: <IconTrophy size={16} /> },
      { to: '/writer/payout', label: 'ถอนเงิน', icon: <IconDiamond size={16} /> },
    ],
  },
  {
    title: 'การจัดการ',
    items: [
      { to: '/writer/reports', label: 'รายงาน', icon: <IconFlag size={16} /> },
      { to: '/writer/comments', label: 'คอมเมนต์', icon: <IconThumbsUp size={16} /> },
      // TWILIGHT_COLLECTION_HIDDEN — collection features not ready for access
      // { to: '/writer/stats', label: 'สถิติ Creator', shortLabel: 'สถิติ', icon: <IconTrophy size={16} /> },
      // { to: '/writer/rewards', label: 'ของขวัญแฟนคลับ', shortLabel: 'ของขวัญ', icon: <IconTrophy size={16} /> },
      // { to: '/writer/identity', label: 'Identity Card', shortLabel: 'Identity', icon: <IconUser size={16} /> },
      // TWILIGHT_COLLECTION_HIDDEN
      // { to: '/writer/yearly', label: 'สรุปรายปี', icon: <IconCalendar size={16} /> },
      { to: '/writer/notifications', label: 'การแจ้งเตือน', shortLabel: 'แจ้งเตือน', icon: <IconBell size={16} /> },
    ],
  },
  {
    title: 'อื่นๆ',
    items: [
      { to: '/writer/terms', label: 'ระเบียบและข้อบังคับ', shortLabel: 'ระเบียบและข้อบังคับ', icon: <IconScales size={16} /> },
    ],
  },
];

const MOBILE_PRIMARY: NavItem[] = [
  { to: '/writer', end: true, label: 'แดชบอร์ด', icon: <IconHome size={20} /> },
  { to: '/writer/works', label: 'เนื้อหา', icon: <IconBook size={20} /> },
  { to: '/writer/commission', label: 'ส่วนแบ่ง', icon: <IconTrophy size={20} /> },
  { to: '/writer/payout', label: 'ถอนเงิน', icon: <IconDiamond size={20} /> },
];

const MOBILE_MORE: NavItem[] = [
  { to: '/writer/news', label: 'ข่าวสาร Creator', icon: <IconBell size={18} /> },
  { to: '/writer/learn', label: 'เรียนรู้', icon: <IconSparkles size={18} /> },
  { to: '/writer/reports', label: 'รายงาน', icon: <IconFlag size={18} /> },
  { to: '/writer/comments', label: 'คอมเมนต์', icon: <IconThumbsUp size={18} /> },
  // TWILIGHT_COLLECTION_HIDDEN
  // { to: '/writer/yearly', label: 'สรุปรายปี', icon: <IconCalendar size={18} /> },
  { to: '/writer/notifications', label: 'การแจ้งเตือน', icon: <IconBell size={18} /> },
  { to: '/writer/terms', label: 'ระเบียบและข้อบังคับ', icon: <IconScales size={18} /> },
];

const MORE_PATH_PREFIXES = MOBILE_MORE.map((n) => n.to);

const CRUMB_LABELS: Record<string, string> = {
  writer: 'Creator',
  works: 'เนื้อหา',
  new: 'สร้างเรื่อง',
  edit: 'แก้ไข',
  chapters: 'ตอน',
  payout: 'ถอนเงิน',
  commission: 'อัตราส่วนแบ่ง',
  reports: 'รายงาน',
  comments: 'คอมเมนต์',
  rewards: 'ของขวัญแฟนคลับ',
  identity: 'Identity Card',
  yearly: 'สรุปรายปี',
  notifications: 'การแจ้งเตือน',
  news: 'ข่าวสาร Creator',
  learn: 'เรียนรู้',
  terms: 'ระเบียบและข้อบังคับ',
  register: 'สมัคร',
};

function creatorCrumbs(pathname: string): { to: string; label: string }[] {
  const parts = pathname.split('/').filter(Boolean);
  const crumbs: { to: string; label: string }[] = [];
  let acc = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    acc += `/${part}`;
    const known = CRUMB_LABELS[part];
    const prev = parts[i - 1];
    let label = known;
    if (!label) {
      if (prev === 'works' && part !== 'new') label = 'รายละเอียดเรื่อง';
      else if (prev === 'chapters') label = part === 'new' ? 'ตอนใหม่' : 'แก้ไขตอน';
      else if (prev === 'learn') label = 'บทความ';
      else label = part;
    }
    crumbs.push({ to: acc, label });
  }
  return crumbs;
}

export function WriterLayout() {
  const { user, gold, diamond, isMock, logout, loading: authLoading } = useApp();
  const loc = useLocation();
  const navigate = useNavigate();
  const [author, setAuthor] = useState<AuthorRecord | null | undefined>(undefined);
  const [available, setAvailable] = useState<number | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const isRegister = loc.pathname.startsWith('/writer/register');
  const moreActive = MORE_PATH_PREFIXES.some(
    (p) => loc.pathname === p || loc.pathname.startsWith(`${p}/`),
  );

  useEffect(() => {
    if (!accountOpen) return;
    function onDoc(e: MouseEvent) {
      if (!accountRef.current?.contains(e.target as Node)) setAccountOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setAccountOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMoreOpen(false);
    }
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [moreOpen]);

  useEffect(() => {
    setAccountOpen(false);
    setMoreOpen(false);
  }, [loc.pathname]);

  useEffect(() => {
    if (!user) {
      setAuthor(null);
      return;
    }
    let cancelled = false;
    api.getMyAuthor()
      .then((a) => { if (!cancelled) setAuthor(a); })
      .catch(() => { if (!cancelled) setAuthor(null); });
    return () => { cancelled = true; };
  }, [user, loc.pathname]);

  useEffect(() => {
    if (!user || author?.status !== 'approved') {
      setAvailable(null);
      return;
    }
    let cancelled = false;
    api.myWriterFinance?.()
      .then((f) => { if (!cancelled) setAvailable(f.available); })
      .catch(() => { if (!cancelled) setAvailable(null); });
    return () => { cancelled = true; };
  }, [user, author?.status, loc.pathname]);

  const outletContext = {
    author: author ?? undefined,
    refreshAuthor: () => {
      void api.getMyAuthor().then(setAuthor);
    },
  };

  const crumbs = useMemo(() => creatorCrumbs(loc.pathname), [loc.pathname]);

  if (authLoading) return <PageLoading variant="full" label="กำลังตรวจสอบเซสชัน…" />;

  // Register uses auth-screen layout (same as login) — no desk chrome
  if (isRegister) {
    if (!user) {
      return (
        <div className="auth-screen">
          <Topbar
            title="สมัคร Creator"
            back="/"
            showCoin={false}
            transparent
            right={<ThemeToggle compact />}
          />
          <div className="pad form-narrow auth-screen-panel">
            <div className="auth-hero">
              <BrandLogo size="xl" />
              <h1 className="auth-hero-title">สมัครเป็น Creator</h1>
              <p className="auth-hero-sub">กรุณาเข้าสู่ระบบก่อนส่งใบสมัคร</p>
            </div>
            <Link
              className="btn btn-block auth-cta"
              to={`/auth/login?next=${encodeURIComponent(loc.pathname)}`}
            >
              เข้าสู่ระบบ
            </Link>
            <p className="center muted mt-4" style={{ fontSize: 14 }}>
              ยังไม่มีบัญชี?{' '}
              <Link to={`/auth/signup?next=${encodeURIComponent(loc.pathname)}`} style={{ fontWeight: 600 }}>
                สมัคร
              </Link>
            </p>
          </div>
        </div>
      );
    }
    if (author === undefined) {
      return (
        <div className="auth-screen">
          <Topbar
            title="สมัคร Creator"
            back={profilePathFor(user)}
            showCoin={false}
            transparent
            right={<ThemeToggle compact />}
          />
          <div className="pad form-narrow auth-screen-panel">
            <PageLoading label="กำลังโหลด…" />
          </div>
        </div>
      );
    }
    return <Suspense fallback={<PageLoading variant="inline" />}><Outlet context={outletContext} /></Suspense>;
  }

  if (!user) {
    return (
      <div className="desk-wrap">
        <div className="card pad" style={{ maxWidth: 420, margin: '40px auto' }}>
          <h1 style={{ fontSize: 18, marginBottom: 8 }}>โซน Creator</h1>
          <p className="muted" style={{ marginBottom: 16 }}>กรุณาเข้าสู่ระบบก่อน</p>
          <Link className="btn btn-primary btn-block" to={`/auth/login?next=${encodeURIComponent(loc.pathname)}`}>เข้าสู่ระบบ</Link>
          <Link className="btn btn-ghost btn-block mt-2" to="/me">กลับบัญชีของฉัน</Link>
        </div>
      </div>
    );
  }

  const mePath = profilePathFor(user);
  const authorReady = author !== undefined;
  const showCreatorShell = authorReady && author?.status === 'approved';
  const penName = author?.display_name || user.display_name;
  const bal = available ?? diamond;

  if (!showCreatorShell) {
    return (
      <div className="desk-wrap writer-shell">
        <Topbar title="โซน Creator" back={mePath} showCoin={false} />
        <div className="desk-body">
          {authorReady ? (
            <Suspense fallback={<PageLoading variant="inline" />}><Outlet context={outletContext} /></Suspense>
          ) : (
            <PageLoading label="กำลังโหลดโซน Creator…" />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="desk-wrap writer-shell creator-shell">
      <aside className="creator-side">
        <div className="creator-side-brand">
          <BrandMascot size="sm" className="creator-side-mascot" alt={PRODUCT_NAME} />
          <div>
            <strong>{CREATOR_BRAND}</strong>
            <span>{PRODUCT_NAME}</span>
          </div>
        </div>

        <div className="creator-balance" title="Diamond ที่ถอนได้">
          <span className="creator-balance-lbl">ยอดถอนได้</span>
          <CoinAmount value={bal} currency="diamond" size={20} />
        </div>

        <div className={`creator-account${accountOpen ? ' open' : ''}`} ref={accountRef}>
          <button
            type="button"
            className="creator-account-trigger"
            aria-expanded={accountOpen}
            aria-haspopup="menu"
            onClick={() => setAccountOpen((v) => !v)}
          >
            <UserAvatar name={penName} src={user.avatar_url} size={40} />
            <div className="creator-user-meta">
              <strong title={penName}>{penName}</strong>
              <span title={user.email || undefined}>{user.email || '—'}</span>
            </div>
            <IconChevronsUpDown size={16} className="creator-account-chevron" />
          </button>
          {accountOpen && (
            <div className="creator-account-menu" role="menu">
              <div className="creator-account-head">
                <UserAvatar name={penName} src={user.avatar_url} size={44} />
                <div className="creator-account-head-meta">
                  <strong title={penName}>{penName}</strong>
                  <span>creator</span>
                </div>
              </div>
              <div className="creator-account-bal">
                <CoinAmount value={gold} currency="gold" size={16} />
                <span className="muted">ยอด Gold</span>
              </div>
              <div className="creator-account-links">
                <Link
                  to={mePath}
                  role="menuitem"
                  className="creator-account-link"
                  onClick={() => setAccountOpen(false)}
                >
                  <IconUser size={16} />
                  <span>โปรไฟล์</span>
                </Link>
                <Link
                  to="/me/settings"
                  role="menuitem"
                  className="creator-account-link"
                  onClick={() => setAccountOpen(false)}
                >
                  <IconSettings size={16} />
                  <span>ตั้งค่า</span>
                </Link>
              </div>
              <button
                type="button"
                role="menuitem"
                className="creator-account-link creator-account-logout"
                onClick={() => {
                  void (async () => {
                    try {
                      setAccountOpen(false);
                      await logout();
                      navigate('/');
                    } catch (e) {
                      notifyError(e);
                    }
                  })();
                }}
              >
                <IconLogOut size={16} />
                <span>ออกจากระบบ</span>
              </button>
            </div>
          )}
        </div>

        <nav className="creator-nav">
          {NAV_GROUPS.map((g) => (
            <div key={g.title} className="creator-nav-group">
              <div className="creator-nav-label">{g.title}</div>
              {g.items.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.end}
                  className={({ isActive }) => `creator-nav-link${isActive ? ' on' : ''}`}
                >
                  <span className="creator-nav-ic">{n.icon}</span>
                  <span className="creator-nav-text">{n.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="creator-side-foot">
          <Link to="/" className="creator-side-exit">
            <IconBack size={16} />
            <span>กลับหน้าหลัก</span>
          </Link>
        </div>
      </aside>

      <div className="creator-main">
        <header className="creator-top">
          <nav className="creator-crumbs" aria-label="breadcrumb">
            {crumbs.map((c, i) => (
              <span key={c.to} className="creator-crumb">
                {i > 0 && <span className="creator-crumb-sep" aria-hidden>/</span>}
                {i === crumbs.length - 1 ? (
                  <span className="creator-crumb-cur">{c.label}</span>
                ) : (
                  <Link to={c.to}>{c.label}</Link>
                )}
              </span>
            ))}
          </nav>
          <div className="creator-top-actions">
            <ThemeToggle compact />
          </div>
        </header>
        {isMock && (
          <div className="creator-banner-wrap">
            <MockBanner>mock creator · ตัวเลขส่วนแบ่งเป็นตัวอย่าง</MockBanner>
          </div>
        )}
        <div className="creator-body">
          <Suspense fallback={<PageLoading variant="inline" />}><Outlet context={outletContext} /></Suspense>
        </div>
      </div>

      <nav className="creator-tabbar" aria-label="เมนู Creator">
        {MOBILE_PRIMARY.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) => `creator-tab${isActive ? ' on' : ''}`}
          >
            <span className="creator-tab-ic">{n.icon}</span>
            <span className="creator-tab-lbl">{n.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={`creator-tab creator-tab-more${moreActive || moreOpen ? ' on' : ''}`}
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          onClick={() => setMoreOpen((v) => !v)}
        >
          <span className="creator-tab-ic"><IconMore size={20} /></span>
          <span className="creator-tab-lbl">เพิ่มเติม</span>
        </button>
      </nav>

      {moreOpen && (
        <Portal>
          <div className="creator-more-root" role="presentation">
            <button
              type="button"
              className="creator-more-backdrop"
              aria-label="ปิดเมนู"
              onClick={() => setMoreOpen(false)}
            />
            <div className="creator-more-sheet" role="dialog" aria-modal="true" aria-label="เมนูเพิ่มเติม">
              <div className="creator-more-head">
                <strong>เมนูเพิ่มเติม</strong>
                <button
                  type="button"
                  className="btn btn-ghost creator-more-close"
                  aria-label="ปิด"
                  onClick={() => setMoreOpen(false)}
                >
                  <IconX size={18} />
                </button>
              </div>
              <div className="creator-more-list">
                {MOBILE_MORE.map((n) => (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    className={({ isActive }) => `creator-more-link${isActive ? ' on' : ''}`}
                    onClick={() => setMoreOpen(false)}
                  >
                    <span className="creator-more-ic">{n.icon}</span>
                    <span>{n.label}</span>
                  </NavLink>
                ))}
              </div>
              <div className="creator-more-foot">
                <ThemeToggle compact />
                <Link to="/" className="creator-more-exit" onClick={() => setMoreOpen(false)}>
                  <IconBack size={16} />
                  <span>กลับหน้าหลัก</span>
                </Link>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}

export function requireApprovedAuthor(author: AuthorRecord | undefined): ReactNode {
  if (!author) return <Navigate to="/writer/register" replace />;
  if (author.status === 'pending') {
    return (
      <div className="card">
        <h2 style={{ fontSize: 16, marginBottom: 8 }}>รอการอนุมัติ</h2>
        <p className="muted">ใบสมัครของคุณอยู่ระหว่างตรวจ · แอดมินอนุมัติได้ที่ /admin/authors</p>
        <Link to="/writer/register" className="btn btn-ghost mt-3">ดูสถานะใบสมัคร</Link>
      </div>
    );
  }
  if (author.status !== 'approved') {
    return (
      <div className="card">
        <h2 style={{ fontSize: 16, marginBottom: 8 }}>ยังใช้งานโซน Creator ไม่ได้</h2>
        <p className="muted">สถานะ: {author.status}</p>
        <Link to="/writer/register" className="btn btn-primary mt-3">ไปหน้าสมัคร</Link>
      </div>
    );
  }
  return null;
}
