-- Light payout profile: bank THB or crypto USDT (no heavy KYC)
begin;

alter table public.author_payout_profiles
  alter column legal_name drop not null,
  alter column national_id drop not null,
  alter column phone drop not null,
  alter column address drop not null,
  alter column contact_email drop not null,
  alter column bank_name drop not null,
  alter column bank_account_name drop not null,
  alter column bank_account_number drop not null;

alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_national_id_check;
alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_bank_account_number_check;

alter table public.author_payout_profiles
  add column if not exists method text,
  add column if not exists currency text,
  add column if not exists crypto_network text,
  add column if not exists crypto_address text,
  add column if not exists terms_accepted_at timestamptz;

alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_method_check;
alter table public.author_payout_profiles
  add constraint author_payout_profiles_method_check
  check (method is null or method in ('bank', 'crypto'));

alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_currency_check;
alter table public.author_payout_profiles
  add constraint author_payout_profiles_currency_check
  check (currency is null or currency in ('THB', 'USDT'));

alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_crypto_network_check;
alter table public.author_payout_profiles
  add constraint author_payout_profiles_crypto_network_check
  check (crypto_network is null or crypto_network in ('TRX', 'Polygon', 'Ethereum'));

-- Migrate legacy rows → bank
update public.author_payout_profiles
set
  method = coalesce(method, 'bank'),
  currency = coalesce(currency, 'THB'),
  terms_accepted_at = coalesce(terms_accepted_at, updated_at, now())
where method is null;

drop function if exists public.writer_upsert_payout_profile(text, text, text, text, text, text, text, text);

create or replace function public.writer_upsert_payout_profile(
  p_method text,
  p_currency text,
  p_bank_name text,
  p_account_name text,
  p_bank_account_number text,
  p_crypto_network text,
  p_crypto_address text,
  p_accept_terms boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  row public.author_payout_profiles;
  acct text := regexp_replace(coalesce(p_bank_account_number, ''), '\D', '', 'g');
  addr text := trim(coalesce(p_crypto_address, ''));
  aname text := trim(coalesce(p_account_name, ''));
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  if not coalesce(p_accept_terms, false) then raise exception 'TERMS_REQUIRED'; end if;
  if p_method is null or p_method not in ('bank', 'crypto') then raise exception 'INVALID_METHOD'; end if;

  if p_method = 'bank' then
    if p_currency is null or p_currency <> 'THB' then raise exception 'INVALID_CURRENCY'; end if;
    if p_bank_name is null or length(trim(p_bank_name)) not between 2 and 80 then
      raise exception 'INVALID_BANK_NAME';
    end if;
    if length(aname) not between 2 and 120 then raise exception 'INVALID_ACCOUNT_NAME'; end if;
    if acct !~ '^[0-9]{8,15}$' then raise exception 'INVALID_ACCOUNT_NUMBER'; end if;
    addr := null;
  else
    if p_currency is null or p_currency <> 'USDT' then raise exception 'INVALID_CURRENCY'; end if;
    if p_crypto_network is null or p_crypto_network not in ('TRX', 'Polygon', 'Ethereum') then
      raise exception 'INVALID_NETWORK';
    end if;
    if length(aname) not between 2 and 120 then raise exception 'INVALID_ACCOUNT_NAME'; end if;
    if length(addr) not between 10 and 200 then raise exception 'INVALID_ADDRESS'; end if;
    acct := null;
  end if;

  insert into public.author_payout_profiles as p (
    author_id, method, currency,
    bank_name, bank_account_name, bank_account_number,
    crypto_network, crypto_address,
    legal_name, national_id, phone, address, contact_email,
    terms_accepted_at, updated_at
  ) values (
    a.id, p_method, p_currency,
    case when p_method = 'bank' then trim(p_bank_name) else null end,
    aname,
    acct,
    case when p_method = 'crypto' then p_crypto_network else null end,
    addr,
    coalesce(aname, ''), '', '', '', '',
    now(), now()
  )
  on conflict (author_id) do update set
    method = excluded.method,
    currency = excluded.currency,
    bank_name = excluded.bank_name,
    bank_account_name = excluded.bank_account_name,
    bank_account_number = excluded.bank_account_number,
    crypto_network = excluded.crypto_network,
    crypto_address = excluded.crypto_address,
    legal_name = excluded.legal_name,
    terms_accepted_at = now(),
    updated_at = now()
  returning * into row;

  return jsonb_build_object(
    'author_id', row.author_id,
    'method', row.method,
    'currency', row.currency,
    'bank_name', row.bank_name,
    'account_name', row.bank_account_name,
    'bank_account_name', row.bank_account_name,
    'bank_account_number', row.bank_account_number,
    'crypto_network', row.crypto_network,
    'crypto_address', row.crypto_address,
    'terms_accepted_at', row.terms_accepted_at,
    'updated_at', row.updated_at
  );
end;
$$;

revoke all on function public.writer_upsert_payout_profile(text, text, text, text, text, text, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.writer_upsert_payout_profile(text, text, text, text, text, text, text, boolean)
  to authenticated;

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

  return jsonb_build_object(
    'author_id', a.id,
    'available', avail,
    'diamond_balance', diamond_bal,
    'achievement', ach,
    'bank_document_id', bank,
    'bank_verified', coalesce(bank_ok, false),
    'payout_profile', profile_json,
    'payout_profile_complete', complete
  );
end;
$$;

revoke all on function public.my_writer_finance() from public, anon, authenticated, service_role;
grant execute on function public.my_writer_finance() to authenticated;

-- Allow payout without KYC bank document attachment
alter table public.payout_requests
  alter column bank_document_id drop not null;

-- Payout request: no bank-doc KYC; min by method (bank 500 / crypto 3000)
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
  method_min integer := 500;
  eff_min integer;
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

  method_min := case when profile.method = 'crypto' then 3000 else 500 end;
  eff_min := greatest(def.payout_min, method_min);

  if p_amount is null
     or p_amount <> round(p_amount, 2)
     or p_amount < eff_min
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

  insert into public.payout_requests(author_id, amount, bank_document_id, client_request_id)
  values (a.id, p_amount, p_bank_document, p_request)
  returning id into result;
  return result;
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;

commit;
