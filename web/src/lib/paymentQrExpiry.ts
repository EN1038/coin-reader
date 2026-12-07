/** Align the UI countdown and poll window with the PromptPay QR lifetime. */
export const QR_TTL_MS = 15 * 60 * 1000;

export function effectiveQrDeadlineMs(expiresAt: string | null | undefined, createdAt: string): number {
  const created = new Date(createdAt).getTime();
  const localCap = (Number.isFinite(created) ? created : Date.now()) + QR_TTL_MS;
  const providerExpiry = expiresAt ? new Date(expiresAt).getTime() : Number.POSITIVE_INFINITY;
  return Math.min(Number.isFinite(providerExpiry) ? providerExpiry : localCap, localCap);
}

export function formatCountdown(msLeft: number): string {
  const sec = Math.max(0, Math.ceil(msLeft / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return sec > 3600
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

