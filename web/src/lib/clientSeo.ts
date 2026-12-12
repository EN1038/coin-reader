import { useEffect } from 'react';
import { BRAND_TITLE, cleanSeoText, DEFAULT_SHARE_IMAGE, publicUrl } from './publicSeo';

function meta(key: string, value: string | undefined) {
  const attr = key.startsWith('og:') ? 'property' : 'name';
  const existing = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (value === undefined) { existing?.remove(); return; }
  const tag = existing ?? document.createElement('meta');
  tag.setAttribute(attr, key);
  tag.content = value;
  if (!existing) document.head.appendChild(tag);
}

export function applyClientSeo(title: string, description: string, path?: string, noindex = false) {
  document.title = title;
  const url = path ? publicUrl(path) : undefined;
  const canonical = document.head.querySelector<HTMLLinkElement>('link[rel=canonical]');
  if (url) {
    const link = canonical ?? document.createElement('link');
    link.rel = 'canonical';
    link.href = url;
    if (!canonical) document.head.appendChild(link);
  } else canonical?.remove();
  meta('description', description || undefined);
  meta('robots', noindex ? 'noindex, follow' : undefined);
  meta('og:title', title);
  meta('og:description', description || undefined);
  meta('og:url', url);
  meta('og:image', DEFAULT_SHARE_IMAGE);
  meta('twitter:title', title);
  meta('twitter:description', description || undefined);
}

export function useItemSeo(path: string | undefined, name: string | undefined, description: string | null | undefined, noindex = false) {
  useEffect(() => {
    if (!name && !noindex) return;
    applyClientSeo(name ? `${name} | ${BRAND_TITLE}` : BRAND_TITLE, cleanSeoText(description, 160), path, noindex);
  }, [path, name, description, noindex]);
}
