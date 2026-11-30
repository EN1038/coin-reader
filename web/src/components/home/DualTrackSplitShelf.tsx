import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Work } from '../../lib/types';
import { useSiteAsset } from '../../context/SiteAssetsContext';
import { BrandMascot } from '../BrandAssets';
import { AgeRatingBadge } from '../AgeRatingBadge';
import { IconBook, IconChevronRight, IconSparkles } from '../icons';

function ShelfTrack({
  title,
  subtitle,
  moreTo,
  works,
  grape,
  emptyLabel,
  emptyCta,
}: {
  title: string;
  subtitle: ReactNode;
  moreTo: string;
  works: Work[];
  grape?: boolean;
  emptyLabel: string;
  emptyCta?: { to: string; label: string };
}) {
  const fallback = useSiteAsset('cover_default');
  const shown = works.slice(0, 3);

  return (
    <div className={`card shelf-card reveal`}>
      <div className="bar" style={{ background: grape ? '#7C3AED' : '#1D63ED' }} />
      <div className="shelf-head">
        <div className="shelf-head-main">
          <span className={`shelf-icon${grape ? ' is-grape' : ''}`} aria-hidden>
            {grape ? <IconSparkles size={20} /> : <IconBook size={20} />}
          </span>
          <div className="shelf-head-copy">
            <h3>{title}</h3>
            <p>{subtitle}</p>
          </div>
        </div>
        <Link to={moreTo} className="link-arrow">
          ดูทั้งหมด
          <IconChevronRight size={16} />
        </Link>
      </div>

      <div className="shelf-box">
        <span className="wall-l" aria-hidden />
        <span className="wall-r" aria-hidden />
        <span className="ceil" aria-hidden />
        <span className="floor" aria-hidden />

        {shown.length === 0 ? (
          <div className="hv7-empty" style={{ position: 'relative', zIndex: 2, paddingBottom: 36 }}>
            <BrandMascot size="sm" />
            <p>{emptyLabel}</p>
            {emptyCta && (
              <Link to={emptyCta.to} className="btn-cobalt">{emptyCta.label}</Link>
            )}
          </div>
        ) : (
          <>
            <div className="books">
              {shown.map((w) => (
                <Link key={w.id} to={`/works/${w.slug}`} className="vol" aria-label={w.title}>
                  <span className="fshadow" aria-hidden />
                  <span className="book">
                    <span className="backc" aria-hidden />
                    <span className="pages" aria-hidden />
                    <span className="bcover">
                      <img src={w.cover_url?.trim() || fallback} alt="" loading="lazy" />
                      <span className="cover-badges"><AgeRatingBadge work={w} /></span>
                      <span className="sheen" aria-hidden />
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function DualTrackSplitShelf({
  translated,
  canvas,
  loading,
}: {
  translated: Work[];
  canvas: Work[];
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div className="hv7-split" aria-hidden>
        <div className="hv7-skel" style={{ minHeight: 320 }} />
        <div className="hv7-skel" style={{ minHeight: 320 }} />
      </div>
    );
  }

  return (
    <section className="hv7-split" aria-label="ชั้นวางหนังสือแนะนำ">
      <ShelfTrack
        title="งานแปล"
        subtitle={(
          <>
            <span className="shelf-line">คัดสรรเรื่องแปลคุณภาพ</span>
            <span className="shelf-line keep">อ่านต่อเนื่องทุกสัปดาห์</span>
          </>
        )}
        moreTo="/discover?origin=translation"
        works={translated}
        emptyLabel="กำลังเตรียมเรื่องแปลขึ้นชั้นนี้"
      />
      <ShelfTrack
        title="Canvas ต้นฉบับ"
        subtitle={(
          <>
            <span className="shelf-line">ผลงานต้นฉบับจาก Creator</span>
            <span className="shelf-line">บน Stock Comic</span>
          </>
        )}
        moreTo="/discover?origin=original"
        works={canvas}
        grape
        emptyLabel="Canvas ยังไม่มีเรื่องบนชั้นนี้"
        emptyCta={{ to: '/writer/register', label: 'ส่งผลงาน Canvas เรื่องแรก' }}
      />
    </section>
  );
}
