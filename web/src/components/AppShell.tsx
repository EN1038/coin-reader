import { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { PageLoading } from './PageLoading';
import { BottomNav } from './BottomNav';
import { ReaderAnnouncementHost } from './ReaderAnnouncementHost';
import { InstallAppPrompt } from './InstallAppPrompt';
import { ReaderHeader } from './ReaderHeader';
import { ScrollToTopButton } from './ScrollToTopButton';
import { useScrollChrome } from '../hooks/useScrollChrome';

/** Hide main chrome entirely (reader / auth / desks). */
const HIDE_CHROME = [/^\/read\//, /^\/auth\//, /^\/writer/, /^\/admin/];

/** Pages that render their own Topbar — avoid stacking with ReaderHeader. */
const PAGE_TOPBAR = [
  /^\/auth\//,
  /^\/legal\//,
  /^\/help/,
  /^\/me\/settings/,
  /^\/wallet/,
];

  const REVEAL_SEL = [
  '.cm-section',
  '.cm-panel',
  '.cm-hero',
  '.cm-layout > *',
  '.page-head',
  '.card',
  '.rank-board',
  '.rank-preview',
  '.work-grid',
  '.series-layout',
  '.series-info',
  '.profile-hero',
  '.profile-body',
  '.author-page-hero',
  '.wallet-bal-card',
  '.wallet-ledger',
  '.cm-detail-hero',
  '.cm-detail-body > *',
].join(',');

/** Homepage V7 manages its own reveal flags — skip AppShell opacity gate. */
function shouldSkipReveal(el: Element) {
  return Boolean(el.closest('.home-v7'));
}

export function AppShell() {
  const { pathname } = useLocation();
  const hideChrome = HIDE_CHROME.some((re) => re.test(pathname));
  const hideMainHeader = hideChrome || PAGE_TOPBAR.some((re) => re.test(pathname));
  const showBottomNav = !hideChrome;
  const contentRef = useRef<HTMLDivElement>(null);
  const { chromeHidden, showScrollTop } = useScrollChrome(!hideChrome || !hideMainHeader);

  useEffect(() => {
    const root = contentRef.current;
    if (!root) return undefined;
    // Auth screens are short-lived and must never sit at opacity:0 if the
    // intersection observer misses (looked like a black blank page on reset).
    if (hideChrome) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    const nodes = [...root.querySelectorAll(REVEAL_SEL)].filter(
      (el) =>
        el instanceof HTMLElement
        && !el.classList.contains('is-revealed')
        && !shouldSkipReveal(el),
    );
    if (!nodes.length) return undefined;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('is-revealed');
          io.unobserve(entry.target);
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -6% 0px' },
    );

    for (const node of nodes) {
      node.classList.add('motion-reveal');
      io.observe(node);
    }

    // If already in view on mount, reveal immediately on next frame
    const raf = window.requestAnimationFrame(() => {
      for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.92 && rect.bottom > 0) {
          node.classList.add('is-revealed');
          io.unobserve(node);
        }
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [pathname, hideChrome]);

  const shellClass = [
    'app-shell',
    showBottomNav ? 'has-nav' : '',
    !hideMainHeader ? 'has-site-header' : '',
    chromeHidden && (!hideMainHeader || showBottomNav) ? 'chrome-away' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={shellClass}>
      <div className="page-bg" aria-hidden />
      {!hideMainHeader && <ReaderHeader />}
      <div className="content" ref={contentRef}>
        <div key={pathname} className="page-motion">
          {/* Lazy route chunks load here so the header/nav stay on screen */}
          <Suspense fallback={<PageLoading label="กำลังโหลด…" />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
      {showBottomNav && <BottomNav />}
      <InstallAppPrompt />
      <ScrollToTopButton visible={showScrollTop} />
      <ReaderAnnouncementHost />
    </div>
  );
}
