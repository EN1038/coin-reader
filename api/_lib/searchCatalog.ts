export type SearchCatalogConfig = { url: string; key: string };

export type SearchWork = {
  id: string; slug: string; title: string; status: string; rating: string; age_rating: string;
  tags?: string[]; country_access_mode: string; category?: string | null; kind?: string;
  synopsis?: string | null; short_synopsis?: string | null; author_id?: string | null; cover_path?: string | null;
  author_name?: string | null; language?: string | null; published_at?: string | null; latest_at?: string | null;
};

export const SEARCH_WORK_FILTERS = {
  status: 'eq.published', rating: 'eq.general', age_rating: 'neq.18', country_access_mode: 'eq.none',
};
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function searchCatalogConfig(): SearchCatalogConfig | null {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  return url && key ? { url: url.replace(/\/$/, ''), key } : null;
}

export function searchCatalogHeaders(config: SearchCatalogConfig) {
  return { apikey: config.key, Authorization: `Bearer ${config.key}`, Accept: 'application/json' };
}

export function isSearchableWork(work: SearchWork): boolean {
  return work.status === 'published' && work.rating === 'general'
    && work.age_rating !== '18' && work.country_access_mode === 'none'
    && !work.tags?.some((tag) => tag.trim() === '18+')
    && work.category?.trim() !== '18+' && Boolean(work.slug?.trim());
}

/** Signed URL for a cover in the private `covers` bucket (share previews cache it, so 7 days). */
export async function signCoverUrl(config: SearchCatalogConfig, coverPath: string, signal?: AbortSignal): Promise<string | null> {
  const encoded = coverPath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  if (!encoded) return null;
  const res = await fetch(`${config.url}/storage/v1/object/sign/covers/${encoded}`, {
    method: 'POST', signal,
    headers: { ...searchCatalogHeaders(config), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 60 * 60 * 24 * 7 }),
  });
  if (!res.ok) return null;
  const body = await res.json() as { signedURL?: string; signedUrl?: string };
  const signed = body.signedURL || body.signedUrl;
  if (!signed) return null;
  if (/^https?:\/\//i.test(signed)) return signed;
  return `${config.url}/storage/v1${signed.startsWith('/') ? signed : `/${signed}`}`;
}

// For use inside logic trees (or=(...)) only; a plain `col=eq.value` must NOT be quoted.
// PostgREST reserves punctuation in filter values; quote and escape the literal.
export function eqLiteral(value: string): string {
  return 'eq."' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
}
