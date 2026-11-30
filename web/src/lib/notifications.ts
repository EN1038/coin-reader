import { readPathFor } from './access';
import type { AppNotification } from './types';

/** Deep-link for a notification — chapter read path when possible. */
export function notificationHref(n: AppNotification): string | null {
  if (n.work_id && n.chapter_id && (n.work_kind === 'manga' || n.work_kind === 'novel')) {
    return readPathFor({ id: n.work_id, kind: n.work_kind }, n.chapter_id);
  }
  if (n.work_slug) return `/works/${encodeURIComponent(n.work_slug)}`;
  if (n.work_id) return `/works/${encodeURIComponent(n.work_id)}`;
  return null;
}
