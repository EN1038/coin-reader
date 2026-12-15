import type { HeroBanner } from './types';

export const CREATOR_APPLY_PATH = '/writer/register';

/** Admin hero-banner href that opens the 18+ catalog flow (confirm / login). */
export const ADULT_ENABLE_HREF = '/?adult=1';

/** True when href carries `adult=1` (e.g. `/?adult=1`, `/discover?adult=1`). */
export function isAdultEnableHref(href: string): boolean {
  const raw = (href || '').trim();
  if (!raw) return false;
  try {
    const u = new URL(raw, 'http://local.invalid');
    return u.searchParams.get('adult') === '1';
  } catch {
    return false;
  }
}

/** Creator promo: guests → login (then register); signed-in readers → writer apply. */
export function resolveBannerHref(
  banner: Pick<HeroBanner, 'href' | 'image_url' | 'title'>,
  loggedIn: boolean,
): string {
  const raw = (banner.href || '/discover').trim() || '/discover';
  if (isAdultEnableHref(raw)) return ADULT_ENABLE_HREF;
  const path = raw.split('?')[0];
  const isCreatorPromo =
    path === CREATOR_APPLY_PATH
    || path === '/auth/signup'
    || path === '/writer'
    || (banner.image_url || '').includes('hero-creator')
    || (banner.title || '').includes('Creator');
  if (!isCreatorPromo) return raw;
  if (loggedIn) return CREATOR_APPLY_PATH;
  return `/auth/login?next=${encodeURIComponent(CREATOR_APPLY_PATH)}`;
}

export function isCreatorPromoHref(href: string, title?: string, imageUrl?: string) {
  const path = (href || '').split('?')[0];
  return (
    path === CREATOR_APPLY_PATH
    || path === '/auth/signup'
    || path === '/writer'
    || (imageUrl || '').includes('hero-creator')
    || (title || '').includes('Creator')
  );
}

export function workSlugFromHref(href: string): string | null {
  const path = (href || '').trim().split('?')[0] || '';
  const m = path.match(/\/works\/([^/]+)/);
  return m?.[1] ?? null;
}
