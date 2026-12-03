-- Soft-launch: writer issue notifications, reader tier, category work counts
begin;

-- ── User notifications ─────────────────────────────────────────────────────
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('admin_chapter', 'system', 'payout', 'author')),
  title text not null check (length(trim(title)) between 1 and 200),
  body text not null check (length(trim(body)) between 1 and 2000),
  work_id uuid references public.works(id) on delete set null,
  chapter_id uuid references public.chapters(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists user_notifications_user_created_idx
  on public.user_notifications (user_id, created_at desc);

alter table public.user_notifications enable row level security;

drop policy if exists user_notifications_self_read on public.user_notifications;
create policy user_notifications_self_read on public.user_notifications
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

grant select on public.user_notifications to authenticated;

-- Admin → notify writer about work/chapter issue
create or replace function public.admin_notify_writer_issue(
  p_author uuid,
  p_work uuid,
  p_chapter uuid default null,
  p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  w public.works;
  ch public.chapters;
  msg text := nullif(trim(coalesce(p_message, '')), '');
  title text;
  n public.user_notifications;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select * into a from public.authors where id = p_author;
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;

  select * into w from public.works where id = p_work;
  if not found then raise exception 'WORK_NOT_FOUND'; end if;
  if w.author_id <> a.id then raise exception 'WORK_AUTHOR_MISMATCH'; end if;

  if p_chapter is not null then
    select * into ch from public.chapters where id = p_chapter;
    if not found then raise exception 'CHAPTER_NOT_FOUND'; end if;
    if ch.work_id <> w.id then raise exception 'CHAPTER_WORK_MISMATCH'; end if;
  end if;

  if msg is null or length(msg) < 4 then
    msg := 'แอดมินแจ้งว่ามีปัญหา กรุณาตรวจสอบ';
  end if;

  if p_chapter is not null then
    title := format('แจ้งปัญหาตอน · %s ตอนที่ %s', w.title, ch.number);
  else
    title := format('แจ้งปัญหาเรื่อง · %s', w.title);
  end if;

  insert into public.user_notifications(user_id, kind, title, body, work_id, chapter_id)
  values (a.user_id, 'admin_chapter', title, msg, w.id, p_chapter)
  returning * into n;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_NOTIFY_WRITER',
    'user_notifications',
    n.id::text,
    jsonb_build_object(
      'author_id', a.id,
      'work_id', w.id,
      'chapter_id', p_chapter,
      'title', title
    )
  );

  return jsonb_build_object(
    'id', n.id,
    'user_id', n.user_id,
    'kind', n.kind,
    'title', n.title,
    'body', n.body,
    'work_id', n.work_id,
    'chapter_id', n.chapter_id,
    'created_at', n.created_at,
    'read', n.read_at is not null
  );
end;
$$;

create or replace function public.list_my_notifications(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  out jsonb;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      n.id::text as id,
      n.user_id::text as user_id,
      n.kind,
      n.title,
      n.body,
      n.work_id::text as work_id,
      n.chapter_id::text as chapter_id,
      n.created_at,
      (n.read_at is not null) as read
    from public.user_notifications n
    where n.user_id = u
    order by n.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

create or replace function public.mark_my_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  n integer;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  update public.user_notifications
  set read_at = coalesce(read_at, now())
  where user_id = u and read_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ── Reader achievement / tier (from paid-like topups) ───────────────────────
create or replace function public.reader_achievement()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  lifetime numeric := 0;
  tier_id text := 'none';
  tier_label text := 'ทั่วไป';
  bonus_percent numeric := 0;
  next_at numeric := null;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;

  -- Soft-launch: admin grant / mock topup count as "เติมสะสม" (not check-in / referral)
  select coalesce(sum(cl.amount), 0) into lifetime
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  where cl.user_id = u
    and cl.account = 'wallet'
    and cl.amount > 0
    and lt.kind in ('admin_adjustment', 'mock_topup');

  if lifetime >= 10000 then
    tier_id := 'platinum'; tier_label := 'Platinum'; bonus_percent := 3; next_at := null;
  elsif lifetime >= 3000 then
    tier_id := 'gold'; tier_label := 'Gold'; bonus_percent := 2; next_at := 10000;
  elsif lifetime >= 1000 then
    tier_id := 'silver'; tier_label := 'Silver'; bonus_percent := 1; next_at := 3000;
  elsif lifetime >= 500 then
    tier_id := 'bronze'; tier_label := 'Bronze'; bonus_percent := 1; next_at := 1000;
  else
    tier_id := 'none'; tier_label := 'ทั่วไป'; bonus_percent := 0; next_at := 500;
  end if;

  return jsonb_build_object(
    'lifetime_topup', lifetime,
    'tier_id', tier_id,
    'tier_label', tier_label,
    'bonus_percent', bonus_percent,
    'next_tier_at', next_at
  );
end;
$$;

-- ── Category work counts (admin CMS) ───────────────────────────────────────
create or replace function public.admin_category_work_counts()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb) into out
  from (
    select
      c.id::text as id,
      (
        select count(*)::int
        from public.works w
        where c.id::text = any(w.category_ids)
           or (
             coalesce(cardinality(w.category_ids), 0) = 0
             and coalesce(w.category, '') = c.name
           )
      ) as work_count
    from public.categories c
    order by c.sort_order, c.name
  ) x;

  return out;
end;
$$;

revoke all on function public.admin_notify_writer_issue(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.list_my_notifications(integer) from public, anon, authenticated, service_role;
revoke all on function public.mark_my_notifications_read() from public, anon, authenticated, service_role;
revoke all on function public.reader_achievement() from public, anon, authenticated, service_role;
revoke all on function public.admin_category_work_counts() from public, anon, authenticated, service_role;

grant execute on function public.admin_notify_writer_issue(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.list_my_notifications(integer) to authenticated;
grant execute on function public.mark_my_notifications_read() to authenticated;
grant execute on function public.reader_achievement() to authenticated;
grant execute on function public.admin_category_work_counts() to authenticated;

commit;
