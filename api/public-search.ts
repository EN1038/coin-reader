import { BRAND_TITLE, cleanSeoText, escapeSeo, publicUrl, seoHead } from '../web/src/lib/publicSeo.ts';
import { eqLiteral, isSearchableWork, SEARCH_WORK_FILTERS, searchCatalogConfig, searchCatalogHeaders, UUID_PATTERN, type SearchWork } from './_lib/searchCatalog.ts';

export const config = { runtime: 'edge' };

type SearchPage = {
  path: string; heading: string; text: string; author?: { name: string; id?: string };
  genre?: string; kind?: string; links?: Array<{ path: string; title: string }>;
};
const WORK_SELECT = 'id,slug,title,status,rating,age_rating,tags,country_access_mode,category,kind,synopsis,short_synopsis,author_id,author_name,language';

function noPage(status: number): Response {
  const label = status === 503 ? 'ระบบค้นหาไม่พร้อมชั่วคราว' : 'ไม่พบหน้าสาธารณะนี้';
  const headers: Record<string, string> = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  if (status === 503) headers['Retry-After'] = '120';
  return new Response(`<!doctype html><html lang="th"><title>${label}</title><main><h1>${label}</h1><a href="/">Stock Comic</a></main></html>`, { status, headers });
}

function renderPage(page: SearchPage, noIndex: boolean): Response {
  const url = publicUrl(page.path);
  const title = `${page.heading} | ${BRAND_TITLE}`;
  const description = cleanSeoText(page.text, 160) || title;
  const structured = page.kind ? {
    '@context': 'https://schema.org', '@type': 'CreativeWork',
    name: page.heading, url, description, ...(page.genre ? { genre: page.genre } : {}),
    ...(page.author ? { author: { '@type': 'Person', name: page.author.name,
      ...(page.author.id ? { url: publicUrl('/authors/' + encodeURIComponent(page.author.id)) } : {}) } } : {}),
    isPartOf: { '@type': 'WebSite', name: BRAND_TITLE, url: publicUrl('/') },
  } : undefined;
  const author = page.author?.id ? `<a href="${escapeSeo('/authors/' + encodeURIComponent(page.author.id))}">${escapeSeo(page.author.name)}</a>` : escapeSeo(page.author?.name ?? '');
  const links = page.links?.map((link) => `<li><a href="${escapeSeo(link.path)}">${escapeSeo(link.title)}</a></li>`).join('') ?? '';
  const facts = [page.kind, page.genre].filter(Boolean).map((part) => escapeSeo(part!)).join(' · ');
  const body = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${seoHead({title,description,path:page.path,structured})}</head>
  <body><header><a href="/">Stock Comic</a> · <a href="/discover">ค้นหาคอมิกและนิยาย</a></header>
  <main><h1>${escapeSeo(page.heading)}</h1>${author ? `<p>ผู้สร้าง: ${author}</p>` : ''}${facts ? `<p>${facts}</p>` : ''}
  ${page.text ? `<p>${escapeSeo(page.text)}</p>` : ''}${links ? `<h2>ผลงาน</h2><ul>${links}</ul>` : ''}
  <a href="${escapeSeo(url)}">ดูหน้าบน Stock Comic</a></main></body></html>`;
  return new Response(body, { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Vary': 'User-Agent', ...(noIndex ? { 'X-Robots-Tag': 'noindex' } : {}),
  } });
}

export default async function handler(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const slug = params.get('slug')?.trim();
  const authorId = params.get('author')?.trim();
  if ((!slug && !authorId) || (slug && authorId) || (slug && (slug.length > 200 || /[\/\\]/.test(slug)))
      || (authorId && !UUID_PATTERN.test(authorId))) return noPage(404);
  const cfg = searchCatalogConfig();
  if (!cfg) return noPage(503);
  const headers = searchCatalogHeaders(cfg);
  const host = new URL(request.url).hostname;
  const noIndex = process.env.VERCEL_ENV === 'preview' || !['stockcomic.com', 'www.stockcomic.com', 'stockcomic.vercel.app'].includes(host);
  async function readWorks(filter: Record<string, string>): Promise<SearchWork[]> {
    const query = new URLSearchParams({ ...SEARCH_WORK_FILTERS, ...filter, select: WORK_SELECT });
    const result = await fetch(`${cfg!.url}/rest/v1/works?${query}`, { headers, signal: AbortSignal.timeout(5000) });
    if (!result.ok) throw new Error('catalog temporarily unavailable');
    return ((await result.json()) as SearchWork[]).filter(isSearchableWork);
  }
  try {
    if (slug) {
      const filter = UUID_PATTERN.test(slug)
        ? { or: `(slug.${eqLiteral(slug)},id.eq.${slug})` }
        : { slug: eqLiteral(slug) };
      const [work] = await readWorks({ ...filter, limit: '1' });
      if (!work) return noPage(404);
      const name = cleanSeoText(work.author_name, 120);
      return renderPage({
        path: '/works/' + encodeURIComponent(work.slug),
        heading: cleanSeoText(work.title, 120) || BRAND_TITLE,
        text: cleanSeoText(work.synopsis || work.short_synopsis, 1800),
        author: name ? { name, id: work.author_id ?? undefined } : undefined,
        genre: cleanSeoText(work.category, 80), kind: work.kind === 'manga' ? 'คอมิก' : 'นิยาย',
      }, noIndex);
    }
    const response = await fetch(`${cfg.url}/rest/v1/rpc/author_public_card`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_author: authorId }), signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as {message?: string};
      if (response.status === 404 || error.message === 'NOT_FOUND') return noPage(404);
      return noPage(503);
    }
    const author = await response.json() as { id?: string; display_name?: string; bio?: string };
    if (author.id !== authorId || !author.display_name) return noPage(404);
    const works = await readWorks({ author_id: 'eq.' + authorId, order: 'latest_at.desc.nullslast', limit: '35' });
    return renderPage({
      path: '/authors/' + encodeURIComponent(authorId!),
      heading: cleanSeoText(author.display_name, 120), text: cleanSeoText(author.bio, 1200),
      links: works.map((work) => ({ path: '/works/' + encodeURIComponent(work.slug), title: cleanSeoText(work.title, 120) })),
    }, noIndex);
  } catch {
    return noPage(503);
  }
}
