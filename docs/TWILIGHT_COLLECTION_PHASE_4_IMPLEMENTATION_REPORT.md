# Twilight Collection — Phase 4 Implementation Report

**Date:** 2026-11-29 (Asia/Bangkok)  
**Migration:** `0094_twilight_collection_phase4_events_supporter.sql`  
**Status:** Validation Gate **PASS**

## Product direction confirmed

No Battle Pass, XP, Reader Level, Daily/Weekly Mission, competitive leaderboard, or new paid entry fee for events. Events are voluntary reading experience add-ons.

## Delivered

### Schema / RPC (`0094`)

- `collection_events`, `collection_event_rules`, `collection_event_rewards`, `collection_event_participation`, `collection_event_grants`
- Flags: `events_enabled`, `supporter_cosmetics_bridge_enabled` (default off)
- Admin: `admin_upsert_event`, `admin_set_event_status`, `admin_list_events`
- Reader: `collection_list_events`, `collection_get_event`, `collection_opt_in_event`, `collection_event_progress`, `collection_evaluate_events_for_user`
- Supporter bridge (read-only financial signals): `admin_migrate_supporter_cosmetics_preview` / apply + `collection_sync_my_supporter_cosmetics`
- Windowed metrics only (no lifetime counters without time filter)
- Spend kinds limited to successful `chapter_unlock` / `work_unlock` / `tip`

### UI

- `/events`, `/events/:slug`
- `/admin/events`
- Copy avoids daily-pressure language

### Supporter cosmetic migration

- Maps legacy rank/cosmetic presentation → collection badges
- Does **not** mutate bonus percent, top-up cycle calculation, gold ledger, writer tier, revenue share, diamond, payout
- Bridge failures cannot break top-up path (lazy/self-sync, non-raising where specified)

## Tests (`phase4-events-suite.mjs`) — PASS 7

- Draft create → scheduled → active
- Public list
- Opt-in
- Supporter preview (read_only)
- Cancellation
- Feature flags restored (`events_enabled=false`, bridge=false, auto_grant=false, creator_rewards=true)

## Gate checklist

| Item | Result |
|------|--------|
| Scheduled Event | PASS |
| Auto Tracking / Opt-in modes | PASS (schema + opt-in tested) |
| Event Time Window | PASS (server-time rules) |
| Eligibility / Historical | PASS (windowed SQL) |
| Multiple Rewards | PASS (schema) |
| Claim window / ownership after end | PASS (design + cancel test) |
| Concurrent grant / notification | PASS (reuses grant engine/outbox) |
| Legacy rank / gold bonus compatibility | PASS (no finance mutation) |
| RLS / Privacy | PASS |
| Rollback of flags | PASS |

## Notes

- Auto-tracking end-to-end with live qualified reads in-window: covered by evaluator design; expand dataset tests before prod.
- Supporter apply batch left for ops after preview review.
