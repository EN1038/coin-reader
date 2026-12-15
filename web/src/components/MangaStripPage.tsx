import { COVER_DEFAULT } from '../lib/brand';

/**
 * One strip frame. Shows the stored page as-is (no client-side bleed trim) so
 * already-published chapters keep their full artwork; upload-time trim is enough
 * for true PDF gutters on new uploads.
 */
export function MangaStripPage({
  url,
  pageNumber,
}: {
  url: string;
  pageNumber: number;
}) {
  return (
    <div className="manga-strip-page-wrap">
      <img
        src={url}
        alt=""
        className="manga-strip-page"
        data-page={pageNumber}
        draggable={false}
        decoding="async"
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
