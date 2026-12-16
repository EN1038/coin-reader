import { useEffect, useRef, useState } from 'react';
import { COVER_DEFAULT } from '../lib/brand';

/** Reserve space for unloaded frames so they do not all fetch at once. */
const EAGER_PAGES = 1;
/** Load the next page when it is within ~one viewport of the screen. */
const LAZY_ROOT_MARGIN = '100% 0px';
/** Temporary frame while dimensions are unknown (matches common manga page box). */
const PLACEHOLDER_RATIO = '800 / 1280';

function ratioFromDims(width?: number | null, height?: number | null): string | null {
  if (width && height && width > 0 && height > 0) {
    return `${width} / ${height}`;
  }
  return null;
}

/** One strip frame — shows the stored page as-is (no client crop). */
export function MangaStripPage({
  url,
  pageNumber,
  width,
  height,
}: {
  url: string;
  pageNumber: number;
  /** Stored natural width from chapter_pages (optional for old chapters). */
  width?: number | null;
  /** Stored natural height from chapter_pages (optional for old chapters). */
  height?: number | null;
}) {
  const eager = pageNumber <= EAGER_PAGES;
  const ref = useRef<HTMLImageElement>(null);
  const [src, setSrc] = useState(eager ? url : undefined);
  const storedRatio = ratioFromDims(width, height);
  const [ratio, setRatio] = useState(storedRatio ?? PLACEHOLDER_RATIO);

  useEffect(() => {
    setRatio(ratioFromDims(width, height) ?? PLACEHOLDER_RATIO);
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
  }, [eager, url, width, height]);

  return (
    <div className="manga-strip-page-wrap" style={{ aspectRatio: ratio }}>
      <img
        ref={ref}
        src={src}
        alt=""
        className="manga-strip-page"
        data-page={pageNumber}
        draggable={false}
        decoding="async"
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={pageNumber === 1 ? 'high' : eager ? 'auto' : 'low'}
        onLoad={(e) => {
          const img = e.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setRatio(`${img.naturalWidth} / ${img.naturalHeight}`);
          }
        }}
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
