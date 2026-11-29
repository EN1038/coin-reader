import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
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
  IconTrophy,
  IconUser,
  IconX,
  IconZap,
} from './icons';
import { PRODUCT_NAME } from '../lib/brand';
import { BrandLogo } from './BrandAssets';
import { Cover } from './CoverCard';
import { AdultNavToggle } from './AdultNavToggle';
import { ThemeToggle } from './ThemeToggle';
import { UserAvatar } from './UserAvatar';
import { useAdultCatalog } from '../context/AdultCatalogContext';
import { useApp } from '../context/AppContext';
import { READER_KIND, relativeTime } from '../lib/format';
import { api } from '../lib/supabase';
import type { AppNotification, Category, Work } from '../lib/types';

type NavItem = {
  to: string;
  label: string;
  end?: boolean;
  icon: ReactNode;
  activeWhen?: (pathname: string, search: string) => boolean;
};

const LINKS: NavItem[] = [
  {
    to: '/ranking',
    label: 'อันดับ',
    icon: <IconTrophy size={16} className="desk-nav-ic" />,
  },
  {
    to: '/discover?sort=updated',
    label: 'อัปเดตล่าสุด',
    icon: <IconZap size={16} className="desk-nav-ic" />,
    activeWhen: (pathname, search) =>
      pathname.startsWith('/discover') && new URLSearchParams(search).get('sort') === 'updated',
  },
  {
    to: '/library',
    label: 'คอลเลกชัน',
    icon: <IconShelf size={16} className="desk-nav-ic" />,
  },
];

export function ReaderHeader() {
  const nav = useNavigate();
  const location = useLocation();
  const { user } = useApp();
  const { revision: adultRevision } = useAdultCatalog();
  const [q, setQ] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchHits, setSearchHits] = useState<Work[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const catsRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchReqRef = useRef(0);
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
  const catsActive =
    location.pathname.startsWith('/discover') &&
    new URLSearchParams(location.search).get('sort') !== 'updated';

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
    setSearchOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!catsOpen) return;
    function onDoc(e: MouseEvent) {
      if (!catsRef.current?.contains(e.target as Node)) setCatsOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setCatsOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [catsOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const t = window.setTimeout(() => searchInputRef.current?.focus(), 40);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSearchOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) {
      setSearchHits([]);
      setSearchBusy(false);
      return;
    }
    const query = q.trim();
    if (query.length < 1) {
      setSearchHits([]);
      setSearchBusy(false);
      return;
    }
    const reqId = ++searchReqRef.current;
    setSearchBusy(true);
    const t = window.setTimeout(() => {
      api
        .listWorks({ q: query, kind: READER_KIND, sort: 'views' })
        .then((list) => {
          if (reqId !== searchReqRef.current) return;
          setSearchHits(list.slice(0, 8));
          setSearchBusy(false);
        })
        .catch(() => {
          if (reqId !== searchReqRef.current) return;
          setSearchHits([]);
          setSearchBusy(false);
        });
    }, 180);
    return () => {
      window.clearTimeout(t);
    };
  }, [q, searchOpen, adultRevision]);

  function openSearch() {
    setCatsOpen(false);
    setNotifyOpen(false);
    setSearchOpen(true);
  }

  function closeSearch() {
    setSearchOpen(false);
    setSearchHits([]);
    setSearchBusy(false);
  }

  function onSearch(e: FormEvent) {
    e.preventDefault();
    const query = q.trim();
    closeSearch();
    nav(query ? `/discover?q=${encodeURIComponent(query)}` : '/discover');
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
          <button
            type="button"
            className="icon-btn header-search-btn"
            aria-label="ค้นหา"
            aria-expanded={searchOpen}
            aria-haspopup="dialog"
            onClick={openSearch}
          >
            <IconSearch size={20} />
          </button>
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

      {searchOpen && (
        <div
          className="search-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="ค้นหา"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeSearch();
          }}
        >
          <form className="search-overlay-panel" onSubmit={onSearch}>
            <div className="search-overlay-field">
              <IconSearch size={22} className="search-overlay-ic" />
              <input
                ref={searchInputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ค้นหาชื่อเรื่อง, Creator, แท็ก..."
                aria-label="ค้นหาชื่อเรื่อง Creator หรือแท็ก"
                aria-autocomplete="list"
                aria-controls="search-overlay-results"
                autoComplete="off"
              />
              <button
                type="button"
                className="search-overlay-close"
                aria-label="ปิดการค้นหา"
                onClick={closeSearch}
              >
                <IconX size={18} />
              </button>
            </div>
            {q.trim() ? (
              <div className="search-overlay-suggest" id="search-overlay-results" role="listbox" aria-label="ผลลัพธ์ที่ตรงกัน">
                {searchBusy && searchHits.length === 0 ? (
                  <p className="search-overlay-suggest-empty">กำลังค้นหา…</p>
                ) : searchHits.length === 0 ? (
                  <p className="search-overlay-suggest-empty">ไม่พบชื่อเรื่องที่ตรงกัน</p>
                ) : (
                  <ul className="search-overlay-hits">
                    {searchHits.map((w) => (
                      <li key={w.id} role="option">
                        <Link
                          to={`/works/${w.slug}`}
                          className="search-overlay-hit"
                          onClick={closeSearch}
                        >
                          <Cover work={w} className="search-overlay-hit-cover" />
                          <span className="search-overlay-hit-meta">
                            <span className="search-overlay-hit-title">{w.title}</span>
                            <span className="search-overlay-hit-by">{w.author_name}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <button type="submit" className="search-overlay-all">
                  ดูผลลัพธ์ทั้งหมด{q.trim() ? ` สำหรับ “${q.trim()}”` : ''}
                </button>
              </div>
            ) : (
              <p className="search-overlay-hint">กด Enter เพื่อค้นหา · Esc เพื่อปิด</p>
            )}
          </form>
        </div>
      )}
    </header>
  );
}
