import { COVER_DEFAULT } from '../lib/brand';

/** Reserve space for unloaded frames so native lazy loading does not fetch them all at once. */
const EAGER_PAGES = 1;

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
          const el = e.currentTarget;
          if (el.dataset.fallback === '1') return;
          el.dataset.fallback = '1';
          el.src = COVER_DEFAULT;
        }}
      />
    </div>
  );
}
