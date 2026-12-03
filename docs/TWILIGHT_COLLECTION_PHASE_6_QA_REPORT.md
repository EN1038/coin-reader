# Twilight Collection — Phase 6 QA Report

**Date:** 2026-11-30 (Asia/Bangkok)  
**Environment:** Supabase Test + local Vite `http://localhost:5199`  
**Migrations applied this phase:** `0097` (outbox stale reclaim)

---

## 1. Executive summary

Phase 6 closed Collection-scoped gaps with evidence: Events E2E **PASS 47**, Supporter bridge **PASS 30**, Storage security **PASS 12**, Worker ops **PASS 18** (+ stale reclaim verified). Identity/PNG UI code completed for reader/creator/admin. Finance and Auth remain **separate FAIL/OPEN** with fix plans — not patched. Production still **BLOCKED**.

---

## 2. Suite results

| Suite | Result | Artifact |
|-------|--------|----------|
| phase6-events-e2e-suite | **PASS 47** | `phase6-events-e2e-suite.json` |
| phase6-supporter-bridge-suite | **PASS 30** | `phase6-supporter-bridge-suite.json` |
| phase6-worker-ops-suite | **PASS 18** | `phase6-worker-ops-suite.json` |
| phase6-storage-security-suite | **PASS 12** | `phase6-storage-security-suite.json` |
| phase6-flag-integration-suite | **PASS 10 / FAIL 1** | discover RPC signature fallback miss |
| Stale reclaim verify | **PASS** (`stale_reset=2`) | `_verify-stale-reclaim.mjs` |
| soft_mock_topup repro | **FAIL** ambiguous progress | `_probe-fin-repro.mjs` |

Flags restored after tests:

```
achievements_auto_grant=false
creator_rewards_enabled=true
events_enabled=false
supporter_cosmetics_bridge_enabled=false
identity_cards_enabled=false
reading_wrapped_enabled=false
```

---

## 3. Events E2E highlights

- Auto-tracking grant from in-window qualified read → ownership + notification  
- Monthly aggregate bait ignored (windowed `qualified_at` only)  
- Opt-in required; non-participants get nothing; opt-in not retroactive  
- Claim window / post-end / cancel keeps ownership  
- Worker processed `evaluate_events` without Admin Retry UI  

---

## 4. Supporter bridge

- Preview read-only with flag off/on  
- Apply + idempotent re-apply  
- Gold/ledger/top-up fingerprints **unchanged**  
- Flag off keeps ownership, disables new apply  

---

## 5. Identity / Export / Wrapped

| Item | Status |
|------|--------|
| Reader editor UI | COMPLETE (code); logged-in browser NOT RUN |
| Creator identity UI | COMPLETE (code); NOT RUN browser |
| Admin identity UI | COMPLETE (code); NOT RUN browser |
| PNG export helper | COMPLETE; size verify in browser PARTIAL |
| Wrapped RPC | PASS (phase5); flag-off FEATURE_DISABLED expected |

---

## 6. UI / Visual QA

Screenshots in `docs/twilight-phase1-screenshots/phase6-ui/`:

- `p6-me-collection-logged-out.png` (light)  
- `p6-events-light.png` / `p6-events-dark.png`  
- `p6-identity-logged-out-dark.png`  
- `p6-discover-dark.png`  

| Check | Status |
|-------|--------|
| Light / Dark events | PASS (screenshots) |
| Logged-out guards | PASS |
| Product copy (no Battle Pass/XP) | PASS |
| Full 375/390/768/1024/1440 matrix | **NOT RUN** (session was browser default width) |
| Logged-in writer/admin flows | **NOT RUN** (no session in automation browser) |

---

## 7. Regression / Performance

| Area | Status |
|------|--------|
| Full site regression list (§14) | **NOT RUN** as coordinated suite |
| Finance mock top-up | **FAIL** (TD-FIN-001) |
| Auth hard refresh | **NOT RUN** instrumented; root-cause plan written |
| Perf samples | PARTIAL — reader_stats ~140ms, list_owned ~70ms, evaluate_achievements ~99ms (small dataset); wrapped skipped when flag off |

---

## 8. Storage security

PASS: client cannot accept; path traversal; SVG reject; bomb dims; invalidate on re-register; storage policies present.  
Server re-encode: residual risk documented as PARTIAL (polyglot); not blocking test gate if caps hold.

---

## 9. Collection fixes applied in Phase 6

- `0097_twilight_collection_outbox_stale_recovery.sql`  
- Identity/Creator/Admin UI + PNG export modules  
- Phase 6 automated suites  

---

## 10. Remaining blockers before Production

1. Legal privacy publish approval  
2. Finance fix approval + regression  
3. Auth fix approval + hard-nav tests  
4. Logged-in UI matrix + PNG export size proof  
5. Worker hosting approval (runbook ready)  
6. Production schema inspection (do not assume 0082–0097 present)
