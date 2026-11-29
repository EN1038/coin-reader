import { useEffect, useRef } from 'react';
import { api } from '../lib/supabase';

type Signal = 'open' | 'progress' | 'threshold' | 'hide' | 'resume';

/**
 * Lightweight qualified-read reporter:
 * - one "open/resume" ping after content loads
 * - one ping when crossing the configured client threshold
 * - one final ping on hide/unmount
 *
 * The backend remains the source of truth for qualification rules.
 */
export function useQualifiedReadReporter(
  chapterId: string | undefined,
  enabled: boolean,
  threshold: number,
) {
  const sentOpen = useRef(false);
  const sentThreshold = useRef(false);
  const lastSent = useRef(0);

  useEffect(() => {
    if (!enabled || !chapterId || !api.reportQualifiedReadProgress) return;
    const targetChapterId = chapterId;
    sentOpen.current = false;
    sentThreshold.current = false;
    lastSent.current = 0;

    function report(progress: number, signal: Signal) {
      const clamped = Math.min(0.99, Math.max(0, progress));
      if (signal === 'progress' && Math.abs(clamped - lastSent.current) < 0.1) return;
      if (signal === 'open' && sentOpen.current) return;
      if (signal === 'threshold' && sentThreshold.current) return;
      if (signal === 'open') sentOpen.current = true;
      if (signal === 'threshold') sentThreshold.current = true;
      lastSent.current = clamped;
      void api.reportQualifiedReadProgress?.(targetChapterId, clamped, signal).catch(() => undefined);
    }

    report(0.05, 'open');

    let timer: ReturnType<typeof setTimeout> | undefined;

    function currentProgress() {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max <= 0) return 0.05;
      return window.scrollY / max;
    }

    function onScroll() {
      const pos = currentProgress();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        report(pos, pos >= threshold ? 'threshold' : 'progress');
      }, 700);
    }

    function onHide() {
      report(currentProgress(), 'hide');
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibilityChange);

    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') onHide();
      else report(currentProgress(), 'resume');
    }

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      onHide();
    };
  }, [chapterId, enabled, threshold]);
}
