/** True when the URL hash carries recovery/invite credentials for /auth/reset. */
export function isPasswordSetupHash(hash: string): boolean {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const type = params.get('type');
  return type === 'recovery' || type === 'invite' || params.has('access_token');
}
