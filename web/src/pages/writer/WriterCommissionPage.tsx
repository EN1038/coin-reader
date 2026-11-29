import { useOutletContext } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import type { AuthorRecord, WriterAchievementInfo } from '../../lib/types';
import type { WriterFinanceInfo, WriterTierDefRow } from '../../lib/api';
import { api } from '../../lib/supabase';
import { errMessage, useApp } from '../../context/AppContext';
import { toast } from '../../components/Toast';
import { PageLoading } from '../../components/PageLoading';
import { CoinAmount } from '../../components/CoinAmount';
import { IconScales } from '../../components/icons';
import { requireApprovedAuthor } from './WriterLayout';

function sharePct(feeBps: number) {
  return Math.round(100 - feeBps / 100);
}

function salesRangeLabel(tiers: WriterTierDefRow[], index: number) {
  const start = tiers[index]?.promote_target ?? 0;
  const next = tiers[index + 1];
  if (!next) return `${start.toLocaleString('th-TH')}+`;
  return `${start.toLocaleString('th-TH')} - ${next.promote_target.toLocaleString('th-TH')}`;
}

function fmtNum(n: number) {
  return n.toLocaleString('th-TH');
}

export function WriterCommissionPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const { diamond } = useApp();
  const gate = requireApprovedAuthor(author);
  const [tiers, setTiers] = useState<WriterTierDefRow[]>([]);
  const [ach, setAch] = useState<WriterAchievementInfo | null>(null);
  const [finance, setFinance] = useState<WriterFinanceInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (gate || !author) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [defs, achievement, fin] = await Promise.all([
          api.listWriterTierDefs?.().catch(() => []) ?? Promise.resolve([]),
          api.writerAchievement?.().catch(() => null) ?? Promise.resolve(null),
          api.myWriterFinance?.().catch(() => null) ?? Promise.resolve(null),
        ]);
        if (cancelled) return;
        setTiers([...defs].sort((a, b) => a.level - b.level));
        setAch(achievement);
        setFinance(fin);
      } catch (e) {
        if (!cancelled) toast.error(errMessage(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [author, gate]);

  const sortedTiers = tiers;
  const currentIdx = useMemo(() => {
    if (!ach) return 0;
    const i = sortedTiers.findIndex((t) => t.id === ach.tier_id);
    return i >= 0 ? i : 0;
  }, [ach, sortedTiers]);

  const nextTier = sortedTiers[currentIdx + 1] ?? null;
  const monthSales = ach?.month_sales ?? 0;
  const lifetimeSales = ach?.lifetime_sales ?? 0;
  const share = ach ? sharePct(ach.fee_bps) : null;
  const balance = finance?.available ?? diamond;
  const nextTarget = ach?.promote_target ?? nextTier?.promote_target ?? null;
  const remainToNext = nextTarget != null ? Math.max(0, nextTarget - monthSales) : 0;
  const nextShare = nextTier ? sharePct(nextTier.fee_bps) : null;
  const shareGain = share != null && nextShare != null ? Math.max(0, nextShare - share) : 0;
  const stepPct = nextTarget != null && nextTarget > 0
    ? Math.min(100, Math.round((monthSales / nextTarget) * 100))
    : 100;

  if (gate) return gate;
  if (loading) return <PageLoading label="กำลังโหลดระบบคอมมิชชั่น…" />;

  return (
    <div className="writer-studio creator-comm">
      <header className="writer-page-head">
        <div className="writer-page-head-copy">
          <h1 className="writer-page-title writer-page-title-ic">
            <IconScales size={22} />
            <span>ระบบคอมมิชชั่น</span>
          </h1>
        </div>
      </header>

      <div className="creator-comm-overview">
        <section className="creator-comm-stats" aria-label="สรุปคอมมิชชั่น">
          <div className="creator-comm-stat">
            <span>ส่วนแบ่งรายได้</span>
            <strong>{share != null ? `${share}%` : '—'}</strong>
          </div>
          <div className="creator-comm-stat">
            <span>ยอดเงินคงเหลือ</span>
            <strong><CoinAmount value={balance} currency="diamond" size={18} /></strong>
          </div>
          <div className="creator-comm-stat">
            <span>ยอดขายทั้งหมด</span>
            <strong><CoinAmount value={lifetimeSales} currency="gold" size={18} /></strong>
          </div>
          <div className="creator-comm-stat">
            <span>ยอดขายเดือนนี้</span>
            <strong><CoinAmount value={monthSales} currency="gold" size={18} /></strong>
          </div>
        </section>

        <section className="creator-comm-tier-card">
          <div className="creator-comm-tier-head">
            <div>
              <h2>อัตราส่วนแบ่งรายได้</h2>
              <p className="muted">
                {ach
                  ? `ขณะนี้อยู่ที่ ${share}% · ยอดขายเดือนนี้ ${fmtNum(monthSales)}`
                  : 'ยังไม่มีข้อมูลระดับ'}
              </p>
            </div>
            {nextTarget != null && (
              <div className="creator-comm-target-box">
                <span>ยอดขายที่ต้องการ</span>
                <strong>
                  <CoinAmount value={monthSales} currency="gold" size={14} />
                  <span className="muted">/</span>
                  <CoinAmount value={nextTarget} currency="gold" size={14} />
                </strong>
              </div>
            )}
          </div>

          {ach && (
            <div className="creator-comm-current">
              <div className="creator-comm-current-main">
                <span className="creator-comm-badge">
                  {sortedTiers[currentIdx]?.level ?? currentIdx + 1}
                </span>
                <div>
                  <strong>{ach.tier_label}</strong>
                  {nextTier ? (
                    <span className="muted">
                      {shareGain > 0 ? `+${shareGain}% ` : ''}
                      ไปสู่ {nextTier.label}
                      {remainToNext > 0 ? ` (อีก ${fmtNum(remainToNext)})` : ''}
                    </span>
                  ) : (
                    <span className="muted">ระดับสูงสุดแล้ว</span>
                  )}
                </div>
              </div>
              {nextTarget != null && (
                <div className="creator-comm-step-bar" aria-label={`ความคืบหน้า ${stepPct}%`}>
                  <i style={{ width: `${stepPct}%` }} />
                </div>
              )}
            </div>
          )}

          {sortedTiers.length > 0 && (
            <div className="creator-comm-track">
              <ol className="creator-comm-track-steps">
                {sortedTiers.map((t, i) => {
                  const reached = monthSales >= t.promote_target || i <= currentIdx;
                  return (
                    <li key={t.id} className={reached ? 'on' : ''}>
                      <span className="creator-comm-track-dot">{t.level}</span>
                      <span className="creator-comm-track-lbl">{t.label}</span>
                      <span className="creator-comm-track-mark">
                        {t.promote_target.toLocaleString('th-TH')}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          <div className="creator-comm-table-wrap">
            {sortedTiers.length === 0 ? (
              <div className="writer-empty"><p>ยังไม่มีข้อมูลระดับ</p></div>
            ) : (
              <table className="creator-comm-table">
                <thead>
                  <tr>
                    <th>ระดับ</th>
                    <th>ยอดขายรวม</th>
                    <th>ส่วนแบ่งรายได้ (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTiers.map((t, i) => {
                    const on = ach?.tier_id === t.id;
                    const pct = sharePct(t.fee_bps);
                    return (
                      <tr key={t.id} className={on ? 'on' : undefined}>
                        <td>
                          <span className="creator-comm-tier-name">
                            {t.label}
                            {on ? ' · ปัจจุบัน' : ''}
                          </span>
                        </td>
                        <td>{salesRangeLabel(sortedTiers, i)}</td>
                        <td><strong>{pct}%</strong></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
