import { COVER_DEFAULT } from '../lib/brand';

/** Eager-load the first few frames so the strip starts fast; lazy-load the rest. */
const EAGER_PAGES = 3;

/** One strip frame — shows the stored page as-is (no client crop). */
export function MangaStripPage({
  url,
  pageNumber,
}: {
  url: string;
  pageNumber: number;
}) {
  const eager = pageNumber <= EAGER_PAGES;
  return (
    <div className="manga-strip-page-wrap">
      <img
        src={url}
        alt=""
        className="manga-strip-page"
        data-page={pageNumber}
        draggable={false}
        decoding="async"
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={pageNumber === 1 ? 'high' : eager ? 'auto' : 'low'}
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
