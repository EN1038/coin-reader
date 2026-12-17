const encoder = new TextEncoder();

export function mediaBaseOnly(): string | null {
  const base = (process.env.MEDIA_BASE_URL || process.env.VITE_MEDIA_BASE_URL || '').trim().replace(/\/+$/, '');
  return base || null;
}

export function mediaConfig(): {
  base: string;
  secret: string;
  supabaseUrl: string;
  anonKey: string;
} | null {
  const base = mediaBaseOnly();
  const secret = (process.env.MEDIA_SIGNING_SECRET || '').trim();
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  if (!base || !secret || !supabaseUrl || !anonKey) return null;
  return { base, secret, supabaseUrl, anonKey };
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function signPageUrl(base: string, secret: string, path: string, ttlSec = 300): Promise<string> {
  const key = path.trim().replace(/^\/+/, '');
  if (!key || key.includes('..')) throw new Error('INVALID_PATH');
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = await hmacHex(secret, `pages:${exp}:${key}`);
  const encoded = key.split('/').map(encodeURIComponent).join('/');
  return `${base}/pages/${encoded}?exp=${exp}&sig=${sig}`;
}

export function coverMediaUrl(base: string, path: string): string | null {
  const key = path.trim().replace(/^\/+/, '');
  if (!key || key.includes('..')) return null;
  return `${base}/covers/${key.split('/').map(encodeURIComponent).join('/')}`;
}
