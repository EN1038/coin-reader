# Twilight Collection — Production Deployment Plan

**Status:** PLAN ONLY — **not approved to deploy**  
**Date:** 2026-11-30

---

## 1. Git branch strategy

1. Keep existing dirty working tree / feature work isolated  
2. Create release branch from approved commit, e.g. `release/twilight-collection`  
3. Do **not** mix unrelated WIP; cherry-pick or PR only Collection + agreed migrations  
4. No force-push to main/master  
5. Tag after successful staging smoke: `twilight-collection-rc1`

---

## 2. Secret scan

- Scan PR for `.env`, service role keys, `DATABASE_URL`, admin passwords  
- Confirm `PHASE1_ADMIN_PASSWORD` / worker secrets live only in host secret store  
- Do not commit `web/.env.local`

---

## 3. Database backup

- Full logical backup of Production Postgres before any migration  
- Retain backup until rollback window closes (recommended ≥ 7 days)

---

## 4. Production schema inspection (mandatory)

**Do not assume Production already has 0082–0096.**

Run on Production (read-only):

```sql
select filename from supabase_migrations.schema_migrations order by version;
-- or project-specific migration history table
select to_regclass('public.collection_items');
select to_regclass('public.collection_job_outbox');
select to_regclass('public.collection_events');
select to_regclass('public.user_identity_cards');
```

Build an **actual gap list** of missing migrations among `0082`…`0097`.

---

## 5. Migration dependency / history

| Order | File | Notes |
|-------|------|-------|
| … | 0082–0089 | Phase 1 foundation |
| | 0090–0091 | Phase 2 |
| | 0092–0093, 0096 | Phase 3 |
| | 0094 | Phase 4 events/supporter |
| | 0095 | Phase 5 identity/wrapped |
| | 0097 | Outbox stale reclaim |

Rules:
- Additive only  
- Never edit applied migrations  
- Apply in numeric order after gap analysis  
- Finance/Auth fixes are **separate** migrations after their own approval

---

## 6. Storage bucket

- Ensure `collection-assets` bucket exists with policies from 0083/0090  
- Verify signed URL TTL and CORS for web origin  
- Confirm creator draft vs published path prefixes

---

## 7. Worker deployment

- Follow `TWILIGHT_COLLECTION_WORKER_RUNBOOK.md`  
- Start on staging host first with `--loop`  
- Monitor backlog SQL for 24h  
- Production workers only after flag matrix + owner approval  

---

## 8. Feature flag matrix (suggested Production start)

| Flag | Initial prod |
|------|----------------|
| collection_enabled | true |
| qualified_reads_enabled | true |
| reader_stats_enabled | true |
| creator_stats_enabled | true |
| achievements_enabled | true |
| achievements_auto_grant | **false** until workers proven |
| creator_rewards_enabled | **false** until storage re-encode decision |
| events_enabled | **false** |
| supporter_cosmetics_bridge_enabled | **false** |
| identity_cards_enabled | **false** |
| reading_wrapped_enabled | **false** |

Incremental rollout: enable one flag family at a time.

---

## 9. Staging smoke test

1. Login / hard refresh (note AUTH debt)  
2. Qualified read → stats  
3. Manual achievement evaluate  
4. Worker drain outbox  
5. Asset upload → server accept  
6. Identity private default  
7. Confirm finance mock still documented FAIL until fixed  

---

## 10. Monitoring

- Outbox backlog by status  
- Asset validation rejected rate  
- Error logs on worker processes  
- RPC latency for `collection_reader_stats` / evaluate  

---

## 11. Rollback / emergency disable

1. Flip all Collection feature flags off  
2. Stop workers  
3. Do **not** reverse migrations; leave schema in place  
4. Revoke public identity tokens via admin RPC if needed  
5. Restore DB backup only if data corruption (last resort)

---

## 12. Explicit non-goals this phase

- No Production migrate  
- No Production worker start  
- No Privacy Policy publish  
- No remote git push without approval  
