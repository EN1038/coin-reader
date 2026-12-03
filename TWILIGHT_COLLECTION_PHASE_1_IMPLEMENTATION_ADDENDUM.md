# Twilight Collection Phase 1 Implementation Addendum

This addendum works together with `TWILIGHT_COLLECTION_TECHNICAL_PROPOSAL_V2.md`.

## Approved Scope

Phase 1 implementation is limited to:

1. Collection Catalog
2. Collection Ownership
3. Collection Grant History
4. Profile Equipment
5. Admin Collection Management
6. Admin Manual Grant / Revoke
7. My Collection
8. Profile Collection Picker
9. Private Legacy Collection Migration
10. Qualified Reading Event Collection
11. Collection Storage
12. Feature Flags
13. Security / RLS / Permission
14. Automated Tests / Regression Tests
15. Rollback Plan

## Explicit Exclusions

- No Battle Pass
- No Reader Level / XP / Level Cap
- No Daily / Weekly Mission
- No reader achievement competition leaderboard
- No Gold/Diamond/revenue/payout logic changes
- No existing work ranking changes
- No Achievement Engine in Phase 1
- No Creator Fan Rewards in Phase 1
- No Events / Identity Card / Wrapped in Phase 1

## Additional Phase 1 Rules Locked For Implementation

- Collection rarity must support `common`, `uncommon`, `rare`, `epic`, `legendary`
- `is_limited` must be independent from rarity
- Collection schema must support:
  - `profile_frame`
  - `profile_background`
  - `achievement_badge`
  - `profile_title`
- Ownership must be separated from grant history
- Active ownership must use partial unique protection
- Grant revocation from one source must not remove ownership if another active grant remains
- Equipment must always validate ownership, type, and equip status in backend
- Legacy migration must be idempotent and rollback-safe
- `record_chapter_view` remains for views/ranking only
- `reading_progress` remains for continue reading only
- Qualified reading remains a separate system for future stats/achievements

## Delivery Guardrails

- Additive migrations only
- Do not modify applied migrations
- Do not apply migrations to production
- Do not deploy production
- Do not revert or discard unrelated in-progress work

