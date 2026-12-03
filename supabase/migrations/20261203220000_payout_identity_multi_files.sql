-- ยืนยันตัวตน: แนบได้หลายไฟล์ต่อรายการ (สำเนาบัตรประชาชน / สำเนาสมุดบัญชี) สูงสุด 5 ไฟล์ต่อรายการ
-- เก็บเป็น text[] · คอลัมน์เดิม id_card_path / bank_book_path คงไว้และตั้งให้เท่าไฟล์แรกเพื่อความเข้ากันได้
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

alter table public.author_payout_profiles
  add column if not exists id_card_paths text[] not null default '{}',
  add column if not exists bank_book_paths text[] not null default '{}';

-- ย้ายข้อมูลเดิม (ไฟล์เดียว) เข้า array
update public.author_payout_profiles
set id_card_paths = array[id_card_path]
where id_card_path is not null and cardinality(id_card_paths) = 0;

update public.author_payout_profiles
set bank_book_paths = array[bank_book_path]
where bank_book_path is not null and cardinality(bank_book_paths) = 0;

-- ครบหรือยัง: ชื่อ · วันเกิด · เบอร์ · ที่อยู่ · สำเนาบัตร ≥1 ไฟล์ · สำเนาสมุดบัญชี ≥1 ไฟล์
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
      and cardinality(p.id_card_paths) between 1 and 5
      and cardinality(p.bank_book_paths) between 1 and 5
  )
$$;

revoke all on function public.payout_identity_complete(uuid) from public, anon, authenticated, service_role;

-- อ่านสถานะยืนยันตัวตนของตัวเอง (ไม่คืนเอกสาร คืนแค่จำนวนไฟล์ที่อัปโหลดแล้ว)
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
    'has_id_card', coalesce(cardinality(p.id_card_paths), 0) > 0,
    'has_bank_book', coalesce(cardinality(p.bank_book_paths), 0) > 0,
    'id_card_count', coalesce(cardinality(p.id_card_paths), 0),
    'bank_book_count', coalesce(cardinality(p.bank_book_paths), 0),
    'submitted_at', p.identity_submitted_at
  );
end;
$$;

revoke all on function public.writer_get_payout_identity() from public, anon;
grant execute on function public.writer_get_payout_identity() to authenticated;

-- signature เปลี่ยน (path เดี่ยว → array) จึงต้อง drop ของเดิมก่อน
drop function if exists public.writer_save_payout_identity(text, date, text, text, text, text);

-- บันทึกข้อมูลยืนยันตัวตน · ถ้าส่ง array ของรายการใดมา จะ "แทนที่ทั้งชุด" ของรายการนั้น
-- ถ้าไม่ส่ง (null) ใช้ไฟล์เดิมที่อัปโหลดไว้ · ทุก path ต้องเป็นไฟล์ที่เจ้าของอัปโหลดจริง
create or replace function public.writer_save_payout_identity(
  p_legal_name text,
  p_birth_date date,
  p_phone text,
  p_address text,
  p_id_card_paths text[] default null,
  p_bank_book_paths text[] default null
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
  idc text[];
  bbk text[];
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

  idc := coalesce(p_id_card_paths, p.id_card_paths);
  bbk := coalesce(p_bank_book_paths, p.bank_book_paths);
  if coalesce(cardinality(idc), 0) = 0 or coalesce(cardinality(bbk), 0) = 0 then
    raise exception 'IDENTITY_DOCS_REQUIRED';
  end if;
  if cardinality(idc) > 5 or cardinality(bbk) > 5 then
    raise exception 'INVALID_DOCUMENT';
  end if;

  -- ทุก path ที่ส่งมาใหม่ต้องเป็นไฟล์ที่เจ้าของอัปโหลดจริงใน bucket ของตัวเอง
  if exists (
    select 1
    from unnest(coalesce(p_id_card_paths, '{}'::text[]) || coalesce(p_bank_book_paths, '{}'::text[])) as x(path)
    where not exists (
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
    id_card_paths = idc,
    bank_book_paths = bbk,
    id_card_path = idc[1],
    bank_book_path = bbk[1],
    identity_submitted_at = now(),
    updated_at = now()
  where author_id = a.id;

  return public.writer_get_payout_identity();
end;
$$;

revoke all on function public.writer_save_payout_identity(text, date, text, text, text[], text[])
  from public, anon;
grant execute on function public.writer_save_payout_identity(text, date, text, text, text[], text[])
  to authenticated;

-- แอดมินการเงินดูข้อมูลยืนยันตัวตนของ Creator (เอกสารเปิดด้วย signed URL ผ่านสิทธิ์ storage)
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
    'id_card_paths', to_jsonb(p.id_card_paths),
    'bank_book_paths', to_jsonb(p.bank_book_paths),
    'submitted_at', p.identity_submitted_at,
    'complete', public.payout_identity_complete(p_author)
  );
end;
$$;

revoke all on function public.admin_author_identity(uuid) from public, anon;
grant execute on function public.admin_author_identity(uuid) to authenticated;
