# Twilight Collection — Worker Runbook (Test / Future Prod Prep)

**Date:** 2026-11-30  
**Environment:** Supabase Test today — **do not deploy workers to Production in Phase 6**  
**Constraint:** No new paid infrastructure without approval

---

## 1. Workers

| Script | Purpose |
|--------|---------|
| `backend/scripts/collection-outbox-worker.mjs` | Drain `collection_job_outbox` via `collection_process_outbox` |
| `backend/scripts/collection-asset-validate-worker.mjs` | Download Storage bytes → magic/dims/hash → `collection_server_accept_asset_validation` |

**pg_cron:** not available on this Test project.

---

## 2. Recommended continuous run (existing host)

Prefer **one** of these (no new SaaS):

1. **PM2** (if already used on the app server)
   ```bash
   pm2 start backend/scripts/collection-outbox-worker.mjs --name collection-outbox --interpreter node -- --loop --interval=10000
   pm2 start backend/scripts/collection-asset-validate-worker.mjs --name collection-asset --interpreter node -- --loop --interval=15000
   ```
2. **Docker Compose sidecar** (if stack already has Compose) — same commands, env `DATABASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `PHASE1_ADMIN_PASSWORD`
3. **OS Task Scheduler / cron** every minute invoking one-shot (no `--loop`) if process supervisors are unavailable

Requires `DATABASE_URL` in the process environment (shell or secrets store). Asset worker also needs admin password for Storage download (`PHASE1_ADMIN_PASSWORD` / test admin).

---

## 3. Job kinds processed

Outbox handler (`collection_process_outbox`, migration 0097):

- `evaluate_achievements`
- `grant_achievement_rewards`
- `evaluate_creator_rewards`
- `evaluate_events`
- `recompute_affinity` / `recompute_genre_counts`
- `notify_achievement`

Concurrency: `FOR UPDATE SKIP LOCKED` — multiple instances safe.  
Retry: exponential backoff on `failed`; `dead` after ≥8 attempts.  
Stale reclaim (0097): `running` older than 15 minutes → `failed`/`dead` with `STALE_RUNNING_RECLAIMED`.

---

## 4. Health & backlog

```sql
SELECT status, count(*) FROM public.collection_job_outbox GROUP BY 1;
SELECT id, kind, attempts, last_error, next_run_at
FROM public.collection_job_outbox
WHERE status IN ('failed','dead','running')
ORDER BY updated_at DESC LIMIT 50;
```

Asset pending:

```sql
SELECT status, count(*) FROM public.collection_asset_validations GROUP BY 1;
```

---

## 5. Test evidence (Phase 6)

| Check | Result |
|-------|--------|
| Continuous one-shot + restart | PASS (`phase6-worker-ops-suite`) |
| Concurrent two workers | PASS (SKIP LOCKED; one processed) |
| Stale reclaim | PASS after 0097 (`stale_reset` ≥ 1) |
| Asset worker one-shot | PASS |
| Events grant without Admin UI retry | PASS (`phase6-events-e2e` worker path) |

Graceful shutdown: `--loop` workers exit on SIGINT (Node default); prefer PM2 stop for clean exit. Explicit signal handlers: optional enhancement.

---

## 6. Emergency disable

1. Stop PM2/Docker worker processes  
2. Set `achievements_auto_grant=false`, `events_enabled=false` (and related flags)  
3. Outbox rows remain for later drain — do not truncate

---

## 7. Production note

Worker deployment is listed in Production Deployment Plan but **not authorized** in Phase 6.
