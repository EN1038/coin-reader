-- Soft-launch light payout: drop legacy KYC CHECKs that reject empty address/phone/email
begin;

alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_address_check;
alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_phone_check;
alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_contact_email_check;
alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_legal_name_check;
alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_national_id_check;
alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_bank_name_check;
alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_bank_account_name_check;
alter table public.author_payout_profiles
  drop constraint if exists author_payout_profiles_bank_account_number_check;

-- Soft CHECKs: allow null/blank legacy KYC; keep light bounds when filled
alter table public.author_payout_profiles
  add constraint author_payout_profiles_legal_name_check
  check (legal_name is null or length(trim(legal_name)) between 0 and 120);
alter table public.author_payout_profiles
  add constraint author_payout_profiles_address_check
  check (address is null or length(trim(address)) <= 500);
alter table public.author_payout_profiles
  add constraint author_payout_profiles_phone_check
  check (phone is null or length(trim(phone)) <= 20);
alter table public.author_payout_profiles
  add constraint author_payout_profiles_contact_email_check
  check (contact_email is null or length(trim(contact_email)) <= 200);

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
    aname, null, null, null, null,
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
    national_id = excluded.national_id,
    phone = excluded.phone,
    address = excluded.address,
    contact_email = excluded.contact_email,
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

commit;
