import { useEffect, useRef, useState } from 'react';
import { COVER_DEFAULT } from '../lib/brand';

/** Reserve space for unloaded frames so they do not all fetch at once. */
const EAGER_PAGES = 1;
/** Load the next page when it is within ~one viewport of the screen. */
const LAZY_ROOT_MARGIN = '100% 0px';

/** One strip frame — shows the stored page as-is (no client crop). */
export function MangaStripPage({
  url,
  pageNumber,
}: {
  url: string;
  pageNumber: number;
}) {
  const eager = pageNumber <= EAGER_PAGES;
  const ref = useRef<HTMLImageElement>(null);
  const [src, setSrc] = useState(eager ? url : undefined);

  useEffect(() => {
    if (eager) {
      setSrc(url);
      return;
    }
    setSrc(undefined);
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setSrc(url);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSrc(url);
          io.disconnect();
        }
      },
      { rootMargin: LAZY_ROOT_MARGIN, threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [eager, url]);

  return (
    <div className="manga-strip-page-wrap" style={{ aspectRatio: '800 / 1280' }}>
      <img
        ref={ref}
        src={src}
        width={800}
        height={1280}
        alt=""
        className="manga-strip-page"
        data-page={pageNumber}
        draggable={false}
        decoding="async"
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={pageNumber === 1 ? 'high' : eager ? 'auto' : 'low'}
        onError={(e) => {
          const img = e.currentTarget;
          if (img.dataset.fallback === '1') return;
          img.dataset.fallback = '1';
          img.src = COVER_DEFAULT;
        }}
      />
    </div>
  );
}
