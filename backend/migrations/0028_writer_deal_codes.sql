-- Writer marketing / deal codes (like sales quotations): start tier + lock months
begin;

create table if not exists public.writer_deal_codes (
  code text primary key,
  label text not null default '',
  start_tier_id text not null references public.writer_tier_defs(id),
  lock_months integer not null default 0 check (lock_months between 0 and 36),
  active boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(trim(code)) between 1 and 40)
);

alter table public.writer_deal_codes enable row level security;
grant select on public.writer_deal_codes to authenticated, anon;
grant insert, update, delete on public.writer_deal_codes to authenticated;

drop policy if exists writer_deal_codes_read on public.writer_deal_codes;
create policy writer_deal_codes_read on public.writer_deal_codes
  for select to anon, authenticated
  using (active = true or public.is_admin());

drop policy if exists writer_deal_codes_admin on public.writer_deal_codes;
create policy writer_deal_codes_admin on public.writer_deal_codes
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Default: no deal → start T1, no lock
insert into public.writer_deal_codes(code, label, start_tier_id, lock_months, active, note)
values
  ('000', 'ไม่มีดีล / เริ่มมาตรฐาน', 't1', 0, true, 'ใส่เมื่อไม่มีรหัสแนะนำจากเซลล์'),
  ('T4-3M', 'ดีล T4 · 3 เดือน', 't4', 3, true, 'ตัวอย่าง quotation เซลล์'),
  ('T3-2M', 'ดีล T3 · 2 เดือน', 't3', 2, true, 'ตัวอย่าง quotation เซลล์')
on conflict (code) do update
  set label = excluded.label,
      start_tier_id = excluded.start_tier_id,
      lock_months = excluded.lock_months,
      active = excluded.active,
      note = excluded.note,
      updated_at = now();

-- Normalize marketing_code to upper trim on apply is app-side; lookup is case-insensitive
create or replace function public.lookup_writer_deal(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  row public.writer_deal_codes;
  raw text := upper(trim(coalesce(p_code, '')));
begin
  if raw = '' then
    raw := '000';
  end if;
  select * into row from public.writer_deal_codes where upper(code) = raw and active = true;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'code', row.code,
    'label', row.label,
    'start_tier_id', row.start_tier_id,
    'lock_months', row.lock_months,
    'note', row.note
  );
end;
$$;

revoke all on function public.lookup_writer_deal(text) from public, anon, authenticated, service_role;
grant execute on function public.lookup_writer_deal(text) to authenticated, anon;

-- On approve: apply deal from authors.marketing_code
create or replace function public.admin_review_author(p_author uuid, p_decision text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  mk text := public.month_key_bangkok();
  deal jsonb;
  tier_id text := 't1';
  lock_m integer := 0;
  lock_until timestamptz := null;
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected')
     or p_reason is null or length(trim(p_reason)) not between 10 and 1000 then
    raise exception 'INVALID_REVIEW';
  end if;
  select * into a from public.authors where id = p_author for update;
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  if a.status::text = p_decision then
    return jsonb_build_object(
      'author_id', a.id, 'status', a.status, 'approved_at', a.approved_at,
      'reject_reason', a.reject_reason, 'replayed', true
    );
  end if;
  if a.status <> 'pending' then raise exception 'AUTHOR_REVIEW_CONFLICT'; end if;

  if p_decision = 'approved' then
    deal := public.lookup_writer_deal(a.marketing_code);
    if deal is null then
      raise exception 'UNKNOWN_DEAL_CODE';
    end if;
    tier_id := coalesce(deal->>'start_tier_id', 't1');
    lock_m := coalesce((deal->>'lock_months')::int, 0);
    if lock_m > 0 then
      lock_until := now() + make_interval(months => lock_m);
    end if;
  end if;

  update public.authors
  set
    status = p_decision::public.author_status,
    approved_at = case when p_decision = 'approved' then now() else null end,
    reject_reason = case when p_decision = 'rejected' then trim(p_reason) else null end
  where id = p_author
  returning * into a;

  if p_decision = 'approved' then
    insert into public.author_tier_state(author_id, tier_id, month_key, month_sales, grace_until_month, tier_locked_until)
    values (a.id, tier_id, mk, 0, mk, lock_until)
    on conflict (author_id) do update
      set tier_id = excluded.tier_id,
          grace_until_month = excluded.grace_until_month,
          tier_locked_until = excluded.tier_locked_until,
          updated_at = now();

    insert into public.writer_tier_history(author_id, from_tier, to_tier, reason, month_key, month_sales, note, actor_id)
    values (
      a.id, 't1', tier_id, 'deal_code', mk, 0,
      format('รหัสแนะนำ %s · %s · ล็อค %s เดือน', coalesce(a.marketing_code, '000'), coalesce(deal->>'label', ''), lock_m),
      auth.uid()
    );
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(), 'ADMIN_AUTHOR_REVIEW', 'authors', a.id::text,
    jsonb_build_object(
      'decision', p_decision,
      'reason', trim(p_reason),
      'marketing_code', a.marketing_code,
      'deal', deal
    )
  );

  return jsonb_build_object(
    'author_id', a.id, 'status', a.status, 'approved_at', a.approved_at,
    'reject_reason', a.reject_reason, 'replayed', false,
    'deal', deal
  );
end;
$$;

revoke all on function public.admin_review_author(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_review_author(uuid, text, text) to authenticated;

-- Admin upsert deal code
create or replace function public.admin_upsert_writer_deal_code(
  p_code text,
  p_label text,
  p_tier text,
  p_lock_months integer,
  p_active boolean default true,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := upper(trim(coalesce(p_code, '')));
  row public.writer_deal_codes;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if length(c) < 1 or length(c) > 40 then raise exception 'INVALID_CODE'; end if;
  if p_tier is null or p_tier not in ('t1','t2','t3','t4','t5') then raise exception 'INVALID_TIER'; end if;
  if p_lock_months is null or p_lock_months < 0 or p_lock_months > 36 then raise exception 'INVALID_LOCK_MONTHS'; end if;

  insert into public.writer_deal_codes(code, label, start_tier_id, lock_months, active, note, updated_at)
  values (
    c,
    coalesce(nullif(trim(p_label), ''), c),
    p_tier,
    p_lock_months,
    coalesce(p_active, true),
    coalesce(trim(p_note), ''),
    now()
  )
  on conflict (code) do update
    set label = excluded.label,
        start_tier_id = excluded.start_tier_id,
        lock_months = excluded.lock_months,
        active = excluded.active,
        note = excluded.note,
        updated_at = now()
  returning * into row;

  return jsonb_build_object(
    'code', row.code,
    'label', row.label,
    'start_tier_id', row.start_tier_id,
    'lock_months', row.lock_months,
    'active', row.active,
    'note', row.note
  );
end;
$$;

revoke all on function public.admin_upsert_writer_deal_code(text, text, text, integer, boolean, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_writer_deal_code(text, text, text, integer, boolean, text)
  to authenticated;

commit;
