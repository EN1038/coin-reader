import type { CreatorAnnouncement } from '../lib/creatorAnnouncements';
import { creatorAnnouncementImageUrl } from '../lib/creatorAnnouncements';

export function CreatorAnnouncementView({ row }: { row: CreatorAnnouncement }) {
  return (
    <article className="creator-news-article">
      <div className="creator-news-date">{new Date(row.published_at || row.created_at).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
      <h2>{row.title}</h2>
      <p className="creator-news-body">{row.body}</p>
      {row.image_paths.length > 0 && (
        <div className="creator-news-images">
          {row.image_paths.map((path, index) => (
            <img key={`${path}-${index}`} src={creatorAnnouncementImageUrl(path)} alt={`${row.title} ภาพที่ ${index + 1}`} loading="lazy" />
          ))}
        </div>
      )}
    </article>
  );
}
