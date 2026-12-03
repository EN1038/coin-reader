export type TakedownNoticeInput = {
  reporter_name: string;
  reporter_email: string;
  reporter_phone?: string;
  work_url: string;
  detail: string;
  evidence?: string;
  sworn: boolean;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Mirrors submit_takedown checks so the form fails before the network call. */
export function takedownNoticeError(input: TakedownNoticeInput): string | null {
  if (!input.sworn) return 'GOOD_FAITH_REQUIRED';
  const name = input.reporter_name.trim();
  const email = input.reporter_email.trim();
  const phone = (input.reporter_phone ?? '').trim();
  const url = input.work_url.trim();
  const detail = input.detail.trim();
  const evidence = input.evidence ?? '';
  if (name.length < 2 || name.length > 200) return 'INVALID_NAME';
  if (!EMAIL.test(email) || email.length > 200) return 'INVALID_EMAIL';
  if (phone.length > 40) return 'INVALID_PHONE';
  if (url.length < 3 || url.length > 500) return 'INVALID_WORK_URL';
  if (detail.length < 20 || detail.length > 4000) return 'CLAIM_TOO_SHORT';
  if (evidence.length > 2000) return 'EVIDENCE_TOO_LONG';
  return null;
}
