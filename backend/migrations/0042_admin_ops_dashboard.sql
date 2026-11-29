-- Admin ops: set work/author status, activity feed, dashboard stats, author works list.
begin;

-- ── Set work status (suspend / takedown / republish / draft) ───────────────
create or replace function public.admin_set_work_status(
  p_work uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.content_status;
  w public.works;
  note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_status is null or p_status not in ('published', 'draft', 'pending_review', 'suspended', 'takedown') then
    raise exception 'INVALID_STATUS';
  end if;
  st := p_status::public.content_status;

  select * into w from public.works where id = p_work for update;
  if not found then raise exception 'NOT_FOUND'; end if;

  update public.works
  set
    status = st,
    published_at = case
      when st = 'published' then coalesce(w.published_at, now())
      else w.published_at
    end
  where id = p_work
  returning * into w;

  -- When suspending/takedown a work, hide its published chapters from catalog
  if st in ('suspended', 'takedown') then
    update public.chapters
    set status = st
    where work_id = p_work and status = 'published';
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_WORK_STATUS',
    'works',
    p_work::text,
    jsonb_build_object('status', st, 'note', note, 'title', w.title, 'slug', w.slug)
  );

  return jsonb_build_object('id', w.id, 'status', w.status, 'slug', w.slug);
end;
$$;

-- ── Set author status (suspend / re-approve) ───────────────────────────────
create or replace function public.admin_set_author_status(
  p_author uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.author_status;
  a public.authors;
  why text := trim(coalesce(p_reason, ''));
begin
  if not public.is_admin('moderator') then raise exception 'FORBIDDEN'; end if;
  if p_status is null or p_status not in ('approved', 'suspended', 'rejected') then
    raise exception 'INVALID_STATUS';
  end if;
  st := p_status::public.author_status;
  if length(why) < 10 then
    why := case
      when st = 'suspended' then 'ระงับโดยแอดมิน · ตรวจพฤติกรรม/เอกสาร'
      when st = 'approved' then 'เปิดใช้งานอีกครั้งโดยแอดมิน'
      else 'อัปเดตสถานะโดยแอดมิน'
    end;
  end if;

  select * into a from public.authors where id = p_author for update;
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  if a.status = 'pending' then
    raise exception 'AUTHOR_REVIEW_CONFLICT'; -- use admin_review_author for pending
  end if;

  update public.authors
  set
    status = st,
    approved_at = case when st = 'approved' then coalesce(a.approved_at, now()) else a.approved_at end,
    reject_reason = case when st in ('suspended', 'rejected') then why else null end
  where id = p_author
  returning * into a;

  -- Suspended author: hide published works from catalog
  if st = 'suspended' then
    update public.works
    set status = 'suspended'
    where author_id = p_author and status = 'published';
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_AUTHOR_STATUS',
    'authors',
    p_author::text,
    jsonb_build_object('status', st, 'reason', why, 'display_name', a.display_name)
  );

  return jsonb_build_object(
    'author_id', a.id,
    'status', a.status,
    'reject_reason', a.reject_reason
  );
end;
$$;

-- ── Author works for admin detail ──────────────────────────────────────────
create or replace function public.admin_list_author_works(p_author uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from public.authors where id = p_author) then
    raise exception 'AUTHOR_NOT_FOUND';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      w.id,
      w.title,
      w.slug,
      w.kind::text as kind,
      w.category,
      w.rating::text as rating,
      w.status::text as status,
      w.origin::text as origin,
      w.views,
      w.created_at,
      w.published_at,
      (select count(*)::int from public.chapters c where c.work_id = w.id) as chapter_count
    from public.works w
    where w.author_id = p_author
    order by w.created_at desc
    limit 100
  ) x;

  return out;
end;
$$;

-- ── Activity from audit_log ────────────────────────────────────────────────
create or replace function public.admin_list_activity(
  p_q text default null,
  p_action text default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 300);
  q text := nullif(trim(coalesce(p_q, '')), '');
  act text := nullif(trim(coalesce(p_action, '')), '');
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if act in ('all', '') then act := null; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      a.id::text as id,
      a.action,
      a.target_table,
      a.target_id,
      a.after_data,
      a.before_data,
      a.created_at,
      coalesce(p.display_name, coalesce(u.email, 'ระบบ')) as actor_name,
      a.actor_id
    from public.audit_log a
    left join public.profiles p on p.id = a.actor_id
    left join auth.users u on u.id = a.actor_id
    where (act is null or a.action ilike '%' || act || '%')
      and (
        q is null
        or a.action ilike '%' || q || '%'
        or a.target_table ilike '%' || q || '%'
        or coalesce(a.target_id, '') ilike '%' || q || '%'
        or coalesce(a.after_data::text, '') ilike '%' || q || '%'
        or coalesce(p.display_name, '') ilike '%' || q || '%'
      )
    order by a.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

-- ── Dashboard stats ────────────────────────────────────────────────────────
create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (timezone('Asia/Bangkok', now()))::date;
  gold_liability numeric;
  diamond_outstanding numeric;
  topup_today numeric;
  gmv_today numeric;
  works_published int;
  works_total int;
  chapters_published int;
  views_total bigint;
  categories_active int;
  authors_pending int;
  payouts_pending int;
  reports_open int;
  takedowns_open int;
  recent jsonb;
  top_works jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select coalesce(sum(amount), 0) into gold_liability
  from public.coin_ledger where account = 'wallet';

  select coalesce(sum(amount), 0) into diamond_outstanding
  from public.coin_ledger where account = 'writer_payable';

  select coalesce(sum(cl.amount), 0) into topup_today
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  where cl.account = 'wallet'
    and cl.amount > 0
    and lt.kind in ('admin_adjustment', 'mock_topup', 'check_in', 'referral_reward')
    and (timezone('Asia/Bangkok', lt.created_at))::date = today;

  select coalesce(sum(-cl.amount), 0) into gmv_today
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  where cl.account = 'wallet'
    and cl.amount < 0
    and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
    and (timezone('Asia/Bangkok', lt.created_at))::date = today;

  select count(*)::int into works_published from public.works where status = 'published';
  select count(*)::int into works_total from public.works;
  select count(*)::int into chapters_published from public.chapters where status = 'published';
  select coalesce(sum(views), 0)::bigint into views_total from public.works;
  select count(*)::int into categories_active from public.categories where active;
  select count(*)::int into authors_pending from public.authors where status = 'pending';
  select count(*)::int into payouts_pending from public.payout_requests where status = 'pending';
  select count(*)::int into reports_open from public.reports where status in ('open', 'reviewing');
  select count(*)::int into takedowns_open from public.takedown_requests where status in ('open', 'reviewing');

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) into recent
  from (
    select
      cl.id::text as id,
      coalesce(lt.reason, lt.kind::text) as label,
      lt.kind::text as kind,
      lt.created_at,
      cl.amount
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    where cl.account in ('wallet', 'writer_payable')
    order by lt.created_at desc
    limit 8
  ) r;

  select coalesce(jsonb_agg(row_to_json(w)::jsonb), '[]'::jsonb) into top_works
  from (
    select id, title, coalesce(category, '') as category, rating::text as rating, coalesce(views, 0) as views
    from public.works
    where status = 'published'
    order by views desc nulls last, published_at desc nulls last
    limit 5
  ) w;

  return jsonb_build_object(
    'gold_liability', gold_liability,
    'diamond_outstanding', diamond_outstanding,
    'topup_today', topup_today,
    'gmv_today', gmv_today,
    'works_published', works_published,
    'works_total', works_total,
    'chapters_published', chapters_published,
    'views_total', views_total,
    'categories_active', categories_active,
    'authors_pending', authors_pending,
    'payouts_pending', payouts_pending,
    'reports_open', reports_open,
    'takedowns_open', takedowns_open,
    'recent', recent,
    'top_works', top_works
  );
end;
$$;

revoke all on function public.admin_set_work_status(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.admin_set_author_status(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.admin_list_author_works(uuid) from public, anon, authenticated, service_role;
revoke all on function public.admin_list_activity(text, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_dashboard_stats() from public, anon, authenticated, service_role;

grant execute on function public.admin_set_work_status(uuid, text, text) to authenticated;
grant execute on function public.admin_set_author_status(uuid, text, text) to authenticated;
grant execute on function public.admin_list_author_works(uuid) to authenticated;
grant execute on function public.admin_list_activity(text, text, integer) to authenticated;
grant execute on function public.admin_dashboard_stats() to authenticated;

commit;
