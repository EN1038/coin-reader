/**
 * Dynamic sitemap including published works from Supabase.
 * Served at /api/sitemap — optional; static /sitemap.xml covers core pages.
 */
export const config = { runtime: 'edge' };

const SITE = 'https://stockcomic.vercel.app';

function env(name: string): string | undefined {
  return process.env[name] || undefined;
}

function supabaseConfig(): { url: string; key: string } | null {
  const url = env('SUPABASE_URL') || env('VITE_SUPABASE_URL');
  const key = env('SUPABASE_ANON_KEY') || env('VITE_SUPABASE_ANON_KEY');
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ''), key };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const STATIC_PATHS: Array<{ path: string; changefreq: string; priority: string }> = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/discover', changefreq: 'daily', priority: '0.9' },
  { path: '/ranking', changefreq: 'daily', priority: '0.8' },
  // TWILIGHT_COLLECTION_HIDDEN
  // { path: '/events', changefreq: 'weekly', priority: '0.6' },
  { path: '/help', changefreq: 'monthly', priority: '0.4' },
  { path: '/guide', changefreq: 'monthly', priority: '0.4' },
  { path: '/legal/tos', changefreq: 'monthly', priority: '0.3' },
  { path: '/legal/privacy', changefreq: 'monthly', priority: '0.3' },
  { path: '/legal/coins', changefreq: 'monthly', priority: '0.3' },
  { path: '/legal/takedown', changefreq: 'monthly', priority: '0.3' },
];

export default async function handler(): Promise<Response> {
  const urls: string[] = [];

  for (const row of STATIC_PATHS) {
    urls.push(
      `  <url>\n    <loc>${escapeXml(`${SITE}${row.path}`)}</loc>\n    <changefreq>${row.changefreq}</changefreq>\n    <priority>${row.priority}</priority>\n  </url>`,
    );
  }

  const cfg = supabaseConfig();
  if (cfg) {
    try {
      const res = await fetch(
        `${cfg.url}/rest/v1/works?status=eq.published&select=slug,updated_at,latest_at&order=latest_at.desc.nullslast&limit=5000`,
        {
          headers: {
            apikey: cfg.key,
            Authorization: `Bearer ${cfg.key}`,
            Accept: 'application/json',
          },
        },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<{ slug?: string; updated_at?: string; latest_at?: string }>;
        for (const w of rows) {
          const slug = (w.slug || '').trim();
          if (!slug) continue;
          const lastmod = (w.latest_at || w.updated_at || '').slice(0, 10);
          urls.push(
            `  <url>\n    <loc>${escapeXml(`${SITE}/works/${encodeURIComponent(slug)}`)}</loc>${
              lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : ''
            }\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>`,
          );
        }
      }
    } catch {
      /* keep static urls */
    }
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
