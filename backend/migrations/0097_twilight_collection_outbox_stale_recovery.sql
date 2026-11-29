begin;

-- Phase 6: reclaim stale collection_job_outbox rows stuck in 'running'
-- after worker crash. Based on 0094 processor + stale reclaim preamble.

create or replace function public.collection_process_outbox(
  p_limit integer default 50,
  p_worker text default 'rpc'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.collection_job_outbox%rowtype;
  processed int := 0;
  ok_count int := 0;
  dead_count int := 0;
  stale_reset int := 0;
  gres jsonb;
  backoff_secs int;
begin
  if auth.uid() is not null and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  update public.collection_job_outbox
  set status = case when attempts >= 8 then 'dead' else 'failed' end,
      next_run_at = case when attempts >= 8 then next_run_at else now() + interval '30 seconds' end,
      last_error = left(
        coalesce(nullif(last_error, ''), '') ||
        case when coalesce(last_error, '') = '' then '' else ' | ' end ||
        'STALE_RUNNING_RECLAIMED',
        500
      ),
      claimed_by = null,
      updated_at = now()
  where status = 'running'
    and claimed_at is not null
    and claimed_at < now() - interval '15 minutes';
  get diagnostics stale_reset = row_count;

  for job in
    select * from public.collection_job_outbox
    where status in ('pending', 'failed') and next_run_at <= now()
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update skip locked
  loop
    processed := processed + 1;
    update public.collection_job_outbox
    set status='running', attempts=attempts+1, claimed_by=left(coalesce(p_worker,'rpc'),120),
        claimed_at=now(), updated_at=now()
    where id=job.id;
    begin
      if job.kind = 'grant_achievement_rewards' then
        gres := public.collection_apply_achievement_grant(
          (job.payload->>'user_id')::uuid, (job.payload->>'achievement_id')::uuid, 'outbox-retry:'||job.id::text);
      elsif job.kind = 'evaluate_achievements' then
        gres := public.collection_evaluate_user_achievements(
          (job.payload->>'user_id')::uuid, coalesce(job.payload->>'trigger','outbox'),
          coalesce((job.payload->>'force')::boolean, false));
      elsif job.kind = 'evaluate_creator_rewards' then
        gres := public.collection_evaluate_creator_rewards_for_user(
          (job.payload->>'user_id')::uuid, coalesce(job.payload->>'trigger','outbox'));
      elsif job.kind = 'evaluate_events' then
        gres := public.collection_evaluate_events_for_user(
          (job.payload->>'user_id')::uuid, coalesce(job.payload->>'trigger','outbox'),
          nullif(job.payload->>'event_id','')::uuid);
      elsif job.kind = 'recompute_affinity' then
        gres := public.collection_recompute_category_affinity(
          (job.payload->>'user_id')::uuid, (job.payload->>'year')::int, (job.payload->>'month')::int);
      elsif job.kind = 'recompute_genre_counts' then
        gres := public.collection_recompute_genre_achievement_counts((job.payload->>'user_id')::uuid);
      elsif job.kind = 'notify_achievement' then
        insert into public.user_notifications(user_id, kind, title, body)
        values (
          (job.payload->>'user_id')::uuid,
          coalesce(nullif(job.payload->>'kind',''), 'achievement'),
          coalesce(job.payload->>'title', 'ปลดล็อกความสำเร็จ'),
          coalesce(job.payload->>'body', job.payload->>'title', 'Achievement')
        );
        gres := jsonb_build_object('ok', true);
      else
        raise exception 'UNKNOWN_KIND:%', job.kind;
      end if;
      update public.collection_job_outbox
      set status='done', last_error=null, finished_at=now(), updated_at=now() where id=job.id;
      ok_count := ok_count + 1;
    exception when others then
      backoff_secs := least(3600, (2 ^ least(job.attempts, 10)) * 15);
      if job.attempts + 1 >= 8 then
        update public.collection_job_outbox
        set status='dead', last_error=sqlerrm, finished_at=now(), updated_at=now() where id=job.id;
        dead_count := dead_count + 1;
      else
        update public.collection_job_outbox
        set status='failed', last_error=sqlerrm,
            next_run_at=now()+make_interval(secs=>backoff_secs), updated_at=now()
        where id=job.id;
      end if;
    end;
  end loop;

  return jsonb_build_object(
    'processed', processed,
    'ok', ok_count,
    'dead', dead_count,
    'stale_reset', stale_reset,
    'worker', coalesce(p_worker,'rpc')
  );
end;
$$;

revoke all on function public.collection_process_outbox(integer, text) from public, anon, authenticated, service_role;
grant execute on function public.collection_process_outbox(integer, text) to service_role;

commit;
