import { useEffect, useRef, useState } from 'react';
import { trimmedObjectUrlFromImageUrl } from '../lib/optimizeImage';
import { COVER_DEFAULT } from '../lib/brand';

/** Pages ahead of the active viewport that still get decode/trim. */
const PRELOAD_ROOT_MARGIN = '0px 0px 300% 0px';

/**
 * One strip frame: crops near-white PDF page margins so stacked pages don't show seams.
 * Decode/trim runs only when the page is near the viewport (IO + ~2–3 screens ahead).
 */
export function MangaStripPage({
  url,
  pageNumber,
}: {
  url: string;
  pageNumber: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const trimmedForUrlRef = useRef<string | null>(null);
  const [src, setSrc] = useState(url);
  const [nearViewport, setNearViewport] = useState(pageNumber <= 3);

  useEffect(() => {
    setSrc(url);
    trimmedForUrlRef.current = null;
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, [url]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setNearViewport(true);
          }
        }
      },
      { root: null, rootMargin: PRELOAD_ROOT_MARGIN, threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!nearViewport) return;
    if (trimmedForUrlRef.current === url) return;

    let alive = true;
    void (async () => {
      try {
        const next = await trimmedObjectUrlFromImageUrl(url);
        if (!alive) {
          if (next) URL.revokeObjectURL(next);
          return;
        }
        if (!next) {
          trimmedForUrlRef.current = url;
          return;
        }
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = next;
        trimmedForUrlRef.current = url;
        setSrc(next);
      } catch {
        /* keep original signed URL */
        if (alive) trimmedForUrlRef.current = url;
      }
    })();

    return () => {
      alive = false;
    };
  }, [nearViewport, url]);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  return (
    <div ref={wrapRef} className="manga-strip-page-wrap">
      <img
        src={src}
        alt=""
        className="manga-strip-page"
        data-page={pageNumber}
        draggable={false}
        decoding="async"
        /* Keep signed URL as src for all pages so strip height settles without CLS;
           expensive bleed-trim runs only when nearViewport (IO + rootMargin). */
        onError={(e) => {
          const el = e.currentTarget;
          if (el.dataset.fallback === '1') return;
          el.dataset.fallback = '1';
          el.src = COVER_DEFAULT;
        }}
      />
    </div>
  );
}
