import { useEffect, useState } from 'react';
import { trimmedObjectUrlFromImageUrl } from '../lib/optimizeImage';
import { COVER_DEFAULT } from '../lib/brand';

/** One strip frame: crops near-white PDF page margins so stacked pages don't show seams. */
export function MangaStripPage({
  url,
  pageNumber,
}: {
  url: string;
  pageNumber: number;
}) {
  const [src, setSrc] = useState(url);

  useEffect(() => {
    setSrc(url);
    let alive = true;
    let objectUrl: string | null = null;
    void (async () => {
      try {
        const next = await trimmedObjectUrlFromImageUrl(url);
        if (!alive || !next) return;
        objectUrl = next;
        setSrc(next);
      } catch {
        /* keep original signed URL */
      }
    })();
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  return (
    <div className="manga-strip-page-wrap">
      <img
        src={src}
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
