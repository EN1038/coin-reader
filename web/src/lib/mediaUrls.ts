/** Public helpers for Cloudflare media Worker (R2). Signing stays server-side. */

function mediaBase(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const raw = env?.VITE_MEDIA_BASE_URL?.trim() || '';
  return raw.replace(/\/+$/, '');
}

export function mediaEnabled(): boolean {
  return Boolean(mediaBase());
}

export function mediaBaseUrl(): string {
  return mediaBase();
}

/** Stable public cover URL on the media Worker (copy-on-miss from Supabase). */
export function publicMediaCoverUrl(path: string): string | null {
  const base = mediaBase();
  const key = path.trim().replace(/^\/+/, '');
  if (!base || !key || key.includes('..')) return null;
  return `${base}/covers/${key.split('/').map(encodeURIComponent).join('/')}`;
}
