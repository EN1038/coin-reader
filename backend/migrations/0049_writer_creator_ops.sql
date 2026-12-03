-- Writer creator ops: sales history, reports inbox, comment moderation
begin;

create or replace function public.writer_require_author()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  aid uuid;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  select a.id into aid
  from public.authors a
  where a.user_id = auth.uid() and a.status = 'approved';
  if aid is null then raise exception 'FORBIDDEN'; end if;
  return aid;
end;
$$;

-- Sales history (paid unlocks on own works)
create or replace function public.writer_sales_history(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := public.writer_require_author();
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  out jsonb;
begin
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      u.id::text as id,
      u.created_at,
      u.user_id::text as buyer_id,
      coalesce(p.display_name, 'ผู้อ่าน') as buyer_name,
      w.id::text as work_id,
      w.title as work_title,
      w.slug as work_slug,
      ch.id::text as chapter_id,
      ch.number as chapter_number,
      ch.title as chapter_title,
      coalesce((
        select sum(cl.amount)::numeric
        from public.coin_ledger cl
        where cl.transaction_id = u.transaction_id
          and cl.account = 'writer_payable'
          and cl.author_id = aid
      ), 0) as writer_amount,
      coalesce((
        select abs(sum(cl.amount))::numeric
        from public.coin_ledger cl
        where cl.transaction_id = u.transaction_id
          and cl.account = 'wallet'
      ), 0) as sale_amount
    from public.unlocks u
    join public.works w on w.id = u.work_id and w.author_id = aid
    join public.chapters ch on ch.id = u.chapter_id
    left join public.profiles p on p.id = u.user_id
    where (p_from is null or u.created_at >= p_from)
      and (p_to is null or u.created_at <= p_to)
    order by u.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

create or replace function public.writer_sales_daily(
  p_from timestamptz default (now() - interval '30 days'),
  p_to timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := public.writer_require_author();
  out jsonb;
begin
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.day), '[]'::jsonb)
    into out
  from (
    select
      date_trunc('day', u.created_at at time zone 'Asia/Bangkok')::date as day,
      count(*)::int as sales_count,
      coalesce(sum((
        select cl.amount
        from public.coin_ledger cl
        where cl.transaction_id = u.transaction_id
          and cl.account = 'writer_payable'
          and cl.author_id = aid
      )), 0)::numeric as writer_amount
    from public.unlocks u
    join public.works w on w.id = u.work_id and w.author_id = aid
    where u.created_at >= coalesce(p_from, now() - interval '30 days')
      and u.created_at <= coalesce(p_to, now())
    group by 1
    order by 1
  ) x;

  return out;
end;
$$;

-- Reports on author's works
create or replace function public.writer_list_reports(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := public.writer_require_author();
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  out jsonb;
begin
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      r.id::text as id,
      r.reason,
      r.status::text as status,
      r.created_at,
      r.work_id::text as work_id,
      w.title as work_title,
      w.slug as work_slug,
      r.chapter_id::text as chapter_id,
      ch.number as chapter_number,
      coalesce(p.display_name, 'ผู้อ่าน') as reporter_name
    from public.reports r
    join public.works w on w.id = coalesce(
      r.work_id,
      (select c.work_id from public.chapters c where c.id = r.chapter_id)
    )
    left join public.chapters ch on ch.id = r.chapter_id
    left join public.profiles p on p.id = r.reporter_id
    where w.author_id = aid
    order by r.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

-- Comments on own works
create or replace function public.writer_list_comments(
  p_status text default 'visible',
  p_include_deleted boolean default false,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := public.writer_require_author();
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 300);
  st text := nullif(trim(coalesce(p_status, '')), '');
  out jsonb;
begin
  if st in ('all', '') then st := null; end if;
  if st is not null and st not in ('visible', 'hidden', 'deleted') then
    raise exception 'INVALID_STATUS';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      c.id::text as id,
      c.body,
      coalesce(c.status, 'visible') as status,
      c.created_at,
      c.user_id::text as user_id,
      coalesce(p.display_name, 'ผู้อ่าน') as display_name,
      p.avatar_url,
      coalesce(w.id, w2.id)::text as work_id,
      coalesce(w.title, w2.title) as work_title,
      coalesce(w.slug, w2.slug) as work_slug,
      c.chapter_id::text as chapter_id,
      ch.number as chapter_number
    from public.comments c
    left join public.profiles p on p.id = c.user_id
    left join public.works w on w.id = c.work_id
    left join public.chapters ch on ch.id = c.chapter_id
    left join public.works w2 on w2.id = ch.work_id
    where coalesce(w.author_id, w2.author_id) = aid
      and (
        (p_include_deleted and (st is null or c.status = st))
        or (not p_include_deleted and coalesce(c.status, 'visible') = coalesce(st, 'visible'))
      )
    order by c.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

create or replace function public.writer_set_comment_status(
  p_comment uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := public.writer_require_author();
  st text := trim(coalesce(p_status, ''));
  note text := nullif(trim(coalesce(p_note, '')), '');
  c public.comments;
  owner uuid;
begin
  if st not in ('visible', 'hidden', 'deleted') then
    raise exception 'INVALID_STATUS';
  end if;

  select * into c from public.comments where id = p_comment for update;
  if not found then raise exception 'NOT_FOUND'; end if;

  select coalesce(w.author_id, w2.author_id) into owner
  from public.comments cm
  left join public.works w on w.id = cm.work_id
  left join public.chapters ch on ch.id = cm.chapter_id
  left join public.works w2 on w2.id = ch.work_id
  where cm.id = p_comment;

  if owner is distinct from aid then
    raise exception 'FORBIDDEN';
  end if;

  update public.comments
  set
    status = st,
    moderated_at = now(),
    moderated_by = auth.uid(),
    moderate_note = note
  where id = p_comment
  returning * into c;

  return jsonb_build_object('id', c.id, 'status', c.status);
end;
$$;

revoke all on function public.writer_require_author() from public;
grant execute on function public.writer_require_author() to authenticated, service_role;

revoke all on function public.writer_sales_history(timestamptz, timestamptz, integer) from public;
grant execute on function public.writer_sales_history(timestamptz, timestamptz, integer) to authenticated;

revoke all on function public.writer_sales_daily(timestamptz, timestamptz) from public;
grant execute on function public.writer_sales_daily(timestamptz, timestamptz) to authenticated;

revoke all on function public.writer_list_reports(integer) from public;
grant execute on function public.writer_list_reports(integer) to authenticated;

revoke all on function public.writer_list_comments(text, boolean, integer) from public;
grant execute on function public.writer_list_comments(text, boolean, integer) to authenticated;

revoke all on function public.writer_set_comment_status(uuid, text, text) from public;
grant execute on function public.writer_set_comment_status(uuid, text, text) to authenticated;

commit;
