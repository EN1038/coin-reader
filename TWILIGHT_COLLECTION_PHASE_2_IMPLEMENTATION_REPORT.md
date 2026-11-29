# Twilight Collection — Phase 2 Implementation Report

**Date:** 2026-11-29  
**Environment:** Supabase Test (`shimkosdlzrbcodmdrur`)  
**Branch:** `feature/twilight-collection-phase-1`  
**Status:** Phase 2 delivered for review — **STOP before Phase 3**  
**Auto-grant:** `achievements_auto_grant = false` (default). Evaluation + force/historical grant tested.

---

## 1. Executive Summary

Phase 2 Statistics & Achievement foundation is implemented on the test database (migrations `0088` + `0089`) and wired into Admin / Reader / Creator UI.

Qualified Reading real-page matrix (RPC + page wiring) is **PASS (13/13)** before enabling automatic grants. Achievement automatic grant remains **gated off** by default; progress evaluation, admin/force grant, multi-reward, idempotency, rule versioning, and privacy checks are **PASS** in `phase2-suite.mjs` (18/18).

Phase 1 known finance/auth/storage issues are documented as debt and are **not** claimed fixed.

---

## 2. Completed Features

| Area | Status |
|------|--------|
| Reader statistics from `reader_qualified_reads` + periods | Done |
| Period filters (this/last month/year, all) Asia/Bangkok | Done (`0089`) |
| Lifetime unique chapters vs period stats | Done |
| Category affinity weighted 1/N | Done |
| Genre achievement counters (+1/category, ≠ affinity) | Done |
| Creator aggregate stats + fan-favorite categories | Done |
| Achievement defs / multi-reward / grants / progress | Done |
| Rule versioning + history table | Done (`0089`) |
| Evaluator (gated) + internal grant + outbox retry | Done |
| Historical evaluation admin RPC | Done |
| Admin achievement builder + outbox UI | Done |
| Reader Stats / Achievements / Discover UI | Done |
| Creator stats UI | Done |
| Privacy defaults private + toggles | Done |
| Feature flags (stats / achievements / auto-grant) | Done |

---

## 3. Remaining Features / Gaps

| Item | Status |
|------|--------|
| Continuous worker process outside DB (pg_cron / edge) | Partial — outbox + RPC retry; no separate hosted worker |
| Dedicated achievement icon upload UX (storage picker) | Partial — `icon_object_path` field; reuse collection-assets upload UX pending polish |
| Browser light/dark/responsive screenshot matrix for Phase 2 screens | **NOT RUN** (code ready; capture pending review session) |
| Live browser Profile cosmetic frame/background matrix | **NOT RUN** this pass (Phase 1 assets remain) |
| Enable `achievements_auto_grant` in test after ops confirm | Intentional OFF |
| Legal privacy copy update for stats/affinity | Reported only (see §16) |
| Phase 3 Fan Rewards / Events / Identity / Wrapped | Out of scope |

---

## 4. Database Schema

### Migration `0088` (applied earlier)

- `reader_privacy_settings`
- `reader_genre_achievement_counts`
- `reader_category_affinity_monthly`
- `achievement_defs`, `achievement_reward_items`, `achievement_grants`, `achievement_progress`
- `collection_job_outbox`
- Settings: `achievements_enabled`, `reader_stats_enabled`, `creator_stats_enabled`

### Migration `0089` (applied this pass)

- Settings: `achievements_auto_grant` (default **false**)
- `achievement_defs.effective_from`, `count_historical`, `starts_counting_at`
- `achievement_rule_versions`
- Expanded `rule_kind` set (reader + creator)
- Helpers: `collection_bangkok_parts`, `collection_period_window`
- RPCs: expanded `collection_reader_stats(p_user, p_period)`, `collection_creator_stats`, `collection_achievement_metric`, `collection_apply_achievement_grant`, `collection_evaluate_user_achievements`, `admin_evaluate_achievement_historical`, `admin_retry_collection_outbox`, `admin_list_collection_outbox`
- `report_qualified_read_progress` → Asia/Bangkok year/month + best-effort affinity/genre/eval enqueue (never fails read path)

---

## 5. Migration Results

| Migration | Result |
|-----------|--------|
| `0088_twilight_collection_phase2_achievements_stats.sql` | Applied (prior) |
| `0089_twilight_collection_phase2_stats_engine.sql` | **PASS** — applied via `backend/scripts/apply-0089.mjs` |

Additive only. No production deploy. No remote push.

---

## 6. Reader Statistics

Source: verified `reader_qualified_reads` / `reader_qualified_read_periods` only (not chapter views).

Metrics: lifetime unique chapters, period unique chapters, unique works, completed works (all published chapters qualified), manga/novel chapters, translation/canvas works, creators read, followed works, achievements unlocked, collection owned, top categories/tags/authors, affinity %.

Timezone: **Asia/Bangkok**.

---

## 7. Creator Statistics

Own-author only (`FORBIDDEN` for other creators). No individual reader histories.

Includes works total/published, chapters, completed, unique readers, author_follows, bookshelf followers, supporters/repeat supporters (from `unlocks` + `work_purchases`), manga/novel/translation/canvas, **creator_categories** vs **fan_favorite_categories**, achievements unlocked.

---

## 8. Category Affinity

Weighted **1/N** per qualified chapter in period. Percents normalize to ~100% (suite: 33.3333×3 ≈ 99.9999). Unresolved tracked separately. **Not** used for achievement counters.

---

## 9. Genre Achievement

Each master category on a qualified chapter increments **+1** chapter count. Suite: action/fantasy/romance each `unique_chapter_count=1` for one multi-category chapter. Lifetime unique chapter remains **1**.

---

## 10. Achievement Engine

- Declarative `rule_kind` only (no Admin SQL)
- Progress rows updated by `collection_evaluate_user_achievements`
- Grants via `collection_apply_achievement_grant` (idempotent unique `(user_id, achievement_id)`)
- Rewards reuse Phase 1 `collection_grant_events` / `collection_ownership` (`source_kind='achievement'`)
- Failures → `collection_job_outbox` (reading path never fails)
- Auto-grant gated by `achievements_auto_grant`

---

## 11. Rule Versioning

Frozen rule edits bump `rule_version` and insert `achievement_rule_versions`. Prior grants retained (suite PASS). No automatic revoke on rule change.

---

## 12. Automatic Reward Grant

| Mode | Behavior | Test |
|------|----------|------|
| `achievements_auto_grant=false` | Progress only; outbox may enqueue evaluate | PASS |
| Force grant / admin grant | Grants + multi rewards | PASS |
| Replay | `replayed=true`, ownership count unchanged | PASS |
| Zero rewards | Grant row only | PASS |

---

## 13. Admin Management

Route: `/admin/achievements`

Create/edit declarative achievements, multi reward IDs, hidden/active/accept/freeze, historical count toggle, manual grant, historical evaluation, outbox list + retry. No SQL from UI.

---

## 14. Reader UI

| Route | Purpose |
|-------|---------|
| `/me/stats` | Reading statistics + period filter + affinity + privacy |
| `/me/achievements` | Unlocked + visible locked progress (hides locked hidden) |
| `/me/collection/discover` | Public discoverable catalog |
| `/me/collection` | Owned only (Phase 1) |

---

## 15. Creator UI

| Route | Purpose |
|-------|---------|
| `/writer/stats` | Creator aggregates + publish vs fan categories |

Phase 3 Fan Rewards UI not started.

---

## 16. Privacy & Security

- Stats / affinity / achievements default **private**
- Cross-user reader stats → `FORBIDDEN` (PASS)
- Cross-creator stats → `FORBIDDEN` (PASS)
- Hidden locked achievements omitted from `collection_list_my_achievements` (PASS)
- Client not trusted for counters (server RPCs)
- **Legal:** `privacy-v2` does not yet explicitly cover reading stats / affinity / achievements — improvement listed in `docs/TWILIGHT_COLLECTION_KNOWN_ISSUES_DEBT.md` (not silently claimed done)

---

## 17. Performance Results

Indexes added on qualified reads (user/author/status) and periods (user,year,month). Affinity/genre recompute on qualify is best-effort; achievement eval only when flag on or via outbox/admin. Full table scan on every scroll avoided (RPC on threshold signals only).

No new paid external services.

---

## 18. Integration Test Results

Script: `backend/scripts/phase2-suite.mjs`  
Artifact: `docs/twilight-phase1-screenshots/phase2-suite.json`

| Case | Result |
|------|--------|
| Qualified read Asia/Bangkok period | **PASS** |
| Affinity 1/N ~100% | **PASS** |
| Genre +1 per category | **PASS** |
| Re-read no lifetime duplicate | **PASS** |
| Reader stats lifetime + period | **PASS** |
| Reader stats private default | **PASS** |
| Creator stats own + fan categories | **PASS** |
| Creator cross-access forbidden | **PASS** |
| auto_grant default false | **PASS** |
| Evaluate without auto-grant no grant | **PASS** |
| Force grant + multiple rewards | **PASS** |
| Idempotent grant | **PASS** |
| Zero-reward achievement | **PASS** |
| Hidden achievement privacy | **PASS** |
| Rule version keeps grants | **PASS** |
| Concurrent evaluation single grant | **PASS** |
| Feature flags non-destructive | **PASS** |
| Phase 1 QR matrix artifact | **PASS** (prior) |

**Summary: PASS 18 / FAIL 0**

---

## 19. Regression Test Results

| Suite | Result |
|-------|--------|
| `phase1-qr-page-matrix.mjs` (manga/novel matrix) | **PASS 13** (re-run after `0089`; returns `timezone: Asia/Bangkok`) |
| Phase 1 final suite (ownership/storage/security) | Prior baseline: 60 PASS / 1 pre-existing finance FAIL — **NOT re-run this pass** → mark **NOT RUN** for this report cycle |
| Live payment / soft_mock_topup | **FAIL** (known debt TD-FIN-001) — not patched |
| Storage API denial via GoTrue | **BLOCKED** (TD-AUTH-002) |
| Browser light/dark/responsive Collection UI | **NOT RUN** |
| Finance unlock via admin_adjust fallback | Prior PASS — **NOT RUN** this cycle |

---

## 20. Screenshots

| Asset | Status |
|-------|--------|
| Phase 1 collection asset captures | Exist under `docs/twilight-phase1-screenshots/` |
| Phase 2 Stats / Achievements / Discover / Creator Stats browser shots | **NOT RUN** |
| Profile frame/background light+dark matrix | **NOT RUN** this pass |

---

## 21. Known Issues

See `docs/TWILIGHT_COLLECTION_KNOWN_ISSUES_DEBT.md`.

- TD-FIN-001 soft_mock_topup `progress` ambiguous — **open**
- TD-AUTH-001 session drop hard nav — **open**
- TD-AUTH-002 synthetic GoTrue sign-in — **open**
- TD-STOR-001 Storage API denial incomplete — **open**
- TD-STOR-002 server image validation incomplete — **open**

**None of the above are reported as fixed.**

---

## 22. Remaining Phase 1 Issues

1. Complete browser UI matrix (light/dark/desktop/tablet/mobile) for Profile cosmetics + picker  
2. Resolve GoTrue synthetic reader for Storage API denial test  
3. Finance mock top-up ambiguity (separate finance ticket)  
4. Session persistence on hard refresh (auth ticket)  
5. Harden server-side image validation  

Qualified Reading functional matrix for Phase 2 gate: **PASS**.

---

## 23. Rollback Instructions

Non-destructive:

1. `admin_update_collection_settings` → `achievements_auto_grant=false`, `achievements_enabled=false`, `reader_stats_enabled=false`, `creator_stats_enabled=false`  
2. Hide routes via flags / nav if needed  
3. Do **not** drop Phase 1/2 tables  
4. Stop processing `collection_job_outbox`  

---

## 24. Phase 3 Readiness

**Not started. Waiting for review sign-off.**

Out of scope until approved: Creator Fan Rewards, Special Events, Supporter Cosmetic Migration, Identity Cards, Reading Wrapped.

---

### Critical restrictions held

No Battle Pass / XP / Level / Daily-Weekly missions / Achievement leaderboards / Gold-for-cosmetics / P2P cosmetic trading. No changes to Gold, Diamond, unlock, work purchase, top-up bonus, reader top-up cycle, writer tier, revenue share, payout, ranking.

---

**STOP:** Phase 2 complete for review. Do not start Phase 3 until approved.
