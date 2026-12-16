/**
 * Dynamic Open Graph / Twitter Card HTML for crawler bots.
 * Humans keep the Vite SPA via vercel.json rewrites.
 *
 * Routes (via vercel.json):
 *   /works/:slug                    → ?slug=
 *   /read/manga|novel/:workId/...   → ?workId=
 */

import { SITE_ORIGIN } from '../web/src/lib/publicSeo';

export const config = { runtime: 'edge' };

const PRODUCT_NAME = 'Stock Comic';
const COVER_SIGN_TTL_SEC = 60 * 60 * 24 * 7; // 7d — crawlers cache previews

type WorkRow = {
  id: string;
  slug: string;
  title: string;
  synopsis: string | null;
  short_synopsis: string | null;
  cover_path: string | null;
  rating: string;
  status: string;
};

function env(name: string): string | undefined {
  return process.env[name] || undefined;
}

function supabaseConfig(): { url: string; key: string } | null {
  const url = env('SUPABASE_URL') || env('VITE_SUPABASE_URL');
  const key = env('SUPABASE_ANON_KEY') || env('VITE_SUPABASE_ANON_KEY');
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ''), key };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(text: string, max = 200): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).trimEnd()}…`;
}

function absoluteUrl(origin: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const path = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${origin}${path}`;
}

async function fetchWorkBySlug(cfg: { url: string; key: string }, slug: string): Promise<WorkRow | null> {
  const looksLikeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug);
  const filter = looksLikeId
    ? `or=(slug.eq.${encodeURIComponent(slug)},id.eq.${encodeURIComponent(slug)})`
    : `slug=eq.${encodeURIComponent(slug)}`;
  const res = await fetch(
    `${cfg.url}/rest/v1/works?${filter}&status=eq.published&select=id,slug,title,synopsis,short_synopsis,cover_path,rating,status&limit=1`,
    {
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        Accept: 'application/json',
      },
    },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as WorkRow[];
  return rows[0] ?? null;
}

async function fetchWorkById(cfg: { url: string; key: string }, id: string): Promise<WorkRow | null> {
  const res = await fetch(
    `${cfg.url}/rest/v1/works?id=eq.${encodeURIComponent(id)}&status=eq.published&select=id,slug,title,synopsis,short_synopsis,cover_path,rating,status&limit=1`,
    {
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        Accept: 'application/json',
      },
    },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as WorkRow[];
  return rows[0] ?? null;
}

async function signCoverUrl(cfg: { url: string; key: string }, coverPath: string): Promise<string | null> {
  const encoded = coverPath
    .split('/')
    .filter(Boolean)
    .map((p) => encodeURIComponent(p))
    .join('/');
  const res = await fetch(`${cfg.url}/storage/v1/object/sign/covers/${encoded}`, {
    method: 'POST',
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: COVER_SIGN_TTL_SEC }),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { signedURL?: string; signedUrl?: string };
  const signed = body.signedURL || body.signedUrl;
  if (!signed) return null;
  if (/^https?:\/\//i.test(signed)) return signed;
  return `${cfg.url}/storage/v1${signed.startsWith('/') ? signed : `/${signed}`}`;
}

function renderOgHtml(opts: {
  title: string;
  description: string;
  image: string;
  pageUrl: string;
  siteName: string;
}): string {
  const title = escapeHtml(opts.title);
  const description = escapeHtml(opts.description);
  const image = escapeHtml(opts.image);
  const pageUrl = escapeHtml(opts.pageUrl);
  const siteName = escapeHtml(opts.siteName);
  return `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <link rel="canonical" href="${pageUrl}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${siteName}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:image" content="${image}" />
  <meta property="og:url" content="${pageUrl}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${image}" />
</head>
<body>
  <h1>${title}</h1>
  <p>${description}</p>
  <p><a href="${pageUrl}">เปิดใน ${siteName}</a></p>
</body>
</html>`;
}

export default async function handler(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const origin = SITE_ORIGIN;
  const slug = (reqUrl.searchParams.get('slug') || '').trim();
  const workId = (reqUrl.searchParams.get('workId') || '').trim();
  const defaultImage = absoluteUrl(origin, '/brand/cover-default.webp');
  const defaultDesc = `อ่านคอมิกและนิยายออนไลน์บน ${PRODUCT_NAME}`;

  let pageUrl = absoluteUrl(origin, '/');
  let title = PRODUCT_NAME;
  let description = defaultDesc;
  let image = defaultImage;

  const cfg = supabaseConfig();
  if (cfg && (slug || workId)) {
    try {
      const work = slug
        ? await fetchWorkBySlug(cfg, slug)
        : await fetchWorkById(cfg, workId);
      if (work) {
        pageUrl = absoluteUrl(origin, `/works/${encodeURIComponent(work.slug || work.id)}`);
        title = work.title?.trim() || PRODUCT_NAME;
        const syn = (work.short_synopsis || work.synopsis || '').trim();
        description = syn ? truncate(syn) : defaultDesc;
        if (work.cover_path && work.rating !== '18+') {
          image = absoluteUrl(origin, `/api/cover?work=${encodeURIComponent(work.id)}&v=${encodeURIComponent(work.cover_path)}`);
        } else if (work.cover_path) {
          const signed = await signCoverUrl(cfg, work.cover_path);
          if (signed) image = signed;
        }
      } else if (slug) {
        pageUrl = absoluteUrl(origin, `/works/${encodeURIComponent(slug)}`);
      } else if (workId) {
        pageUrl = absoluteUrl(origin, `/`);
      }
    } catch {
      /* fall through to defaults */
    }
  } else if (slug) {
    pageUrl = absoluteUrl(origin, `/works/${encodeURIComponent(slug)}`);
  }

  const html = renderOgHtml({
    title,
    description,
    image,
    pageUrl,
    siteName: PRODUCT_NAME,
  });

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=86400',
      'X-Robots-Tag': 'noindex',
      'Vary': 'User-Agent',
    },
  });
}
