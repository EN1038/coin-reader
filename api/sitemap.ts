import { escapeSeo, PUBLIC_PAGES, publicUrl } from '../web/src/lib/publicSeo';
import { isSearchableWork, SEARCH_WORK_FILTERS, searchCatalogConfig, searchCatalogHeaders, UUID_PATTERN, type SearchWork } from './_lib/searchCatalog';

export const config = { runtime: 'edge' };
const PAGE_SIZE = 500;
const MAX_PAGES = 10;
const SELECT = 'id,slug,status,rating,age_rating,tags,country_access_mode,category,author_id,published_at,latest_at';

/** Pages that list works. Help/legal pages carry no lastmod: there is no reliable edit date. */
const LISTING_PAGES = new Set(['/', '/discover', '/ranking']);
function later(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}
type SitemapRow ={ path: string; lastmod?: string };
function dateOnly(value: string | null | undefined): string | undefined {
  const date = value?.slice(0, 10);
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
}

export default async function handler(): Promise<Response> {
  const rows: SitemapRow[] = Object.keys(PUBLIC_PAGES).map((path) => ({ path }));
  // Accurate lastmod only: a listing / author page changes when one of its works does.
  const authorLastmod = new Map<string, string | undefined>();
  let newestWork: string | undefined;
  const seenPaths = new Set(rows.map((row) => row.path));
  const cfg = searchCatalogConfig();
  let catalogHealthy = false;
  if (cfg) {
    try {
      const signal = AbortSignal.timeout(8000);
      for (let page = 0; page < MAX_PAGES; page++) {
        const query = new URLSearchParams({
          ...SEARCH_WORK_FILTERS, select: SELECT, order: 'id.asc',
          limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE),
        });
        const result = await fetch(`${cfg.url}/rest/v1/works?${query}`, { headers: searchCatalogHeaders(cfg), signal });
        if (!result.ok) throw new Error('catalog temporarily unavailable');
        const works = await result.json() as SearchWork[];
        for (const work of works.filter(isSearchableWork)) {
          const path = '/works/' + encodeURIComponent(work.slug);
          const lastmod = dateOnly(work.latest_at || work.published_at);
          newestWork = later(newestWork, lastmod);
          if (!seenPaths.has(path)) {
            rows.push({ path, lastmod });
            seenPaths.add(path);
          }
          if (work.author_id && UUID_PATTERN.test(work.author_id)) {
            authorLastmod.set(work.author_id, later(authorLastmod.get(work.author_id), lastmod));
          }
        }
        if (works.length < PAGE_SIZE) break;
      }
      catalogHealthy = true;
    } catch {
      // Core pages remain available. Use a short cache TTL to recover catalog entries promptly.
    }
  }
  for (const row of rows) {
    if (LISTING_PAGES.has(row.path)) row.lastmod = newestWork;
  }
  for (const [id, lastmod] of authorLastmod) rows.push({ path: '/authors/' + id, lastmod });
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    rows.map(({ path, lastmod }) => `  <url><loc>${escapeSeo(publicUrl(path))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`).join('\n') +
    '\n</urlset>\n';
  return new Response(xml, { headers: {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': catalogHealthy ? 'public, s-maxage=900, stale-while-revalidate=3600' : 'public, s-maxage=60',
  } });
}
