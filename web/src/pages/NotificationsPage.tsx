import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IconBell, IconChevronRight } from '../components/icons';
import { PageLoading } from '../components/PageLoading';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { relativeTime } from '../lib/format';
import { notificationHref } from '../lib/notifications';
import { api } from '../lib/supabase';
import type { AppNotification } from '../lib/types';
import { notifyCode } from '../lib/errors';

export function NotificationsPage() {
  const { user, loading: authLoading } = useApp();
  const nav = useNavigate();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      nav('/auth/login?next=/notifications');
      return;
    }
    if (!api.listNotifications) {
      setItems([]);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    api.listNotifications(50)
      .then((list) => {
        if (alive) setItems(list);
      })
      .catch(() => {
        if (alive) {
          setItems([]);
          notifyCode('CNT-010');
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user, authLoading, nav]);

  async function openNotification(n: AppNotification) {
    const href = notificationHref(n);
    if (!n.read && api.markNotificationRead) {
      try {
        await api.markNotificationRead(n.id);
        setItems((prev) => prev.map((row) => (row.id === n.id ? { ...row, read: true } : row)));
      } catch {
        /* still navigate */
      }
    }
    if (href) nav(href);
    else toast.info('ไม่พบลิงก์ของรายการนี้');
  }

  async function markAllRead() {
    if (!api.markNotificationsRead) return;
    try {
      await api.markNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      toast.ok('อ่านทั้งหมดแล้ว');
    } catch {
      notifyCode('CNT-010');
    }
  }

  if (authLoading || loading) {
    return <PageLoading variant="full" label="กำลังโหลดการแจ้งเตือน…" />;
  }

  const unread = items.filter((n) => !n.read).length;

  return (
    <div className="page pad notifications-page">
      <div className="page-head notifications-head">
        <h1><IconBell size={26} className="sec-ic" />การแจ้งเตือน</h1>
        <p className="muted">
          {items.length
            ? unread
              ? `ยังไม่อ่าน ${unread} รายการ`
              : 'อ่านครบแล้ว'
            : 'ยังไม่มีการแจ้งเตือน'}
        </p>
        {unread > 0 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void markAllRead()}>
            อ่านทั้งหมด
          </button>
        )}
      </div>

      {!items.length ? (
        <div className="empty-state">
          <p>ยังไม่มีการแจ้งเตือน</p>
          <p className="muted">เมื่อเรื่องที่คุณติดตามมีตอนใหม่ จะแจ้งที่นี่</p>
          <Link to="/library" className="btn btn-primary btn-sm">ไปชั้นหนังสือ</Link>
        </div>
      ) : (
        <ul className="notifications-list">
          {items.map((n) => {
            const href = notificationHref(n);
            return (
              <li key={n.id}>
                <button
                  type="button"
                  className={`notifications-item${n.read ? '' : ' is-unread'}`}
                  onClick={() => void openNotification(n)}
                >
                  <div className="notifications-item-body">
                    <strong>{n.title}</strong>
                    <p>{n.body}</p>
                    <span>{relativeTime(n.created_at)}</span>
                  </div>
                  {href ? <IconChevronRight size={18} className="notifications-item-chev" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
