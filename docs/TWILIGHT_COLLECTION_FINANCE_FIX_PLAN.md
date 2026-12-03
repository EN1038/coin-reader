# Twilight Collection — Finance Separate Fix Plan (TD-FIN-001)

**Status:** Applied in additive migration `0100_fix_topup_cycle_progress_ambiguity.sql` (naming only). Historical note below is the investigation that led to that migration.  
**Scope:** Isolated from Twilight Collection feature work  
**Date:** 2026-11-30

---

## 1. Root Cause

Live function `public.apply_reader_topup_cycle` declares PL/pgSQL variables named `progress` and `mid_awarded`, then runs:

```sql
UPDATE public.reader_topup_cycle
SET progress = progress,
    mid_awarded = mid_awarded,
    ...
```

PostgreSQL treats both sides of `SET progress = progress` as the **table column**, making the assignment ambiguous / ineffective and raising:

`column reference "progress" is ambiguous`

**Evidence:**
- Live `pg_get_functiondef('apply_reader_topup_cycle')` contains `set progress = progress`
- Repro: `soft_mock_topup_pack(pack_id, reader_id)` as admin → `RESULT_ERR column reference "progress" is ambiguous`
- Source origin: `backend/migrations/0064_reader_topup_cycle.sql` (~lines 228–235)

This is **not** caused by Twilight Collection migrations (0082–0097). Collection deliberately does not call `apply_reader_topup_cycle`.

---

## 2. SQL Functions Involved

| Function | Role |
|----------|------|
| `apply_reader_topup_cycle(uuid, numeric, uuid)` | Writes cycle progress + bonuses; **bug site** |
| `soft_mock_topup_pack(uuid, uuid)` | Mock top-up → calls apply_reader_topup_cycle |
| `mock_topup(...)` / admin grant paths that count cycle | May call the same function |
| Live payment webhook path (if wired to cycle) | Potentially same |

---

## 3. Impact Assessment

| Area | Impact |
|------|--------|
| Mock Top-up (`soft_mock_topup_pack`) | **FAIL** — cannot complete cycle update |
| Real payment provider | **Unknown / risk** if production uses same `apply_reader_topup_cycle` after successful charge |
| Gold Bonus / Bonus Percent formula | Formula itself unchanged; update never completes → bonuses may not apply |
| Top-up Cycle progress UI | Stale / broken when cycle apply fails |
| Twilight Collection | **None** — no dependency on this function for grants |

---

## 4. Proposed Fix (naming only — no formula change)

Rename PL/pgSQL locals to prefixed names and qualify SET targets:

```sql
-- proposed locals
v_progress numeric(18,2);
v_mid_awarded boolean;
...
v_progress := c.progress;
...
UPDATE public.reader_topup_cycle AS cyc
SET progress = v_progress,
    mid_awarded = v_mid_awarded,
    lifetime_topup = cyc.lifetime_topup + paid,
    lifetime_bonus_gold = cyc.lifetime_bonus_gold + bonus_total,
    cycles_completed = v_cycles,
    updated_at = now()
WHERE cyc.user_id = p_user;
```

**Must not change:** mid/full thresholds, bonus amounts, rank thresholds, lifetime math, comment_frame assignment logic beyond what already exists.

Additive migration only (e.g. `0098_fix_topup_cycle_progress_ambiguity.sql`) — **never edit 0064 in place on applied environments**.

---

## 5. Regression Test Plan (after approval)

1. Snapshot `reader_topup_cycle` + wallet for test user  
2. Call `soft_mock_topup_pack` with known pack  
3. Assert: gold credited, cycle progress updated, mid/full awards match settings  
4. Repeat until mid and full thresholds  
5. Assert `reader_cosmetic_rank` / `comment_frame` unchanged vs formula  
6. Assert Collection tables untouched  
7. Rollback test credits if needed via admin adjust (test only)

---

## 6. Approval Gate

- [x] Naming-only fix written as `backend/migrations/0100_fix_topup_cycle_progress_ambiguity.sql`
- [ ] Apply additive migration on Test (`node backend/scripts/apply-0100.mjs` with `DATABASE_URL`)
- [ ] Run regression plan on Test
- [ ] Only then consider Production

Local regression without a Supabase project: `npm test` in `backend/tests` (includes `td_fin_001_topup_cycle.mjs`).
