import { WRITER_POLICY_DEFAULT_VERSION } from './writerPolicyHtml';

export const WRITER_POLICY_VERSION = WRITER_POLICY_DEFAULT_VERSION;

export function writerPolicyAcceptKey(version = WRITER_POLICY_VERSION): string {
  return `writer-policy-accepted:${version || WRITER_POLICY_VERSION}`;
}

export function hasAcceptedWriterPolicy(version = WRITER_POLICY_VERSION): boolean {
  try {
    return sessionStorage.getItem(writerPolicyAcceptKey(version)) === '1';
  } catch {
    return false;
  }
}

export function markWriterPolicyAccepted(version = WRITER_POLICY_VERSION): void {
  try {
    sessionStorage.setItem(writerPolicyAcceptKey(version), '1');
  } catch {
    /* ignore */
  }
}
