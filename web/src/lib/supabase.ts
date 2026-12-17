import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { realApi } from './real/api';
import type { CoinReaderApi } from './api';

const useMockFlag = (import.meta.env.VITE_USE_MOCK ?? 'true') === 'true';
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isMockMode = useMockFlag || !url || !anon;

// Consume email credentials only in memory. The normal device restore must
// never sign out a recovery session or supply another account to this form.
const resetRoute = typeof window !== 'undefined' && /^\/auth\/reset\/*$/.test(window.location.pathname);
const resetType = resetRoute ? new URLSearchParams(window.location.hash.slice(1)).get('type') : null;
export const passwordClient = !isMockMode && url && anon && (resetType === 'recovery' || resetType === 'invite')
  ? createClient(url, anon, {
      auth: {
        storageKey: 'stockcomic-password-setup',
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: true,
      },
    })
  : null;

let supabaseClient: SupabaseClient | null | undefined;

export function getSupabase(): SupabaseClient | null {
  if (isMockMode || !url || !anon) return null;
  if (supabaseClient !== undefined) return supabaseClient;
  supabaseClient = createClient(url, anon, {
    auth: { detectSessionInUrl: !resetRoute, persistSession: true, autoRefreshToken: true },
  });
  return supabaseClient;
}

/** Mock stays out of the prod entry graph unless VITE_USE_MOCK is on. */
export const api: CoinReaderApi = isMockMode
  ? (await import('./mock/api')).mockApi
  : realApi;

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
