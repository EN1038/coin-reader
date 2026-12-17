import type { Work } from './types';
import { workIsAdult } from './adultCatalog';

/** Catalog rows are published in the database; a finished series maps to `completed` in the UI. */
export function publicCoverUrl(work: Pick<Work, 'id' | 'status' | 'rating'>, path: string | null): string | null {
  if (!path || workIsAdult(work.rating) || (work.status !== 'published' && work.status !== 'completed')) return null;
  return `/api/cover?work=${encodeURIComponent(work.id)}&v=${encodeURIComponent(path)}`;
}
