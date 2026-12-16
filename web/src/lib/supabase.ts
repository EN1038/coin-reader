import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { realApi } from './real/api';
import type { CoinReaderApi } from './api';

const useMockFlag = (import.meta.env.VITE_USE_MOCK ?? 'true') === 'true';
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isMockMode = useMockFlag || !url || !anon;

let supabaseClient: SupabaseClient | null | undefined;

export function getSupabase(): SupabaseClient | null {
  if (isMockMode || !url || !anon) return null;
  if (supabaseClient !== undefined) return supabaseClient;
  supabaseClient = createClient(url, anon, {
    auth: { persistSession: true, autoRefreshToken: true },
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
