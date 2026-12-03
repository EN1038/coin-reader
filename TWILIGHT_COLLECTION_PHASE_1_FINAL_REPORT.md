# Twilight Collection — Phase 1 Final Report

**Date:** 2026-11-29  
**Environment:** Supabase Test (`shimkosdlzrbcodmdrur`)  
**Branch:** `feature/twilight-collection-phase-1`  
**Migrations applied this close-out:** `0087_twilight_collection_equip_ownership_guard.sql` (in addition to 0082–0086)

## Verdict

Phase 1 critical gates for **Ownership**, **Security**, **Storage (real uploads)**, **Qualified Reading (RPC + flag gate)**, and **Finance integrity (ledger / unlock / artifacts)** are **PASS**.

Remaining gaps are documented below as **FAIL** / **NOT RUN** / **BLOCKED** and do **not** block Phase 2 schema work, except where noted.

| Gate | Result |
|------|--------|
| Real Storage upload + signed URLs | **PASS** |
| E2E grant → equip → public profile → revoke | **PASS** |
| Concurrent grants / equip+revoke | **PASS** |
| Multi-role RLS/RPC security | **PASS** |
| Feature flags + non-destructive rollback | **PASS** |
| Finance ledger + chapter unlock (mock credit path) | **PASS** |
| Soft mock top-up full path | **FAIL** (pre-existing finance SQL; not patched) |
| Reader Storage API sign-in (synthetic users) | **NOT RUN** (GoTrue schema; SQL RLS denial still **PASS**) |
| Full UI viewport matrix (375/390/768/1024/1440 × light/dark) | **PARTIAL** |
| Qualified reading via live Manga/Novel reader UI matrix | **PARTIAL** (RPC covered; interactive page matrix incomplete) |

**Phase 2:** Approved to start under PART B constraints (see bottom).

---

## Suite summary (automated)

Source: `backend/scripts/phase1-final-suite.mjs`  
Results JSON: `docs/twilight-phase1-screenshots/phase1-final-suite-results.json`

| Status | Count |
|--------|------:|
| PASS | 60 |
| FAIL | 1 |
| NOT RUN | 1 |

### FAIL

| Area | Name | Detail | Disposition |
|------|------|--------|-------------|
| finance | mock top-up credits gold | `column reference "progress" is ambiguous` inside pre-existing top-up cycle SQL path invoked by `soft_mock_topup_pack` | **Do not patch finance in Phase 1.** Track as pre-existing finance defect. Unlock regression used `admin_adjust_wallet` fallback + `unlock_chapter` → **PASS** (`50→40`). |

### NOT RUN

| Area | Name | Detail |
|------|------|--------|
| storage | reader upload denied via API | Synthetic reader GoTrue sign-in returns `Database error querying schema`. **SQL** `storage.objects` insert as reader → **PASS** (denied). |

### Key PASS highlights

- Real PNG frame (transparent) + background generated under `docs/twilight-phase1-assets/`
- Uploaded via Admin Storage API session into bucket `collection-assets` (preview / thumbs / asset)
- Magic bytes, MIME reject, >5MB reject
- Signed URL fetch HTTP 200 + image content-type
- Expired signed URL rejected (HTTP 400)
- Missing object: signed URL not issued
- Unequippable / `revoked_display` behavior
- E2E create → grant → list owned → equip → public equipment → revoke → defaults
- Concurrent same idempotency key → single grant
- Concurrent different sources → `active_grant_count=4`, 4 grant events
- Concurrent equip + revoke → ownership revoked, equipment cleared (0087 lock + guard)
- Roles: anon / reader / creator / moderator / finance cannot grant; superadmin can
- Private legacy ownership hidden cross-user; hidden catalog hidden; qualified reads private
- Flags off → collection flags false; qualified read returns `DISABLED`; ownership/grants preserved; flags restored
- Legacy templates present (4)
- Ledger balanced; diamond rate / revenue share / writer tier / payout function present

---

## Storage & real assets

| Check | Status | Evidence |
|-------|--------|----------|
| Transparent frame PNG | PASS | `docs/twilight-phase1-assets/test-profile-frame.png` |
| Background PNG | PASS | `docs/twilight-phase1-assets/test-profile-background.png` |
| Upload via Storage API (admin) | PASS | paths `published/final-frame-…`, `thumbs/…`, `published/final-bg-…` |
| Bucket objects | PASS | 6 objects verified in `storage.objects` |
| Asset path / thumb / preview | PASS | catalog rows + signed downloads |
| Signed URL | PASS | HTTP 200 image/png |
| My Collection display | PASS | screenshot with live gradient BG + gold frame |
| Profile Collection Picker | PARTIAL | soft-nav OK when session held; hard-nav drops session (see below) |
| Public equipment paths | PASS | `collection_get_public_equipment` returns preview paths |
| Expired / missing / unequippable | PASS | suite + UI fallback `CollectionAssetImage` |
| Server validation MIME/size | PASS | Storage allowed_mime + size limit; client `prepareCollectionAsset` magic bytes |
| Metadata-only insert avoided | PASS | binary uploads confirmed by signed fetch byte sizes |

### Screenshots (real assets rendering)

| File | Description |
|------|-------------|
| `docs/twilight-phase1-screenshots/final-my-collection-desktop-light.png` | My Collection desktop light — Final Background + Final Frame equipped with real images |
| `docs/twilight-phase1-screenshots/final-frame-preview.png` | Signed download of frame preview |
| `docs/twilight-phase1-screenshots/final-bg-preview.png` | Signed download of background preview |
| `docs/twilight-phase1-screenshots/final-frame-thumb.png` / `final-bg-thumb.png` | Thumbnails |
| Prior `val-*-dark/light*.png` | Earlier viewport/theme smoke (pre-final assets) |

UI hardening: `web/src/components/CollectionAssetImage.tsx` + fallbacks on My Collection / Picker / Profile (no broken-image icon).

---

## E2E collection flow

| Step | Status |
|------|--------|
| 1 Admin create item | PASS |
| 2 Admin upload real image | PASS |
| 3 Admin set rarity | PASS (epic/rare) |
| 4 Admin grant to test account | PASS |
| 5 Reader receives item | PASS (`collection_list_owned`) |
| 6 My Collection | PASS (UI + RPC) |
| 7 Select frame + background | PASS |
| 8 Save equipment | PASS |
| 9 Profile cosmetics | PASS (`collection_get_public_equipment`) |
| 10 Other user visibility | PASS |
| 11 Admin revoke | PASS |
| 12 Default cosmetics | PASS |

DB checked after grant/equip/revoke via SQL.

---

## Concurrent grants

| Case | Status |
|------|--------|
| Same user + item + same idempotency key | PASS (1 grant id, count=1) |
| Same user + item + different sources | PASS (count=4, events=4) |
| Concurrent equip + revoke | PASS (revoked, equipped=null) |
| Concurrent qualified read report | PASS (≤1 row; no duplicate ownership side effects) |

**Fix shipped:** migration `0087` — ownership row `FOR UPDATE` on equip/revoke + before-trigger guard so equipment cannot point at revoked items.

---

## Security (direct API / RPC, not UI-only)

| Role | Grant | Notes |
|------|-------|-------|
| Anonymous | denied | PASS |
| Reader A/B | denied grant; no cross ownership/QR leak | PASS |
| Creator | denied grant | PASS |
| Moderator | denied grant | PASS |
| Finance | denied grant | PASS |
| Superadmin | allowed upsert/list | PASS |
| Hidden items | not selectable by reader | PASS |
| Private legacy | hidden from other reader | PASS |

---

## UI / UX

| Check | Status |
|-------|--------|
| Desktop light My Collection with real assets | PASS |
| Dark mode / tablet / mobile exact matrix this pass | PARTIAL / NOT RUN (prior smoke screenshots exist; re-capture with final assets recommended) |
| Overflow / filters / picker controls | PASS on desktop smoke |
| Missing asset error state | PASS (Thai note + fallback) |

### Separate: Session drop on hard navigation

**Status:** Reproduced during final UI pass.  
**Symptom:** Soft client navigation keeps session; full URL navigation / reload to `/me/settings/collection` shows logged-out Collection Picker wall.  
**Cause class:** Existing auth/session + device-enforcement behavior (not Collection).  
**Impact:** Collection pages require re-login after hard refresh/nav; does not corrupt ownership.  
**Action:** Report only — **no auth/device-enforcement code changes** in this phase.

---

## Financial regression

| Check | Status |
|-------|--------|
| Soft mock top-up | FAIL (pre-existing `progress` ambiguity) |
| Admin adjust wallet (test credit) | PASS |
| Chapter unlock gold deduction | PASS |
| Ledger balanced | PASS |
| Diamond rate / revenue share bps | PASS |
| Writer tier artifacts | PASS |
| Mock payment provider not live (`mock_enabled=false`) | PASS |
| No live payment provider used | PASS |
| Finance logic not modified to force green | PASS |

---

## Qualified reading & legacy

| Check | Status |
|-------|--------|
| Flag off stops qualified recording | PASS (`DISABLED`) |
| Concurrent reports no duplicate rows | PASS |
| Category/tag/origin/rule version via prior Phase 1 validation suite | PASS (earlier report) |
| Live Manga/Novel page matrix (open-exit, resume, multi-tab, short/no-scroll) | PARTIAL / NOT RUN this close-out |
| Legacy frame templates after migration | PASS (4) |
| Legacy private grant path | PASS |

---

## Feature flags & rollback

| Check | Status |
|-------|--------|
| Flags off reflected in `collection_client_flags` | PASS |
| Qualified reads stop | PASS |
| Ownership + grant history preserved | PASS |
| Non-destructive restore (no table drops) | PASS |
| Finance unchanged by flag toggle | PASS |

---

## Code / migration delivered in this close-out

- `backend/migrations/0087_twilight_collection_equip_ownership_guard.sql`
- `backend/scripts/gen-collection-test-assets.mjs`
- `backend/scripts/phase1-final-suite.mjs`
- `backend/scripts/phase1-capture-asset-screenshots.mjs`
- `backend/scripts/apply-0087.mjs`
- `web/src/components/CollectionAssetImage.tsx`
- UI fallback wiring: My Collection, Picker, Profile + CSS

Working tree other WIP preserved; no remote push / no production deploy.

---

## Phase 2 readiness

**Decision:** **START Phase 2** (Statistics & Achievement) on the same test environment.

Rationale: Ownership, Security, Storage, and Collection E2E gates are green. Remaining FAIL is a **pre-existing finance** defect outside Collection scope (explicitly not patched). Remaining NOT RUN / PARTIAL items are tracked and do not corrupt Collection ownership/security/storage.

Phase 2 will follow user PART B constraints:

- No Battle Pass / XP / missions / leaderboards / Gold-for-cosmetics  
- No finance / unlock / ranking edits  
- Migrations after `0087` (next free number; never reuse 0086/0087)  
- Stop for review when Phase 2 deliverables + `TWILIGHT_COLLECTION_PHASE_2_IMPLEMENTATION_REPORT.md` are ready  

### Follow-ups (non-blocking for Phase 2 start)

1. Fix pre-existing `soft_mock_topup_pack` / top-up cycle `progress` ambiguity (finance ticket).  
2. Complete interactive Manga/Novel qualified-read UI matrix.  
3. Re-run viewport matrix with final assets (375/390/768/1024/1440 × light/dark).  
4. Investigate GoTrue synthetic-user sign-in for Storage API denial test.  
5. Separate auth session hard-navigation investigation (do not couple to Collection).
