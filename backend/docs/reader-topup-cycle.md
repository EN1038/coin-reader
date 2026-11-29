# Reader top-up cycle (special deal) — P0 spec

## Units

- Tube unit = **paid Gold credited from a successful top-up** (pack paid coins, or soft-launch `admin_grant_gold` amount).
- Does **not** count: cycle bonuses (+5/+20), check-in, promo codes, Diamond→Gold, unlock refunds.
- Pack `bonus_coins` (marketing pack sweetener) does **not** enter the tube; only paid `coins`.

## Deal flags (`profiles.topup_deal`)

| Value | Effect |
| --- | --- |
| `special` | Tube +5 / +20 cycle. **Soft-launch: all readers use this** (migration 0070). |
| `standard` | Reserved / unused in product UI. No admin switch; do not assign for soft-launch. |

Product rule: every reader is on the same tube campaign. No per-user 15% switch.

## Tube rules (defaults; tunable in `reader_topup_cycle_settings`)

- Progress `0 … full_threshold` (default **1000**).
- Cross / hit **mid_threshold** (500) once per round → **+mid_bonus** Gold (5).
- Cross / hit **full_threshold** (1000) → **+full_bonus** Gold (20), then `progress %= 1000` (overflow carries). Mid flag resets; if overflow ≥ 500, award mid of the new round.
- One top-up may grant mid + full (+ mid again) in one pass.
- Idempotent per source ledger transaction.

## Business assumption (reporting only)

Per completed 1000 in-tube: max bonus cost **25 Gold** + assumed PG fee **฿17** → assumed margin **~฿58** (`assumed_pg_fee_thb`, `assumed_margin_thb` in settings).

## Edge cases

| Case | Result |
| --- | --- |
| Top-up 499 from 0 | progress 499, bonus 0 |
| Top-up 500 from 0 | progress 500, +5 |
| Top-up 1000 from 0 | +5 then +20 (=25), progress 0 |
| Top-up 1500 from 0 | +5+20 then +5 on overflow 500 (=30), progress 500 |
| 300+300 | 600 progress, +5 → wallet pack+5 |
| 600 then +500 | +20, carry 100 → progress 100 |
| 100 then +400 | +5, progress 500 |
| `standard` deal | no tube / no cycle bonus |
| Replay same `source_tx` | no double credit |

## Soft-launch credit path

Public gateway top-up is off. **`admin_grant_gold` counts as paid top-up** into the tube when `topup_deal = special`. Mock `mockTopup` uses paid pack coins the same way.

## Ranks & comment frames (P4)

Derived from `lifetime_topup` / completed cycles (see `reader_rank_for` / `web/src/lib/economy/topupCycle.ts`). Frame shown on comments; cosmetic only.

## Near-threshold signals (P5)

`near_mid` when `progress >= mid_threshold - near_window` and mid not yet awarded.
`near_full` when `progress >= full_threshold - near_window`.
