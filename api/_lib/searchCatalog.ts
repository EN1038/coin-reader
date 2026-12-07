export type SearchCatalogConfig = { url: string; key: string };

export type SearchWork = {
  id: string; slug: string; title: string; status: string; rating: string; age_rating: string;
  tags?: string[]; country_access_mode: string; category?: string | null; kind?: string;
  synopsis?: string | null; short_synopsis?: string | null; author_id?: string | null;
  author_name?: string | null; language?: string | null; updated_at?: string | null; latest_at?: string | null;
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

// PostgREST reserves punctuation in filter values; quote and escape the literal.
export function eqLiteral(value: string): string {
  return 'eq."' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
}
