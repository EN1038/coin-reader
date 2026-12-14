import assert from 'node:assert/strict';
import {
  authBootstrapAction,
  decideAuthRead,
  isTransientAuthFailure,
  isProvisionalSessionUser,
  sessionUserFromAuthUser,
  shouldRedirectToLogin,
  TransientAuthError,
} from '../src/lib/authSession.ts';
import { deferDeviceRevokeCheck } from '../src/lib/device.ts';
import {
  isProfileCompletionExemptPath,
  needsProfileCompletion,
  profileCompletionHref,
  safeProfileNext,
} from '../src/lib/profileCompletion.ts';

let passed = 0;
function ok(cond: unknown, label: string) {
  assert.equal(cond, true, label);
  console.log(`PASS ${++passed}: ${label}`);
}

// Hard refresh starts with no in-memory user while storage is still being read.
ok(shouldRedirectToLogin(true, false) === false, 'hydration must not redirect to login');
ok(shouldRedirectToLogin(true, true) === false, 'hydration with a known user must not redirect');
ok(shouldRedirectToLogin(false, true) === false, 'restored session stays on the page');
ok(shouldRedirectToLogin(false, false) === true, 'signed-out reader is sent to login only after hydration');

const frames = [
  { loading: true, userId: null },
  { loading: true, userId: 'user-1' },
  { loading: false, userId: 'user-1' },
];
ok(
  frames.every((frame) => shouldRedirectToLogin(frame.loading, Boolean(frame.userId)) === false),
  'library/wallet hard navigation keeps the stored session through every frame',
);

ok(decideAuthRead({
  hasSession: true, hasVerifiedUser: true, sessionTransient: false, userTransient: false,
}) === 'verified', 'server-validated user is verified');
ok(decideAuthRead({
  hasSession: true, hasVerifiedUser: false, sessionTransient: false, userTransient: true,
}) === 'provisional', 'transient getUser failure keeps the stored session');
ok(decideAuthRead({
  hasSession: true, hasVerifiedUser: false, sessionTransient: false, userTransient: false,
}) === 'anonymous', 'confirmed missing user is signed out');
ok(decideAuthRead({
  hasSession: false, hasVerifiedUser: false, sessionTransient: true, userTransient: false,
}) === 'retry', 'transient session read is retried instead of treated as logout');
ok(decideAuthRead({
  hasSession: false, hasVerifiedUser: false, sessionTransient: false, userTransient: false,
}) === 'anonymous', 'empty storage is anonymous');

ok(authBootstrapAction({
  event: 'SIGNED_OUT', sessionUserId: null, currentUserId: 'user-1',
}) === 'clear', 'explicit sign-out clears the app session');
ok(authBootstrapAction({
  event: 'INITIAL_SESSION', sessionUserId: null, currentUserId: null,
}) === 'ignore', 'null INITIAL_SESSION does not clear — retryable refresh keeps storage');
ok(authBootstrapAction({
  event: 'INITIAL_SESSION', sessionUserId: 'user-1', currentUserId: null,
}) === 'ignore', 'boot getSession owns the first paint; INITIAL_SESSION does not double-fetch');
ok(authBootstrapAction({
  event: 'SIGNED_IN', sessionUserId: 'user-1', currentUserId: null,
}) === 'hydrate', 'sign-in hydrates a missing app user');
ok(authBootstrapAction({
  event: 'SIGNED_IN', sessionUserId: 'user-1', currentUserId: 'user-1',
}) === 'ignore', 'tab-focus SIGNED_IN does not rebuild the same user');
ok(authBootstrapAction({
  event: 'TOKEN_REFRESHED', sessionUserId: 'user-1', currentUserId: 'user-1',
}) === 'ignore', 'token refresh keeps the current user');
ok(authBootstrapAction({
  event: 'TOKEN_REFRESHED', sessionUserId: 'user-1', currentUserId: null,
}) === 'hydrate', 'token refresh restores a user the UI missed');
ok(authBootstrapAction({
  event: 'USER_UPDATED', sessionUserId: 'user-1', currentUserId: 'user-1',
}) === 'hydrate', 'profile updates refresh the session user');
ok(authBootstrapAction({
  event: 'PASSWORD_RECOVERY', sessionUserId: 'user-1', currentUserId: null,
}) === 'hydrate', 'password recovery keeps the recovery session');
ok(authBootstrapAction({
  event: 'PASSWORD_RECOVERY', sessionUserId: 'user-1', currentUserId: 'user-1',
}) === 'ignore', 'password recovery does not sign out an already restored user');

ok(isTransientAuthFailure(new TransientAuthError()) === true, 'our retry error is transient');
ok(isTransientAuthFailure({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }) === true, 'auth-js retryable fetch is transient');
ok(isTransientAuthFailure({ name: 'AuthApiError', message: 'invalid claim', status: 401 }) === false, 'invalid session is not transient');
ok(isTransientAuthFailure({ name: 'AuthApiError', message: 'upstream', status: 503 }) === true, 'auth 5xx is transient');

const provisional = sessionUserFromAuthUser({
  id: 'abcdef1234567890',
  email: 'reader@example.com',
  user_metadata: { display_name: 'Reader', avatar_url: 'https://cdn.example/a.png' },
});
ok(provisional.id === 'abcdef1234567890', 'provisional user keeps the auth id');
ok(provisional.display_name === 'Reader', 'provisional user keeps display name from metadata');
ok(provisional.email === 'reader@example.com', 'provisional user keeps email');
ok(provisional.watermark_id === 'abcdef12', 'provisional watermark is the id prefix');
ok(provisional.is_adult === false, 'provisional user does not unlock 18+ before the profile loads');
ok(isProvisionalSessionUser(provisional) === true, 'storage fallback is marked provisional so profile can reload');
ok(isProvisionalSessionUser({
  id: 'u', email: 'a@b.c', display_name: 'A', watermark_id: 'u',
}) === false, 'a verified session user is not provisional');

const fallbackName = sessionUserFromAuthUser({ id: 'zzzzzzzz', email: 'only@example.com' });
ok(fallbackName.display_name === 'only@example.com', 'provisional display name falls back to email');

ok(deferDeviceRevokeCheck('/auth/google/callback') === true, 'google callback registers the browser before a revoke check');
ok(deferDeviceRevokeCheck('/auth/line/callback/') === true, 'line callback registers the browser before a revoke check');
ok(deferDeviceRevokeCheck('/auth/login') === false, 'a restored session on other pages still checks revocation');
ok(deferDeviceRevokeCheck('/') === false, 'home still checks revocation');

ok(needsProfileCompletion(null) === false, 'signed-out users do not need profile completion');
ok(needsProfileCompletion({ birth_date: null }) === true, 'missing birth date blocks the app');
ok(needsProfileCompletion({ birth_date: '  ' }) === true, 'blank birth date still needs completion');
ok(needsProfileCompletion({ birth_date: '2000-01-01' }) === false, 'completed profiles may leave the form');
ok(isProfileCompletionExemptPath('/auth/complete') === true, 'completion form itself is exempt');
ok(isProfileCompletionExemptPath('/auth/line/complete') === true, 'line completion form is exempt');
ok(isProfileCompletionExemptPath('/legal/tos') === true, 'terms linked from the form stay open');
ok(isProfileCompletionExemptPath('/') === false, 'home redirects incomplete accounts back');
ok(safeProfileNext('https://evil.example/') === '/', 'external next values are rejected');
ok(profileCompletionHref('/wallet') === '/auth/complete?next=%2Fwallet', 'gate returns to the form with a safe next');

console.log(`auth session tests passed: ${passed}`);
