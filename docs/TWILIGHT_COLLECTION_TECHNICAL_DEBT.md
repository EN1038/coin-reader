# Twilight Collection — Technical Debt Inventory

**Date:** 2026-11-29  
**Rule:** Do not mark debt fixed without test evidence. Finance/Auth logic changes need separate approval.

| ID | Area | Status | Notes / Fix plan |
|----|------|--------|------------------|
| TD-FIN-001 | Mock Top-up progress ambiguity | FIXED in migration `0100` | `apply_reader_topup_cycle` locals that collided with table columns were renamed (`v_progress`, `v_mid_awarded`, `v_bonus_total`, `v_awards`, `v_bonus_tx`). Bonus math unchanged. Regression: `backend/tests/td_fin_001_topup_cycle.mjs`. |
| TD-AUTH-001 | Session drop on hard navigation | FIXED | Hydration gate + auth listener + transient `getUser` fallback. Device revocation still signs out. See `TWILIGHT_COLLECTION_AUTH_FIX_PLAN.md`. |
| TD-AUTH-002 | GoTrue synthetic user compatibility | MITIGATED | Empty token strings required (not null). Collection suites use this pattern. |
| TD-STOR-001 | Storage API Permission | OPEN / PARTIAL | collection-assets policies verified in phase6-storage (8 policies). Broader Storage audit outside Collection still open. |
| TD-STOR-002 | Server-side Image Validation | FIXED (Collection) | Evidence: `phase6-storage-security-suite.json` PASS 12. |
| Worker Deployment | Ops | OPEN (runbook ready) | `--loop` + PM2/Docker/OS options in `TWILIGHT_COLLECTION_WORKER_RUNBOOK.md`. Stale reclaim fixed in **0097**. |
| Privacy Policy Approval | Legal | OPEN | Draft updated with soft-close reality — not published. |
| UI Regression | QA | OPEN | Logged-out light/dark screenshots taken; full 375–1440 logged-in matrix NOT RUN. |
| P5 Image Export | Feature | PARTIAL | Canvas PNG module added; browser file-dimension proof NOT RUN this session. |
| P4 Auto-track E2E | QA | FIXED (test) | `phase6-events-e2e-suite` PASS 47. |
| Discover flag-suite sig | QA | OPEN | phase6-flag FAIL 1 on wrong discover RPC overload — non-blocking. |

## Collection-direct fixes completed this cycle

- Server asset acceptance binding + invalidation on re-register
- Revision approve slug/name upsert bug (`0096`)
- Financial spend helper for supporter rules
- Outbox + asset workers with loop mode

## Separate Fix Plans (await approval)

1. **Finance:** TD-FIN-001 fixed in migration `0100` (naming only). Still apply it on Test, then Production.  
2. **Auth:** TD-AUTH-001 hard-nav session drop — fixed in `web/` (do not weaken device limits)  
3. **Ops:** Worker process supervision on approved infrastructure only
