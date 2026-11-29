# Twilight Collection — Phase 2 Implementation Report

**Date:** 2026-11-29  
**Environment:** Supabase Test (`shimkosdlzrbcodmdrur`)  
**Status:** Foundation delivered — **stopping for review before Phase 3**  
**Prerequisite:** Phase 1 Final Report accepted gates (Ownership / Security / Storage / QR core / Finance integrity)

## Summary

Phase 2 foundation is live on the test DB and wired into Admin / Reader / Creator UI shells.

| Area | Status |
|------|--------|
| Database schema (achievements, privacy, affinity, genre counts, outbox) | Done (`0088`) |
| Reader stats RPC (verified qualified reads only) | Done |
| Creator stats RPC (own-author only) | Done |
| Category affinity 1/N recompute | Done |
| Genre achievement counts (separate from affinity %) | Done |
| Admin achievement CRUD (declarative rules only) | Done |
| Achievement grant + collection reward reuse (Phase 1 ownership) | Done |
| Reader UI: Stats / Achievements / Discover | Done |
| Creator UI: Stats page | Done |
| Privacy defaults private | Done |
| Automatic condition evaluator on every read event | **Partial** — grant RPC + outbox exist; continuous evaluator worker not fully shipped |
| Full icon upload UX for achievements | **Partial** — path field supported; dedicated upload UI pending |
| Monthly/yearly rollup materialization tables | **Partial** — computed from qualified reads/periods; dedicated `reader_stats_monthly` table not created |
| Screenshots of Phase 2 screens | Pending follow-up capture |
| Phase 3 scopes (Fan Rewards / Events / Identity Card / Wrapped) | **Not started** (by design) |

## Functions developed

- Admin: create/edit achievements, choose rule kind / audience / targets / multi rewards / hidden / freeze policy, manual grant for testing
- Reader: stats dashboard, my achievements (hides locked hidden), discover public collection, privacy toggles
- Creator: own aggregate stats (works, chapters, unique readers, bookshelf followers, translation/canvas share)
- Affinity: weighted **1/N** from `reader_qualified_read_periods` category snapshots
- Rewards: grant via Phase 1 `collection_grant_events` / `collection_ownership` with `source_kind='achievement'` (no second inventory)

## Database schema

Migration: `backend/migrations/0088_twilight_collection_phase2_achievements_stats.sql` (applied on test)

Tables:

- `reader_privacy_settings`
- `reader_genre_achievement_counts`
- `reader_category_affinity_monthly`
- `achievement_defs`
- `achievement_reward_items`
- `achievement_grants`
- `achievement_progress`
- `collection_job_outbox`

Settings columns added: `achievements_enabled`, `reader_stats_enabled`, `creator_stats_enabled`

## API / RPC

| RPC | Purpose |
|-----|---------|
| `collection_reader_stats` | Verified reader stats |
| `collection_creator_stats` | Own creator aggregates |
| `collection_recompute_category_affinity` | 1/N affinity |
| `collection_recompute_genre_achievement_counts` | Genre counters ≠ affinity |
| `admin_upsert_achievement` / `admin_list_achievements` | Admin management |
| `collection_grant_achievement` | Idempotent grant + rewards + notification best-effort |
| `collection_list_my_achievements` | Reader achievements UI |
| `collection_list_discoverable_v2` | Public discover catalog |
| `collection_upsert_privacy_settings` | Privacy |
| `collection_client_flags` | Extended flags |

## Achievement rules (supported kinds)

Declarative only (no SQL from Admin UI):

- `first_qualified_read`
- `qualified_chapters_count`
- `qualified_works_count`
- `qualified_category_chapters`
- `qualified_canvas_works`
- `qualified_translation_works`
- `membership_days`
- `creator_first_published_work`
- `creator_published_chapters`
- `creator_published_category_works`
- `creator_followers_count`

Rule versioning: `published_rule_frozen` increments `rule_version` when frozen params change.

## Category Affinity

- Weight per qualified period chapter: `1 / N` where `N = cardinality(category_slugs)` (or unresolved bucket)
- Stored percent normalized over resolved categories
- Explicit `__unresolved__` weight tracked separately
- **Not** used as achievement counter (genre counts table is separate)

## Reward grant logic

1. Insert `achievement_grants` unique `(user_id, achievement_id)` — replay safe  
2. For each reward item → Phase 1 grant event + ownership increment  
3. Notification via `user_notifications` (failures → outbox, never fail reading/finance)  
4. Reward grant failures → `collection_job_outbox` for retry/reconciliation  

## UI routes

| Route | Audience |
|-------|----------|
| `/admin/achievements` | Superadmin |
| `/me/stats` | Reader |
| `/me/achievements` | Reader |
| `/me/collection/discover` | Public discover |
| `/writer/stats` | Creator |

## Privacy & security

- Stats / affinity / achievements default **private**
- Creator stats forbidden for other authors
- No per-reader reading history exposed to creators
- No finance / unlock / ranking edits in this phase
- Product exclusions held: no Battle Pass, XP, levels, daily/weekly missions, competitive achievement leaderboards, Gold spend for cosmetics

## Tests performed

- Migration `0088` applied successfully on test DB
- Phase 1 final suite remains the ownership/storage/security baseline (60 PASS / 1 pre-existing finance FAIL)
- Phase 2 RPC smoke: apply succeeded; UI wired to live RPCs (manual browser matrix pending)

## Known issues / follow-ups

1. Continuous achievement **evaluator** that runs after each qualified read (enqueue outbox + process) still needs hardening/worker loop  
2. Achievement icon upload UX (reuse collection-assets upload) incomplete  
3. Monthly/yearly stats tables optional materialization  
4. Creator “supporters” metric not yet sourced (no dedicated supporters table in current schema)  
5. Phase 2 screenshots + viewport matrix pending  
6. Do **not** start Phase 3 (Fan Rewards / Special Events / Identity Card / Reading Wrapped) until review sign-off  

## Rollback plan

Non-destructive:

1. Set `collection_settings.achievements_enabled / reader_stats_enabled / creator_stats_enabled = false`  
2. Hide new routes behind flags in a follow-up if needed  
3. Do **not** drop Phase 1 collection tables  
4. Optional: stop scheduling outbox jobs  

## Phase 3 readiness

**Not ready / not started.** Waiting for review of this Phase 2 foundation.

---

**STOP:** Phase 2 foundation delivered for review. Awaiting approval before Phase 3.
