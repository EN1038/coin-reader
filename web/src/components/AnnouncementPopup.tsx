import { Link } from 'react-router-dom';
import { CreatorAnnouncementView } from './CreatorAnnouncementView';
import type { CreatorAnnouncement } from '../lib/creatorAnnouncements';

type Props = {
  row: CreatorAnnouncement;
  remaining: number;
  archiveTo: string;
  onClose: () => void;
  title?: string;
};

/** Shared unread-news dialog for Creator desk and reader shell. */
export function AnnouncementPopup({
  row,
  remaining,
  archiveTo,
  onClose,
  title = 'ข่าวสารจาก Stock Comic',
}: Props) {
  return (
    <div
      className="creator-news-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="creator-news-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="creator-news-dialog-head">
          <span>{title}</span>
          <button type="button" autoFocus aria-label="ปิดประกาศ" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="creator-news-dialog-content">
          <CreatorAnnouncementView row={row} />
        </div>
        <div className="creator-news-dialog-foot">
          <Link to={archiveTo} onClick={onClose}>
            อ่านในหน้าข่าวสาร
          </Link>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            รับทราบ{remaining > 1 ? ` (${remaining} ข่าว)` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
