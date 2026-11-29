# Twilight Collection — Phase 2 Final Report

**Date:** 2026-11-29  
**Environment:** Supabase Test  
**Branch:** `feature/twilight-collection-phase-1`  
**Migrations:** `0088`–`0091` (Phase 2); Phase 3 starts at `0092`  
**Status:** Phase 2 validation gates closed for review — auto-grant remains **OFF** after tests

---

## 1. Executive Summary

Phase 2 Statistics & Achievement is validated on the test environment with:

- Real **Automatic Achievement Grant** tested (flag ON → PASS → restored OFF)
- Outbox worker + exponential backoff + dedupe + non-read triggers
- Stats accuracy (Bangkok, yearly unique, reread metric, paid supporters)
- Achievement icon upload UI + asset validation RPC
- GoTrue synthetic-user sign-in fix for Storage API tests
- Phase 1 final regression: **60 PASS / 1 FAIL (known finance) / 1 NOT RUN**

Security prerequisites for creator upload: **PASS** (`phase2-security-storage-suite` 9/9).

---

## 2. A1 Automatic Achievement Grant

Script: `backend/scripts/phase2-auto-grant-suite.mjs`  
Artifact: `docs/twilight-phase1-screenshots/phase2-auto-grant-suite.json`

| Case | Result |
|------|--------|
| Enable auto-grant for test | **PASS** |
| Incomplete read → no grant | **PASS** |
| Threshold qualify → auto grant (no force) | **PASS** |
| Multi rewards → ownership | **PASS** |
| Zero decorative rewards | **PASS** |
| Category achievement | **PASS** |
| Notification | **PASS** (after `0091` kind fix) |
| Membership days (no force) | **PASS** |
| Creator published works | **PASS** |
| Creator followers | **PASS** |
| Historical evaluation | **PASS** |
| Idempotency | **PASS** |
| Concurrent evaluation | **PASS** |
| Outbox retry | **PASS** |
| Restore `achievements_auto_grant=false` | **PASS** |

**Flag after suite:** `achievements_auto_grant = false`

---

## 3. A2 Background Processing

| Capability | Status |
|------------|--------|
| `collection_job_outbox` pending/running/done/failed/dead | Done |
| Dedupe key + FOR UPDATE SKIP LOCKED | Done (`0090`) |
| Exponential backoff | Done |
| `collection_process_outbox` + `collection-outbox-worker.mjs` | Done |
| User drain `collection_drain_my_achievement_jobs` | Done |
| Non-read triggers (follow, bookshelf, publish) | Done |
| `pg_cron` | **Not available** on test project (`extensions=[]`) — use Node worker / future Scheduled Edge Function on existing Supabase (no new paid vendor) |

---

## 4. A3 UI Completion

Routes wired: `/me/stats`, `/me/achievements`, `/me/collection/discover`, `/writer/stats`, `/admin/achievements`

| Item | Status |
|------|--------|
| Period filter + affinity + reread metrics | Done |
| Achievement icon upload (Storage + validation) | Done |
| Outbox retry / historical UI | Done |
| Light/Dark/Responsive browser matrix screenshots | **NOT RUN** |

---

## 5. A4 Statistics Accuracy

| Check | Result |
|-------|--------|
| Lifetime unique no duplicate | **PASS** |
| Period unique vs reread events (named separately) | **PASS** |
| Year unique (distinct chapter, not sum of months) | **PASS** |
| Asia/Bangkok | **PASS** |
| Affinity 1/N ~100% | **PASS** |
| Genre +1/category | **PASS** |
| Supporters from paid unlocks/purchases + ledger | Implemented in `0090` |
| Not using Views for QR | Confirmed |

---

## 6. A5 Regression

| Suite | Result |
|-------|--------|
| `phase1-qr-page-matrix` | **PASS 13** |
| `phase1-final-suite` | **PASS 60 / FAIL 1 / NOT RUN 1** |
| `phase2-suite` | **PASS 18** |
| `phase2-auto-grant-suite` | **PASS 16** |

Finance FAIL = `soft_mock_topup_pack` progress ambiguity (**not fixed**, known debt).  
Unlock via `admin_adjust_wallet` fallback **PASS**.

---

## 7. A6 Security Prerequisites

Script: `phase2-security-storage-suite.mjs` → **PASS 9**

| Gate | Result |
|------|--------|
| GoTrue reader/creator sign-in | **PASS** (empty token columns fix) |
| Reader denied `published/` upload | **PASS** |
| Creator own draft upload | **PASS** |
| Creator denied other draft | **PASS** |
| SVG rejected | **PASS** |
| Path traversal rejected | **PASS** |
| Valid asset validation accepted | **PASS** |
| Admin achievements/ upload | **PASS** |
| Server validation registry `collection_asset_validations` | Done |

Client-only validation is insufficient alone — register RPC required before publish path.

---

## 8. Known Issues (unchanged / open)

See `docs/TWILIGHT_COLLECTION_KNOWN_ISSUES_DEBT.md`

- TD-FIN-001 mock top-up `progress` ambiguous — **open**
- TD-AUTH-001 session drop hard nav — **open**
- TD-AUTH-002 previously blocked GoTrue — **mitigated for suite users** via token alignment; keep monitoring
- TD-STOR-002 full server decode/re-encode pipeline — **partial** (RPC + magic/MIME/path; deep re-encode worker still optional)

Privacy policy draft addendum: `docs/TWILIGHT_COLLECTION_PRIVACY_POLICY_DRAFT_ADDENDUM.md` (**not published**)

---

## 9. Rollback

1. Keep `achievements_auto_grant=false`  
2. Optionally disable `achievements_enabled` / stats flags  
3. Stop `collection-outbox-worker.mjs`  
4. Do not drop tables  

---

## 10. Phase 3 Gate Decision

Automatic Grant tested, Background Processing ready (worker + outbox), Statistics accuracy PASS, Ownership regression PASS (finance debt separated), Security Storage gate **PASS**.

**Proceeded to PART B — Phase 3 Creator Fan Rewards** under migration `0092`.

**STOP for Phase 2 review artifact:** this file. Phase 3 deliverable is separate.
