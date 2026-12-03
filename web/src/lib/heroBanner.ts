import type { HeroBanner } from './types';

export const CREATOR_APPLY_PATH = '/writer/register';

/** Creator promo: guests → login (then register); signed-in readers → writer apply. */
export function resolveBannerHref(
  banner: Pick<HeroBanner, 'href' | 'image_url' | 'title'>,
  loggedIn: boolean,
): string {
  const raw = (banner.href || '/discover').trim() || '/discover';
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
