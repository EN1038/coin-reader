/** Align UI countdown + poll window with PromptPay charge expires_at (15 min). */
export const QR_TTL_MS = 15 * 60 * 1000;

/** Effective deadline = min(provider expires_at, createdAt + 15m). */
export function effectiveQrDeadlineMs(expiresAt: string | null | undefined, createdAt: string): number {
  const created = new Date(createdAt).getTime();
  const localCap = (Number.isFinite(created) ? created : Date.now()) + QR_TTL_MS;
  const providerExpiry = expiresAt ? new Date(expiresAt).getTime() : Number.POSITIVE_INFINITY;
  return Math.min(Number.isFinite(providerExpiry) ? providerExpiry : localCap, localCap);
}

/** MM:SS under/equal 60 minutes; HH:MM:SS when remaining > 60 min. */
export function formatCountdown(msLeft: number): string {
  const sec = Math.max(0, Math.ceil(msLeft / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (sec > 3600) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}
