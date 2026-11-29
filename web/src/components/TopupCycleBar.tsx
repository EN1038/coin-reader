import type { TopupCycleStatusInfo } from '../lib/types';

type Props = {
  status: TopupCycleStatusInfo;
  compact?: boolean;
};

/** Reader top-up tube — all readers use the same special-deal cycle. */
export function TopupCycleBar({ status, compact }: Props) {
  const full = status.settings.full_threshold;
  const pct = Math.min(100, Math.round((status.progress / full) * 100));
  const midPct = Math.round((status.settings.mid_threshold / full) * 100);
  const nudge = status.near_full
    ? `ใกล้ครบ ${full.toLocaleString()} — อีก ${(full - status.progress).toLocaleString()} ได้ +${status.settings.full_bonus}`
    : status.near_mid
      ? `ใกล้ครบ ${status.settings.mid_threshold.toLocaleString()} — อีก ${(status.settings.mid_threshold - status.progress).toLocaleString()} ได้ +${status.settings.mid_bonus}`
      : null;

  return (
    <div className={`topup-cycle-bar${compact ? ' is-compact' : ''}`}>
      <div className="topup-cycle-head">
        <strong>หลอดโบนัสเติม</strong>
        <span className={`tier-badge tier-${status.rank_id}`}>
          <span className="tier-badge-bob" aria-hidden />
          {status.rank_label}
        </span>
      </div>
      <div
        className="topup-cycle-track"
        role="progressbar"
        aria-valuenow={status.progress}
        aria-valuemin={0}
        aria-valuemax={full}
        aria-label="ความคืบหน้าหลอดเติม"
      >
        <div className="topup-cycle-fill" style={{ width: `${pct}%` }} />
        <span className="topup-cycle-mark" style={{ left: `${midPct}%` }} title={`+${status.settings.mid_bonus} ที่ ${status.settings.mid_threshold}`} />
      </div>
      <div className="topup-cycle-meta">
        <span>
          {status.progress.toLocaleString()} / {full.toLocaleString()}
          {status.next_bonus_at != null && status.next_bonus_amount != null
            ? ` · อีก ${status.next_bonus_at.toLocaleString()} ได้ +${status.next_bonus_amount}`
            : ''}
        </span>
        <span className="muted">
          โบนัสสะสม {status.lifetime_bonus_gold.toLocaleString()} · รอบครบ {status.cycles_completed}
        </span>
      </div>
      {nudge && <p className="topup-cycle-nudge">{nudge}</p>}
    </div>
  );
}
