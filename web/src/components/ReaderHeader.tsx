import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { CoinPill } from './CoinPill';
import {
  CategoryIcon,
  IconBell,
  IconChevronDown,
  IconFolder,
  IconHome,
  IconPlus,
  IconSearch,
  IconShelf,
  IconUser,
} from './icons';
import { PRODUCT_NAME } from '../lib/brand';
import { BrandLogo } from './BrandAssets';
import { AdultNavToggle } from './AdultNavToggle';
import { ThemeToggle } from './ThemeToggle';
import { UserAvatar } from './UserAvatar';
import { useAdultCatalog } from '../context/AdultCatalogContext';
import { useApp } from '../context/AppContext';
import { relativeTime } from '../lib/format';
import { api } from '../lib/supabase';
import type { AppNotification, Category } from '../lib/types';

type NavItem = {
  to: string;
  label: string;
  end?: boolean;
  icon: ReactNode;
  activeWhen?: (pathname: string, search: string) => boolean;
};

const LINKS: NavItem[] = [
  {
    to: '/library',
    label: 'คอลเลกชัน',
    icon: <IconShelf size={16} className="desk-nav-ic" />,
  },
];

export function ReaderHeader() {
  const location = useLocation();
  const { user } = useApp();
  const { revision: adultRevision } = useAdultCatalog();
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const catsRef = useRef<HTMLDivElement>(null);
  const unread = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    if (!user || !api.listNotifications) {
      setNotifications([]);
      return;
    }
    let cancelled = false;
    api.listNotifications(20)
      .then((list) => {
        if (!cancelled) setNotifications(list);
      })
      .catch(() => {
        if (!cancelled) setNotifications([]);
      });
    return () => { cancelled = true; };
  }, [user]);

  const catParam = new URLSearchParams(location.search).get('category') || '';
  const catsActive = location.pathname.startsWith('/discover');

  useEffect(() => {
    let alive = true;
    api.listCategories(true)
      .then((list) => {
        if (alive) setCategories(list);
      })
      .catch(() => {
        if (alive) setCategories([]);
      });
    return () => {
      alive = false;
    };
  }, [adultRevision]);

  useEffect(() => {
    setCatsOpen(false);
    setNotifyOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!catsOpen) return;
    function onDoc(e: MouseEvent) {
      if (!catsRef.current?.contains(e.target as Node)) setCatsOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [catsOpen]);

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link to="/" className="brand-mark" aria-label={PRODUCT_NAME}>
          <BrandLogo variant="topbar" size="md" className="header-logo" />
        </Link>

        <nav className="desk-nav" aria-label="หลัก">
          <NavLink
            to="/"
            end
            className={({ isActive }) => (isActive ? 'on' : undefined)}
          >
            <IconHome size={16} className="desk-nav-ic" />
            <span>หน้าแรก</span>
          </NavLink>

          <div className={`desk-nav-dd${catsOpen ? ' open' : ''}`} ref={catsRef}>
            <button
              type="button"
              className={`desk-nav-trigger${catsActive ? ' on' : ''}`}
              aria-expanded={catsOpen}
              aria-haspopup="menu"
              onClick={() => {
                setNotifyOpen(false);
                setCatsOpen((v) => !v);
              }}
            >
              <IconFolder size={16} className="desk-nav-ic" />
              <span>หมวดหมู่</span>
              <IconChevronDown size={14} className="desk-nav-chevron" />
            </button>
            {catsOpen && (
              <div className="desk-nav-menu" role="menu" aria-label="หมวดหมู่">
                <Link
                  to="/discover"
                  role="menuitem"
                  className={!catParam ? 'on' : undefined}
                  onClick={() => setCatsOpen(false)}
                >
                  <IconFolder size={15} className="desk-nav-menu-ic" />
                  ทั้งหมด
                </Link>
                {categories.map((cat) => (
                  <Link
                    key={cat.id}
                    to={`/discover?category=${encodeURIComponent(cat.name)}`}
                    role="menuitem"
                    className={catParam === cat.name ? 'on' : undefined}
                    onClick={() => setCatsOpen(false)}
                  >
                    <CategoryIcon name={cat.icon_key} size={15} className="desk-nav-menu-ic" />
                    {cat.name}
                  </Link>
                ))}
              </div>
            )}
          </div>

          {LINKS.map((l) => (
            <NavLink
              key={l.label}
              to={l.to}
              end={l.end}
              className={({ isActive }) => {
                const on = l.activeWhen
                  ? l.activeWhen(location.pathname, location.search)
                  : isActive;
                return on ? 'on' : undefined;
              }}
            >
              {l.icon}
              <span>{l.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="header-tools">
          <Link
            to="/discover"
            className="icon-btn header-search-btn"
            aria-label="ค้นหา"
            onClick={() => {
              setCatsOpen(false);
              setNotifyOpen(false);
            }}
          >
            <IconSearch size={20} />
          </Link>
          {user && (
            <div className="notify-wrap">
              <button
                type="button"
                className="icon-btn header-tool-btn"
                aria-label="การแจ้งเตือน"
                aria-expanded={notifyOpen}
                onClick={() => {
                  setCatsOpen(false);
                  const next = !notifyOpen;
                  setNotifyOpen(next);
                  if (next && api.markNotificationsRead) {
                    void api.markNotificationsRead()
                      .then(() => {
                        setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
                      })
                      .catch(() => undefined);
                  }
                }}
              >
                <IconBell size={20} />
                {unread > 0 && <span className="notify-dot" aria-hidden>{unread > 9 ? '9+' : unread}</span>}
              </button>
              {notifyOpen && (
                <div className="notify-pop" role="dialog" aria-label="การแจ้งเตือน">
                  {notifications.length ? (
                    <ul className="notify-list">
                      {notifications.slice(0, 8).map((n) => (
                        <li key={n.id}>
                          <strong>{n.title}</strong>
                          <p>{n.body}</p>
                          <span>{relativeTime(n.created_at)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>ยังไม่มีการแจ้งเตือนใหม่</p>
                  )}
                  <Link to="/discover" onClick={() => setNotifyOpen(false)}>ไปค้นพบเรื่อง</Link>
                </div>
              )}
            </div>
          )}
          <ThemeToggle compact />
          <AdultNavToggle />
          {user ? (
            <>
              <div className="header-coin-card">
                <CoinPill />
                <Link to="/wallet/topup" className="header-coin-topup" aria-label="เติมเหรียญ">
                  <IconPlus size={16} />
                </Link>
              </div>
              <Link to="/me" className="avatar-btn" aria-label="โปรไฟล์">
                {user ? (
                  <UserAvatar name={user.display_name} src={user.avatar_url} className="avatar-btn-img" />
                ) : (
                  <IconUser size={16} />
                )}
              </Link>
            </>
          ) : (
            <Link to="/auth/login" className="btn btn-primary btn-sm topup-link header-login">
              เข้าสู่ระบบ
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
