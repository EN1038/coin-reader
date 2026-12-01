export function env(name: string): string | undefined {
  const v = process.env[name];
  if (v == null || !String(v).trim()) return undefined;
  return String(v).trim();
}

export function requireEnv(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`MISSING_ENV:${name}`);
  return v;
}

export function omiseEnabled(): boolean {
  const flag = (env('OMISE_ENABLED') || '').toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') return false;
  return Boolean(env('OMISE_SECRET_KEY') && env('OMISE_PUBLIC_KEY'));
}

export function supabaseConfig(): { url: string; anon: string; service: string } {
  const url = (env('SUPABASE_URL') || env('VITE_SUPABASE_URL') || '').replace(/\/$/, '');
  const service = env('SUPABASE_SERVICE_ROLE_KEY') || '';
  // Publishable / legacy anon — fall back to service for gateway apikey only
  const anon =
    env('SUPABASE_ANON_KEY')
    || env('VITE_SUPABASE_ANON_KEY')
    || env('SUPABASE_PUBLISHABLE_KEY')
    || service;
  if (!url || !service) {
    throw new Error('MISSING_ENV:SUPABASE');
  }
  return { url, anon, service };
}
