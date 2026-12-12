import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { DEFAULT_SHARE_IMAGE, escapeSeo, PUBLIC_PAGES, seoHead, SITE_ORIGIN } from '../src/lib/publicSeo.ts';

const dist = new URL('../dist/', import.meta.url);
const template = await readFile(new URL('index.html', dist), 'utf8');
const headRange = /<!-- seo:head:start -->[\s\S]*?<!-- seo:head:end -->/;
if (!headRange.test(template) || !template.includes('<div id="root"></div>')) {
  throw new Error('SEO shell markers missing from Vite output');
}
/** Keep the markers so /api/public-search can swap in a page-specific head at request time. */
const marked = (head) => `<!-- seo:head:start -->\n${head}\n<!-- seo:head:end -->`;
const linkMenu = '<nav aria-label="หน้าสาธารณะ Stock Comic">' + Object.entries(PUBLIC_PAGES)
  .filter(([path]) => path !== '/')
  .map(([path, [title]]) => `<a href="${path}">${escapeSeo(title.split(' | ')[0])}</a>`)
  .join(' · ') + '</nav>';
const homeStructured = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': SITE_ORIGIN + '/#organization', name: 'Stock Comic',
      alternateName: ['สต็อกคอมมิค', 'StockComic'], url: SITE_ORIGIN + '/',
      logo: SITE_ORIGIN + '/brand/logo.png', image: DEFAULT_SHARE_IMAGE },
    { '@type': 'WebSite', '@id': SITE_ORIGIN + '/#website', name: 'Stock Comic',
      alternateName: 'สต็อกคอมมิค', url: SITE_ORIGIN + '/', inLanguage: 'th',
      publisher: { '@id': SITE_ORIGIN + '/#organization' } },
  ],
};
const out = new URL('seo-pages/', dist);
await mkdir(out, { recursive: true });
for (const [path, [title, description]] of Object.entries(PUBLIC_PAGES)) {
  const structured = path === '/' ? homeStructured : undefined;
  const html = template
    .replace(headRange, () => marked(seoHead({ title, description, path, structured })))
    .replace('<div id="root"></div>', () =>
      `<div id="root"><main><h1>${escapeSeo(title.split(' | ')[0])}</h1><p>${escapeSeo(description)}</p>${linkMenu}</main></div>`);
  await writeFile(new URL(path === '/' ? 'index.html' : 'seo-pages/' + path.slice(1).replaceAll('/', '-') + '.html', dist), html);
}
await writeFile(new URL('spa.html', out), template.replace(headRange, () => marked(seoHead({
  title: 'Stock Comic', description: PUBLIC_PAGES['/'][1],
}))));

await writeFile(new URL('dynamic.html', out), template.replace(headRange, () =>
  marked(seoHead({ title: 'Stock Comic', description: PUBLIC_PAGES['/'][1] })
    .replace('<meta name="robots" content="noindex, follow">', ''))));

// Vercel serves this with status 404 for any path no rewrite claims; the SPA still boots
// and renders its own "not found" page.
await writeFile(new URL('404.html', dist), template.replace(headRange, () => marked(seoHead({
  title: 'ไม่พบหน้านี้ | Stock Comic', description: '',
}))).replace('<div id="root"></div>', () =>
  `<div id="root"><main><h1>ไม่พบหน้านี้</h1><p><a href="/">กลับหน้าแรก Stock Comic</a></p>${linkMenu}</main></div>`));
