/** Reader special-deal top-up tube (500/+5 → 1000/+20 + overflow). */

export type TopupDeal = 'special' | 'standard';

export type ReaderCosmeticRankId = 'none' | 'bronze' | 'silver' | 'gold' | 'platinum';

export type CommentFrameId = 'none' | 'bronze' | 'silver' | 'gold' | 'platinum';

export interface TopupCycleSettings {
  mid_threshold: number;
  mid_bonus: number;
  full_threshold: number;
  full_bonus: number;
  near_window: number;
  assumed_pg_fee_thb: number;
  assumed_margin_thb: number;
  standard_commission_bps: number;
}

export const DEFAULT_TOPUP_CYCLE_SETTINGS: TopupCycleSettings = {
  mid_threshold: 500,
  mid_bonus: 5,
  full_threshold: 1000,
  full_bonus: 20,
  near_window: 100,
  assumed_pg_fee_thb: 17,
  assumed_margin_thb: 58,
  standard_commission_bps: 1500,
};

export interface TopupCycleState {
  progress: number;
  mid_awarded: boolean;
  lifetime_topup: number;
  lifetime_bonus_gold: number;
  cycles_completed: number;
  topup_deal: TopupDeal;
}

export interface TopupCycleAward {
  kind: 'mid' | 'full';
  amount: number;
}

export interface TopupCycleApplyResult {
  progress: number;
  mid_awarded: boolean;
  lifetime_topup: number;
  lifetime_bonus_gold: number;
  cycles_completed: number;
  bonus_total: number;
  awards: TopupCycleAward[];
}

export interface TopupCycleStatus extends TopupCycleApplyResult {
  topup_deal: TopupDeal;
  next_bonus_at: number | null;
  next_bonus_amount: number | null;
  near_mid: boolean;
  near_full: boolean;
  rank_id: ReaderCosmeticRankId;
  rank_label: string;
  comment_frame: CommentFrameId;
  settings: TopupCycleSettings;
}

export interface ReaderRankDef {
  id: ReaderCosmeticRankId;
  label: string;
  minLifetime: number;
  minCycles: number;
  frame: CommentFrameId;
  sortOrder?: number;
  /** Bonus % on paid top-up for this rank (admin-editable) */
  bonusPercent?: number;
}

export const READER_COSMETIC_RANKS: ReaderRankDef[] = [
  { id: 'none', label: 'ทั่วไป', minLifetime: 0, minCycles: 0, frame: 'none', sortOrder: 0, bonusPercent: 0 },
  { id: 'bronze', label: 'Bronze', minLifetime: 500, minCycles: 1, frame: 'bronze', sortOrder: 1, bonusPercent: 1 },
  { id: 'silver', label: 'Silver', minLifetime: 2000, minCycles: 2, frame: 'silver', sortOrder: 2, bonusPercent: 1 },
  { id: 'gold', label: 'Gold', minLifetime: 5000, minCycles: 5, frame: 'gold', sortOrder: 3, bonusPercent: 2 },
  { id: 'platinum', label: 'Platinum', minLifetime: 10000, minCycles: 10, frame: 'platinum', sortOrder: 4, bonusPercent: 3 },
];

export function emptyTopupCycleState(deal: TopupDeal = 'special'): TopupCycleState {
  return {
    progress: 0,
    mid_awarded: false,
    lifetime_topup: 0,
    lifetime_bonus_gold: 0,
    cycles_completed: 0,
    topup_deal: deal,
  };
}

export function readerCosmeticRank(
  lifetimeTopup: number,
  cyclesCompleted: number,
  ranks: ReaderRankDef[] = READER_COSMETIC_RANKS,
): ReaderRankDef {
  const ordered = [...ranks].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  let best = ordered[0] ?? READER_COSMETIC_RANKS[0]!;
  for (const r of ordered) {
    if (lifetimeTopup >= r.minLifetime || cyclesCompleted >= r.minCycles) best = r;
  }
  return best;
}

/** Apply paid top-up amount into the tube. Mutates a copy; returns new state + awards. */
export function applyTopupCycle(
  state: TopupCycleState,
  paidAmount: number,
  settings: TopupCycleSettings = DEFAULT_TOPUP_CYCLE_SETTINGS,
): TopupCycleApplyResult {
  const amount = Math.max(0, Number(paidAmount) || 0);
  if (amount <= 0) {
    return {
      progress: state.progress,
      mid_awarded: state.mid_awarded,
      lifetime_topup: state.lifetime_topup,
      lifetime_bonus_gold: state.lifetime_bonus_gold,
      cycles_completed: state.cycles_completed,
      bonus_total: 0,
      awards: [],
    };
  }
  // Standard deal: count lifetime only — no tube bonus (15% commission path elsewhere)
  if (state.topup_deal !== 'special') {
    return {
      progress: state.progress,
      mid_awarded: state.mid_awarded,
      lifetime_topup: state.lifetime_topup + amount,
      lifetime_bonus_gold: state.lifetime_bonus_gold,
      cycles_completed: state.cycles_completed,
      bonus_total: 0,
      awards: [],
    };
  }

  let progress = state.progress;
  let midAwarded = state.mid_awarded;
  let remaining = amount;
  let bonusTotal = 0;
  let cycles = state.cycles_completed;
  const awards: TopupCycleAward[] = [];
  const midT = settings.mid_threshold;
  const fullT = settings.full_threshold;
  const midB = settings.mid_bonus;
  const fullB = settings.full_bonus;

  while (remaining > 0) {
    const room = fullT - progress;
    const add = Math.min(remaining, room);
    const next = progress + add;

    if (!midAwarded && next >= midT) {
      bonusTotal += midB;
      midAwarded = true;
      awards.push({ kind: 'mid', amount: midB });
    }

    if (next >= fullT) {
      bonusTotal += fullB;
      awards.push({ kind: 'full', amount: fullB });
      cycles += 1;
      progress = 0;
      midAwarded = false;
      remaining -= add;
      // overflow already in remaining; mid of new round handled on next iteration
    } else {
      progress = next;
      remaining -= add;
    }
  }

  return {
    progress,
    mid_awarded: midAwarded,
    lifetime_topup: state.lifetime_topup + amount,
    lifetime_bonus_gold: state.lifetime_bonus_gold + bonusTotal,
    cycles_completed: cycles,
    bonus_total: bonusTotal,
    awards,
  };
}

export function buildTopupCycleStatus(
  state: TopupCycleState,
  settings: TopupCycleSettings = DEFAULT_TOPUP_CYCLE_SETTINGS,
  ranks: ReaderRankDef[] = READER_COSMETIC_RANKS,
): TopupCycleStatus {
  const rank = readerCosmeticRank(state.lifetime_topup, state.cycles_completed, ranks);
  let nextBonusAt: number | null = null;
  let nextBonusAmount: number | null = null;
  if (state.topup_deal === 'special') {
    if (!state.mid_awarded && state.progress < settings.mid_threshold) {
      nextBonusAt = settings.mid_threshold - state.progress;
      nextBonusAmount = settings.mid_bonus;
    } else {
      nextBonusAt = settings.full_threshold - state.progress;
      nextBonusAmount = settings.full_bonus;
    }
  }
  const nearMid =
    state.topup_deal === 'special'
    && !state.mid_awarded
    && state.progress >= settings.mid_threshold - settings.near_window
    && state.progress < settings.mid_threshold;
  const nearFull =
    state.topup_deal === 'special'
    && state.progress >= settings.full_threshold - settings.near_window
    && state.progress < settings.full_threshold;

  return {
    progress: state.progress,
    mid_awarded: state.mid_awarded,
    lifetime_topup: state.lifetime_topup,
    lifetime_bonus_gold: state.lifetime_bonus_gold,
    cycles_completed: state.cycles_completed,
    bonus_total: 0,
    awards: [],
    topup_deal: state.topup_deal,
    next_bonus_at: nextBonusAt,
    next_bonus_amount: nextBonusAmount,
    near_mid: nearMid,
    near_full: nearFull,
    rank_id: rank.id,
    rank_label: rank.label,
    comment_frame: rank.frame,
    settings,
  };
}
