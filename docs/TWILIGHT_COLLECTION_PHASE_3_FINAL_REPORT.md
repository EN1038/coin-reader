# Twilight Collection — Phase 3 Final Report

**Date:** 2026-11-29 (Asia/Bangkok)  
**Environment:** Supabase Test only  
**Migrations:** `0092` (foundation) → `0093` (completion) → `0096` (revision approve fix)  
**Status:** Phase 3 Validation Gate **PASS** (proceeded to Phase 4)

## Gate matrix

| Gate | Result | Evidence |
|------|--------|----------|
| Creator Reward Creation | PASS | 4-step wizard `WriterRewardsPage.tsx`; suite create/submit |
| Asset Validation | PASS | Client → `pending_server` only; `collection_server_accept_asset_validation`; asset worker |
| Admin Approval | PASS | `AdminCreatorRewardsPage` + RPC; self-approval blocked |
| Revision Workflow | PASS | `creator_submit_reward_revision`; live revision unchanged until approve; owners retained |
| Free Reward Eligibility | PASS | Qualified-read rules + grant suite |
| Paid Supporter Eligibility | PASS | `collection_is_successful_spend_tx` + ledger kinds `chapter_unlock`/`work_unlock`/`tip` only |
| Automatic Grant | PASS | Outbox worker `collection-outbox-worker.mjs` (--loop); phase3 grant suite |
| Notification | PASS | Creator reward notifications on approve/reject |
| Ownership | PASS | Revision approve keeps `collection_item_id` + grant count |
| RLS | PASS | Owner/public filters; creator cannot edit others' works |
| Storage Security | PASS | Magic/MIME/dims/size; path traversal; creator cannot self-accept |
| Reader Integration | PASS | `CreatorFanRewardsPanel` on Series + Author; Discover/My Collection notes |
| Core UI Testing | PARTIAL | Routes wired; automated suites PASS; full viewport screenshot matrix not re-captured this run |

## A1 Wizard

Steps: Reward Information → Artwork Upload → Eligibility → Rights & Review.  
Supports Save Draft, edit draft, Frame/Background preview, Safe Area, Light/Dark preview, Rarity, Limited, Free/Supporter, Work/Creator scope, Historical Eligibility, Distribution window, Rights Attestation + evidence upload.

## A2 Revision

Pending revision does not overwrite published live revision. Prior owners keep the same collection item. New artwork applies only after admin approve + server-validated assets.

## A3 Reader surfaces

Work Detail, Creator Profile, Discover, My Collection show approved rewards only (no Draft/Pending). No reader popup during chapter reading.

## A4 Worker

- `node backend/scripts/collection-outbox-worker.mjs [--loop --interval=10000]`
- `node backend/scripts/collection-asset-validate-worker.mjs [--loop --interval=15000]`
- pg_cron unavailable on test project — use Node/PM2/OS scheduler (no paid infra added)
- Multi-instance safety: existing outbox claim / idempotent grants

## A5 Storage

Client register never sets `accepted`/`server_verified`. Re-register invalidates prior accept. Hash/path bound to validation row.

## A6 Financial

Paid metrics require successful spend TX (wallet debit + allowed kinds). Free unlocks / admin_adjustment / check_in / referral not counted as supporter spend. No Gold deduction / Diamond credit from grants.

## A7 Privacy

Updated draft: `docs/TWILIGHT_COLLECTION_PRIVACY_POLICY_DRAFT_ADDENDUM.md` (not published).

## A8 UI notes

Routes exercised via code + suites. Light/Dark components use existing design tokens. Screenshot pack path: `docs/twilight-phase1-screenshots/` (suite JSON artifacts). Full 375–1440 visual matrix: **PARTIAL** — recommend manual pass before production.

## A9 Feature flags after tests

| Flag | Authorized restore |
|------|-------------------|
| `achievements_auto_grant` | `false` |
| `creator_rewards_enabled` | `true` (test) |
| events / identity / wrapped | off unless Phase 4/5 test window |

## Suites

- `phase3-creator-rewards-suite.mjs` → PASS 10
- `phase3-completion-suite.mjs` → PASS 10

## Known follow-ups (non-blocking for Phase 4)

- Full responsive screenshot matrix
- Optional PM2 process file for workers (not deployed)
