import { readPathFor } from './access';
import type { AppNotification, AppNotificationKind } from './types';

/**
 * TWILIGHT_COLLECTION_HIDDEN — see web/src/lib/hiddenFeatures.ts
 * Hide achievement / collection / creator_reward unlock spam while UI is gated.
 */
const HIDDEN_NOTIFICATION_KINDS = new Set<AppNotificationKind>([
  'achievement',
  'collection',
  'creator_reward',
]);

export function isNotificationVisible(n: Pick<AppNotification, 'kind' | 'title'>): boolean {
  if (HIDDEN_NOTIFICATION_KINDS.has(n.kind)) return false;
  if (/ปลดล็อกความสำเร็จ/i.test(n.title)) return false;
  return true;
}

export function filterVisibleNotifications<T extends Pick<AppNotification, 'kind' | 'title'>>(rows: T[]): T[] {
  return rows.filter(isNotificationVisible);
}

/** Deep-link for a notification — chapter read path when possible. */
export function notificationHref(n: AppNotification): string | null {
  if (n.href && n.href.startsWith('/') && !n.href.startsWith('//')) return n.href;
  if (n.work_id && n.chapter_id && (n.work_kind === 'manga' || n.work_kind === 'novel')) {
    return readPathFor({ id: n.work_id, kind: n.work_kind }, n.chapter_id);
  }
  if (n.work_slug) return `/works/${encodeURIComponent(n.work_slug)}`;
  if (n.work_id) return `/works/${encodeURIComponent(n.work_id)}`;
  return null;
}
