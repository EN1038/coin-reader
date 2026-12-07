import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import searchPage from '../../api/public-search.ts';
import sitemap from '../../api/sitemap.ts';
import { isSearchableWork, type SearchWork } from '../../api/_lib/searchCatalog.ts';
import { publicPage, publicUrl, seoHead } from '../src/lib/publicSeo.ts';

const authorId = 'a92d2f3c-7e0b-4c45-9cc1-d40f041963d5';
const adult = { rating: '18+', age_rating: '18' };
const geo = { country_access_mode: 'allow' };
const approved: SearchWork = {
  id: 'b92d2f3c-7e0b-4c45-9cc1-d40f041963d5', title: 'เรื่องทดสอบ <script>', slug: 'เรื่องทดสอบ',
  status: 'published', rating: 'general', age_rating: 'all', country_access_mode: 'none',
  author_id: authorId, author_name: 'นักเขียนตัวอย่าง', synopsis: 'เรื่องย่อสาธารณะ',
  kind: 'manga', category: 'แฟนตาซี', updated_at: '2026-12-06T07:30:00.000Z',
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
const bot = rules.rewrites.find((r: { destination: string }) => r.destination.startsWith('/api/public-search?slug='));
for (const ua of ['Googlebot','bingbot','OAI-SearchBot','Claude-SearchBot','PerplexityBot']) {
  assert.match(ua, new RegExp(bot.has[0].value));
}
assert.doesNotMatch('Discordbot', new RegExp(bot.has[0].value));
const chapter = rules.rewrites.find((r: { source: string }) => r.source.startsWith('/read/novel'));
assert.doesNotMatch('Googlebot', new RegExp(chapter.has[0].value));
assert.ok(rules.headers.some((r: { source: string }) => r.source.includes('wallet') && r.source.includes('read')));
const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8');
assert.match(robots, /Sitemap: https:\/\/stockcomic\.com\/sitemap\.xml/);
assert.match(robots, /Disallow: \/admin/);

process.env.SUPABASE_URL = 'https://fake.supabase.test';
process.env.SUPABASE_ANON_KEY = 'test';
process.env.VERCEL_ENV = 'production';
let failure = false;
globalThis.fetch = async (input) => {
  assert.equal(typeof input, 'string');
  const url = new URL(String(input));
  assert.equal(url.host, 'fake.supabase.test');
  if (failure) return new Response(null, { status: 500 });
  if (url.pathname.endsWith('/author_public_card')) return Response.json({
    id: authorId, display_name: 'นามปากกาทดสอบ', bio: '<b>ประวัติ</b>', email: 'do-not-expose@example.test',
  });
  assert.ok(url.pathname.endsWith('/works'));
  assert.equal(url.searchParams.get('status'), 'eq.published');
  assert.equal(url.searchParams.get('country_access_mode'), 'eq.none');
  const slug = url.searchParams.get('slug');
  return Response.json(slug ? fixtures.filter(x => slug === 'eq."' + x.slug + '"') : fixtures);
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
assert.match(xml, new RegExp('/authors/' + authorId));
assert.doesNotMatch(xml, /vercel\.app|\/works\/(adult|restricted|draft)|\/events|\/wallet|\/read\//);
failure = true;
assert.equal((await fetchWork(approved.slug)).status, 503);
assert.match(await (await sitemap()).text(), /https:\/\/stockcomic\.com\/guide/);
console.log('Stock Comic SEO routes, bot rules, privacy, and sitemap checks passed');
