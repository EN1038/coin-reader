import { BRAND_TITLE, cleanSeoText, escapeSeo, publicUrl, seoHead } from '../web/src/lib/publicSeo';
import { eqLiteral, isSearchableWork, SEARCH_WORK_FILTERS, searchCatalogConfig, searchCatalogHeaders, UUID_PATTERN, type SearchWork } from './_lib/searchCatalog';

/**
 * /works/:slug and /authors/:authorId for EVERY visitor (people, search bots, social bots).
 * One HTML document for all: the built SPA shell with this page's head (title, canonical,
 * OG with cover, JSON-LD) and a readable content block inside #root that React replaces.
 */
export const config = { runtime: 'edge' };

type SearchPage = {
  path: string; heading: string; text: string; author?: { name: string; id?: string };
  genre?: string; kind?: string; image?: string; links?: Array<{ path: string; title: string }>;
};
const WORK_SELECT = 'id,slug,title,status,rating,age_rating,tags,country_access_mode,category,kind,synopsis,short_synopsis,author_id,author_name,language,cover_path';
const SHELL_PATH = '/seo-pages/dynamic.html';
const HEAD_RANGE = /<!-- seo:head:start -->[\s\S]*?<!-- seo:head:end -->/;
const ROOT = '<div id="root"></div>';
const SHELL_TTL_MS = 5 * 60 * 1000;

let shellCache: { html: string; at: number } | null = null;

/** Built SPA shell (same deployment). null → fall back to a standalone document. */
async function loadShell(request: Request): Promise<string | null> {
  if (shellCache && Date.now() - shellCache.at < SHELL_TTL_MS) return shellCache.html;
  try {
    const res = await fetch(new URL(SHELL_PATH, request.url).toString(), { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const html = await res.text();
    if (!HEAD_RANGE.test(html) || !html.includes(ROOT)) return null;
    shellCache = { html, at: Date.now() };
    return html;
  } catch {
    return null;
  }
}

function documentHtml(shell: string | null, head: string, body: string): string {
  if (shell) {
    return shell.replace(HEAD_RANGE, () => `<!-- seo:head:start -->\n${head}\n<!-- seo:head:end -->`)
      .replace(ROOT, () => `<div id="root">${body}</div>`);
  }
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}</head><body>${body}</body></html>`;
}

function noPage(shell: string | null, status: number): Response {
  const label = status === 503 ? 'ระบบค้นหาไม่พร้อมชั่วคราว' : 'ไม่พบหน้าสาธารณะนี้';
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex',
    'Cache-Control': status === 404 ? 'public, max-age=0, s-maxage=60' : 'no-store',
  };
  if (status === 503) headers['Retry-After'] = '120';
  const head = seoHead({ title: `${label} | ${BRAND_TITLE}`, description: '' }); // no path → noindex
  return new Response(documentHtml(shell, head, `<main><h1>${label}</h1><a href="/">Stock Comic</a></main>`), { status, headers });
}

function renderPage(shell: string | null, page: SearchPage, noIndex: boolean): Response {
  const url = publicUrl(page.path);
  const title = `${page.heading} | ${BRAND_TITLE}`;
  const description = cleanSeoText(page.text, 160) || title;
  const structured = page.kind ? {
    '@context': 'https://schema.org', '@type': 'CreativeWork',
    name: page.heading, url, description, ...(page.genre ? { genre: page.genre } : {}),
    ...(page.image ? { image: page.image } : {}),
    ...(page.author ? { author: { '@type': 'Person', name: page.author.name,
      ...(page.author.id ? { url: publicUrl('/authors/' + encodeURIComponent(page.author.id)) } : {}) } } : {}),
    isPartOf: { '@type': 'WebSite', name: BRAND_TITLE, url: publicUrl('/') },
  } : {
    '@context': 'https://schema.org', '@type': 'ProfilePage', url,
    mainEntity: { '@type': 'Person', name: page.heading, ...(page.text ? { description } : {}) },
  };
  const author = page.author?.id ? `<a href="${escapeSeo('/authors/' + encodeURIComponent(page.author.id))}">${escapeSeo(page.author.name)}</a>` : escapeSeo(page.author?.name ?? '');
  const links = page.links?.map((link) => `<li><a href="${escapeSeo(link.path)}">${escapeSeo(link.title)}</a></li>`).join('') ?? '';
  const facts = [page.kind, page.genre].filter(Boolean).map((part) => escapeSeo(part!)).join(' · ');
  const head = seoHead({ title, description, path: page.path, image: page.image, structured })
    + (noIndex ? '\n<meta name="robots" content="noindex, follow">' : '');
  const body = `<main><nav><a href="/">Stock Comic</a> · <a href="/discover">ค้นหาคอมิกและนิยาย</a></nav>
  <h1>${escapeSeo(page.heading)}</h1>${author ? `<p>ผู้สร้าง: ${author}</p>` : ''}${facts ? `<p>${facts}</p>` : ''}
  ${page.text ? `<p>${escapeSeo(page.text)}</p>` : ''}${links ? `<h2>ผลงาน</h2><ul>${links}</ul>` : ''}</main>`;
  return new Response(documentHtml(shell, head, body), { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    // Same document for everyone, so the edge may share it briefly; takedowns propagate within minutes.
    'Cache-Control': 'public, max-age=0, s-maxage=120, stale-while-revalidate=600',
    ...(noIndex ? { 'X-Robots-Tag': 'noindex' } : {}),
  } });
}

export default async function handler(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const slug = params.get('slug')?.trim();
  const authorId = params.get('author')?.trim();
  const cfg = searchCatalogConfig();
  const shell = await loadShell(request);
  if ((!slug && !authorId) || (slug && authorId) || (slug && (slug.length > 200 || /[\/\\]/.test(slug)))
      || (authorId && !UUID_PATTERN.test(authorId))) return noPage(shell, 404);
  if (!cfg) return noPage(shell, 503);
  const headers = searchCatalogHeaders(cfg);
  const host = new URL(request.url).hostname;
  const noIndex = process.env.VERCEL_ENV === 'preview' || host !== 'stockcomic.com';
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
        // A plain `col=eq.value` takes the rest of the string literally: quotes here would become
        // part of the value and match nothing (every work page answered 404). Quote only inside or=().
        : { slug: 'eq.' + slug };
      const [work] = await readWorks({ ...filter, limit: '1' });
      if (!work) return noPage(shell, 404);
      const name = cleanSeoText(work.author_name, 120);
      const image = work.cover_path
        ? publicUrl(`/api/cover?work=${encodeURIComponent(work.id)}&v=${encodeURIComponent(work.cover_path)}`)
        : null;
      return renderPage(shell, {
        path: '/works/' + encodeURIComponent(work.slug),
        heading: cleanSeoText(work.title, 120) || BRAND_TITLE,
        text: cleanSeoText(work.synopsis || work.short_synopsis, 1800),
        author: name ? { name, id: work.author_id ?? undefined } : undefined,
        genre: cleanSeoText(work.category, 80), kind: work.kind === 'manga' ? 'คอมิก' : 'นิยาย',
        image: image ?? undefined,
      }, noIndex);
    }
    const response = await fetch(`${cfg.url}/rest/v1/rpc/author_public_card`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_author: authorId }), signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as {message?: string};
      if (response.status === 404 || error.message === 'NOT_FOUND') return noPage(shell, 404);
      return noPage(shell, 503);
    }
    const author = await response.json() as { id?: string; display_name?: string; bio?: string };
    if (author.id !== authorId || !author.display_name) return noPage(shell, 404);
    const works = await readWorks({ author_id: 'eq.' + authorId, order: 'latest_at.desc.nullslast', limit: '35' });
    return renderPage(shell, {
      path: '/authors/' + encodeURIComponent(authorId!),
      heading: cleanSeoText(author.display_name, 120), text: cleanSeoText(author.bio, 1200),
      links: works.map((work) => ({ path: '/works/' + encodeURIComponent(work.slug), title: cleanSeoText(work.title, 120) })),
    }, noIndex);
  } catch {
    return noPage(shell, 503);
  }
}
