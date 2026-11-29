# Twilight Collection Technical Proposal

Status: Draft for approval only  
Scope: Analysis and proposal only. No new production feature implementation is included in this document.  
Prepared from actual project code and migrations in this repository as of Nov 29, 2026.

## 1. Executive Summary

Twilight Blue already has a solid foundation for:

- account/profile management
- creator/writer roles
- catalog categories
- reading progress/history
- chapter/work unlocks
- follow, rating, comments
- notifications
- admin operations
- wallet / Gold / Diamond / payout / revenue split
- supporter-facing top-up state and legacy cosmetic rank logic

The requested feature set for `Read, Discover, Collect, Express` does **not** exist yet as a first-class system. What exists today is a mix of:

- reader progress primitives
- creator tier primitives
- admin/user management primitives
- legacy supporter cosmetic/rank primitives

The main conclusion from the audit is:

1. The project can reuse a meaningful amount of current data and UI.
2. A new `Collection + Achievement + Statistics` domain should be introduced as a separate subsystem.
3. It must stay clearly decoupled from Gold, Diamond, payout, writer tier, and revenue-share logic.
4. Migration must preserve legacy user-customized cosmetics and legacy supporter entitlements instead of deleting them.

## 2. Current Architecture And Technology Stack

## 2.1 Frontend

- React + TypeScript + Vite in `web/`
- Routing in `web/src/App.tsx`
- Real vs mock API adapter pattern in:
  - `web/src/lib/api.ts`
  - `web/src/lib/real/api.ts`
  - `web/src/lib/mock/api.ts`
  - `web/src/lib/mock/store.ts`
- Shared UI component library under `web/src/components/`

Evidence:

- `web/package.json`
- `web/src/App.tsx`
- `web/src/lib/api.ts`

## 2.2 Backend

- Supabase Postgres + Auth + Storage + RPC-heavy SQL backend
- Migrations in `backend/migrations/`
- Small Node migration helpers in `backend/scripts/`
- RLS and `security definer` RPCs used heavily

Evidence:

- `backend/README.md`
- `backend/migrations/0001_init.sql`
- `backend/scripts/package.json`

## 2.3 Storage

Current storage usage already exists for:

- avatar uploads
- cover uploads
- manga pages
- takedown evidence

Evidence:

- `backend/migrations/0008_profile_avatar.sql`
- `backend/migrations/0009_avatar_storage_rls_fix.sql`
- `backend/migrations/0012_writer_real_path.sql`
- `backend/migrations/0013_chapter_writer.sql`
- `backend/migrations/0033_reader_manga_signed_url.sql`

## 2.4 Current System Style

The backend is strongly DB-centric:

- financial invariants enforced in SQL
- access control enforced by RLS and RPCs
- frontend reads and mutates mostly through RPCs and selected tables

This is compatible with the requested feature, but means reward eligibility and item ownership should also be backend-enforced, not frontend-enforced.

## 3. System Audit Summary

## 3.1 Feature Gap Analysis

Legend:

- `Existing`: implemented and usable now
- `Partial`: implemented in a narrower form or missing critical pieces
- `Missing`: not present
- `Reuse`: suitable base for new feature
- `Needs Decision`: blocked by product/data policy choice

| Area | Status | Notes | Evidence |
|---|---|---|---|
| Member accounts and profile basics | Existing / Reuse | Profiles, avatar, display name, status already exist | `backend/migrations/0001_init.sql`, `0008_profile_avatar.sql`, `web/src/lib/real/api.ts` |
| Role and permission model | Existing / Reuse | `app_admins`, `is_admin()`, creator ownership checks, admin/finance/superadmin split | `backend/migrations/0001_init.sql` |
| Creator / author profile | Existing / Reuse | `authors`, public creator card, bio, portfolio, banner | `0001_init.sql`, `0054_author_banner.sql`, `0062_author_public_profile_link.sql` |
| Canvas/original work support | Existing / Reuse | `works.origin`, approval flow for original/canvas | `0036_canvas_work_origin.sql` |
| Master category system | Existing / Reuse | Admin-managed `categories`, category ids on works | `0005_categories.sql`, `0021_extra_categories.sql` |
| Tags on works | Existing / Reuse | `works.tags text[]` exists, but no tag master table | `0001_init.sql` |
| Reading progress | Existing / Reuse | `reading_progress` per user/work/chapter | `0001_init.sql`, `web/src/lib/real/api.ts` |
| Reading history UI | Existing / Reuse | History tab in library built from `reading_progress` | `web/src/pages/LibraryPage.tsx` |
| Chapter view count | Existing / Partial | `record_chapter_view` increments chapter views, but weak anti-abuse and no reader stat aggregation | `0013_chapter_writer.sql`, `web/src/lib/real/api.ts` |
| Work popularity counters | Existing / Partial | `works.views`, `rank_daily`, `rank_weekly`, `rank_monthly` fields exist, but not a full analytics pipeline | `0007_catalog_demo_columns.sql` |
| Bookshelf/follows | Existing / Reuse | `bookshelf` for works and `author_follows` for creators | `0001_init.sql`, `0040_reader_engagement.sql` |
| Unlock and supporter transactions | Existing / Reuse | `unlocks`, `work_purchases`, `coin_ledger`, `ledger_transactions` | `0001_init.sql` |
| Gold / Diamond | Existing | Present and sensitive; must remain untouched | `0006_gold_diamond.sql`, `0077_platform_tunables_retire_checkin.sql` |
| Revenue split / writer fees / payouts | Existing | Writer tier and payout logic already active | `0016_writer_tiers.sql`, `0024_writer_commission_v2.sql` |
| Reader supporter ranks from top-up | Existing / Legacy | Current rank/frame logic exists but is legacy relative to new direction | `0064_reader_topup_cycle.sql`, `0071_reader_rank_defs.sql` |
| Notifications | Existing / Reuse | `user_notifications`, list/mark-read RPCs | `0043_notify_reader_tier_category_counts.sql`, `web/src/pages/writer/WriterNotificationsPage.tsx` |
| User devices/security | Existing | Device list/revoke and password change UI | `0047_user_devices.sql`, `web/src/pages/DevicesPage.tsx` |
| Audit logging | Existing / Reuse | Generic `audit_log` exists and should be reused for reward actions | `0001_init.sql` |
| Master collection catalog | Missing | No generic item catalog for frames/backgrounds/badges/titles | Audit result |
| Ownership / inventory of cosmetics | Missing | No item ownership table | Audit result |
| Equip/loadout validation | Missing | No server-side "equip only owned item" logic | Audit result |
| Achievement definitions | Missing | No configurable achievement engine | Audit result |
| Achievement progress and grants | Missing | No grant ledger / no condition engine | Audit result |
| Reader statistics service | Partial | Raw signals exist, but not aggregated reader analytics | Tables above |
| Creator statistics service | Partial | Sales/follows/work counts exist, but not a proper creator analytics model | `0016_writer_tiers.sql`, work/follow/unlock tables |
| Genre/tag affinity model | Missing | Categories and tags exist, but no weighted affinity summary | Audit result |
| My Collection page | Missing | No collection/inventory UI | Audit result |
| My Achievements page | Missing | No achievement UI | Audit result |
| Reader identity card | Missing | No card model or sharing pipeline | Audit result |
| Creator identity card | Missing | No card model or sharing pipeline | Audit result |
| Event reward system | Missing | No event definition/participation/reward domain | Audit result |
| Creator-made fan rewards | Missing | No creator reward submission/review pipeline | Audit result |
| Reward approval workflow | Missing | No review domain for cosmetics/rewards | Audit result |
| Wrapped/monthly-yearly summaries | Missing | No snapshot/aggregation tables | Audit result |
| Privacy settings for stats/card sharing | Missing | No dedicated stat visibility controls | Audit result |
| Legacy self-upload cosmetics migration | Needs Decision | Legacy behavior exists in code/data and must be preserved carefully | `profiles.avatar_url`, `authors.banner_url`, legacy frame fields |

## 4. Functions Already Present And Reusable

## 4.1 Member And Profile

Existing:

- `profiles`
- avatar upload/update
- display name update
- account status management
- device session management
- password change/reset

Evidence:

- `backend/migrations/0001_init.sql`
- `backend/migrations/0008_profile_avatar.sql`
- `backend/migrations/0047_user_devices.sql`
- `web/src/lib/real/api.ts`
- `web/src/pages/SettingsPage.tsx`
- `web/src/pages/DevicesPage.tsx`

Reuse value:

- profile page can host equipped cosmetics and identity card
- settings page can host "choose from owned collection" UI
- current avatar logic can remain separate from cosmetic inventory

## 4.2 Catalog, Reading, And Engagement

Existing:

- works and chapters
- category ids and tags
- bookshelf
- reading progress
- unlock history
- comments
- ratings
- author follows

Evidence:

- `backend/migrations/0001_init.sql`
- `backend/migrations/0004_reader_economy.sql`
- `backend/migrations/0040_reader_engagement.sql`
- `web/src/pages/LibraryPage.tsx`
- `web/src/pages/SeriesPage.tsx`
- `web/src/pages/ReadMangaPage.tsx`
- `web/src/pages/ReadNovelPage.tsx`

Reuse value:

- enough raw signals exist to seed reader statistics and some achievements
- bookshelf/follow/unlock behavior can become achievement triggers

## 4.3 Creator Domain

Existing:

- creator application and approval
- creator public page
- creator portfolio/banner/bio
- writer works and chapters
- original/canvas workflow

Evidence:

- `backend/migrations/0001_init.sql`
- `backend/migrations/0036_canvas_work_origin.sql`
- `backend/migrations/0054_author_banner.sql`
- `backend/migrations/0062_author_public_profile_link.sql`
- `web/src/pages/AuthorPage.tsx`
- `web/src/pages/writer/*`

Reuse value:

- creator reward ownership and creator analytics can anchor on `authors`, `works`, `unlocks`, `author_follows`

## 4.4 Notifications

Existing:

- per-user inbox table
- RPC to list notifications
- RPC to mark as read
- admin-to-writer issue notifications

Evidence:

- `backend/migrations/0043_notify_reader_tier_category_counts.sql`
- `web/src/lib/real/api.ts`
- `web/src/pages/writer/WriterNotificationsPage.tsx`

Reuse value:

- use same channel for achievement unlock, reward grant, creator reward approval/rejection

Gap:

- current `kind` set is too small for the proposed feature and will need expansion

## 4.5 Supporter / Legacy Reader Cosmetic Logic

Existing:

- top-up cycle state
- reader rank definitions
- legacy `comment_frame`
- newer `profile_frame` admin-assigned field

Evidence:

- `backend/migrations/0064_reader_topup_cycle.sql`
- `backend/migrations/0071_reader_rank_defs.sql`
- `backend/migrations/0082_profile_cosmetics_admin.sql`
- `web/src/pages/admin/AdminReaderRanksPage.tsx`
- `web/src/pages/admin/AdminTopupCyclePage.tsx`

Proposal impact:

- keep supporter benefits as one reward source in the future
- do **not** use this legacy rank system as the new collection engine

## 5. Related Files And Components

## 5.1 UI And Routing

- `web/src/App.tsx`
- `web/src/pages/ProfilePage.tsx`
- `web/src/pages/SettingsPage.tsx`
- `web/src/pages/DevicesPage.tsx`
- `web/src/pages/LibraryPage.tsx`
- `web/src/pages/HistoryPage.tsx`
- `web/src/pages/AuthorPage.tsx`
- `web/src/pages/SeriesPage.tsx`
- `web/src/pages/WalletPage.tsx`
- `web/src/pages/admin/AdminLayout.tsx`
- `web/src/pages/admin/AdminUsersPage.tsx`
- `web/src/pages/admin/AdminReaderRanksPage.tsx`
- `web/src/pages/admin/AdminTopupCyclePage.tsx`
- `web/src/pages/writer/WriterNotificationsPage.tsx`

## 5.2 API Layers

- `web/src/lib/api.ts`
- `web/src/lib/real/api.ts`
- `web/src/lib/mock/api.ts`
- `web/src/lib/mock/store.ts`
- `web/src/lib/types.ts`

## 5.3 SQL / Backend Areas

- `backend/migrations/0001_init.sql`
- `backend/migrations/0004_reader_economy.sql`
- `backend/migrations/0005_categories.sql`
- `backend/migrations/0016_writer_tiers.sql`
- `backend/migrations/0036_canvas_work_origin.sql`
- `backend/migrations/0040_reader_engagement.sql`
- `backend/migrations/0043_notify_reader_tier_category_counts.sql`
- `backend/migrations/0047_user_devices.sql`
- `backend/migrations/0054_author_banner.sql`
- `backend/migrations/0062_author_public_profile_link.sql`
- `backend/migrations/0064_reader_topup_cycle.sql`
- `backend/migrations/0071_reader_rank_defs.sql`
- `backend/migrations/0082_profile_cosmetics_admin.sql`

## 6. Current Database Schema Relevant To This Feature

## 6.1 Core Identity

- `profiles`
  - current profile identity
  - includes `display_name`, `status`, avatar-related fields added in later migrations
  - now also carries legacy/current decorative fields like `comment_frame` and `profile_frame`
- `app_admins`
  - roles: `moderator`, `finance`, `superadmin`
- `authors`
  - creator identity linked 1:1 to `profiles`

## 6.2 Content And Reading

- `works`
- `chapters`
- `chapter_contents`
- `chapter_pages`
- `bookshelf`
- `reading_progress`
- `unlocks`
- `work_purchases`
- `comments`
- `comment_likes`
- `work_ratings`
- `author_follows`

## 6.3 Economy And Revenue

- `ledger_transactions`
- `coin_ledger`
- `mock_payments`
- `coin_packs`
- `payout_requests`
- `writer_tier_defs`
- `author_tier_state`
- `writer_tier_history`

## 6.4 CMS / Support Tables

- `categories`
- `hero_banners`
- `site_assets`
- `user_notifications`
- `user_devices`
- `audit_log`

## 6.5 Legacy Supporter / Cosmetic Domain

- `reader_topup_cycle_settings`
- `reader_topup_cycle`
- `reader_topup_cycle_awards`
- `reader_rank_defs`
- `profiles.comment_frame`
- `profiles.profile_frame`
- `authors.banner_url`

## 6.6 What Is Missing In Schema Today

Missing as first-class tables:

- master collection items
- user collection ownership
- equipped collection slots
- achievement definitions
- achievement grants
- reward source history
- reader stat aggregates
- creator stat aggregates
- event definitions / event rewards
- creator reward draft/review/publish workflow
- privacy settings for stats/cards

## 7. Proposed Database Additions

Important principle: new schema should be additive and separate from finance logic.

## 7.1 Proposed New Tables

### A. Collection Catalog

`collection_items`

Purpose:

- master registry for all cosmetic/reward items

Suggested fields:

- `id uuid pk`
- `code text unique`
- `name text`
- `description text`
- `item_type text`
- `rarity text`
- `is_limited boolean`
- `source_type text`
- `status text`
- `image_url text`
- `thumbnail_url text`
- `preview_url text`
- `created_by_profile_id uuid null`
- `created_by_author_id uuid null`
- `related_work_id uuid null`
- `related_category_id uuid null`
- `related_tag text null`
- `grant_rule_summary jsonb`
- `published_from timestamptz null`
- `published_until timestamptz null`
- `approval_status text`
- `created_at timestamptz`
- `updated_at timestamptz`

Notes:

- `item_type` initial enum set:
  - `profile_frame`
  - `profile_background`
  - `achievement_badge`
  - `profile_title`
- MVP should not over-model future sticker/comment features on day one, but should allow them later.

### B. User Ownership / Inventory

`user_collection_items`

Purpose:

- source-of-truth ownership for cosmetics

Suggested fields:

- `id uuid pk`
- `user_id uuid not null`
- `collection_item_id uuid not null`
- `grant_source_type text not null`
- `grant_source_id uuid null`
- `granted_by_profile_id uuid null`
- `granted_at timestamptz not null`
- `revoked_at timestamptz null`
- `revoke_reason text null`
- `meta jsonb not null default '{}'::jsonb`
- unique active ownership constraint on `(user_id, collection_item_id, revoked_at is null)`

### C. Equipped Cosmetics

`user_profile_equipment`

Purpose:

- stores currently equipped cosmetic slots

Suggested fields:

- `user_id uuid pk`
- `profile_frame_item_id uuid null`
- `profile_background_item_id uuid null`
- `profile_title_item_id uuid null`
- `featured_badge_item_id uuid null`
- `updated_at timestamptz`

Notes:

- backend must verify ownership before saving equipment
- this should replace direct user-editable custom frame/background paths

### D. Achievement Definitions

`achievement_defs`

Purpose:

- admin-managed achievement catalog

Suggested fields:

- `id uuid pk`
- `code text unique`
- `name text`
- `description text`
- `achievement_type text`
- `visibility text`
- `status text`
- `rule_json jsonb`
- `reward_json jsonb`
- `icon_url text null`
- `sort_order integer`
- `created_at timestamptz`
- `updated_at timestamptz`

`rule_json` should be flexible enough to express:

- read chapter count
- read completed work count
- unlock count
- follow count
- member age
- category-specific thresholds
- creator-specific publish/follower/supporter thresholds

### E. Achievement Grants

`user_achievement_grants`

Purpose:

- immutable grant history

Suggested fields:

- `id uuid pk`
- `user_id uuid not null`
- `achievement_id uuid not null`
- `granted_at timestamptz`
- `grant_context jsonb`
- unique `(user_id, achievement_id)`

Optional creator-facing parallel:

- same table can serve both readers and creators if grants attach to `user_id`

### F. Statistics Aggregates

`reader_stat_totals`

Suggested fields:

- `user_id uuid pk`
- `episodes_read_total integer`
- `episodes_read_unique integer`
- `works_read_total integer`
- `works_completed integer`
- `episodes_unlocked integer`
- `canvas_works_read integer`
- `translated_works_read integer`
- `followed_works_count integer`
- `favorite_category_id uuid null`
- `favorite_tag text null`
- `favorite_author_id uuid null`
- `favorite_creator_id uuid null`
- `estimated_read_seconds bigint null`
- `collections_owned_count integer`
- `achievements_unlocked_count integer`
- `updated_at timestamptz`

`reader_stat_category_rollups`

- `user_id`
- `category_id`
- `weighted_episode_reads numeric`
- `updated_at`

`reader_stat_tag_rollups`

- `user_id`
- `tag`
- `weighted_episode_reads numeric`

`reader_stat_period_snapshots`

- `user_id`
- `period_type` (`month` / `year`)
- `period_key`
- summary jsonb

`creator_stat_totals`

- `author_id`
- work counts
- published chapter counts
- completed work counts
- unique reader estimates
- follower counts
- unlocked chapter counts
- supporter counts
- repeat supporter counts
- published rewards count
- reward receivers count
- reward equipped count
- updated_at

### G. Creator Reward Workflow

`creator_reward_drafts`

Purpose:

- creator-authored reward submission before approval

Suggested fields:

- `id uuid pk`
- `author_id uuid not null`
- `collection_item_id uuid null`
- `name text`
- `description text`
- `item_type text`
- `related_work_id uuid null`
- `eligibility_rule_json jsonb`
- `starts_at timestamptz null`
- `ends_at timestamptz null`
- `status text`
- `review_note text null`
- `created_at`
- `updated_at`

Alternative:

- merge this workflow into `collection_items` with creator ownership + approval fields
- this is viable if the team prefers fewer tables

### H. Audit / Idempotency / Processing

`reward_grant_log`

Purpose:

- idempotent processing ledger for automatic grants

Suggested fields:

- `id uuid pk`
- `user_id uuid`
- `grant_key text unique`
- `grant_reason text`
- `source_ref text`
- `created_at`
- `payload jsonb`

This is recommended even if `user_collection_items` and `user_achievement_grants` already use unique constraints.

## 7.2 Proposed Enum-Like Controlled Values

Controlled domains to define either as SQL enums or validated text checks:

- `collection_item_type`
- `collection_rarity`
- `collection_source_type`
- `collection_status`
- `achievement_type`
- `achievement_visibility`
- `reward_review_status`
- `event_status`

Recommendation:

- use checked text first for flexibility, unless the codebase strongly prefers Postgres enums for these domains

## 8. Proposed ER Diagram

```mermaid
erDiagram
  profiles ||--o| authors : "may own creator profile"
  profiles ||--o{ user_collection_items : owns
  profiles ||--o| user_profile_equipment : equips
  profiles ||--o{ user_achievement_grants : unlocks
  profiles ||--o| reader_stat_totals : has

  authors ||--o{ works : publishes
  authors ||--o| creator_stat_totals : has
  authors ||--o{ creator_reward_drafts : submits

  works ||--o{ chapters : contains
  works ||--o{ unlocks : unlocks
  works ||--o{ comments : receives
  works ||--o{ creator_reward_drafts : relates_to

  categories ||--o{ works : classifies
  categories ||--o{ reader_stat_category_rollups : aggregates
  categories ||--o{ collection_items : themed_by

  collection_items ||--o{ user_collection_items : granted_as
  collection_items ||--o{ creator_reward_drafts : materialized_from

  achievement_defs ||--o{ user_achievement_grants : granted_from
```

## 9. Statistics Design Proposal

## 9.1 Reader Statistics

Raw signals already present:

- `reading_progress`
- `unlocks`
- `bookshelf`
- `author_follows`
- `comments`
- `work_ratings`
- `works.category_ids`
- `works.tags`
- `works.origin`

Recommended counting rules:

- `episodes_read_total`: increment from real chapter-read events, not from profile page opens
- `episodes_read_unique`: unique `(user_id, chapter_id)`
- `works_read_total`: unique `(user_id, work_id)`
- `works_completed`: user has meaningful progress on final published chapter, not merely opened work
- `canvas_works_read`: `works.origin = 'original'`
- `translated_works_read`: `works.origin = 'translation'`

## 9.2 Category Weighting

Problem:

- a work can belong to multiple categories via `category_ids`
- naive counting will overcount episodes

Recommendation:

- when one read event belongs to `N` categories, assign weight `1/N` to each category
- keep raw weighted sums in `reader_stat_category_rollups`
- derive percentages at read time or query time

This avoids total percentages exceeding 100%.

## 9.3 Tag Weighting

Use the same weighted approach as categories:

- one read event contributes `1 / tag_count` per tag

## 9.4 Time Windows

Do not compute monthly/yearly wrapped by scanning all raw history per request.

Recommended:

- update `reader_stat_totals` incrementally
- periodically materialize `reader_stat_period_snapshots`

If background jobs are not available yet:

- process synchronously only for core counters
- keep wrapped snapshots as a later phase

## 9.5 Creator Statistics

Reuse:

- `works`
- `chapters`
- `author_follows`
- `unlocks`
- supporter transactions already implied by ledger/unlock domain

Missing today:

- unique readers by creator
- repeat supporters by creator
- reward publication and adoption analytics

Those should be introduced via dedicated aggregate tables, not by expensive live joins on public pages.

## 10. Achievement System Proposal

## 10.1 Rule Evaluation

Recommendation:

- achievements should be defined declaratively in `achievement_defs.rule_json`
- grant evaluation should happen on backend-triggered checkpoints, not on every render

Checkpoint examples:

- after chapter read signal is accepted
- after unlock succeeds
- after bookshelf/follow changes
- after creator publishes work/chapter
- after admin grant/migration actions

## 10.2 Grant Safety

Use all of:

- server-side rule evaluation
- database transaction for grant + ownership insert
- unique constraints on grant tables
- separate idempotency key in `reward_grant_log`

## 10.3 Hidden Achievements

Need support for:

- visible title, hidden condition
- hidden entirely until unlocked

This should be modeled in `achievement_defs.visibility`.

## 11. Collection And Equip System Proposal

## 11.1 Ownership Model

Ownership should be separate from profile equipment:

- ownership lives in `user_collection_items`
- active loadout lives in `user_profile_equipment`

This allows:

- one item owned forever but not equipped
- temporary events to stop granting new owners without breaking existing owners
- migration from legacy supporter items and legacy uploads

## 11.2 Equip Validation

Backend must validate:

- item exists
- item is active and equip-capable
- user owns item and it is not revoked
- slot matches item type

This is one of the core acceptance criteria and should never be client-trusted.

## 11.3 Comment/Profile Rendering

Current rendering already has frame-aware concepts via legacy `comment_frame`.

Recommendation:

- replace direct `profiles.comment_frame` usage with resolved equipped collection item
- keep a compatibility adapter during migration

## 12. Creator Fan Rewards Proposal

## 12.1 Creator Capability

This is a true new subsystem. Nothing equivalent exists yet.

Recommended workflow:

1. creator drafts reward
2. uploads art asset
3. links reward to owned work(s)
4. sets eligibility rule
5. submits for review
6. admin approves/rejects
7. reward becomes publishable
8. grant engine awards owners automatically
9. notification is sent

## 12.2 Financial Boundary

Do not introduce any new financial transaction type for reward grants.

Supporter rewards should only reference existing successful transactions such as:

- unlocks
- valid supporter/paid actions already recognized by current system

No extra Gold deduction should be attached to reward claiming.

## 13. Proposed API Specification

This section proposes new APIs. Names should follow existing RPC naming style.

## 13.1 Reader APIs

- `get_my_collection(filters jsonb)` -> list owned/available collection items
- `equip_profile_collection(p_frame uuid, p_background uuid, p_title uuid, p_badge uuid)` -> save equipped loadout
- `get_my_achievements(filters jsonb)` -> achievement list + status
- `get_my_reader_stats()` -> aggregated reader statistics
- `get_my_reader_identity_card()` -> reader identity payload

## 13.2 Creator APIs

- `get_my_creator_stats()` -> creator statistics
- `creator_list_reward_drafts()` -> creator reward drafts
- `creator_upsert_reward_draft(p_payload jsonb)` -> create/update reward draft
- `creator_submit_reward_draft(p_reward uuid)` -> submit for review
- `creator_preview_reward_draft(p_reward uuid)` -> preview payload

## 13.3 Admin APIs

- `admin_list_collection_items(filters jsonb)`
- `admin_upsert_collection_item(p_payload jsonb)`
- `admin_list_achievement_defs(filters jsonb)`
- `admin_upsert_achievement_def(p_payload jsonb)`
- `admin_review_creator_reward(p_reward uuid, p_status text, p_note text)`
- `admin_grant_collection_item(p_user uuid, p_item uuid, p_reason text)`
- `admin_revoke_collection_item(p_user uuid, p_item uuid, p_reason text)`
- `admin_get_reader_stats(p_user uuid)` with permission restriction
- `admin_get_creator_stats(p_author uuid)`
- `admin_reward_history(filters jsonb)`

## 13.4 Notification APIs

Existing APIs can likely be reused:

- `list_my_notifications`
- `mark_my_notifications_read`

But `user_notifications.kind` should expand to include at least:

- `achievement`
- `collection_reward`
- `creator_reward`
- `event_reward`
- `reward_review`

## 14. Role And Permission Matrix

| Action | Reader | Creator | Moderator | Finance | Superadmin |
|---|---|---|---|---|---|
| View own collection | Yes | Yes | Yes for own account only | Yes for own account only | Yes |
| Equip owned cosmetics | Yes | Yes | Yes for own account only | Yes for own account only | Yes |
| View own reader stats | Yes | Yes | Yes for own account only | Yes for own account only | Yes |
| View own creator stats | No unless also creator | Yes | Own only unless admin route | Own only unless admin route | Yes |
| Create achievement defs | No | No | Maybe view only | No | Yes |
| Approve creator rewards | No | No | Yes or superadmin | No | Yes |
| Manually grant collection item | No | No | Maybe limited | No | Yes |
| Submit creator reward draft | No | Yes | Yes if also creator | Yes if also creator | Yes |
| Publish creator reward before review | No | No | No | No | No |
| Access another user's private stats | No | No | Restricted/support scope only | No | Controlled |
| Modify Gold/Diamond/revenue logic | No | No | No | Existing finance only | Existing superadmin only |

Needs decision:

- whether moderator can manually grant/revoke cosmetics
- whether moderator can inspect user collection history
- whether creator analytics should expose supporter counts to the creator

## 15. UI Pages To Add Or Change

## 15.1 Existing Pages To Change

- `web/src/pages/ProfilePage.tsx`
  - show equipped frame/background/title/badge
  - show identity card section later
- `web/src/pages/SettingsPage.tsx`
  - avatar remains editable
  - frame/background become collection picker, not arbitrary upload
- `web/src/pages/LibraryPage.tsx`
  - possible entry points to collection/achievement summary
- `web/src/pages/AuthorPage.tsx`
  - later creator identity and fan reward summary
- `web/src/pages/WalletPage.tsx`
  - supporter rewards should eventually point to collectible rewards instead of rank presentation
- `web/src/pages/admin/AdminUsersPage.tsx`
  - manual grant / collection inspection hooks

## 15.2 New Reader Pages

- `/me/collection`
- `/me/achievements`
- `/me/stats`

## 15.3 New Creator Pages

- `/writer/rewards`
- `/writer/rewards/new`
- `/writer/rewards/:id`
- `/writer/stats`

## 15.4 New Admin Pages

Suggested group: `Twilight Collection Management`

- dashboard
- collection management
- achievement management
- reward approval
- supporter rewards
- event management
- user collection
- reward history
- reading statistics
- creator statistics
- audit logs
- settings

## 16. System Flowcharts

## 16.1 Reward Grant Flow

```mermaid
flowchart TD
  A[User performs real activity] --> B[Backend accepts source event]
  B --> C[Update raw or aggregate stats]
  C --> D[Evaluate matching achievements/reward rules]
  D --> E{Already granted?}
  E -- Yes --> F[Stop]
  E -- No --> G[Insert achievement grant]
  G --> H[Insert owned collection item]
  H --> I[Insert reward grant log]
  I --> J[Create notification]
```

## 16.2 Equip Flow

```mermaid
flowchart TD
  A[User opens collection] --> B[Select item for slot]
  B --> C[Call equip_profile_collection]
  C --> D{Owns item and slot matches?}
  D -- No --> E[Return validation error]
  D -- Yes --> F[Save user_profile_equipment]
  F --> G[Profile and comments resolve active cosmetics]
```

## 16.3 Creator Reward Approval Flow

```mermaid
flowchart TD
  A[Creator creates reward draft] --> B[Uploads asset and defines rule]
  B --> C[Submit for review]
  C --> D[Admin reviews content and eligibility]
  D --> E{Approved?}
  E -- No --> F[Rejected with reason]
  E -- Yes --> G[Published or publishable]
  G --> H[Grant engine checks eligible users]
  H --> I[Reward ownership inserted]
  I --> J[Notification sent]
```

## 17. Migration Plan

## 17.1 Principles

- additive first
- preserve all legacy user-facing cosmetic rights
- no destructive deletion of legacy uploads or entitlement fields without explicit approval
- no modification of financial ledger behavior

## 17.2 Proposed Migration Steps

### Phase A: Introduce New Core Tables

- create collection catalog
- create ownership/equipment tables
- create achievement tables
- create stats aggregate tables

### Phase B: Bridge Legacy Cosmetic Data

Potential legacy data sources:

- `profiles.avatar_url`
- `authors.banner_url`
- `profiles.comment_frame`
- `profiles.profile_frame`
- legacy supporter rank entitlements

Recommended treatment:

- avatars remain user-managed and are **not** converted into collection items
- legacy profile backgrounds and non-avatar decorations should be reviewed for migration
- if the system has any user-uploaded custom frame/background data beyond current fields, create private legacy collection items for those users

### Phase C: Supporter Reward Migration

- map old supporter rank milestones to owned collection items
- do not delete historical top-up cycle state
- treat supporter rewards as one reward source, not as active rank progression

### Phase D: UI Cutover

- replace frame/background direct selection fields with collection picker
- keep compatibility read path during rollout

### Phase E: Backfill Statistics

- backfill aggregate tables from:
  - `reading_progress`
  - `unlocks`
  - `bookshelf`
  - `author_follows`
  - `works`, `chapters`

Important:

- because current `record_chapter_view` is not a durable per-user read ledger, exact historical "all episode reads" may not be reconstructable perfectly
- proposal should distinguish:
  - exact signals from tables
  - inferred signals from progress

## 17.3 Needs Decision: Legacy Custom Uploads

The spec explicitly asks not to delete old files/data without approval.

Recommended product options:

1. `Recommended`: convert valid legacy frame/background assets into `Legacy Collection` items owned by that user only
2. allow legacy custom cosmetics to continue as a grandfathered path, but block new uploads
3. disable old assets after grace period, only with explicit admin approval

## 18. Rollback Plan

Rollback should be release-based, not data-destructive.

Recommended rollback strategy:

1. keep old profile rendering fallback fields during rollout
2. feature-flag new collection/equip UI
3. if rollout fails:
   - hide new UI
   - stop new grant jobs/RPC usage
   - keep newly inserted collection data intact
4. do **not** delete migrated ownership rows on rollback
5. only reverse schema with explicit rollback SQL if feature never received production data

For automatic reward processing:

- revoke future grant processing
- keep already granted items unless there is fraud/moderation cause

## 19. Performance Impact Analysis

## 19.1 Current Risk Areas

- current library/history is based on direct live queries
- public pages should not scan all raw reading history
- achievement checks cannot run on every page render or scroll

## 19.2 Recommendations

- maintain aggregate stat tables
- use incremental updates on meaningful checkpoints
- separate grant evaluation from page render
- index ownership and grant tables aggressively
- paginate collection and admin history pages
- avoid dynamic joins over full history when opening profile

Suggested indexes:

- `user_collection_items (user_id, granted_at desc)` active ownership index
- `user_achievement_grants (user_id, granted_at desc)`
- `reader_stat_category_rollups (user_id, category_id)`
- `reader_stat_tag_rollups (user_id, tag)`
- `creator_reward_drafts (author_id, status, updated_at desc)`
- `reward_grant_log (grant_key unique)`

## 19.3 Background Processing

Current repository does not show a general queue or worker system.

Implication:

- Phase 1 should avoid assuming a full async worker platform exists
- if async processing is desired later, design grant evaluation to be callable both:
  - synchronously for MVP-safe checkpoints
  - asynchronously in a future worker/cron model

## 20. Security And Privacy Analysis

## 20.1 Existing Good Foundations

- RLS-based access control
- `security definer` RPC style
- append-only audit/ledger model
- device management

## 20.2 New Risks To Address

- fake reward claim attempts
- repeated reward API calls
- equipping items not owned
- creator editing another creator's rewards
- abusive stat inflation by repeated opens
- private stat leakage

## 20.3 Required Controls

- backend-only rule evaluation
- unique constraints and idempotency on grants
- transaction-wrapped grant writes
- permission checks on every admin/creator API
- file validation for creator-uploaded reward assets
- moderation trail on approval/rejection/revocation

## 20.4 Reading Abuse Notes

Current `record_chapter_view` only increments visible chapter views and skips owners, but it does not prevent repeated opens or multi-tab inflation by itself.

Recommendation:

- use stronger "meaningful read" criteria for achievements and stats
- do not count every view increment as an achievement-worthy read event

Possible MVP-safe approach:

- count unique chapter completion/progress thresholds per user, not raw opens

## 20.5 Privacy

Missing today:

- dedicated settings for stat visibility and share-card visibility

Recommendation:

Add a settings table or profile extension for:

- show reader stats publicly: yes/no
- show creator stats publicly: yes/no
- show favorite genres publicly: yes/no
- allow share card generation: yes/no

## 21. Impact On Gold, Diamond, And Revenue Systems

## 21.1 Gold

Required rule:

- no change to existing Gold ledger or unlock logic

Compatible integration:

- supporter rewards may reference successful existing supporter actions
- rewards themselves should never create or destroy Gold

## 21.2 Diamond

Required rule:

- no change to Diamond conversion/business logic

Compatible integration:

- Diamond should not become a reward currency for this feature unless separately approved later

## 21.3 Revenue Share And Writer Tier

Required rule:

- writer fee tiers and payout calculations remain untouched

Compatible integration:

- creator rewards may use creator/work metadata
- creator achievements must not change tier, fee, or payout rights

## 22. Impact On Existing Profile System

Current profile system already supports:

- avatar
- display name
- bio
- creator banner
- legacy/admin frame fields

Proposed direction:

- keep avatar self-managed
- move decorative frame/background/title/badge to collection ownership model
- keep direct legacy fields during migration as compatibility fields only

This is a key correction to the earlier simplification direction: the new product spec explicitly keeps avatar self-upload, while general frame/background uploads for regular users should be replaced by owned collection selection.

## 23. Recommended Development Roadmap

## Phase 1: Foundation

- add collection catalog
- add ownership/equipment tables
- add admin manual grant and history
- add profile equip APIs and UI
- plan and execute legacy cosmetic migration

## Phase 2: Statistics And Achievements

- add reader aggregates
- add creator aggregates
- add achievement definitions and grants
- add notifications for grants
- add collection/achievement pages

## Phase 3: Creator Rewards

- add creator reward drafts
- add reward approval
- add creator reward analytics
- add automatic creator reward grants

## Phase 4: Events And Identity

- add event rewards
- add supporter reward remap on top of collection system
- add reader/creator identity cards
- add wrapped snapshots and sharing

Roadmap adjustment recommendation:

- move `supporter rewards remap` behind core collection ownership, not before it
- do not build event rewards before the same reward grant pipeline works for achievements

## 24. Test Plan

## 24.1 Automated Tests Needed

- grant idempotency tests
- ownership uniqueness tests
- equip validation tests
- hidden achievement visibility tests
- category weighting tests
- creator reward permission tests
- approval workflow tests
- migration tests for legacy cosmetics
- regression tests ensuring Gold/Diamond/payout logic is unchanged

## 24.2 Recommended Test Layers

- SQL/RPC tests for grant logic and permissions
- frontend tests for collection picker and profile rendering
- integration tests for admin approval and reward grant flow

## 24.3 Existing Areas To Regression-Test

- unlock chapter/work
- wallet balance
- top-up cycle and supporter bonus logic
- writer payout requests
- admin users page
- notifications read/unread behavior

## 25. Key Product And Technical Decisions Required Before Implementation

1. Should legacy user-uploaded non-avatar cosmetics be preserved as private `Legacy Collection` items, or merely grandfathered in place?
2. What exact event counts as a "read" for achievements and reader stats:
   - chapter open
   - progress threshold
   - chapter completion
   - unlock plus read
3. Should category affinity be based on:
   - any chapter touched
   - completed chapters only
   - weighted progress
4. Can moderators manually grant/revoke collection items, or must this stay `superadmin` only?
5. Should creators see supporter counts and repeat-supporter counts directly, or only summarized analytics?
6. For creator reward uploads, will assets use existing Supabase Storage buckets or require a new dedicated reward asset bucket?
7. What is the final policy for old supporter ranks:
   - convert to cosmetics only
   - keep hidden compatibility
   - fully retire after migration
8. Which data points can be public on reader/creator identity cards by default?
9. Are creator-submitted rewards allowed to use licensed characters/art from translated works, or must approval enforce stricter ownership rules?
10. Will event rewards need opt-in enrollment, or can some events auto-track silently?
11. Should unavailable/unearned items appear in `My Collection`, or should that page only show owned items while a separate discovery page shows locked items?
12. Is a tag master table desired, or should tag analytics continue to use free-form `works.tags text[]` for MVP?

## 26. Recommended First Implementation Slice

Recommended smallest safe slice after approval:

1. collection catalog
2. ownership table
3. equipment table
4. admin manual grant UI
5. user collection page
6. profile/settings equip UI
7. migration bridge for legacy cosmetics

Why:

- it delivers visible user value
- it does not require a full achievement engine yet
- it establishes the core domain all later phases need

## 27. Final Recommendation

Proceed only after approval of:

- schema strategy
- read-counting rules
- legacy migration policy
- permission boundaries
- visibility/privacy defaults

The existing codebase is a good fit for this feature **if** the new system is treated as a dedicated domain instead of extending the old top-up rank system. The cleanest architecture is:

- keep finance domain as-is
- add collection/achievement/stats as a new backend-enforced subsystem
- migrate legacy cosmetics into that subsystem with compatibility fallback

This will satisfy the product goal of a calm, collectible, non-competitive reading experience without destabilizing Gold, Diamond, or creator revenue logic.
