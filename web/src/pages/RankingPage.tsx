import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BrandMascot } from '../components/BrandAssets';
import { Cover } from '../components/CoverCard';
import { PageLoading } from '../components/PageLoading';
import { CoverBadges } from '../components/SeriesCard';
import { IconCrown, IconEye, IconStar } from '../components/icons';
import { useAdultCatalog } from '../context/AdultCatalogContext';
import { formatCount, kindLabel } from '../lib/format';
import { api } from '../lib/supabase';
import type { Work } from '../lib/types';

const TABS = [
  { id: 'daily', label: 'รายวัน' },
  { id: 'weekly', label: 'รายสัปดาห์' },
  { id: 'monthly', label: 'รายเดือน' },
] as const;

type TabId = (typeof TABS)[number]['id'];

function parseTab(raw: string | null): TabId {
  if (raw === 'weekly' || raw === 'monthly' || raw === 'daily') return raw;
  return 'daily';
}

export function RankingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { revision: adultRevision } = useAdultCatalog();
  const tab = parseTab(searchParams.get('tab'));
  const [works, setWorks] = useState<Work[]>([]);
  const [loading, setLoading] = useState(true);

  function setTab(next: TabId) {
    setSearchParams(next === 'daily' ? {} : { tab: next }, { replace: true });
  }

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api.listWorks({ kind: 'manga', sort: tab })
      .then((list) => {
        if (alive) setWorks(list);
      })
      .catch(() => {
        if (alive) setWorks([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, adultRevision]);

  return (
    <div className="ranking-page">
      <div className="page-head ranking-head">
        <h1><IconCrown size={26} className="sec-ic" />อันดับ</h1>
        <p className="muted">เรื่องยอดนิยมแยกตามช่วงวัน สัปดาห์ และเดือน</p>
      </div>

      <div className="cm-rank-tabs ranking-tabs" role="tablist" aria-label="ช่วงอันดับ">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'on' : undefined}
            onClick={() => setTab(t.id as TabId)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <PageLoading label="กำลังโหลดอันดับ…" />
      ) : works.length === 0 ? (
        <div className="cm-empty ranking-empty">
          <BrandMascot size="sm" />
          <p>ยังไม่มีข้อมูลอันดับในช่วงนี้</p>
        </div>
      ) : (
        <ol className="rank-board">
          {works.map((w, i) => {
            const rank = i + 1;
            return (
              <li key={w.id}>
                <Link to={`/works/${w.slug}`} className="rank-board-row">
                  <span className={`rank-board-no${rank <= 3 ? ' is-top' : ''}`} aria-label={`อันดับ ${rank}`}>
                    {rank}
                  </span>
                  <span className="rank-board-cover">
                    <Cover work={w} />
                  </span>
                  <span className="rank-board-copy">
                    <span className="rank-board-title">
                      <strong>{w.title}</strong>
                      <CoverBadges work={w} />
                    </span>
                    <small>{w.author_name} · {kindLabel(w.kind)} · {w.category}</small>
                    <small className="meta-inline">
                      <IconStar size={12} className="ic-star" /> {w.score.toFixed(1)}
                      {' · '}
                      {w.chapter_count} ตอน
                      {' · '}
                      {w.status === 'completed' ? 'จบ' : 'กำลังดำเนินเรื่อง'}
                    </small>
                  </span>
                  <span className="rank-board-views meta-inline">
                    <IconEye size={14} /> {formatCount(w.views)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
