import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { CoinPill } from './CoinPill';
import {
  IconBell,
  IconFolder,
  IconHome,
  IconMegaphone,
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
import { useApp } from '../context/AppContext';
import { relativeTime } from '../lib/format';
import { notificationHref } from '../lib/notifications';
import { api } from '../lib/supabase';
import type { AppNotification } from '../lib/types';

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
  {
    to: '/news',
    label: 'ประกาศ',
    icon: <IconMegaphone size={16} className="desk-nav-ic" />,
  },
];

export function ReaderHeader() {
  const location = useLocation();
  const nav = useNavigate();
  const { user } = useApp();
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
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
  }, [user, location.pathname]);

  useEffect(() => {
    setNotifyOpen(false);
  }, [location.pathname, location.search]);

  async function openNotification(n: AppNotification) {
    setNotifyOpen(false);
    const href = notificationHref(n);
    if (!n.read && api.markNotificationRead) {
      try {
        await api.markNotificationRead(n.id);
        setNotifications((prev) => prev.map((row) => (row.id === n.id ? { ...row, read: true } : row)));
      } catch {
        /* still navigate */
      }
    }
    if (href) nav(href);
    else nav('/notifications');
  }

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

          <NavLink
            to="/discover"
            className={({ isActive }) => (isActive ? 'on' : undefined)}
            onClick={() => setNotifyOpen(false)}
          >
            <IconFolder size={16} className="desk-nav-ic" />
            <span>หมวดหมู่</span>
          </NavLink>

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
            onClick={() => setNotifyOpen(false)}
          >
            <IconSearch size={20} />
          </Link>
          {user && (
            <div className="notify-wrap">
              <button
                type="button"
                className="icon-btn header-tool-btn"
                aria-label={unread ? `การแจ้งเตือน ${unread} ยังไม่อ่าน` : 'การแจ้งเตือน'}
                aria-expanded={notifyOpen}
                onClick={() => setNotifyOpen((v) => !v)}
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
                          <button
                            type="button"
                            className={`notify-list-btn${n.read ? '' : ' is-unread'}`}
                            onClick={() => void openNotification(n)}
                          >
                            <strong>{n.title}</strong>
                            <p>{n.body}</p>
                            <span>{relativeTime(n.created_at)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>ยังไม่มีการแจ้งเตือนใหม่</p>
                  )}
                  <Link to="/notifications" onClick={() => setNotifyOpen(false)}>ดูทั้งหมด</Link>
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
