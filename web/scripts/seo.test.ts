import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import searchPage from '../../api/public-search.ts';
import sitemap from '../../api/sitemap.ts';
import { isSearchableWork, type SearchWork } from '../../api/_lib/searchCatalog.ts';
import { publicPage, publicUrl, seoHead } from '../src/lib/publicSeo.ts';

// Real public.works columns: selecting a missing one makes PostgREST fail the whole query
// (that silently dropped every work from the sitemap).
const WORKS_COLUMNS = new Set(('id,author_id,kind,title,slug,synopsis,cover_path,category,tags,rating,status,price_full_work,'
  + 'completed,published_at,created_at,free_episode_count,cover_tone,cover_url,author_name,chapter_count,views,score,'
  + 'rating_count,rank_daily,rank_weekly,rank_monthly,latest_at,featured,popular,is_new,is_example_data,bookmark_count,'
  + 'original_title,short_synopsis,language,age_rating,series_status,category_ids,origin,rights_attested_at,'
  + 'canvas_approved_at,country_access_mode,country_codes').split(','));
const authorId = 'a92d2f3c-7e0b-4c45-9cc1-d40f041963d5';
const adult = { rating: '18+', age_rating: '18' };
const geo = { country_access_mode: 'allow' };
const approved: SearchWork = {
  id: 'b92d2f3c-7e0b-4c45-9cc1-d40f041963d5', title: 'เรื่องทดสอบ <script>', slug: 'เรื่องทดสอบ',
  status: 'published', rating: 'general', age_rating: 'all', country_access_mode: 'none',
  author_id: authorId, author_name: 'นักเขียนตัวอย่าง', synopsis: 'เรื่องย่อสาธารณะ',
  kind: 'manga', category: 'แฟนตาซี', published_at: '2026-12-06T07:30:00.000Z', cover_path: 'u1/cover.webp',
};
const fixtures = [
  approved, { ...approved, slug: 'adult', ...adult }, { ...approved, slug: 'restricted', ...geo },
  { ...approved, slug: 'draft', status: 'draft' }, { ...approved, slug: 'legacy-adult', tags: ['18+'] },
];
assert.deepEqual(fixtures.filter(isSearchableWork).map(x => x.slug), [approved.slug]);
assert.equal(publicPage('/wallet'), undefined);
assert.equal(publicPage('/events'), undefined);
assert.equal(publicUrl('/guide'), 'https://stockcomic.com/guide');
assert.match(seoHead({ title: 'x', description: 'a', structured: { name: '</script>' } }), /\\u003c\/script>/);
assert.match(seoHead({title:'private',description:''}), /noindex/);
assert.doesNotMatch(seoHead({title:'public',description:'',path:'/help'}), /noindex/);

const rules = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
type Rule = { source: string; destination: string; has?: Array<{ type: string; value: string }>; permanent?: boolean };
// Same HTML for people, search bots and social bots: no user-agent split on public item pages.
for (const source of ['/works/:slug', '/authors/:authorId']) {
  const rule = rules.rewrites.find((r: Rule) => r.source === source);
  assert.ok(rule?.destination.startsWith('/api/public-search?'), source);
  assert.equal(rule.has, undefined, source + ' must not vary by user agent');
}
// One canonical host (308), but API webhooks/callbacks on old hosts keep working.
for (const host of ['www.stockcomic.com', 'stockcomic.vercel.app']) {
  const rule = rules.redirects.find((r: Rule) => r.has?.some((h) => h.type === 'host' && h.value === host));
  assert.ok(rule && rule.permanent === true && rule.destination.startsWith('https://stockcomic.com/'), host);
  assert.match(rule.source, /\(\?!api\/\)/);
}
assert.equal(rules.trailingSlash, false);
assert.ok(rules.headers.some((r: { source: string; headers: Array<{ value: string }> }) =>
  r.source.startsWith('/assets/') && r.headers.some((h) => /immutable/.test(h.value))));
// SPA fallback only for real app routes; anything else falls through to Vercel's 404.html.
const spa = rules.rewrites.find((r: Rule) => r.destination.endsWith('/spa.html'));
const spaRe = new RegExp('^/' + spa.source.slice('/:path('.length, -1) + '$');
for (const ok of ['/wallet/topup', '/admin/authors', '/me', '/read/manga/a/b']) assert.match(ok, spaRe);
for (const bad of ['/this-page-does-not-exist', '/discoverx', '/wp-login.php']) assert.doesNotMatch(bad, spaRe);
const chapter = rules.rewrites.find((r: { source: string }) => r.source.startsWith('/read/novel'));
assert.doesNotMatch('Googlebot', new RegExp(chapter.has[0].value));
assert.ok(rules.headers.some((r: { source: string }) => r.source.includes('wallet') && r.source.includes('read')));
const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
assert.match(robots, /Sitemap: https:\/\/stockcomic\.com\/sitemap\.xml/);
assert.match(robots, /Disallow: \/admin/);
const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
assert.match(indexHtml, /rel="manifest" href="\/manifest\.webmanifest"/);
assert.match(indexHtml, /name="theme-color" content="#F5F9FF"/);
assert.match(indexHtml, /themeMeta\.setAttribute\('content', bg\)/);
assert.match(indexHtml, /apple-mobile-web-app-capable/);
const manifest = JSON.parse(await readFile(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8')) as {
  name: string; short_name: string; start_url: string; display: string;
  icons: Array<{ src: string; sizes: string; purpose?: string }>;
};
assert.equal(manifest.name, 'Stock Comic');
assert.equal(manifest.short_name, 'Stock Comic');
assert.equal(manifest.start_url, '/');
assert.equal(manifest.display, 'standalone');
assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
assert.ok(rules.headers.some((r: { source: string; headers: Array<{ key: string; value: string }> }) =>
  r.source === '/sw.js' && r.headers.some((h) => h.key === 'Cache-Control' && /no-cache/.test(h.value))));
assert.ok(rules.headers.some((r: { source: string }) => r.source === '/manifest.webmanifest'));

process.env.SUPABASE_URL = 'https://fake.supabase.test';
process.env.SUPABASE_ANON_KEY = 'test';
process.env.VERCEL_ENV = 'production';
let failure = false;
const SHELL = '<!doctype html><html><head><!-- seo:head:start --><title>x</title><!-- seo:head:end -->'
  + '<script type="module" src="/assets/index.js"></script></head><body><div id="root"></div></body></html>';
globalThis.fetch = async (input) => {
  assert.equal(typeof input, 'string');
  const url = new URL(String(input));
  if (url.pathname === '/seo-pages/dynamic.html') {
    return new Response(SHELL, { headers: { 'Content-Type': 'text/html' } });
  }
  assert.equal(url.host, 'fake.supabase.test');
  if (failure) return new Response(null, { status: 500 });
  if (url.pathname.startsWith('/storage/v1/object/sign/covers/')) {
    return Response.json({ signedURL: '/object/sign/covers/cover.webp?token=t' });
  }
  if (url.pathname.endsWith('/author_public_card')) return Response.json({
    id: authorId, display_name: 'นามปากกาทดสอบ', bio: '<b>ประวัติ</b>', email: 'do-not-expose@example.test',
  });
  assert.ok(url.pathname.endsWith('/works'));
  for (const col of (url.searchParams.get('select') ?? '').split(',')) {
    assert.ok(WORKS_COLUMNS.has(col), 'public.works has no column ' + col);
  }
  assert.equal(url.searchParams.get('status'), 'eq.published');
  assert.equal(url.searchParams.get('country_access_mode'), 'eq.none');
  const slug = url.searchParams.get('slug');
  // Like real PostgREST: a plain eq filter is literal, so quotes would be part of the value.
  return Response.json(slug ? fixtures.filter(x => slug === 'eq.' + x.slug) : fixtures);
};
const fetchWork = (slug: string, domain = 'stockcomic.com') => searchPage(new Request('https://' + domain + '/api/public-search?slug=' + encodeURIComponent(slug)));
const work = await fetchWork(approved.slug);
assert.equal(work.status, 200);
assert.equal(work.headers.get('X-Robots-Tag'), null);
const html = await work.text();
assert.match(html, /เรื่องย่อสาธารณะ/);
assert.match(html, /&lt;script&gt;/);
assert.match(html, new RegExp(publicUrl('/works/' + encodeURIComponent(approved.slug))));
assert.doesNotMatch(html, /<script>/);
// Same document people get: the SPA shell boots, with the page content pre-rendered in #root.
assert.match(html, /<script type="module" src="\/assets\/index\.js"><\/script>/);
assert.match(html, /<div id="root"><main>/);
assert.match(html, /og:image" content="https:\/\/stockcomic\.com\/api\/cover\?work=b92d2f3c-7e0b-4c45-9cc1-d40f041963d5&amp;v=u1%2Fcover\.webp"/);
assert.equal((html.match(/<title>/g) ?? []).length, 1);
assert.doesNotMatch(work.headers.get('Vary') ?? '', /User-Agent/i);
assert.match(work.headers.get('Cache-Control') ?? '', /s-maxage=/);
for (const slug of ['missing','adult','restricted','legacy-adult','draft','folder/a']) {
  const res = await fetchWork(slug);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex');
}
const preview = await fetchWork(approved.slug, 'project-preview.vercel.app');
assert.equal(preview.headers.get('X-Robots-Tag'), 'noindex');
const author = await searchPage(new Request('https://stockcomic.com/api/public-search?author=' + authorId));
const authorBody = await author.text();
assert.equal(author.status, 200);
assert.match(authorBody, /นามปากกาทดสอบ/);
assert.doesNotMatch(authorBody, /do-not-expose|\/works\/adult/);
const xml = await (await sitemap()).text();
assert.match(xml, /https:\/\/stockcomic\.com\/discover/);
assert.match(xml, /2026-12-06/);
assert.match(xml, /<loc>https:\/\/stockcomic\.com\/discover<\/loc><lastmod>2026-12-06<\/lastmod>/);
assert.match(xml, new RegExp('/authors/' + authorId + '</loc><lastmod>2026-12-06</lastmod>'));
assert.match(xml, /<loc>https:\/\/stockcomic\.com\/legal\/tos<\/loc><\/url>/);
assert.match(xml, new RegExp('/authors/' + authorId));
assert.doesNotMatch(xml, /vercel\.app|\/works\/(adult|restricted|draft)|\/events|\/wallet|\/read\//);
failure = true;
assert.equal((await fetchWork(approved.slug)).status, 503);
assert.match(await (await sitemap()).text(), /https:\/\/stockcomic\.com\/guide/);
console.log('Stock Comic SEO routes, bot rules, privacy, and sitemap checks passed');
