-- Writer commission v2: fees, promote/retain, payout caps, admin tier lock
begin;

alter table public.writer_tier_defs
  add column if not exists payouts_per_month integer,
  add column if not exists payout_min integer not null default 500,
  add column if not exists payout_max integer not null default 20000,
  add column if not exists can_promo_banner boolean not null default false;

alter table public.writer_tier_defs
  drop constraint if exists writer_tier_defs_payouts_per_month_check;
alter table public.writer_tier_defs
  add constraint writer_tier_defs_payouts_per_month_check
  check (payouts_per_month is null or payouts_per_month > 0);

update public.writer_tier_defs set
  label = 'ระดับ 1', level = 1, promote_target = 0, maintain_need = 0,
  fee_bps = 1500, payouts_per_month = 1, payout_min = 500, payout_max = 20000, can_promo_banner = false
where id = 't1';
update public.writer_tier_defs set
  label = 'ระดับ 2', level = 2, promote_target = 10000, maintain_need = 2500,
  fee_bps = 1400, payouts_per_month = 2, payout_min = 500, payout_max = 20000, can_promo_banner = false
where id = 't2';
update public.writer_tier_defs set
  label = 'ระดับ 3', level = 3, promote_target = 30000, maintain_need = 7500,
  fee_bps = 1300, payouts_per_month = 4, payout_min = 500, payout_max = 20000, can_promo_banner = false
where id = 't3';
update public.writer_tier_defs set
  label = 'ระดับ 4', level = 4, promote_target = 100000, maintain_need = 15000,
  fee_bps = 1100, payouts_per_month = null, payout_min = 500, payout_max = 20000, can_promo_banner = true
where id = 't4';
update public.writer_tier_defs set
  label = 'ระดับ 5', level = 5, promote_target = 200000, maintain_need = 20000,
  fee_bps = 1000, payouts_per_month = null, payout_min = 500, payout_max = 20000, can_promo_banner = true
where id = 't5';

alter table public.author_tier_state
  add column if not exists tier_locked_until timestamptz;

update public.platform_settings
set minimum_payout = 500
where singleton = true and minimum_payout < 500;

-- Month rollover: demote at most 1 level unless grace (promotion month) or admin lock
create or replace function public.ensure_author_tier_state(p_author uuid)
returns public.author_tier_state
language plpgsql
security definer
set search_path = ''
as $$
declare
  mk text := public.month_key_bangkok();
  row public.author_tier_state;
  prev_sales numeric;
  from_tier text;
  next_tier text;
  in_grace boolean;
  locked boolean;
  need integer;
begin
  select * into row from public.author_tier_state where author_id = p_author for update;
  if not found then
    insert into public.author_tier_state(author_id, tier_id, month_key, month_sales, grace_until_month)
    values (p_author, 't1', mk, 0, mk)
    returning * into row;
    return row;
  end if;

  if row.month_key <> mk then
    prev_sales := row.month_sales;
    from_tier := row.tier_id;
    locked := row.tier_locked_until is not null and row.tier_locked_until > now();
    -- grace covers the promotion month only → skip demote when closing that month
    in_grace := row.grace_until_month is not null and row.grace_until_month >= row.month_key;
    if not locked and not in_grace then
      select maintain_need into need from public.writer_tier_defs where id = from_tier;
      if coalesce(need, 0) > 0 and prev_sales < need then
        select d2.id into next_tier
        from public.writer_tier_defs d1
        join public.writer_tier_defs d2 on d2.level = d1.level - 1
        where d1.id = from_tier;
        if next_tier is not null and next_tier <> from_tier then
          insert into public.writer_tier_history(author_id, from_tier, to_tier, reason, month_key, month_sales, note)
          values (
            p_author, from_tier, next_tier, 'demote', row.month_key, prev_sales,
            format('ยอดเดือนก่อน %s ไม่ถึงเกณฑ์รักษา %s', prev_sales, need)
          );
          row.tier_id := next_tier;
        end if;
      end if;
    end if;
    row.month_key := mk;
    row.month_sales := 0;
    row.updated_at := now();
    update public.author_tier_state
    set tier_id = row.tier_id,
        month_key = row.month_key,
        month_sales = row.month_sales,
        updated_at = row.updated_at
    where author_id = p_author;
  end if;

  return row;
end;
$$;

-- Auto-promote on month sales; set grace = current month (retain deadline = 1st of month after next)
create or replace function public.author_record_sale(p_author uuid, p_gold numeric)
returns public.author_tier_state
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.author_tier_state;
  from_tier text;
  to_tier text;
begin
  st := public.ensure_author_tier_state(p_author);
  from_tier := st.tier_id;
  st.lifetime_sales := st.lifetime_sales + p_gold;
  st.month_sales := st.month_sales + p_gold;
  to_tier := public.writer_tier_for_month_sales(st.month_sales);
  if (select level from public.writer_tier_defs where id = to_tier)
     > (select level from public.writer_tier_defs where id = from_tier) then
    insert into public.writer_tier_history(author_id, from_tier, to_tier, reason, month_key, month_sales, note)
    values (
      p_author, from_tier, to_tier, 'promote', st.month_key, st.month_sales,
      format('ยอดเดือนถึง %s', st.month_sales)
    );
    st.tier_id := to_tier;
    st.grace_until_month := st.month_key;
  end if;
  st.updated_at := now();
  update public.author_tier_state
  set lifetime_sales = st.lifetime_sales,
      month_sales = st.month_sales,
      tier_id = st.tier_id,
      grace_until_month = st.grace_until_month,
      updated_at = st.updated_at
  where author_id = p_author;
  return st;
end;
$$;

drop function if exists public.admin_set_writer_tier(uuid, text, text);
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
  st public.author_tier_state;
  from_tier text;
  lock_until timestamptz;
  note_text text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_tier is null or p_tier not in ('t1','t2','t3','t4','t5') then raise exception 'INVALID_TIER'; end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 1000 then raise exception 'INVALID_REASON'; end if;
  if p_lock_months is not null and (p_lock_months < 0 or p_lock_months > 36) then
    raise exception 'INVALID_LOCK_MONTHS';
  end if;

  st := public.ensure_author_tier_state(p_author);
  from_tier := st.tier_id;

  if p_lock_months is null then
    lock_until := st.tier_locked_until;
  elsif p_lock_months = 0 then
    lock_until := null;
  else
    lock_until := now() + make_interval(months => p_lock_months);
  end if;

  note_text := trim(p_reason);
  if p_lock_months is not null and p_lock_months > 0 then
    note_text := note_text || format(' · ล็อค %s เดือนถึง %s', p_lock_months, lock_until::date);
  elsif p_lock_months = 0 then
    note_text := note_text || ' · ยกเลิกล็อคระดับ';
  end if;

  update public.author_tier_state
  set tier_id = p_tier,
      grace_until_month = public.month_key_bangkok(),
      tier_locked_until = lock_until,
      updated_at = now()
  where author_id = p_author;

  if from_tier <> p_tier or (p_lock_months is not null) then
    insert into public.writer_tier_history(author_id, from_tier, to_tier, reason, month_key, month_sales, note, actor_id)
    values (
      p_author, from_tier, p_tier, 'admin_override', st.month_key, st.month_sales,
      note_text, auth.uid()
    );
  end if;

  return jsonb_build_object(
    'author_id', p_author,
    'from_tier', from_tier,
    'tier_id', p_tier,
    'tier_locked_until', lock_until,
    'replayed', from_tier = p_tier and p_lock_months is null
  );
end;
$$;

revoke all on function public.admin_set_writer_tier(uuid, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_writer_tier(uuid, text, text, integer) to authenticated;

create or replace function public.writer_achievement(p_author uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid;
  st public.author_tier_state;
  def public.writer_tier_defs;
  next_promote integer;
  used integer := 0;
  locked boolean;
begin
  if p_author is null then
    select id into aid from public.authors where user_id = auth.uid();
  else
    if not public.is_admin()
       and not exists (select 1 from public.authors a where a.id = p_author and a.user_id = auth.uid()) then
      raise exception 'FORBIDDEN';
    end if;
    aid := p_author;
  end if;
  if aid is null then raise exception 'AUTHOR_NOT_FOUND'; end if;

  st := public.ensure_author_tier_state(aid);
  select * into strict def from public.writer_tier_defs where id = st.tier_id;
  select min(promote_target) into next_promote
  from public.writer_tier_defs
  where level = def.level + 1;

  select count(*)::int into used
  from public.payout_requests pr
  where pr.author_id = aid
    and to_char(timezone('Asia/Bangkok', pr.created_at), 'YYYY-MM') = st.month_key
    and pr.status <> 'rejected';

  locked := st.tier_locked_until is not null and st.tier_locked_until > now();

  return jsonb_build_object(
    'author_id', aid,
    'tier_id', st.tier_id,
    'tier_label', def.label,
    'fee_bps', def.fee_bps,
    'lifetime_sales', st.lifetime_sales,
    'month_sales', st.month_sales,
    'month_key', st.month_key,
    'maintain_need', def.maintain_need,
    'promote_target', next_promote,
    'grace_until_month', st.grace_until_month,
    'in_grace', (st.grace_until_month is not null and st.grace_until_month >= st.month_key),
    'tier_locked_until', st.tier_locked_until,
    'tier_locked', locked,
    'payouts_per_month', def.payouts_per_month,
    'payout_min', def.payout_min,
    'payout_max', def.payout_max,
    'payouts_used_this_month', used,
    'can_promo_banner', def.can_promo_banner
  );
end;
$$;

revoke all on function public.writer_achievement(uuid) from public, anon, authenticated, service_role;
grant execute on function public.writer_achievement(uuid) to authenticated;

create or replace function public.request_payout(p_amount numeric, p_bank_document uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  existing public.payout_requests;
  result uuid;
  st public.author_tier_state;
  def public.writer_tier_defs;
  used integer := 0;
begin
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  select * into existing from public.payout_requests where author_id = a.id and client_request_id = p_request;
  if found then
    if existing.amount <> p_amount or existing.bank_document_id <> p_bank_document then
      raise exception 'IDEMPOTENCY_CONFLICT';
    end if;
    return existing.id;
  end if;

  if not exists (select 1 from public.author_payout_profiles where author_id = a.id) then
    raise exception 'PAYOUT_PROFILE_REQUIRED';
  end if;

  st := public.ensure_author_tier_state(a.id);
  select * into strict def from public.writer_tier_defs where id = st.tier_id;

  if p_amount is null
     or p_amount <> round(p_amount, 2)
     or p_amount < def.payout_min
     or p_amount > def.payout_max
     or p_amount > public.writer_available(a.id) then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  if def.payouts_per_month is not null then
    select count(*)::int into used
    from public.payout_requests pr
    where pr.author_id = a.id
      and to_char(timezone('Asia/Bangkok', pr.created_at), 'YYYY-MM') = st.month_key
      and pr.status <> 'rejected';
    if used >= def.payouts_per_month then
      raise exception 'PAYOUT_MONTHLY_LIMIT';
    end if;
  end if;

  if exists (select 1 from public.works where author_id = a.id and status in ('suspended', 'takedown')) then
    raise exception 'AUTHOR_FUNDS_HELD';
  end if;
  if not exists (
    select 1 from public.author_documents
    where id = p_bank_document and author_id = a.id and kind = 'bank' and verified_at is not null
  ) then
    raise exception 'BANK_NOT_VERIFIED';
  end if;

  insert into public.payout_requests(author_id, amount, bank_document_id, client_request_id)
  values (a.id, p_amount, p_bank_document, p_request)
  returning id into result;
  return result;
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;

commit;
