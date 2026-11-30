# Twilight Collection — Requirement Traceability Matrix (Phase 6)

**Date:** 2026-11-30 (Asia/Bangkok)  
**Rule:** Table/RPC/Route/UI alone ≠ E2E PASS. Status reflects evidence from suites, DB, UI, or explicit gaps.

Legend: **COMPLETE** | **PARTIAL** | **MISSING** | **PASS** | **FAIL** | **NOT RUN** | **BLOCKED**

---

## Phase 1–2 Foundation

| Requirement | Implementation | Test evidence | Status |
|-------------|----------------|---------------|--------|
| Collection items / ownership / equip | migrations 0082–0090, UI My Collection | prior phase suites + UI route | COMPLETE / PASS |
| Qualified Reading signals | `reader_qualified_reads` + report RPC | phase6 events uses real RPC | COMPLETE / PASS |
| Affinity 1/N | recompute RPCs | prior phase2 | COMPLETE / PASS |
| Achievements + outbox | defs/grants/outbox | worker ops + evaluate | COMPLETE / PASS |
| Reader/Creator stats | RPCs + pages | flag integration suite | COMPLETE / PASS |
| Privacy settings private default | reader_privacy_settings | prior + identity gates | COMPLETE / PASS |
| Server asset registry | collection_asset_validations | phase6-storage PASS 12 | COMPLETE / PASS |

## Phase 3 Creator Fan Rewards

| Requirement | Implementation | Test evidence | Status |
|-------------|----------------|---------------|--------|
| 4-step wizard | WriterRewardsPage | code + prior phase3 suites | COMPLETE / PASS (API); UI browser NOT RUN logged-in |
| Revision workflow | creator_submit_reward_revision + admin compare UI | phase3-completion PASS 10 | COMPLETE / PASS |
| Free/paid eligibility | creator_reward_metric + spend helper | phase3 + financial helper | COMPLETE / PASS |
| Auto grant via worker | evaluate_creator_rewards outbox | phase3 + worker | COMPLETE / PASS |
| Reader surfaces | CreatorFanRewardsPanel Series/Author/Discover | code present; browser Discover PASS empty | COMPLETE / PARTIAL (no approved public items in UI shot) |
| Storage server accept | worker + admin accept | phase6-storage PASS | COMPLETE / PASS |

## Phase 4 Events & Supporter

| Requirement | Implementation | Test evidence | Status |
|-------------|----------------|---------------|--------|
| Event CRUD / statuses | 0094 + AdminEventsPage | phase6-events-e2e PASS 47 | COMPLETE / PASS |
| Auto-tracking E2E | evaluate_events + QR window | phase6-events-e2e | COMPLETE / PASS |
| Opt-in E2E | opt_in + non-participant blocked | phase6-events-e2e | COMPLETE / PASS |
| Windowed metrics (not monthly only) | SQL uses qualified_at bounds | phase6-events-e2e metric SQL asserts | COMPLETE / PASS |
| Claim window / cancel / ownership | RPCs | phase6-events-e2e | COMPLETE / PASS |
| Multiple rewards / idempotent | grants | phase6-events-e2e | COMPLETE / PASS |
| Notification on grant | kind=collection | phase6-events-e2e | COMPLETE / PASS |
| Events UI /events | EventsPage | browser light/dark screenshots | COMPLETE / PASS (empty when flag off) |
| Supporter bridge preview/apply | 0094 RPCs | phase6-supporter PASS 30 | COMPLETE / PASS |
| No gold/bonus mutation | fingerprint compare | phase6-supporter | COMPLETE / PASS |
| Admin supporter UI | — | RPC/admin apply only | PARTIAL (no dedicated admin page; Admin can call via scripts/RPC) |

## Phase 5 Identity & Wrapped

| Requirement | Implementation | Test evidence | Status |
|-------------|----------------|---------------|--------|
| Reader identity editor | IdentityCardEditor + /me/identity | phase5 suite + UI code; browser logged-out | COMPLETE / PARTIAL (logged-in browser NOT RUN) |
| Template / frame / bg / achievements | editor components | code | COMPLETE / NOT RUN (E2E UI) |
| PNG export 1080² / 1080×1920 / 1200×630 | identityCardExport.ts | subagent canvas Thai check | COMPLETE / PARTIAL (browser download size verify NOT RUN this session) |
| Publish / unpublish / regenerate | RPCs + UI | phase5 suite | COMPLETE / PASS (RPC) |
| Creator Identity dedicated UI | WriterIdentityPage /writer/identity | code | COMPLETE / NOT RUN (browser) |
| Admin identity/templates/wrapped UI | AdminIdentityPage | code | COMPLETE / NOT RUN (browser) |
| Monthly / Yearly wrapped | RPCs + ReadingWrappedPage | phase5 suite | COMPLETE / PASS (RPC) |
| Creator yearly summary UI | WriterYearlySummaryPage | code | COMPLETE / NOT RUN (browser) |
| Snapshot freeze | admin_freeze RPCs | schema | COMPLETE / NOT RUN (ops freeze E2E) |

## Cross-cutting

| Requirement | Evidence | Status |
|-------------|----------|--------|
| Worker continuous / concurrent / restart | phase6-worker-ops PASS 18 | PASS |
| Stale running reclaim | 0097 + verify stale_reset=2 | PASS |
| Feature flag integration | phase6-flag PASS 10 / FAIL 1 (discover sig) | PARTIAL |
| Privacy draft | addendum updated | COMPLETE (draft) / BLOCKED publish |
| TD-FIN-001 | repro ambiguous progress | FAIL (finance) → Separate Fix Plan |
| TD-AUTH-001 | analysis AppContext/getSession/device | FIXED in `web/` after this matrix |
| Full viewport matrix 375–1440 | partial screenshots only | NOT RUN |
| Full app regression | not executed end-to-end | NOT RUN |
| Production deploy | forbidden | BLOCKED |

---

## Evidence index

| Artifact | Path |
|----------|------|
| Events E2E | `docs/twilight-phase1-screenshots/phase6-events-e2e-suite.json` |
| Supporter | `docs/twilight-phase1-screenshots/phase6-supporter-bridge-suite.json` |
| Worker | `docs/twilight-phase1-screenshots/phase6-worker-ops-suite.json` |
| Storage | `docs/twilight-phase1-screenshots/phase6-storage-security-suite.json` |
| Flags | `docs/twilight-phase1-screenshots/phase6-flag-integration-suite.json` |
| UI shots | `docs/twilight-phase1-screenshots/phase6-ui/` |
