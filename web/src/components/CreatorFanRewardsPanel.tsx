import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CollectionAssetImage } from './CollectionAssetImage';
import { toast } from './Toast';
import { errMessage, useApp } from '../context/AppContext';
import { api } from '../lib/supabase';

type RewardRow = Record<string, unknown>;

function fmtWindow(starts?: unknown, ends?: unknown) {
  const a = starts ? new Date(String(starts)).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) : null;
  const b = ends ? new Date(String(ends)).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) : null;
  if (!a && !b) return 'เปิดแจกตามเงื่อนไข';
  if (a && b) return `${a} – ${b}`;
  if (a) return `เริ่ม ${a}`;
  return `ถึง ${b}`;
}

function ruleLabel(rule: string) {
  const map: Record<string, string> = {
    qualified_work_chapters: 'อ่านตอนครบจำนวน',
    qualified_work_completed: 'อ่านจบเรื่อง',
    qualified_creator_works: 'อ่านผลงานครบจำนวนเรื่อง',
    follow_work: 'ติดตามผลงาน',
    follow_creator: 'ติดตาม Creator',
    follow_creator_before: 'ติดตาม Creator ก่อนกำหนด',
    qualified_category_chapters: 'อ่านหมวดหมู่ครบจำนวน',
    paid_unlock_work_chapters: 'ปลดล็อกตอน (สนับสนุน)',
    paid_unlock_creator_chapters: 'ปลดล็อกตอนของ Creator',
    work_purchase: 'ซื้อทั้งเรื่อง',
    paid_gold_spent_on_creator: 'สนับสนุน Creator ด้วย Gold',
  };
  return map[rule] || rule;
}

export function CreatorFanRewardsPanel(props: {
  mode: 'work' | 'author';
  workId?: string;
  authorId?: string;
  compact?: boolean;
}) {
  const { user } = useApp();
  const [rows, setRows] = useState<RewardRow[]>([]);
  const [progress, setProgress] = useState<Record<string, RewardRow>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        let list: RewardRow[] = [];
        if (props.mode === 'work' && props.workId && api.collectionListWorkRewards) {
          list = await api.collectionListWorkRewards(props.workId);
        } else if (props.mode === 'author' && props.authorId && api.collectionListCreatorPublicRewards) {
          list = await api.collectionListCreatorPublicRewards(props.authorId);
        }
        if (cancelled) return;
        setRows(list);
        if (user && api.collectionCreatorRewardProgress && list.length) {
          const map: Record<string, RewardRow> = {};
          await Promise.all(list.map(async (r) => {
            try {
              map[String(r.id)] = await api.collectionCreatorRewardProgress!(String(r.id));
            } catch {
              /* ignore */
            }
          }));
          if (!cancelled) setProgress(map);
        }
      } catch (err) {
        if (!cancelled) toast.error(errMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [props.mode, props.workId, props.authorId, user?.id]);

  if (loading) {
    return props.compact ? null : <div className="card pad muted">กำลังโหลดของรางวัล...</div>;
  }
  if (!rows.length) return null;

  return (
    <section className={`creator-fan-rewards ${props.compact ? 'compact' : ''}`} style={{ margin: '16px 0' }}>
      <div className="collection-card-head" style={{ marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: props.compact ? 16 : 18 }}>Creator Fan Rewards</h2>
        <Link to="/me/collection/discover" className="btn btn-ghost" style={{ fontSize: 13 }}>Discover</Link>
      </div>
      <div className="collection-grid">
        {rows.map((r) => {
          const id = String(r.id);
          const p = progress[id];
          const owned = Boolean(p?.owned);
          const metric = Number(p?.metric ?? 0);
          const target = Number(p?.target ?? r.target_count ?? 1);
          const previewUrl = (r.preview_url || r.thumbnail_url || r.asset_url) as string | undefined;
          return (
            <article key={id} className="collection-card">
              <div className="collection-card-body">
                <CollectionAssetImage
                  src={previewUrl}
                  alt={String(r.title)}
                  className="collection-thumb"
                  fallbackLabel="Preview"
                />
                <div className="collection-card-head">
                  <strong>{String(r.title)}</strong>
                  <span className={`collection-rarity rarity-${String(r.rarity || r.approved_rarity || r.proposed_rarity || 'common')}`}>
                    {String(r.rarity || r.approved_rarity || r.proposed_rarity || 'common')}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 13 }}>{String(r.description || '')}</div>
                <div className="collection-meta-row">
                  <span>{String(r.item_type)}</span>
                  {r.is_limited ? <span className="collection-limited">Limited</span> : null}
                  {owned ? <span className="collection-owned">ได้รับแล้ว</span> : null}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  เงื่อนไข: {ruleLabel(String(r.eligibility_rule))}
                  {target > 0 ? ` · เป้าหมาย ${target}` : ''}
                </div>
                {user && p ? (
                  <div className="muted" style={{ fontSize: 12 }}>
                    ความคืบหน้า: {Math.min(metric, target)}/{target}
                  </div>
                ) : null}
                <div className="muted" style={{ fontSize: 12 }}>
                  ช่วงแจก: {fmtWindow(r.distribution_starts_at, r.distribution_ends_at)}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
