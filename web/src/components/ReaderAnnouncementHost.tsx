import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import {
  isPopupActive,
  listCreatorAnnouncements,
  listReadCreatorAnnouncementIds,
  markCreatorAnnouncementRead,
  type CreatorAnnouncement,
} from '../lib/creatorAnnouncements';
import { notifyError } from '../lib/errors';
import { AnnouncementPopup } from './AnnouncementPopup';

/** Skip while reading / auth / desks so the strip and CMS stay uninterrupted. */
const SKIP = [/^\/read\//, /^\/auth\//, /^\/writer/, /^\/admin/];

/** Popup unread reader/both announcements for signed-in users on the public shell. */
export function ReaderAnnouncementHost() {
  const { user } = useApp();
  const { pathname } = useLocation();
  const [unread, setUnread] = useState<CreatorAnnouncement[]>([]);

  useEffect(() => {
    if (!user || SKIP.some((re) => re.test(pathname))) {
      setUnread([]);
      return;
    }
    let cancelled = false;
    Promise.all([
      listCreatorAnnouncements({ audience: 'reader' }),
      listReadCreatorAnnouncementIds(user.id),
    ])
      .then(([rows, read]) => {
        if (!cancelled) setUnread(rows.filter((row) => !read.has(row.id) && isPopupActive(row)));
      })
      .catch((e) => {
        if (!cancelled) notifyError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, pathname]);

  async function closeNews() {
    const row = unread[0];
    if (!row || !user) return;
    setUnread((current) => current.filter((item) => item.id !== row.id));
    try {
      await markCreatorAnnouncementRead(row.id, user.id);
    } catch (error) {
      notifyError(error);
    }
  }

  if (!unread[0] || SKIP.some((re) => re.test(pathname))) return null;

  return (
    <AnnouncementPopup
      row={unread[0]}
      remaining={unread.length}
      archiveTo={`/news?id=${unread[0].id}`}
      onClose={() => { void closeNews(); }}
    />
  );
}
