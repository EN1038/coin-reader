-- ยืนยันตัวตนสำหรับการถอนเงินของ Creator
-- เก็บ: ชื่อ-นามสกุล, วันเกิด, เบอร์โทร, ที่อยู่ + เอกสาร 3 ใบ (สำเนาบัตร, สำเนาสมุดบัญชี, รูปเซ็นรับรองสำเนา)
-- ไม่เก็บเลขบัตรประชาชน (national_id คงเป็น null)
-- เอกสารอยู่ bucket `author-kyc` แบบ private: เจ้าของอัปโหลดได้แต่อ่านไม่ได้ · แอดมินการเงินอ่านได้ (ผ่าน signed URL)
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

alter table public.author_payout_profiles
  add column if not exists birth_date date,
  add column if not exists id_card_path text,
  add column if not exists bank_book_path text,
  add column if not exists signed_copy_path text,
  add column if not exists identity_submitted_at timestamptz;

-- private bucket · จำกัดขนาด 5 MB · รับเฉพาะรูปภาพ
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('author-kyc', 'author-kyc', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- เจ้าของอัปโหลดได้เฉพาะโฟลเดอร์ของตัวเอง (ชื่อไฟล์ขึ้นต้นด้วย <uid>/)
drop policy if exists author_kyc_owner_insert on storage.objects;
create policy author_kyc_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'author-kyc' and (storage.foldername(name))[1] = auth.uid()::text);

-- แอดมินการเงินอ่านเอกสารเพื่อตรวจ (ไม่มีสิทธิ์ลบ/แก้ไข)
drop policy if exists author_kyc_admin_select on storage.objects;
create policy author_kyc_admin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'author-kyc' and public.is_admin('finance'));

-- ครบหรือยัง (ใช้ทั้งที่ RPC และ trigger บน payout_requests)
create or replace function public.payout_identity_complete(p_author uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.author_payout_profiles p
    where p.author_id = p_author
      and length(trim(coalesce(p.legal_name, ''))) between 2 and 120
      and p.birth_date is not null
      and length(trim(coalesce(p.phone, ''))) between 9 and 10
      and length(trim(coalesce(p.address, ''))) between 10 and 500
      and p.id_card_path is not null
      and p.bank_book_path is not null
      and p.signed_copy_path is not null
  )
$$;

revoke all on function public.payout_identity_complete(uuid) from public, anon, authenticated, service_role;

-- บังคับที่ฐานข้อมูล: ขอถอนไม่ได้ถ้ายืนยันตัวตนไม่ครบ (ไม่แก้ request_payout เดิม)
create or replace function public.tg_require_payout_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.payout_identity_complete(new.author_id) then
    raise exception 'PAYOUT_IDENTITY_REQUIRED';
  end if;
  return new;
end;
$$;

revoke all on function public.tg_require_payout_identity() from public, anon, authenticated, service_role;

drop trigger if exists require_payout_identity on public.payout_requests;
create trigger require_payout_identity
  before insert on public.payout_requests
  for each row execute function public.tg_require_payout_identity();

-- บันทึกช่องทางรับเงิน: ไม่เขียนทับข้อมูลยืนยันตัวตน (เดิมเขียน phone/address/legal_name เป็น null ทุกครั้ง)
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

-- อ่านสถานะยืนยันตัวตนของตัวเอง (ไม่คืนเอกสาร คืนแค่ว่ามีไฟล์แล้วหรือยัง)
create or replace function public.writer_get_payout_identity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.authors;
  p public.author_payout_profiles;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved';
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;
  select * into p from public.author_payout_profiles where author_id = a.id;

  return jsonb_build_object(
    'complete', public.payout_identity_complete(a.id),
    'legal_name', coalesce(p.legal_name, ''),
    'birth_date', p.birth_date,
    'phone', coalesce(p.phone, ''),
    'address', coalesce(p.address, ''),
    'has_id_card', p.id_card_path is not null,
    'has_bank_book', p.bank_book_path is not null,
    'has_signed_copy', p.signed_copy_path is not null,
    'submitted_at', p.identity_submitted_at
  );
end;
$$;

revoke all on function public.writer_get_payout_identity() from public, anon;
grant execute on function public.writer_get_payout_identity() to authenticated;

-- บันทึกข้อมูลยืนยันตัวตน (ต้องมีช่องทางรับเงินก่อน) · path ต้องเป็นไฟล์ที่เจ้าของอัปโหลดจริง
create or replace function public.writer_save_payout_identity(
  p_legal_name text,
  p_birth_date date,
  p_phone text,
  p_address text,
  p_id_card_path text default null,
  p_bank_book_path text default null,
  p_signed_copy_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  p public.author_payout_profiles;
  uid_text text := auth.uid()::text;
  nm text := trim(coalesce(p_legal_name, ''));
  ph text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  ad text := trim(coalesce(p_address, ''));
  idc text;
  bbk text;
  sgn text;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  select * into p from public.author_payout_profiles where author_id = a.id for update;
  if not found then raise exception 'PAYOUT_PROFILE_REQUIRED'; end if;

  if length(nm) not between 2 and 120 then raise exception 'INVALID_LEGAL_NAME'; end if;
  if p_birth_date is null or p_birth_date > current_date or p_birth_date < date '1900-01-01' then
    raise exception 'INVALID_BIRTH_DATE';
  end if;
  if ph !~ '^0[0-9]{8,9}$' then raise exception 'INVALID_PHONE'; end if;
  if length(ad) not between 10 and 500 then raise exception 'INVALID_ADDRESS'; end if;

  idc := coalesce(p_id_card_path, p.id_card_path);
  bbk := coalesce(p_bank_book_path, p.bank_book_path);
  sgn := coalesce(p_signed_copy_path, p.signed_copy_path);
  if idc is null or bbk is null or sgn is null then raise exception 'IDENTITY_DOCS_REQUIRED'; end if;

  -- ทุก path ที่ส่งมาใหม่ต้องเป็นไฟล์ที่เจ้าของอัปโหลดจริงใน bucket ของตัวเอง
  if exists (
    select 1 from unnest(array[p_id_card_path, p_bank_book_path, p_signed_copy_path]) as x(path)
    where x.path is not null
      and not exists (
        select 1 from storage.objects o
        where o.bucket_id = 'author-kyc'
          and o.name = x.path
          and (storage.foldername(o.name))[1] = uid_text
      )
  ) then
    raise exception 'INVALID_DOCUMENT';
  end if;

  update public.author_payout_profiles set
    legal_name = nm,
    birth_date = p_birth_date,
    phone = ph,
    address = ad,
    id_card_path = idc,
    bank_book_path = bbk,
    signed_copy_path = sgn,
    identity_submitted_at = now(),
    updated_at = now()
  where author_id = a.id;

  return public.writer_get_payout_identity();
end;
$$;

revoke all on function public.writer_save_payout_identity(text, date, text, text, text, text, text)
  from public, anon;
grant execute on function public.writer_save_payout_identity(text, date, text, text, text, text, text)
  to authenticated;

-- แอดมินการเงินดูข้อมูลยืนยันตัวตนของ Creator (เอกสารเปิดด้วย signed URL ผ่านสิทธิ์ storage ด้านบน)
create or replace function public.admin_author_identity(p_author uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.author_payout_profiles;
begin
  if not public.is_admin('finance') then raise exception 'FORBIDDEN'; end if;
  select * into p from public.author_payout_profiles where author_id = p_author;
  if not found then
    return jsonb_build_object('found', false);
  end if;

  return jsonb_build_object(
    'found', true,
    'legal_name', p.legal_name,
    'birth_date', p.birth_date,
    'phone', p.phone,
    'address', p.address,
    'id_card_path', p.id_card_path,
    'bank_book_path', p.bank_book_path,
    'signed_copy_path', p.signed_copy_path,
    'submitted_at', p.identity_submitted_at,
    'complete', public.payout_identity_complete(p_author)
  );
end;
$$;

revoke all on function public.admin_author_identity(uuid) from public, anon;
grant execute on function public.admin_author_identity(uuid) to authenticated;
