import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

export type ScrollChrome = {
  /** Hide sticky header / bottom nav while scrolling down */
  chromeHidden: boolean;
  /** Show floating back-to-top control */
  showScrollTop: boolean;
};

const TOP_SHOW_Y = 520;
const CHROME_ARM_Y = 72;
const DELTA = 8;

/**
 * Scroll direction chrome + back-to-top visibility.
 * Respects prefers-reduced-motion (chrome stays visible; top button still works).
 * Resets bars visible when the route changes (incl. history back).
 */
export function useScrollChrome(enabled = true): ScrollChrome {
  const location = useLocation();
  const routeKey = `${location.pathname}${location.search}`;
  const [chromeHidden, setChromeHidden] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    // Always show header/bottom nav when landing on a page (back or forward)
    setChromeHidden(false);
    setShowScrollTop(window.scrollY > TOP_SHOW_Y);

    if (!enabled) {
      setShowScrollTop(false);
      return undefined;
    }

    let lastY = window.scrollY;
    let hidden = false;
    let topBtn = window.scrollY > TOP_SHOW_Y;
    let ticking = false;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const apply = () => {
      ticking = false;
      const y = window.scrollY;
      const dy = y - lastY;
      lastY = y;

      const nextTop = y > TOP_SHOW_Y;
      if (nextTop !== topBtn) {
        topBtn = nextTop;
        setShowScrollTop(nextTop);
      }

      if (reduce) {
        if (hidden) {
          hidden = false;
          setChromeHidden(false);
        }
        return;
      }

      let nextHidden = hidden;
      if (y < CHROME_ARM_Y) nextHidden = false;
      else if (dy > DELTA) nextHidden = true;
      else if (dy < -DELTA) nextHidden = false;

      if (nextHidden !== hidden) {
        hidden = nextHidden;
        setChromeHidden(nextHidden);
      }
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(apply);
      }
    };

    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [enabled, routeKey]);

  return { chromeHidden, showScrollTop };
}
