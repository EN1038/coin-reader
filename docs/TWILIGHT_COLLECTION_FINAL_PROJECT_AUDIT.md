# Twilight Collection — Final Project Audit

**Date:** 2026-11-29 (Asia/Bangkok)  
**Scope:** Phases 1–5 on Supabase Test  
**Production:** **NOT APPROVED** — stop here pending owner approval  
**Push/Deploy:** Not performed

---

## 1. Executive Summary

Twilight Collection foundation through Identity/Wrapped is implemented with additive migrations `0082`–`0096`, Node outbox/asset workers (no pg_cron / no new paid infra), and UI routes for reader/writer/admin. Phase 3–5 automated suites PASS. Product direction preserved (no Battle Pass/XP/missions/leaderboards; no Gold/Diamond mutation from collection). **Recommended release readiness: CONDITIONAL — test-complete, production blocked on legal privacy publish, worker ops, UI visual matrix, and TD-FIN/AUTH separate fixes.**

## 2. Feature Completion Matrix

| Feature | Status |
|---------|--------|
| Collection items / ownership / equip | PASS |
| Qualified reading + affinity | PASS |
| Achievements + outbox auto-grant | PASS (flag off by default) |
| Reader/Creator stats | PASS |
| Creator Fan Rewards wizard/revision | PASS |
| Events + supporter cosmetic bridge | PASS (flags off) |
| Identity cards + wrapped | PASS (flags off) |
| Privacy draft | PASS (draft only) |
| Production deploy | BLOCKED |

## 3. Database Schema

Core tables: `collection_*`, `reader_qualified_reads*`, `achievement_*`, `creator_reward_*`, `collection_event_*`, identity/card/wrapped tables from `0095`.  
Evidence: migrations under `backend/migrations/0082`–`0096`.

## 4. Migration History

| Migration | Topic | Applied (test) |
|-----------|-------|----------------|
| 0082–0088 | Phase 1 foundation / QR / privacy | Yes (prior) |
| 0089–0091 | Phase 2 hardening | Yes |
| 0092 | Phase 3 creator rewards | Yes |
| 0093 | Phase 3 completion (validation/revision/finance) | Yes |
| 0094 | Phase 4 events + supporter bridge | Yes |
| 0095 | Phase 5 identity + wrapped | Yes |
| 0096 | Revision approve upsert fix | Yes |

All additive; no rewrite of applied migrations.

## 5. API / RPC Inventory

Major families: `collection_*`, `admin_*_collection*`, `creator_*_reward*`, `admin_*_event*`, `collection_*_event*`, `collection_*_identity*`, `collection_build_*`, `admin_migrate_supporter_*`.  
Client wiring: `web/src/lib/real/api.ts`, `web/src/lib/api.ts`.

## 6. Role & Permission Matrix

| Actor | Capabilities |
|-------|--------------|
| Anon | Public approved rewards/events/identity token read |
| Reader | Own stats/collection/opt-in/identity (private default) |
| Creator | Own rewards only; cannot select others' works; cannot self-approve |
| Admin/mod | Review rewards/events; cannot self-approve own reward |
| Finance paths | Untouched by collection grants |

## 7. Storage Security

| Check | Status |
|-------|--------|
| Magic / MIME / dims / size | PASS |
| Path traversal / spoofing | PASS |
| Client-only accept blocked | PASS |
| Server download validate worker | PASS |
| Re-encode pipeline | PARTIAL (client optimize + server accept; full re-encode-on-publish optional) |

## 8. Privacy Settings

Private defaults for stats/affinity/identity. Draft addendum updated — **not published**. Status: PASS (draft) / BLOCKED (legal publish).

## 9–10. Reader / Creator Statistics

RPCs + UI pages present. Status: PASS.

## 11–13. Achievements / Collection / Creator Fan Rewards

PASS — suites phase2/phase3/phase3-completion.

## 14–15. Events / Supporter Rewards

PASS — `phase4-events-suite.mjs` (flags restored off). Bridge read-only preview PASS.

## 16–18. Reader Identity / Creator Identity / Wrapped

PASS RPC; Creator Identity UI PARTIAL (shared RPC `p_kind=creator`, dedicated page thin). Wrapped PASS suite.

## 19. Notification

PASS for achievement/creator_reward kinds (prior + approve path). Event notify via collection kind where allowed.

## 20. Background Worker

PASS scripts; Deployment OPEN (ops). Loop mode available. Multi-instance: SKIP LOCKED / idempotent grants.

## 21. Feature Flags (authorized restore after tests)

| Flag | Value |
|------|-------|
| `achievements_auto_grant` | false |
| `creator_rewards_enabled` | true (test) |
| `events_enabled` | false |
| `supporter_cosmetics_bridge_enabled` | false |
| `identity_cards_enabled` | false |
| `reading_wrapped_enabled` | false |

## 22. Performance

NOT RUN (load/soak). Recommend before prod.

## 23. Integration Tests

| Suite | Result |
|-------|--------|
| phase3-creator-rewards-suite | PASS 10 |
| phase3-completion-suite | PASS 10 |
| phase4-events-suite | PASS 7 |
| phase5-identity-suite | PASS 9 |
| phase2 auto-grant / security (prior) | PASS (historical) |
| phase1-final finance | FAIL (TD-FIN-001) |

## 24. Regression Tests

PARTIAL — collection suites green; full app regression NOT RUN.

## 25. UI Screenshots

Artifacts: `docs/twilight-phase1-screenshots/*-suite.json`. Full viewport light/dark matrix: NOT RUN this cycle.

## 26. Known Issues

- TD-FIN-001, TD-AUTH-001 open  
- UI visual matrix incomplete  
- P5 PNG export pixel/Thai metrics PARTIAL  
- Worker process not supervised in test

## 27. Technical Debt

See `docs/TWILIGHT_COLLECTION_TECHNICAL_DEBT.md`.

## 28. Rollback Plan

1. Disable feature flags (`collection_settings`)  
2. Stop outbox/asset workers  
3. Do **not** reverse applied migrations; use flags + revoke distribution  
4. Unpublish identity share tokens via admin revoke RPC  
5. Keep ownership rows (do not mass-delete grants)

## 29. Production Deployment Checklist

- [ ] Legal approve privacy addendum  
- [ ] Approve worker hosting (PM2/Docker/OS cron) — no unapproved paid infra  
- [ ] Confirm flag matrix for prod  
- [ ] Run visual QA 375–1440 light/dark  
- [ ] Resolve or accept TD-FIN/AUTH with separate plans  
- [ ] Backup DB; deploy migrations 0093–0096 in order on prod only after approval  
- [ ] Smoke suites against staging  
- [ ] Explicit approval to push/deploy

## 30. Recommended Release Readiness

**CONDITIONAL / HOLD FOR PRODUCTION APPROVAL**

- Test environment: ready for continued QA  
- Production: **BLOCKED** until checklist §29 and owner sign-off  
- Agent stop condition met: Final Project Audit complete — awaiting approval before Production
