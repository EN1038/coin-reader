import type { SessionUser } from './types';

/**
 * Decisions for restoring a Supabase session on hard navigation.
 *
 * `@supabase/auth-js` 2.119 awaits `initialize()` inside `getSession()` /
 * `getUser()`, so the first read does not race ahead of localStorage.
 * `INITIAL_SESSION` can still arrive with a null session when a refresh
 * fails transiently (the client keeps the stored session). That event must
 * not be treated as a sign-out. `SIGNED_OUT` is the explicit clear.
 */

export class TransientAuthError extends Error {
  constructor(message = 'auth temporarily unavailable') {
    super(message);
    this.name = 'TransientAuthError';
  }
}

export type AuthReadDecision = 'anonymous' | 'verified' | 'provisional' | 'retry';

export function isTransientAuthFailure(error: unknown): boolean {
  if (error instanceof TransientAuthError) return true;
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  const status = 'status' in error && typeof error.status === 'number' ? error.status : 0;
  if (name === 'AuthRetryableFetchError') return true;
  if (status >= 500) return true;
  return /failed to fetch|networkerror|network request failed|load failed|timeout|aborterror|authretryablefetcherror/i
    .test(`${name} ${message}`);
}

/**
 * How to treat one auth read.
 * A stored session plus a transient `getUser()` failure stays logged in
 * (`provisional`) instead of rendering a logout. No session plus a transient
 * error is `retry` — not a sign-out.
 */
export function decideAuthRead(input: {
  hasSession: boolean;
  hasVerifiedUser: boolean;
  sessionTransient: boolean;
  userTransient: boolean;
}): AuthReadDecision {
  if (!input.hasSession) return input.sessionTransient ? 'retry' : 'anonymous';
  if (input.hasVerifiedUser) return 'verified';
  if (input.userTransient) return 'provisional';
  return 'anonymous';
}

export type AuthBootstrapAction = 'hydrate' | 'clear' | 'ignore';

/**
 * What the app should do with a Supabase auth event after the initial
 * `getSession()` boot. Same-user token refresh and tab-focus `SIGNED_IN`
 * do not rebuild the profile. `USER_UPDATED` does.
 */
export function authBootstrapAction(input: {
  event: string;
  sessionUserId: string | null;
  currentUserId: string | null;
}): AuthBootstrapAction {
  if (input.event === 'SIGNED_OUT') return 'clear';
  if (!input.sessionUserId) return 'ignore';
  if (input.event === 'INITIAL_SESSION') return 'ignore';
  if (input.event === 'USER_UPDATED') return 'hydrate';
  const sameUser = input.sessionUserId === input.currentUserId;
  if (
    sameUser
    && (input.event === 'SIGNED_IN' || input.event === 'TOKEN_REFRESHED' || input.event === 'PASSWORD_RECOVERY')
  ) {
    return 'ignore';
  }
  if (
    input.event === 'SIGNED_IN'
    || input.event === 'TOKEN_REFRESHED'
    || input.event === 'PASSWORD_RECOVERY'
  ) {
    return 'hydrate';
  }
  return 'ignore';
}

/** Route guards may send the reader to login only after hydration finishes. */
export function shouldRedirectToLogin(loading: boolean, hasUser: boolean): boolean {
  return !loading && !hasUser;
}

const PROVISIONAL_SESSION = Symbol.for('stock-comic.provisional-session');

type AuthUserLike = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

function metaString(meta: Record<string, unknown> | null | undefined, key: string): string {
  const value = meta?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** Profile-less user built from the persisted GoTrue session. */
export function sessionUserFromAuthUser(user: AuthUserLike): SessionUser {
  const meta = user.user_metadata ?? null;
  const email = user.email ?? '';
  const avatar = metaString(meta, 'avatar_url') || metaString(meta, 'picture') || null;
  const session: SessionUser = {
    id: user.id,
    email,
    display_name: metaString(meta, 'display_name') || email || 'ผู้ใช้',
    watermark_id: user.id.slice(0, 8),
    avatar_url: avatar,
    is_adult: false,
    birth_date: null,
    phone: null,
    phone_verified_at: null,
  };
  Object.defineProperty(session, PROVISIONAL_SESSION, { value: true });
  return session;
}

/** True when the user was restored from storage because server validation failed transiently. */
export function isProvisionalSessionUser(user: SessionUser | null | undefined): boolean {
  if (!user) return false;
  return (user as unknown as Record<symbol, boolean>)[PROVISIONAL_SESSION] === true;
}
