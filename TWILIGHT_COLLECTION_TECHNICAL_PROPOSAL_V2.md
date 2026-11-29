# Twilight Collection Technical Proposal — Version 2

Status: **Architecture & documentation approval only**  
Scope: Product rules, schema, API, migration, storage, privacy, roadmap, and Phase 1 checklist.  
**No source code, database, or production changes are authorized by this document.**  
Prepared from repository audit as of 2026-11-29 (เวลาไทย).  
Supersedes: `TWILIGHT_COLLECTION_TECHNICAL_PROPOSAL.md` (V1) for product direction and design decisions below.

---

## Document Control

| Item | Value |
|---|---|
| Version | 2.0 |
| Approval gate | Architecture + document revision only |
| Next gate | Phase 1 implementation (requires explicit approval) |
| Hard boundary | Do not modify Gold / Diamond / writer tier / revenue share / payout logic |
| Hard boundary | Do not modify existing work ranking unrelated to this feature |

---

## 1. Product Direction (Confirmed)

### 1.1 Included

- Calm collectible cosmetics for profile expression
- Automatic achievements from real reading behaviour
- Optional special events (opt-in or auto-track by admin choice)
- Reader statistics and creator aggregate statistics
- Creator fan rewards (cosmetic only, admin-approved)
- Private Legacy Collection migration for existing cosmetics

### 1.2 Explicitly Excluded

| Excluded | Reason |
|---|---|
| Battle Pass | Pressure / seasonal grind |
| Reader Level / XP / Level Cap | Progression pressure |
| Daily / Weekly Mission | Daily visit pressure |
| Competitive reader achievement leaderboards | Competition from achievements |
| Redeem collectibles for Gold / Diamond / cash | Financial contamination |
| Auto Gold deduction to claim cosmetics | Forbidden monetization of cosmetics |
| Changing unrelated work ranking | Out of scope |

### 1.3 Experience Principles

1. Readers read normally; achievements unlock automatically when backend-verified criteria are met.
2. Special events are voluntary participation (or admin-defined auto-track without daily-pressure UX).
3. All rewards emphasize collecting and decorating profiles.
4. Collectibles are never convertible to currency or cash.
5. Default privacy for reading stats and affinity is **Private**.

---

## 2. Updated Architecture

### 2.1 Domain Separation

```
┌─────────────────────────────────────────────────────────────┐
│ Existing Core (UNCHANGED financial / ranking invariants)    │
│ Auth · Catalog · Unlock · Wallet · Diamond · Payout · Rank  │
└───────────────────────────┬─────────────────────────────────┘
                            │ read-only signals / hooks
┌───────────────────────────▼─────────────────────────────────┐
│ Twilight Collection Domain (NEW)                            │
│                                                             │
│  Qualified Reading Events  →  Stats Aggregates              │
│           ↓                         ↓                       │
│  Achievement Engine  →  Grant Events  →  Active Ownership   │
│           ↓                         ↓                       │
│  Collection Catalog  ←  Equip Slots (frame / background)    │
│           ↑                                                 │
│  Creator Rewards (draft → review → publish → grant)         │
│  Events (opt-in / auto-track) · Privacy Settings            │
└─────────────────────────────────────────────────────────────┘
```

### 2.2 Non-Goals for Coupling

- Collection / Achievement failure must **never** fail chapter unlock, reading, top-up, or ledger RPCs.
- Hooks into reading path must be best-effort, idempotent, and cheap.
- Supporter **cosmetic presentation** may migrate in Phase 4; **bonus_percent / cycle Gold awards** stay on existing top-up cycle path until separately approved.

### 2.3 Evidence: Current Stack

| Layer | Evidence |
|---|---|
| Frontend | `web/` React + Vite + TS; routes in `web/src/App.tsx` |
| API adapters | `web/src/lib/api.ts`, `real/api.ts`, `mock/api.ts` |
| Backend | Supabase Postgres + RLS + `security definer` RPCs in `backend/migrations/` |
| Storage | Buckets in `0001_init.sql`, `0008_profile_avatar.sql`; docs in `backend/storage.md` |
| No general queue/worker | No pgmq/worker infra; only case queues (`reports`, `takedown_requests`, `payout_requests`) |

---

## 3. Audit Findings That Drive V2 Design

### 3.1 Views Are Not Qualified Reads

`public.record_chapter_view(p_chapter uuid)` (`0013_chapter_writer.sql`):

- Increments `chapters.views` only
- No `user_id`, no progress, no uniqueness
- Called fire-and-forget from `ReadMangaPage` / `ReadNovelPage` after load

**Conclusion:** Views remain catalog popularity metrics. They must not feed Achievement chapter counts.

### 3.2 `reading_progress` Is Useful but Insufficient Alone

Schema (`0001_init.sql`):

```sql
-- PK is (user_id, work_id) — one row per work, not per chapter
reading_progress (
  user_id, work_id, chapter_id,
  position numeric(6,5) check between 0 and 1,
  updated_at
)
```

Client behaviour (`web/src/hooks/useReadingProgress.ts`):

- On open: writes `position = 0.05` immediately
- On scroll: debounce 600ms; clamp `[0.05, 0.99]`; skip if delta `< 0.04`
- Used by both manga and novel when gate cleared and content loaded
- Upsert via `real/api.ts` `saveProgress` (direct table write under RLS)

Gaps for Achievement:

| Need | Covered by `reading_progress`? |
|---|---|
| Unique chapter per user | Partial — only latest chapter per work |
| First qualified-at | No |
| Category / tag snapshot | No |
| Author / work kind snapshot | No |
| Backend-verified qualified flag | No — client can write any position |
| Monthly / yearly rollups | Weak — only latest `updated_at` |
| Unlock ≠ read | Unlock tables separate; progress ≠ qualified |

**Reuse:** Keep `reading_progress` for “continue reading” UX. Add `reader_qualified_reads` for achievement-grade facts.

### 3.3 Legacy Cosmetics & Supporter Coupling

| Artifact | Source | Role today |
|---|---|---|
| `profiles.comment_frame` | `0064_reader_topup_cycle.sql` | Set by `apply_reader_topup_cycle` from cosmetic rank |
| `profiles.profile_frame` | `0082_profile_cosmetics_admin.sql` | Admin-assigned enum; decoupled comment in migration |
| `reader_rank_defs.bonus_percent` | `0077_platform_tunables_retire_checkin.sql` | **Financial** top-up bonus % |
| `reader_rank_defs.frame` | `0071_reader_rank_defs.sql` | Cosmetic frame id linked to rank |
| `reader_topup_cycle*` | `0064_...` | Cycle progress + Gold bonus awards |
| `reader_achievement()` | `0077_...` | Lifetime top-up tier + bonus_percent (misnamed vs Collection Achievements) |
| `authors.banner_url` / `banner_path` | `0054_author_banner.sql` | Creator page hero — **not** member profile background |
| `profiles.avatar_url` | `0008_profile_avatar.sql` | Self-upload avatar — **stays** |

### 3.4 Categories & Tags

- Master: `public.categories` (`0005_categories.sql`, adult flag in `0020_...`)
- Work fields: `works.category text`, `works.tags text[]` (`0001_init.sql`)
- **No Tag Master yet** — V2 keeps tags as normalized text; no new tag master in Phase 1–2

### 3.5 Storage Baseline

| Bucket | Public | Limit | MIME |
|---|---|---|---|
| `avatars` | true | 2 MiB | jpeg/png/webp |
| `covers` | false | 5 MiB | jpeg/png/webp |
| `manga-pages` | false | 15 MiB | jpeg/png/webp |
| `author-kyc` | false | 10 MiB | jpeg/png/pdf |
| `takedown-evidence` | false | 10 MiB | jpeg/png/pdf |

Pattern: private buckets + server signed URL; client INSERT-only under folder ownership (`backend/storage.md`).

---

## 4. Updated Database Schema

### 4.1 Naming Conventions

- Prefix collection domain tables with clear names (no clash with `reader_achievement()` top-up RPC).
- Prefer `collection_*`, `achievement_*`, `reader_qualified_*`, `creator_reward_*`, `event_*`.
- Financial tables remain untouched.

### 4.2 Enumerations (text + CHECK or Postgres enums)

```text
collection_item_kind:        frame | background | badge | title | other
collection_visibility:       public | hidden | private_legacy
review_status:               draft | pending_review | approved | rejected | suspended
distribution_status:         not_started | distributing | stopped | ended
asset_equip_status:          equippable | unequippable | revoked_display
ownership_status:            active | revoked | expired_claim_window_only
grant_source_kind:           admin_manual | achievement | creator_reward | event | supporter_migrate | legacy_migrate
reward_rule_kind:            read_chapters_count | finish_work | follow_work | unlock_count |
                             support_existing | join_creator_event | free_reader | supporter_reader
content_type_snapshot:       manga | novel
qualified_read_status:       qualified | revoked
privacy_visibility:          private | public
event_participation_mode:    auto_track | opt_in
```

### 4.3 Core Tables

#### A. `collection_items` (catalog)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| slug | text unique | Stable key |
| kind | text | frame / background / badge / title / other |
| title | text | |
| description | text | |
| visibility | text | public / hidden / private_legacy |
| review_status | text | For platform catalog items managed by admin |
| distribution_status | text | Whether still grantable |
| asset_equip_status | text | Global equippability (e.g. copyright suspend) |
| asset_path | text | Published storage path |
| thumb_path | text | |
| preview_path | text | |
| supports_transparency | boolean | Frames typically true |
| is_animated | boolean | MVP: always false |
| owner_scope | text | `platform` \| `creator` |
| creator_author_id | uuid null | FK authors when creator-owned |
| work_id | uuid null | Optional bind to work |
| metadata | jsonb | Dimensions, license note refs |
| suspended_reason | text null | |
| created_by | uuid | |
| created_at / updated_at | timestamptz | |

Indexes: `(visibility, kind)`, `(creator_author_id)`, `(distribution_status)`.

#### B. `collection_item_revisions` (versioning for creator assets)

Tracks draft/pending asset + rule changes; only `approved` revision becomes live catalog pointer.

| Column | Notes |
|---|---|
| id, item_id, revision_no | Unique (item_id, revision_no) |
| asset_path_draft | Pending file |
| rule_payload | Declarative eligibility JSON |
| review_status | draft / pending_review / approved / rejected |
| submitted_by, reviewed_by, review_note | |
| created_at, reviewed_at | |

#### C. `collection_grant_events` (immutable grant history)

| Column | Notes |
|---|---|
| id | uuid PK |
| user_id | |
| item_id | |
| source_kind | admin_manual / achievement / … |
| source_ref | achievement_id / reward_id / event_id / migration batch |
| idempotency_key | **unique** — prevents double grant |
| granted_at | |
| actor_id | null for system |
| payload | jsonb |

**Separate from active ownership** so the same item can be granted from multiple sources without collapsing history.

#### D. `collection_ownership` (active inventory)

| Column | Notes |
|---|---|
| id | uuid PK |
| user_id | |
| item_id | |
| ownership_status | active / revoked |
| acquired_via_grant_id | FK grant_events |
| acquired_at | |
| revoked_at / revoke_reason | |
| is_legacy_private | boolean | Private Legacy Collection |

**Partial unique index (PostgreSQL):**

```sql
create unique index collection_ownership_active_uniq
  on public.collection_ownership (user_id, item_id)
  where ownership_status = 'active';
```

This prevents duplicate **active** ownership of the same item while allowing historical revoked rows.

#### E. `collection_equipment` (equipped slots)

| Column | Notes |
|---|---|
| user_id | PK |
| frame_item_id | null → platform default |
| background_item_id | null → platform default |
| badge_item_id | optional MVP+ |
| updated_at | |

Constraints: equipped item must have `ownership_status = 'active'` and item `asset_equip_status = 'equippable'`. On revoke, RPC clears slot to default.

**Separation:**

- Member profile background ← `collection_equipment.background_item_id`
- Creator banner ← `authors.banner_url` / `banner_path` (**unchanged upload path**)
- Work cover ← existing covers bucket (**unchanged**)
- Avatar ← `profiles.avatar_url` (**unchanged self-upload**)

#### F. `reader_qualified_reads` (achievement-grade chapter facts)

| Column | Notes |
|---|---|
| user_id | |
| work_id | |
| chapter_id | |
| author_id | Snapshot FK |
| content_type | manga \| novel |
| category_ids | uuid[] snapshot of master categories at qualify time |
| category_slugs | text[] denormalized |
| tags_normalized | text[] snapshot |
| progress_at_qualify | numeric |
| status | qualified \| revoked |
| qualified_at | First time criteria met |
| last_progress_at | Last confirmed progress touch while qualified |
| year | int generated/stored for rollups |
| month | int 1–12 |

**PK / unique:** `(user_id, chapter_id)` — unique chapter per user for achievements.

Optional slim companion (only if reconciliation needs raw attempts):

- `reader_read_event_outbox` — pending qualify attempts / retries (not a full event log of every scroll).

Do **not** duplicate full scroll telemetry.

#### G. Statistics aggregates

| Table | Grain | Purpose |
|---|---|---|
| `reader_stats_monthly` | user × year × month | Counts, minutes proxy, work kinds |
| `reader_stats_yearly` | user × year | Rollup |
| `reader_category_affinity_monthly` | user × year × month × category | Weighted 1/N percents |
| `reader_genre_achievement_counts` | user × category | Unique qualified chapters per category |
| `creator_stats_snapshot` | author_id × period | Aggregate creator metrics |

Affinity and genre achievement **must not share the same counter column**.

#### H. Achievements

| Table | Notes |
|---|---|
| `achievement_defs` | code, title, hidden, rule_kind, rule_params jsonb, reward_item_id null |
| `achievement_grants` | user_id, achievement_id, granted_at, unique(user_id, achievement_id) |
| `achievement_progress` | optional cached progress for long counters |

Rule kinds are declarative only (no SQL from creators). Platform achievements evaluated by backend engine.

#### I. Creator rewards

| Table | Notes |
|---|---|
| `creator_reward_defs` | author_id, work_id optional, live_item_id, live_revision_id |
| `creator_reward_rules` | declarative JSON: kind + params |
| `creator_reward_reviews` | audit of approve/reject; no self-approve |

Eligibility examples (backend-checkable only):

- read N qualified chapters of work
- finish work (all published chapters qualified)
- follow work (`bookshelf` / follow tables as exists)
- unlock count via `unlocks` / `work_purchases`
- support via existing support mechanisms (no new Gold spend)
- join creator event (event participation row)

Forbidden: creator-authored SQL / executable logic; auto Gold deduction.

#### J. Events & privacy

| Table | Notes |
|---|---|
| `collection_events` | starts_at, ends_at, claim_ends_at, participation_mode |
| `collection_event_rewards` | event_id, item_id, rule_params |
| `collection_event_participation` | user_id, event_id, opted_in_at / auto_enrolled_at |
| `reader_privacy_settings` | defaults private for stats & affinity; flags for identity card fields |

`claim_ends_at` ≠ revoke of already granted ownership.

#### K. Processing / reliability

| Table | Notes |
|---|---|
| `collection_job_outbox` | kind, payload, status, attempts, next_run_at, last_error |
| `collection_audit_log` | or reuse `audit_log` with action prefix `COLLECTION_*` |

### 4.4 Profile Fields Bridge (compatibility)

During migration keep:

- `profiles.profile_frame`, `profiles.comment_frame` as **compatibility mirrors** or read-through fallbacks until UI cutover
- Feature flag: `collection_equip_authoritative` — when on, render from `collection_equipment`; else legacy columns

Do **not** delete legacy columns in Phase 1.

---

## 5. Updated ER Diagram

```text
profiles ─────────────┬──────────────────────────────┐
   │                  │                              │
   │                  ▼                              ▼
   │         collection_equipment          reader_privacy_settings
   │                  │
   │                  ▼
   │         collection_ownership ◄── collection_grant_events
   │                  │                        ▲
   │                  ▼                        │
   │         collection_items ◄── collection_item_revisions
   │                  ▲
   │                  │
   │         achievement_defs ──► achievement_grants
   │                  │
   │                  ▼
   │         (reward_item_id)

works ── chapters
   │         │
   │         ▼
   │    reader_qualified_reads ──► reader_genre_achievement_counts
   │              │                reader_category_affinity_*
   │              └──────────────► reader_stats_monthly/yearly

authors ── creator_reward_defs ── revisions/reviews
   │                │
   │                └──► collection_items (owner_scope=creator)
   │
   └── authors.banner_url  (SEPARATE from member profile background)

collection_events ── event_rewards ── participation

reader_topup_cycle* / reader_rank_defs / coin_ledger
        └── FINANCIAL PATH UNCHANGED (Phase 4 only remaps cosmetic presentation)
```

---

## 6. Qualified Reading Event Specification

### 6.1 Goals

- Backend-verifiable “did read” fact
- Unique chapter per user for achievements
- Support manga + novel with **different** thresholds
- Minimal scroll-path load (no per-scroll RPC storm)
- Collect from **Phase 1**, even if Statistics UI is Phase 2
- Historical unverifiable data must be labeled / excluded from “precise” stats

### 6.2 What Existing Signals Mean

| Signal | Meaning | Use for Achievement? |
|---|---|---|
| `record_chapter_view` | Chapter popularity +1 | **No** |
| Unlock / purchase | Access entitlement | Gate only — not read |
| `reading_progress` position | Resume UX; client-written | Input hint only |
| `reader_qualified_reads` | Backend-accepted qualify | **Yes** |

### 6.3 Proposed Write Path (Phase 1)

1. Keep `useReadingProgress` → `reading_progress` for UX (unchanged responsibility).
2. Add client helper: when local scroll position **crosses** content-type threshold, call **one** RPC:
   `report_reading_progress_for_qualify(p_chapter, p_progress, p_client_meta)`.
3. RPC responsibilities:
   - `auth.uid()` required
   - `can_read_chapter(chapter)` must be true
   - Load chapter `content_type`, work_id, author_id, category, tags
   - Apply threshold rules (below)
   - If newly qualified → upsert `reader_qualified_reads` (set `qualified_at` once)
   - Else if already qualified → bump `last_progress_at` / max progress
   - Enqueue **best-effort** outbox row for achievement evaluation (never throw to client on achievement failure)
4. Debounce/cross-threshold only — not every 600ms scroll save.

### 6.4 Threshold Proposal (from current UX)

Current scroll model is **document scroll fraction** for both readers (`useReadingProgress.ts`), not per-manga-page index.

#### Manga (`content_type = manga`)

| Rule | Value | Rationale |
|---|---|---|
| Min progress | `>= 0.70` | Must scroll majority of strip; open-only `0.05` does not qualify |
| Near-bottom alternate | `progress >= 0.70` OR `(scrollY + innerHeight) >= scrollHeight - 160` equivalent sent as progress | Matches existing “near bottom” chrome UX (~160px) in `ReadMangaPage` |
| Min dwell (soft) | Optional Phase 2+: `>= 8s` on chapter after pages loaded | Anti-spam; not required for MVP if progress gate is strong |
| Pages loaded | Client only reports after `pages.length > 0` (already gates hook) | Avoid qualify on error gate |

#### Novel (`content_type = novel`)

| Rule | Value | Rationale |
|---|---|---|
| Short body | If estimated length low, `progress >= 0.60` | Short chapters shouldn’t require 99% |
| Default | `progress >= 0.80` | Text reading needs deeper scroll than comic skim |
| Cap | Never require `1.0` | Client clamps to `0.99` today |

Backend should store thresholds in a small settings row / constants table so they can be tuned without app store releases — **not** creator-editable SQL.

### 6.5 Counting Rules

1. Unique `(user_id, chapter_id)` — re-read does not increase unique chapter achievements.
2. Unlock without qualify ≠ read.
3. Owner preview / non-visible chapters follow same visibility rules as views (`chapter_visible` / `can_read_chapter`).
4. Genre achievement: +1 per category on the chapter’s snapshot for each first qualify.
5. Total unique chapters: +1 once per chapter regardless of category count.

### 6.6 Historical Data Policy

| Source | Display policy |
|---|---|
| `reader_qualified_reads` | Precise stats / achievements |
| Pre-Phase-1 `reading_progress` / views | May show as **“estimated / unverified”** or omit from precise panels |
| Never silently merge unverified into precise totals | Required |

### 6.7 Performance Constraints

- No qualify RPC on every scroll tick
- Achievement engine runs from outbox / periodic reconcile — not inline on every page open for all defs
- Reading RPCs must succeed even if outbox insert fails (log + soft fail)

---

## 7. Category Affinity Calculation

### 7.1 Definition

When a chapter qualifies and has N categories (from master `categories` resolved via `works.category` and/or future multi-category join; today primarily `works.category` text + tags):

\[
w_c = \frac{1}{N} \quad \text{for each category } c \text{ on that chapter}
\]

Monthly affinity percent for category \(c\):

\[
pct_c = 100 \times \frac{\sum w_c}{\sum_{\text{all cats}} w} 
\]

Sum of displayed percents for the period ≤ 100% (normalize if floating error).

### 7.2 Example

Chapter with Fantasy, Action, Romance → each gets \(1/3\).  
One such chapter ⇒ three affinity buckets increase equally; total weight +1.0.

### 7.3 Tag Normalization (no Tag Master yet)

```text
normalize_tag(t) := lower(trim(regexp_replace(t, '\s+', ' ', 'g')))
```

- Store `tags_normalized` on qualify snapshot
- Dedupe within chapter after normalize
- Do not create `tags` master table in Phase 1–2
- Prefer mapping known tags to `categories.slug` when equal/alias; unknown tags may feed affinity “tag cloud” later but **Genre Achievement uses master categories only**

### 7.4 Resolving Categories Today

Until multi-category on works exists:

1. If `works.category` matches `categories.name` or `slug` → include that category id
2. Additionally map normalized tags that equal category slugs/names
3. If none resolve → affinity bucket `uncategorized` (excluded from genre achievements or tracked separately)

Document this limitation in Phase 2 UI copy if needed.

---

## 8. Genre Achievement Calculation

### 8.1 Definition

On first qualify of chapter C with category set S:

- For each category \(c \in S\): `reader_genre_achievement_counts[user, c] += 1`
- `total_unique_chapters[user] += 1` exactly once

Re-qualify / re-read: no increment.

### 8.2 Example

One chapter tagged Fantasy+Action+Romance:

| Counter | Delta |
|---|---|
| Fantasy achievement chapters | +1 |
| Action | +1 |
| Romance | +1 |
| Total unique chapters | +1 |

### 8.3 Hard Rule

**Never** feed weighted affinity totals into genre achievement counters.

---

## 9. Collection Status & Ownership Lifecycle

### 9.1 Four Status Axes (not a single `active` flag)

| Axis | Controls |
|---|---|
| Review Status | Can the item definition be published? |
| Distribution Status | Can new grants be issued? |
| Asset/Equip Status | Can anyone display/equip the asset? |
| Ownership Status | Does this user currently own it? |

### 9.2 Lifecycle

```text
Draft → Pending Review → Approved (distribution=distributing)
                         ↓
              Stopped / Ended distribution  → owners keep Ownership=active
                         ↓
              Suspended (copyright) → Asset/Equip=revoked_display
                                    → force unequip to default
                                    → audit reason required
```

### 9.3 Grant vs Ownership

- Multiple `collection_grant_events` allowed for same `(user, item)` from different sources
- At most one **active** ownership row (partial unique index)
- Ending an event’s claim window does not revoke ownership
- Revoke ownership → clear equipment slots referencing that item → default cosmetics

### 9.4 Admin Suspend

Requires reason + `audit_log` / `COLLECTION_ITEM_SUSPEND`. Moderators follow permission matrix (content review ≠ grant/revoke unless elevated).

---

## 10. Creator Reward Review Workflow

```text
Creator draft (rule JSON + asset upload to draft prefix)
    → Submit revision (pending_review)
    → Moderator/Admin review
         ├─ Reject (note) → creator revises new revision
         └─ Approve → publish asset to published prefix; set live revision
              → distribution may start
              → eligibility evaluated by backend on qualify/follow/unlock hooks
              → grant_event + ownership
```

### 10.1 Rules

1. Admin approval required before public distribution.
2. Image rights attestation checkbox + stored acknowledgement.
3. Translation rights ≠ automatic right to crop work art into cosmetics.
4. Self-approval forbidden (`reviewed_by <> submitted_by`).
5. Editing approved rule/asset creates **new revision** requiring re-review before going live.
6. Creator scoped to own `author_id` / works only.
7. No Gold deduction path.
8. Free-reader vs supporter flags via declarative rule params using existing entitlements.

---

## 11. Updated API Specification

All new RPCs: `security definer`, `search_path = ''`, explicit `grant execute`, RLS on tables.

### 11.1 Reader

| RPC / endpoint | Purpose |
|---|---|
| `report_reading_progress_for_qualify` | Threshold cross report |
| `list_my_collection` | Owned items only |
| `list_discover_collection` | Public + known locked (no hidden spoilers) |
| `get_collection_item_public` | 404 for hidden not owned |
| `equip_collection_item` | Validate ownership + equippable |
| `unequip_collection_slot` | Reset to default |
| `list_my_achievements` | Progress + grants; hidden only if granted |
| `get_my_reader_stats` | Precise from qualified reads; flag unverified |
| `get_my_privacy_settings` / `update_my_privacy_settings` | Defaults private |
| `get_public_identity_card` | Respect privacy flags |

### 11.2 Creator

| RPC | Purpose |
|---|---|
| `creator_list_reward_defs` | Own only |
| `creator_upsert_reward_draft` | Draft revision |
| `creator_submit_reward_review` | Pending |
| `creator_reward_analytics` | Aggregate grants only |
| `creator_get_stats` | Aggregate work/reader/follow/support — no reader PII dumps |

### 11.3 Admin / Moderator / Superadmin

| RPC | Role |
|---|---|
| `mod_list_reward_queue` / `mod_review_reward` | Moderator+; no self-review |
| `admin_upsert_collection_item` | Superadmin |
| `admin_grant_collection_item` | Superadmin (+ optional elevated) |
| `admin_revoke_collection_item` | Superadmin; reason required |
| `admin_suspend_collection_item` | Superadmin / designated |
| `admin_list_collection_audit` | Superadmin |
| `admin_manage_achievement_defs` | Superadmin |
| `admin_manage_events` | Superadmin |

### 11.4 Hidden Item API Rule

Discover/list/public endpoints must **not** return hidden item titles, images, or conditions unless the caller owns them (or is admin). Prefer omit or generic placeholder only when product requires “??? slot” without leaking condition text.

### 11.5 Notifications

Reuse `user_notifications` (`0043_notify_reader_tier_category_counts.sql`) with new `kind` values e.g. `collection_granted`, `achievement_unlocked`, `reward_review_update`. Insert failures must not roll back grants if notified asynchronously via outbox.

---

## 12. Updated Role & Permission Matrix

| Capability | Reader | Creator | Moderator | Finance | Superadmin |
|---|---|---|---|---|---|
| View own stats / achievements / collection | ✓ | ✓ | ✓ | ✓ | ✓ |
| Equip owned cosmetics | ✓ | ✓ | ✓ | ✓ | ✓ |
| Upload avatar | ✓ | ✓ | ✓ | ✓ | ✓ |
| Upload creator banner / work cover | — | ✓ (own) | — | — | ✓ |
| Create fan reward drafts | — | ✓ (own) | — | — | ✓ |
| Submit reward for review | — | ✓ | — | — | ✓ |
| Approve/reject rewards | — | — | ✓* | — | ✓ |
| Self-approve own submission | — | — | ✗ | — | ✗ (policy: still forbid) |
| Grant/revoke ownership | — | — | ✗ | — | ✓ |
| Manage master catalog / achievements / events | — | — | — | — | ✓ |
| View collection audit | — | — | limited | — | ✓ |
| Wallet / payout / Gold tools | — | — | — | ✓ (existing) | ✓ |
| Auto edit collection via finance role | — | — | — | ✗ | — |
| RLS bypass except security definer paths | ✗ | ✗ | ✗ | ✗ | via RPC only |

\*Moderator: content appropriateness + license checklist; cannot grant/revoke inventory without extra permission flag (default off).

Every new RPC must call `is_admin(...)` / ownership checks consistently with `0001_init.sql` patterns.

---

## 13. Legacy Cosmetic Migration Plan (Private Legacy Collection)

### 13.1 Chosen Approach

**Private Legacy Collection**

1. For each user with non-default `profile_frame` and/or `comment_frame`, create (or map to) `collection_items` with `visibility = private_legacy` **or** per-user private ownership of a shared legacy template item marked non-discoverable.
2. Prefer **shared catalog rows** per enum value (`legacy-frame-bronze`, …) with `visibility=private_legacy` / not listed on Discover, granted only to users who already had that frame — **do not** publish personal uploads to other users.
3. If any user-specific uploaded decorative files are later found, clone into that user’s private ownership only; never fan-out.
4. **Do not delete** legacy files, URLs, or columns.
5. Compatibility fallback: if equipment row missing, UI/RPC reads legacy columns.
6. Rollback: feature flag off → render legacy columns only; ownership rows retained.

### 13.2 What Stays Uploadable

| Asset | Behaviour |
|---|---|
| Member avatar | Self-upload (`avatars` bucket) unchanged |
| Creator banner | `authors.banner_url` / `banner_path` unchanged |
| Work cover | `covers` bucket unchanged |
| Member profile frame | **Collection ownership only** after cutover |
| Member profile background | **Collection ownership only** (new slot; no mass public legacy library) |

### 13.3 Clear Separation

| Surface | Source of truth |
|---|---|
| Profile frame | `collection_equipment.frame_item_id` |
| Profile background | `collection_equipment.background_item_id` |
| Creator page banner | `authors.banner_url` |
| Comment rank pill (interim) | May keep `comment_frame` until Phase 4 supporter cosmetic remap |

### 13.4 Supporter Entitlements

Migration of rank **presentation** is Phase 4. Until then:

- `apply_reader_topup_cycle` continues awarding Gold bonuses
- `bonus_percent` untouched
- Do not remove `comment_frame` updates without approved dual-write plan

---

## 14. Supporter Rank Dependency Analysis

### 14.1 Dependency Map (evidence-based)

```text
Top-up / admin_grant_gold
    → apply_reader_topup_cycle (0064)
        → reader_topup_cycle progress / lifetime / cycles
        → reader_topup_cycle_awards (idempotent by source_tx)
        → Gold bonus ledger rows (FINANCIAL — do not change)
        → profiles.comment_frame = reader_cosmetic_rank(...) (COSMETIC side effect)

reader_rank_defs (0071, 0077)
    → min_lifetime, min_cycles, frame, bonus_percent
    → reader_cosmetic_rank()
    → reader_achievement() returns lifetime_topup + bonus_percent
    → admin_upsert_reader_rank_def refreshes profiles.comment_frame

UI
    → TopupCycleBar, WalletPage, TopupPage (rank_id, comment_frame)
    → CommentThread uses comment_frame CSS class
    → AdminReaderRanksPage edits bonus_percent + frame
    → AdminUsersPage profile cosmetics (0082 profile_frame)

Writer tier / revenue / diamond / payout
    → Separate subsystem — OUT OF SCOPE (do not modify)
```

### 14.2 Phase 4 Cosmetic Remap (design only)

1. Dual-write: when cycle would set `comment_frame`, also ensure ownership of mapped supporter collection item.
2. UI reads collection equipment / ownership for display badges.
3. Stop treating `comment_frame` as primary only after flag + soak.
4. **Never** alter mid/full bonus Gold amounts, thresholds, or `bonus_percent` application without separate finance approval.

### 14.3 Naming Collision

Existing RPC `reader_achievement()` is **top-up lifetime tier**, not Collection Achievements. V2 APIs must use distinct names (`list_my_achievements`, `achievement_defs`, etc.).

---

## 15. Storage Security Plan

### 15.1 New Bucket

Propose bucket: `collection-assets`

| Setting | MVP recommendation |
|---|---|
| public | `false` |
| file_size_limit | 3–5 MiB (align nearer avatars/covers) |
| allowed_mime_types | `image/png`, `image/webp`, `image/jpeg` |
| Frames | Prefer PNG/WebP **with alpha** |
| Animated | **Not in MVP** (`is_animated=false`) |

### 15.2 Path Layout

```text
collection-assets/
  draft/{author_or_admin_id}/{item_or_revision_id}/{uuid}.webp
  published/{item_id}/{uuid}.webp
  thumbs/{item_id}/{uuid}.webp
  previews/{item_id}/{uuid}.webp
```

Draft objects: no public/list access; signed URL only for owner + reviewers.  
Published: signed URL for entitled viewers (or carefully scoped public read if CDN needed later).

### 15.3 Controls Checklist

| Control | Plan |
|---|---|
| File type validation | MIME + magic-byte check on upload RPC/Edge |
| Size limit | Bucket + server reject |
| Dimension validation | Min/max width/height per kind (frame vs background) |
| Thumbnail / preview | Generated or uploaded derivatives under `thumbs/` `previews/` |
| Storage RLS | INSERT own draft folder; no client SELECT on draft; no overwrite arbitrary paths |
| Asset ownership validation | DB row must reference path; path prefix must match owner |
| File safety | Block SVG script risk (disallow SVG MVP); decompress bomb limits |
| Transparency | Allowed for frames |
| Unpublished isolation | Draft prefix + review gate before copy/promote to `published/` |

Follow patterns in `backend/storage.md` and existing cover/page policies — **do not** put reward drafts in public `avatars`.

---

## 16. Privacy Policy Design

### 16.1 Defaults (`reader_privacy_settings`)

| Field | Default |
|---|---|
| show_reading_stats | private |
| show_category_affinity | private |
| show_achievements | private or public-owned-only (product choice; default **private**) |
| show_equipped_cosmetics | public (cosmetics are profile dress-up) |
| show_identity_card | private until user enables |

### 16.2 Never Auto-Public

- Top-up amounts / lifetime spend
- Revenue / diamond / payout
- Per-work reading history lists for other users
- Precise chapter-by-chapter history on public profile

### 16.3 Creator Stats Privacy

Creators see **aggregates** on own works (readers count, follows, supporters counts, category popularity, reward grant counts).  
No API exposing “user X read chapter Y at time Z” to creators.

---

## 17. Creator Statistics (Summary)

Surfaces (Translation vs Canvas separated using existing work kind / authoring mode fields):

- Work count
- Published chapter count
- Reader count (distinct qualified readers and/or unlockers — define metric labels clearly)
- Followers
- Supporters / repeat supporters (from existing support tables; no new finance logic)
- Primary categories of own catalog
- Popular categories by qualified reads on own works
- Reward grant counts / redemption funnel aggregates

UI: summary cards only; no personal reader dossiers.

---

## 18. Performance & Retry Strategy

### 18.1 Constraints

- No general worker/queue product in repo today
- Supabase/Postgres RPC + scheduled functions are the practical tools
- Must not add heavy infra for MVP

### 18.2 Recommended Pattern

1. **Transactional outbox** table `collection_job_outbox` written in the same RPC as qualify/grant when possible.
2. **Drain** via:
   - Supabase scheduled Edge Function / `pg_cron` if available in project, **or**
   - Lightweight drain RPC invoked opportunistically (admin/ cron / periodic client keepalive for own jobs only — prefer server schedule)
3. Job kinds: `evaluate_achievements`, `grant_reward`, `recompute_affinity_month`, `notify`
4. **Retry:** exponential backoff in `next_run_at`; cap attempts; dead-letter status + admin visibility
5. **Reconciliation:** nightly job recount genre counters from `reader_qualified_reads` vs aggregate tables; repair drift
6. **Isolation:** wrap achievement evaluation in `BEGIN…EXCEPTION` / autonomous subtransaction pattern so failures don’t abort reading qualify commit when split across calls; prefer: qualify commits first, outbox processed after

### 18.3 What Not To Do

- Evaluate all achievement defs synchronously on every chapter open
- Let collection errors raise into unlock / top-up / ledger functions
- Store per-scroll event floods

---

## 19. Events Design (Schema Before Phase 4 Coding)

| Concern | Design |
|---|---|
| Participation | `auto_track` or `opt_in` per event |
| Schedule | `starts_at` / `ends_at` |
| Claim window | `claim_ends_at` separate from ownership lifetime |
| General achievements | No expiry |
| Rewards after claim end | Keep ownership; stop new grants |
| API | list public events; opt-in; my event progress |

Implement tables in Phase 4; **design locked in V2** so Phase 1 doesn’t paint into a corner.

---

## 20. Collection UI Structure

All pages: Light / Dark / Mobile responsive; shared components + `icons.tsx` + toast rules.

| Page | Contents |
|---|---|
| My Collection | Owned items; equip/unequip |
| Discover Collection | Public items + conditions; no hidden leaks |
| My Achievements | Real progress from qualified data |
| Reader Statistics | Precise stats + affinity; source labeling |
| Creator Rewards | Draft, submit, status, analytics |
| Admin queues | Catalog, grants, reviews, events (phased) |

Profile picker: choose frame/background from owned collection only.  
Avatar upload remains on profile/settings as today.

---

## 21. Revised Development Roadmap

### Phase 0 — Preparation (this document)

- [x] Revise Technical Proposal → V2
- [ ] Stakeholder confirm schema & product rules
- [ ] Confirm migration dependencies & feature flags
- [ ] Permission review sign-off
- [ ] Rollback plan acceptance

### Phase 1 — Collection Foundation

- Collection catalog + ownership + equipment
- Admin manual grant / revoke
- My Collection + profile collection picker
- Legacy cosmetic migration bridge (Private Legacy)
- Qualified reading event collection (data plane)
- Feature flags + compatibility fallback

### Phase 2 — Statistics & Achievement

- Reader + creator statistics UIs
- Category affinity + genre achievement
- Achievement engine + automatic grants
- Notifications
- Discover Collection

### Phase 3 — Creator Fan Rewards

- Draft / assets / eligibility / review / auto-grant / analytics

### Phase 4 — Events & Supporter Cosmetics

- Special events + event rewards
- Supporter cosmetic presentation migration (not financial logic)

### Phase 5 — Identity & Sharing

- Reader / Creator identity cards
- Shareable image
- Monthly summary / yearly wrapped (from qualified data)

---

## 22. Updated Test Plan

### 22.1 Unit / SQL

- Partial unique ownership index behaviour
- Qualify thresholds manga vs novel
- Unique chapter increment once
- Affinity 1/N vs genre +1/+1/+1 with total +1
- Hidden item not listed in discover RPC
- Equip revoke → default fallback
- Creator cannot approve self
- Revision edit requires re-review
- Outbox retry / dead-letter

### 22.2 Integration

- Read path still works when outbox drain down
- Unlock / top-up / payout unaffected (regression)
- Storage draft not readable by other users
- Privacy defaults hide stats on public profile
- Legacy frame users retain cosmetics after bridge

### 22.3 RLS / Security Definer

- Every new table policy tested with anon / authenticated / other user / moderator / finance / superadmin
- Path traversal on storage names rejected

### 22.4 UI

- Light/Dark/Mobile for all new pages
- Toast validation (no inline error paragraphs)
- Icons from `icons.tsx`

---

## 23. Phase 1 Implementation Checklist

**Do not start until V2 approved.**

1. Feature flags: `collection_enabled`, `qualify_events_enabled`, `collection_equip_authoritative`
2. Migrations: enums/checks, catalog, ownership, grant_events, equipment, qualified_reads, outbox
3. Partial unique index on active ownership
4. RPCs: qualify report, list/equip collection, admin grant/revoke
5. Legacy bridge job (idempotent) for existing frames → private ownership
6. Keep avatar + creator banner upload paths untouched
7. Profile UI: collection picker behind flag; fallback to legacy columns
8. Wire threshold cross from manga/novel readers without scroll RPC spam
9. RLS + grants + audit actions
10. Rollback switch documented
11. Tests for qualify uniqueness + isolation from financial RPCs
12. No Discover/Achievement/Event UIs required to finish Phase 1 (data collection yes)

---

## 24. Phase 1 Files To Add Or Change (Planned)

> Planning list only — **no edits authorized yet**.

### 24.1 Backend (add)

| File | Purpose |
|---|---|
| `backend/migrations/00xx_collection_foundation.sql` | Tables, indexes, RLS |
| `backend/migrations/00xx_reader_qualified_reads.sql` | Qualify schema + RPC |
| `backend/migrations/00xx_collection_ownership_equipment.sql` | Inventory + equip |
| `backend/migrations/00xx_collection_legacy_bridge.sql` | Private legacy grants |
| `backend/migrations/00xx_collection_storage_bucket.sql` | `collection-assets` bucket + policies |
| `backend/migrations/00xx_collection_outbox.sql` | Job outbox + drain helper |

### 24.2 Backend (touch carefully)

| File / area | Change type |
|---|---|
| None of `apply_reader_topup_cycle` financial body | **No change in Phase 1** |
| `reader_achievement()` top-up RPC | **No rename/break**; avoid name clash only in new APIs |
| Work ranking migrations / RPCs | **No change** |

### 24.3 Frontend (add)

| File | Purpose |
|---|---|
| `web/src/pages/collection/MyCollectionPage.tsx` | Owned items |
| `web/src/pages/collection/CollectionPicker.tsx` or component | Equip UI |
| `web/src/lib/collectionTypes.ts` | Types |
| `web/src/hooks/useQualifiedReadReporter.ts` | Threshold cross reporter |
| `web/src/components/icons.tsx` | Any missing icons |

### 24.4 Frontend (modify)

| File | Purpose |
|---|---|
| `web/src/App.tsx` | Routes behind flag |
| `web/src/lib/api.ts` / `real/api.ts` / `mock/api.ts` | New API methods |
| `web/src/pages/ReadMangaPage.tsx` | Hook reporter (best-effort) |
| `web/src/pages/ReadNovelPage.tsx` | Hook reporter |
| `web/src/hooks/useReadingProgress.ts` | Optionally emit cross-threshold callback without extra scroll queries |
| Profile / Settings pages | Collection picker for frame/background; keep avatar upload |
| `web/src/pages/admin/AdminUsersPage.tsx` | Align admin grant with collection items (later slice OK) |

### 24.5 Explicitly Not In Phase 1 Code

- Achievement engine UI
- Discover / Statistics pages (schema may exist; UI Phase 2)
- Creator reward studio
- Events
- Supporter cosmetic cutover
- Writer tier / payout / diamond files

---

## 25. Impact Boundaries (Reaffirmed)

| System | Impact |
|---|---|
| Gold ledger / top-up bonus | None in Phases 0–3; Phase 4 cosmetic only |
| Diamond / payout / revenue share / writer tier | **None** |
| Existing work ranking | **None** |
| Avatar upload | Unchanged |
| Creator banner & covers | Unchanged |
| `chapters.views` | Unchanged meaning |
| New precise stats | From `reader_qualified_reads` only |

---

## 26. Rollback Plan

1. Feature flags off → legacy profile columns + existing readers only  
2. New tables retained (no drop) for forward fix  
3. Stop outbox drain  
4. Do not delete storage objects  
5. Financial RPCs never depend on collection flags  

---

## 27. Open Points Deferred (Non-Blocking for Doc Approval)

1. Exact multi-category on `works` (today single `category` text) — affinity resolver documented with limitation  
2. Whether comment rank pills migrate in Phase 4 together with profile frames  
3. pg_cron availability in hosted Supabase project — fallback drain strategy chosen at Phase 1 kickoff  
4. Identity card visual design (Phase 5)

---

## 28. Final Recommendation

Approve **V2 architecture and this document** as the binding design for Twilight Collection:

- Calm collectibles; no battle pass / XP / missions / reader competition  
- Private Legacy Collection migration  
- Qualified reads separate from views; start collecting in Phase 1  
- Affinity ≠ Genre Achievement  
- Multi-axis status + grant history vs active ownership  
- Creator rewards with approval, versioning, no Gold claim fee  
- Dedicated storage bucket with draft/publish isolation  
- Supporter financial entitlements untouched; cosmetics remapped later  
- Stop here pending explicit approval before any Phase 1 implementation  

---

## Appendix A — Source Evidence Index

| Topic | Evidence |
|---|---|
| `reading_progress` PK & shape | `backend/migrations/0001_init.sql` |
| `record_chapter_view` | `backend/migrations/0013_chapter_writer.sql` |
| Scroll progress hook | `web/src/hooks/useReadingProgress.ts` |
| Manga/Novel usage | `web/src/pages/ReadMangaPage.tsx`, `ReadNovelPage.tsx` |
| saveProgress upsert | `web/src/lib/real/api.ts` |
| Categories master | `backend/migrations/0005_categories.sql` |
| `works.tags` / `category` | `backend/migrations/0001_init.sql` |
| Top-up cycle + comment_frame | `backend/migrations/0064_reader_topup_cycle.sql` |
| Rank defs + bonus_percent | `0071_reader_rank_defs.sql`, `0077_platform_tunables_retire_checkin.sql` |
| Admin profile cosmetics | `0082_profile_cosmetics_admin.sql` |
| Author banner | `0054_author_banner.sql` |
| Avatars bucket | `0008_profile_avatar.sql`, `0009_avatar_storage_rls_fix.sql` |
| Storage doctrine | `backend/storage.md` |
| Notifications | `0043_notify_reader_tier_category_counts.sql` |
| `is_admin` | `0001_init.sql` |

---

*End of TWILIGHT_COLLECTION_TECHNICAL_PROPOSAL_V2.md*  
*Awaiting approval before Phase 1.*
