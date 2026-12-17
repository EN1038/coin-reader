import type { SessionUser } from './types';

/** Logged-in account that still owes the birth-date step (Google / LINE / legacy). */
export function needsProfileCompletion(
  user: Pick<SessionUser, 'birth_date'> | null | undefined,
): boolean {
  if (!user) return false;
  return !String(user.birth_date ?? '').trim();
}

/**
 * Paths that incomplete accounts may still open: the form itself, OAuth returns,
 * and legal pages linked from the form (new tab or same tab).
 */
export function isProfileCompletionExemptPath(pathname: string): boolean {
  const path = pathname.split('?')[0]?.replace(/\/+$/, '') || '/';
  return (
    path === '/auth/reset'
    || path === '/auth/complete'
    || path === '/auth/line/complete'
    || path === '/auth/google/callback'
    || path === '/auth/line/callback'
    || path === '/legal/tos'
    || path === '/legal/privacy'
  );
}

/** Keep only in-app paths so `next` cannot escape the site. */
export function safeProfileNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  return next;
}

export function profileCompletionHref(next: string): string {
  return `/auth/complete?next=${encodeURIComponent(safeProfileNext(next))}`;
}
