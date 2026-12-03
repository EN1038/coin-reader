import { Link } from 'react-router-dom';
import type { Work } from '../../lib/types';
import { BrandMascot } from '../BrandAssets';
import { IconChevronRight } from '../icons';
import { HomeBookCover } from './HomeBookCover';

export type ContinueItem = {
  work: Work;
  chapterId: string;
  chapterNumber: number;
  progressPct: number;
};

export function ContinueReadingCard({
  user,
  items,
}: {
  user: boolean;
  items: ContinueItem[];
}) {
  return (
    <section className="card hv7-card-pad reveal" aria-label="อ่านต่อจากที่ค้างไว้">
      <div className="hv7-sec-head">
        <h2>อ่านต่อจากที่ค้างไว้</h2>
        {user && (
          <Link to="/library?tab=history" className="link-arrow">
            ทั้งหมด
            <IconChevronRight size={16} />
          </Link>
        )}
      </div>

      {!user ? (
        <div className="hv7-empty">
          <span className="bob" style={{ display: 'inline-flex' }}>
            <BrandMascot size="md" />
          </span>
          <p>เข้าสู่ระบบเพื่อบันทึกความคืบหน้า</p>
          <Link to="/auth/login" className="btn-cobalt">เข้าสู่ระบบ</Link>
        </div>
      ) : items.length === 0 ? (
        <div className="hv7-empty">
          <BrandMascot size="sm" />
          <p>ยังไม่มีประวัติการอ่าน</p>
          <Link to="/discover" className="btn-cobalt">เริ่มเลือกเรื่อง</Link>
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {items.slice(0, 3).map((item) => (
            <li key={item.work.id}>
              <Link
                to={`/read/${item.work.kind}/${item.work.id}/${item.chapterId}`}
                className="continue-row"
              >
                <span className="continue-cover">
                  <HomeBookCover
                    title={item.work.title}
                    coverUrl={item.work.cover_url}
                    work={item.work}
                  />
                </span>
                <span className="continue-copy">
                  <strong className="clamp1">{item.work.title}</strong>
                  <small>ตอนที่ {item.chapterNumber}</small>
                  <span className="progress-bar" aria-label={`ความคืบหน้า ${item.progressPct}%`}>
                    <span style={{ width: `${item.progressPct}%` }} />
                  </span>
                </span>
                <span className="btn-cobalt" style={{ padding: '.35rem .75rem', fontSize: '.8rem' }}>อ่านต่อ</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
