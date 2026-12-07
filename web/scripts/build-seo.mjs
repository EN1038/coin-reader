import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { escapeSeo, PUBLIC_PAGES, seoHead, SITE_ORIGIN } from '../src/lib/publicSeo.ts';

const dist = new URL('../dist/', import.meta.url);
const template = await readFile(new URL('index.html', dist), 'utf8');
const headRange = /<!-- seo:head:start -->[\s\S]*?<!-- seo:head:end -->/;
if (!headRange.test(template) || !template.includes('<div id="root"></div>')) {
  throw new Error('SEO shell markers missing from Vite output');
}
const linkMenu = '<nav aria-label="หน้าสาธารณะ Stock Comic">' + Object.entries(PUBLIC_PAGES)
  .filter(([path]) => path !== '/')
  .map(([path, [title]]) => `<a href="${path}">${escapeSeo(title.split(' | ')[0])}</a>`)
  .join(' · ') + '</nav>';
const out = new URL('seo-pages/', dist);
await mkdir(out, { recursive: true });
for (const [path, [title, description]] of Object.entries(PUBLIC_PAGES)) {
  const structured = path === '/' ? {
    '@context': 'https://schema.org', '@type': 'WebSite',
    name: 'Stock Comic', url: SITE_ORIGIN + '/', inLanguage: 'th',
  } : undefined;
  const html = template
    .replace(headRange, () => seoHead({ title, description, path, structured }))
    .replace('<div id="root"></div>', () =>
      `<div id="root"><main><h1>${escapeSeo(title.split(' | ')[0])}</h1><p>${escapeSeo(description)}</p>${linkMenu}</main></div>`);
  await writeFile(new URL(path === '/' ? 'index.html' : 'seo-pages/' + path.slice(1).replaceAll('/', '-') + '.html', dist), html);
}
await writeFile(new URL('spa.html', out), template.replace(headRange, () => seoHead({
  title: 'Stock Comic', description: PUBLIC_PAGES['/'][1],
})));

await writeFile(new URL('dynamic.html', out), template.replace(headRange, () =>
  seoHead({ title: 'Stock Comic', description: PUBLIC_PAGES['/'][1] })
    .replace('<meta name="robots" content="noindex, follow">', '')));
