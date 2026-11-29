-- Light writer apply fields + heavy payout KYC profile (required before withdraw)
begin;

alter table public.authors
  add column if not exists content_types text[] not null default '{}',
  add column if not exists preferred_genres text[] not null default '{}',
  add column if not exists portfolio_url text;

alter table public.authors
  drop constraint if exists authors_content_types_check;
alter table public.authors
  add constraint authors_content_types_check
  check (content_types <@ array['novel','manga']::text[]);

alter table public.authors
  drop constraint if exists authors_portfolio_url_check;
alter table public.authors
  add constraint authors_portfolio_url_check
  check (portfolio_url is null or length(trim(portfolio_url)) between 3 and 500);

grant insert (
  user_id, display_name, bio, contract_version, contract_accepted_at,
  content_types, preferred_genres, portfolio_url
) on public.authors to authenticated;

grant update (
  display_name, bio, contract_version, contract_accepted_at,
  status, approved_at, reject_reason,
  content_types, preferred_genres, portfolio_url
) on public.authors to authenticated;

create table if not exists public.author_payout_profiles (
  author_id uuid primary key references public.authors(id) on delete cascade,
  legal_name text not null check (length(trim(legal_name)) between 2 and 120),
  national_id text not null check (national_id ~ '^[0-9]{13}$'),
  phone text not null check (length(trim(phone)) between 9 and 20),
  address text not null check (length(trim(address)) between 10 and 500),
  contact_email text not null check (length(trim(contact_email)) between 5 and 200),
  bank_name text not null check (length(trim(bank_name)) between 2 and 80),
  bank_account_name text not null check (length(trim(bank_account_name)) between 2 and 120),
  bank_account_number text not null check (bank_account_number ~ '^[0-9]{8,15}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.author_payout_profiles enable row level security;

drop policy if exists payout_profiles_self on public.author_payout_profiles;
create policy payout_profiles_self on public.author_payout_profiles
  for select to authenticated
  using (
    public.is_admin('finance')
    or exists (
      select 1 from public.authors a
      where a.id = author_id and a.user_id = auth.uid()
    )
  );

grant select on public.author_payout_profiles to authenticated;

create or replace function public.writer_upsert_payout_profile(
  p_legal_name text,
  p_national_id text,
  p_phone text,
  p_address text,
  p_contact_email text,
  p_bank_name text,
  p_bank_account_name text,
  p_bank_account_number text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  row public.author_payout_profiles;
  nid text := regexp_replace(coalesce(p_national_id, ''), '\D', '', 'g');
  acct text := regexp_replace(coalesce(p_bank_account_number, ''), '\D', '', 'g');
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  if p_legal_name is null or length(trim(p_legal_name)) not between 2 and 120 then
    raise exception 'INVALID_LEGAL_NAME';
  end if;
  if nid !~ '^[0-9]{13}$' then raise exception 'INVALID_NATIONAL_ID'; end if;
  if p_phone is null or length(trim(p_phone)) not between 9 and 20 then
    raise exception 'INVALID_PHONE';
  end if;
  if p_address is null or length(trim(p_address)) not between 10 and 500 then
    raise exception 'INVALID_ADDRESS';
  end if;
  if p_contact_email is null or length(trim(p_contact_email)) not between 5 and 200 then
    raise exception 'INVALID_EMAIL';
  end if;
  if p_bank_name is null or length(trim(p_bank_name)) not between 2 and 80 then
    raise exception 'INVALID_BANK_NAME';
  end if;
  if p_bank_account_name is null or length(trim(p_bank_account_name)) not between 2 and 120 then
    raise exception 'INVALID_ACCOUNT_NAME';
  end if;
  if acct !~ '^[0-9]{8,15}$' then raise exception 'INVALID_ACCOUNT_NUMBER'; end if;

  insert into public.author_payout_profiles as p (
    author_id, legal_name, national_id, phone, address, contact_email,
    bank_name, bank_account_name, bank_account_number, updated_at
  ) values (
    a.id, trim(p_legal_name), nid, trim(p_phone), trim(p_address), trim(p_contact_email),
    trim(p_bank_name), trim(p_bank_account_name), acct, now()
  )
  on conflict (author_id) do update set
    legal_name = excluded.legal_name,
    national_id = excluded.national_id,
    phone = excluded.phone,
    address = excluded.address,
    contact_email = excluded.contact_email,
    bank_name = excluded.bank_name,
    bank_account_name = excluded.bank_account_name,
    bank_account_number = excluded.bank_account_number,
    updated_at = now()
  returning * into row;

  return jsonb_build_object(
    'author_id', row.author_id,
    'legal_name', row.legal_name,
    'national_id', row.national_id,
    'phone', row.phone,
    'address', row.address,
    'contact_email', row.contact_email,
    'bank_name', row.bank_name,
    'bank_account_name', row.bank_account_name,
    'bank_account_number', row.bank_account_number,
    'updated_at', row.updated_at
  );
end;
$$;

revoke all on function public.writer_upsert_payout_profile(text, text, text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.writer_upsert_payout_profile(text, text, text, text, text, text, text, text)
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
  if found then
    profile_json := jsonb_build_object(
      'legal_name', profile.legal_name,
      'national_id', profile.national_id,
      'phone', profile.phone,
      'address', profile.address,
      'contact_email', profile.contact_email,
      'bank_name', profile.bank_name,
      'bank_account_name', profile.bank_account_name,
      'bank_account_number', profile.bank_account_number,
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
    'payout_profile_complete', profile_json is not null
  );
end;
$$;

revoke all on function public.my_writer_finance() from public, anon, authenticated, service_role;
grant execute on function public.my_writer_finance() to authenticated;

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
  min_amount numeric;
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

  select minimum_payout into strict min_amount from public.platform_settings;
  if p_amount is null or p_amount < min_amount or p_amount <> round(p_amount, 2)
     or p_amount > public.writer_available(a.id) then
    raise exception 'PAYOUT_UNAVAILABLE';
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
