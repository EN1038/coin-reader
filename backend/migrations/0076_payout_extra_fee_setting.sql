-- Make over-quota payout fee configurable (was hardcoded 20 D).

begin;

alter table public.platform_settings
  add column if not exists payout_extra_fee numeric(18,2) not null default 20
  check (payout_extra_fee >= 0);

update public.platform_settings
set
  payout_extra_fee = coalesce(payout_extra_fee, 20),
  note = case
    when note like '%ค่าธรรมเนียมถอนตั้งค่าได้%' then note
    else coalesce(nullif(trim(note), ''), 'soft-launch')
      || ' · ค่าธรรมเนียมถอนตั้งค่าได้ (payout_extra_fee)'
  end,
  updated_at = now()
where singleton = true;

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
  profile public.author_payout_profiles;
  used integer := 0;
  platform_min numeric;
  extra_fee numeric;
  eff_min numeric;
  eff_max numeric;
  fee numeric(18,2) := 0;
  avail numeric;
begin
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  select * into existing from public.payout_requests where author_id = a.id and client_request_id = p_request;
  if found then
    if existing.amount <> p_amount then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return existing.id;
  end if;

  select * into profile from public.author_payout_profiles where author_id = a.id;
  if not found or profile.method is null or profile.terms_accepted_at is null then
    raise exception 'PAYOUT_PROFILE_REQUIRED';
  end if;

  st := public.ensure_author_tier_state(a.id);
  select * into strict def from public.writer_tier_defs where id = st.tier_id;
  select minimum_payout, payout_extra_fee
    into strict platform_min, extra_fee
  from public.platform_settings
  where singleton = true;
  extra_fee := coalesce(extra_fee, 20);
  eff_min := greatest(coalesce(def.payout_min, 200), coalesce(platform_min, 200), 200);
  eff_max := coalesce(def.payout_max, 20000);

  if p_amount is null
     or p_amount <> round(p_amount, 2)
     or p_amount < eff_min
     or p_amount > eff_max then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  if def.payouts_per_month is not null then
    select count(*)::int into used
    from public.payout_requests pr
    where pr.author_id = a.id
      and to_char(timezone('Asia/Bangkok', pr.created_at), 'YYYY-MM') = st.month_key
      and pr.status <> 'rejected';
    if used >= def.payouts_per_month then
      fee := extra_fee;
    end if;
  end if;

  avail := public.writer_available(a.id);
  if (p_amount + fee) > avail then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  if exists (select 1 from public.works where author_id = a.id and status in ('suspended', 'takedown')) then
    raise exception 'AUTHOR_FUNDS_HELD';
  end if;

  insert into public.payout_requests(author_id, amount, fee_amount, bank_document_id, client_request_id)
  values (a.id, p_amount, fee, p_bank_document, p_request)
  returning id into result;
  return result;
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;

create or replace function public.my_writer_finance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  avail numeric;
  diamond_bal numeric;
  ach jsonb;
  bank uuid;
  bank_ok boolean := false;
  profile public.author_payout_profiles;
  profile_json jsonb := null;
  complete boolean := false;
  extra_fee numeric := 20;
  platform_min numeric := 200;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid();
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  avail := public.writer_available(a.id);
  select coalesce(sum(amount), 0) into diamond_bal
  from public.coin_ledger
  where account = 'writer_payable' and author_id = a.id;
  begin
    ach := public.writer_achievement(a.id);
  exception when others then
    ach := '{}'::jsonb;
  end;
  select id, verified_at is not null into bank, bank_ok
  from public.author_documents
  where author_id = a.id and kind = 'bank'
  order by created_at desc
  limit 1;

  select * into profile from public.author_payout_profiles where author_id = a.id;
  if found and profile.method is not null and profile.terms_accepted_at is not null then
    complete := true;
    profile_json := jsonb_build_object(
      'method', profile.method,
      'currency', profile.currency,
      'bank_name', profile.bank_name,
      'account_name', profile.bank_account_name,
      'bank_account_name', profile.bank_account_name,
      'bank_account_number', profile.bank_account_number,
      'crypto_network', profile.crypto_network,
      'crypto_address', profile.crypto_address,
      'terms_accepted_at', profile.terms_accepted_at,
      'updated_at', profile.updated_at
    );
  end if;

  select coalesce(minimum_payout, 200), coalesce(payout_extra_fee, 20)
    into platform_min, extra_fee
  from public.platform_settings
  where singleton = true;

  return jsonb_build_object(
    'author_id', a.id,
    'available', avail,
    'diamond_balance', diamond_bal,
    'achievement', ach,
    'bank_document_id', bank,
    'bank_verified', coalesce(bank_ok, false),
    'payout_profile', profile_json,
    'payout_profile_complete', complete,
    'platform_minimum_payout', platform_min,
    'payout_extra_fee', extra_fee
  );
end;
$$;

revoke all on function public.my_writer_finance() from public, anon, authenticated, service_role;
grant execute on function public.my_writer_finance() to authenticated;

create or replace function public.admin_get_payout_platform_settings()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.platform_settings%rowtype;
begin
  if not public.is_admin('finance') then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict row from public.platform_settings where singleton = true;
  return jsonb_build_object(
    'minimum_payout', row.minimum_payout,
    'payout_extra_fee', coalesce(row.payout_extra_fee, 20)
  );
end;
$$;

revoke all on function public.admin_get_payout_platform_settings()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_get_payout_platform_settings() to authenticated;

create or replace function public.admin_update_payout_platform_settings(
  p_minimum_payout numeric default null,
  p_payout_extra_fee numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.platform_settings%rowtype;
  min_p numeric;
  fee numeric;
begin
  if not public.is_admin('finance') then
    raise exception 'FORBIDDEN';
  end if;

  select * into strict row from public.platform_settings where singleton = true for update;
  min_p := coalesce(p_minimum_payout, row.minimum_payout);
  fee := coalesce(p_payout_extra_fee, row.payout_extra_fee, 20);

  if min_p is null or min_p < 1 or min_p <> round(min_p, 2) then
    raise exception 'INVALID_MINIMUM_PAYOUT';
  end if;
  if fee is null or fee < 0 or fee <> round(fee, 2) then
    raise exception 'INVALID_PAYOUT_EXTRA_FEE';
  end if;

  update public.platform_settings
  set minimum_payout = min_p,
      payout_extra_fee = fee,
      updated_at = now()
  where singleton = true
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPDATE_PAYOUT_PLATFORM_SETTINGS',
    'platform_settings',
    'singleton',
    jsonb_build_object(
      'minimum_payout', row.minimum_payout,
      'payout_extra_fee', row.payout_extra_fee
    )
  );

  return jsonb_build_object(
    'minimum_payout', row.minimum_payout,
    'payout_extra_fee', coalesce(row.payout_extra_fee, 20)
  );
end;
$$;

revoke all on function public.admin_update_payout_platform_settings(numeric, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_update_payout_platform_settings(numeric, numeric) to authenticated;

notify pgrst, 'reload schema';

commit;
