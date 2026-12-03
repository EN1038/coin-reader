-- Allow adding/removing Creator tier defs beyond fixed t1–t5.

begin;

alter table public.writer_tier_defs
  drop constraint if exists writer_tier_defs_id_check;
alter table public.writer_tier_defs
  drop constraint if exists writer_tier_defs_level_check;

alter table public.writer_tier_defs
  add constraint writer_tier_defs_id_check
  check (id ~ '^[a-z][a-z0-9_]{0,31}$');
alter table public.writer_tier_defs
  add constraint writer_tier_defs_level_check
  check (level >= 1 and level <= 99);

-- Upsert existing only (create uses admin_create_writer_tier_def)
create or replace function public.admin_upsert_writer_tier_def(
  p_id text,
  p_label text,
  p_promote_target integer,
  p_maintain_need integer,
  p_fee_bps integer,
  p_payouts_per_month integer default null,
  p_payout_min integer default null,
  p_payout_max integer default null,
  p_can_promo_banner boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.writer_tier_defs%rowtype;
  fee integer;
  promo integer;
  maintain integer;
  pmin integer;
  pmax integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_id is null or not exists (select 1 from public.writer_tier_defs where id = p_id) then
    raise exception 'TIER_NOT_FOUND';
  end if;
  if coalesce(trim(p_label), '') = '' then
    raise exception 'LABEL_REQUIRED';
  end if;

  fee := coalesce(p_fee_bps, -1);
  promo := coalesce(p_promote_target, -1);
  maintain := coalesce(p_maintain_need, -1);
  if fee < 0 or fee > 10000 then
    raise exception 'INVALID_FEE_BPS';
  end if;
  if promo < 0 or maintain < 0 then
    raise exception 'INVALID_TARGETS';
  end if;
  if p_payouts_per_month is not null and p_payouts_per_month < 1 then
    raise exception 'INVALID_PAYOUTS_PER_MONTH';
  end if;

  select * into row from public.writer_tier_defs where id = p_id;
  pmin := coalesce(p_payout_min, row.payout_min, 200);
  pmax := coalesce(p_payout_max, row.payout_max, 20000);
  if pmin < 0 or pmax < pmin then
    raise exception 'INVALID_PAYOUT_RANGE';
  end if;

  update public.writer_tier_defs
  set label = trim(p_label),
      promote_target = promo,
      maintain_need = maintain,
      fee_bps = fee,
      payouts_per_month = p_payouts_per_month,
      payout_min = pmin,
      payout_max = pmax,
      can_promo_banner = coalesce(p_can_promo_banner, can_promo_banner)
  where id = p_id
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_UPSERT_WRITER_TIER_DEF', 'writer_tier_defs', p_id, to_jsonb(row));

  return to_jsonb(row);
end;
$$;

create or replace function public.admin_create_writer_tier_def(
  p_label text default null,
  p_fee_bps integer default 1000,
  p_promote_target integer default null,
  p_maintain_need integer default null,
  p_payouts_per_month integer default null,
  p_payout_min integer default 200,
  p_payout_max integer default 20000,
  p_can_promo_banner boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_level integer;
  new_id text;
  row public.writer_tier_defs%rowtype;
  fee integer;
  promo integer;
  maintain integer;
  pmin integer;
  pmax integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  select coalesce(max(level), 0) + 1 into next_level from public.writer_tier_defs;
  if next_level > 99 then
    raise exception 'TIER_LIMIT';
  end if;
  new_id := 't' || next_level::text;
  if exists (select 1 from public.writer_tier_defs where id = new_id) then
    new_id := 't' || next_level::text || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  end if;

  fee := coalesce(p_fee_bps, 1000);
  if fee < 0 or fee > 10000 then raise exception 'INVALID_FEE_BPS'; end if;
  promo := coalesce(p_promote_target, (select coalesce(max(promote_target), 0) + 50000 from public.writer_tier_defs));
  maintain := coalesce(p_maintain_need, greatest(promo / 10, 0));
  if promo < 0 or maintain < 0 then raise exception 'INVALID_TARGETS'; end if;
  if p_payouts_per_month is not null and p_payouts_per_month < 1 then
    raise exception 'INVALID_PAYOUTS_PER_MONTH';
  end if;
  pmin := coalesce(p_payout_min, 200);
  pmax := coalesce(p_payout_max, 20000);
  if pmin < 0 or pmax < pmin then raise exception 'INVALID_PAYOUT_RANGE'; end if;

  insert into public.writer_tier_defs(
    id, label, level, promote_target, maintain_need, fee_bps,
    payouts_per_month, payout_min, payout_max, can_promo_banner
  ) values (
    new_id,
    coalesce(nullif(trim(p_label), ''), format('ระดับ %s', next_level)),
    next_level,
    promo,
    maintain,
    fee,
    p_payouts_per_month,
    pmin,
    pmax,
    coalesce(p_can_promo_banner, false)
  )
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_CREATE_WRITER_TIER_DEF', 'writer_tier_defs', new_id, to_jsonb(row));

  return to_jsonb(row);
end;
$$;

revoke all on function public.admin_create_writer_tier_def(
  text, integer, integer, integer, integer, integer, integer, boolean
) from public, anon, authenticated, service_role;
grant execute on function public.admin_create_writer_tier_def(
  text, integer, integer, integer, integer, integer, integer, boolean
) to authenticated;

create or replace function public.admin_delete_writer_tier_def(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.writer_tier_defs%rowtype;
  n_authors integer;
  n_deals integer;
  n_hist integer;
  n_left integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_id is null then raise exception 'INVALID_TIER_ID'; end if;
  if p_id = 't1' then raise exception 'BASE_TIER_LOCKED'; end if;

  select * into row from public.writer_tier_defs where id = p_id;
  if not found then raise exception 'TIER_NOT_FOUND'; end if;

  select count(*)::int into n_left from public.writer_tier_defs;
  if n_left <= 1 then raise exception 'LAST_TIER'; end if;

  select count(*)::int into n_authors from public.author_tier_state where tier_id = p_id;
  if n_authors > 0 then raise exception 'TIER_IN_USE_AUTHORS'; end if;

  select count(*)::int into n_deals from public.writer_deal_codes where start_tier_id = p_id;
  if n_deals > 0 then raise exception 'TIER_IN_USE_DEALS'; end if;

  select count(*)::int into n_hist
  from public.writer_tier_history
  where from_tier = p_id or to_tier = p_id;
  if n_hist > 0 then raise exception 'TIER_IN_USE_HISTORY'; end if;

  delete from public.writer_tier_defs where id = p_id;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_DELETE_WRITER_TIER_DEF',
    'writer_tier_defs',
    p_id,
    jsonb_build_object('id', row.id, 'label', row.label, 'level', row.level)
  );

  return jsonb_build_object('deleted', true, 'id', p_id);
end;
$$;

revoke all on function public.admin_delete_writer_tier_def(text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_delete_writer_tier_def(text) to authenticated;

-- Validate tier against table (not hardcoded t1–t5)
create or replace function public.admin_set_writer_tier(
  p_author uuid,
  p_tier text,
  p_reason text,
  p_lock_months integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  st public.author_tier_state;
  from_tier text;
  lock_until timestamptz;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  if p_tier is null or not exists (select 1 from public.writer_tier_defs where id = p_tier) then
    raise exception 'INVALID_TIER';
  end if;
  select * into a from public.authors where id = p_author;
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  st := public.ensure_author_tier_state(p_author);
  from_tier := st.tier_id;
  if p_lock_months is not null and p_lock_months > 0 then
    lock_until := now() + make_interval(months => p_lock_months);
  elsif p_lock_months = 0 then
    lock_until := null;
  else
    lock_until := st.tier_locked_until;
  end if;
  update public.author_tier_state
  set tier_id = p_tier,
      grace_until_month = st.month_key,
      tier_locked_until = lock_until,
      updated_at = now()
  where author_id = p_author;
  insert into public.writer_tier_history(author_id, from_tier, to_tier, reason, month_key, month_sales, note, actor_id)
  values (
    p_author, from_tier, p_tier, 'admin_override', st.month_key, st.month_sales,
    coalesce(nullif(trim(p_reason), ''), 'แอดมินปรับระดับ'),
    auth.uid()
  );
  return jsonb_build_object(
    'author_id', p_author,
    'from_tier', from_tier,
    'to_tier', p_tier,
    'tier_locked_until', lock_until
  );
end;
$$;

-- Deal codes: accept any existing tier id
create or replace function public.admin_upsert_writer_deal_code(
  p_code text,
  p_label text,
  p_tier text,
  p_lock_months integer,
  p_active boolean default true,
  p_status text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.writer_deal_codes%rowtype;
  status text;
  code text;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  code := upper(trim(coalesce(p_code, '')));
  if code = '' then raise exception 'CODE_REQUIRED'; end if;
  if p_tier is null or not exists (select 1 from public.writer_tier_defs where id = p_tier) then
    raise exception 'INVALID_TIER';
  end if;
  status := coalesce(nullif(trim(p_status), ''), case when coalesce(p_active, true) then 'active' else 'suspended' end);
  if status not in ('active', 'suspended', 'cancelled') then raise exception 'INVALID_STATUS'; end if;
  if code = '000' and status <> 'active' then raise exception 'DEFAULT_DEAL_LOCKED'; end if;

  insert into public.writer_deal_codes(code, label, start_tier_id, lock_months, active, status, note, updated_at)
  values (
    code,
    coalesce(nullif(trim(p_label), ''), code),
    p_tier,
    greatest(coalesce(p_lock_months, 0), 0),
    status = 'active',
    status,
    nullif(trim(p_note), ''),
    now()
  )
  on conflict (code) do update set
    label = excluded.label,
    start_tier_id = excluded.start_tier_id,
    lock_months = excluded.lock_months,
    active = excluded.active,
    status = excluded.status,
    note = excluded.note,
    updated_at = now()
  returning * into row;

  return jsonb_build_object(
    'code', row.code,
    'label', row.label,
    'start_tier_id', row.start_tier_id,
    'lock_months', row.lock_months,
    'active', row.active,
    'status', row.status,
    'note', row.note
  );
end;
$$;

revoke all on function public.admin_upsert_writer_tier_def(
  text, text, integer, integer, integer, integer, integer, integer, boolean
) from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_writer_tier_def(
  text, text, integer, integer, integer, integer, integer, integer, boolean
) to authenticated;

notify pgrst, 'reload schema';

commit;
