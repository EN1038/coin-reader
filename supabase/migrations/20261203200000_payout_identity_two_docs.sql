-- ยืนยันตัวตนเหลือ 2 เอกสาร: สำเนาบัตรประชาชน และสำเนาสมุดบัญชี
-- ข้อความ "ใช้สำหรับการยืนยันตัวกับ Stock Comic เท่านั้น" เซ็นกำกับบนสำเนาแต่ละใบ จึงไม่ต้องอัปโหลดรูปเซ็นแยก
-- คอลัมน์ signed_copy_path คงไว้ (nullable) ไม่ลบข้อมูลเดิม
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

-- ครบหรือยัง: ชื่อ · วันเกิด · เบอร์ · ที่อยู่ · สำเนาบัตร · สำเนาสมุดบัญชี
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
  )
$$;

revoke all on function public.payout_identity_complete(uuid) from public, anon, authenticated, service_role;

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
    'submitted_at', p.identity_submitted_at
  );
end;
$$;

revoke all on function public.writer_get_payout_identity() from public, anon;
grant execute on function public.writer_get_payout_identity() to authenticated;

-- signature เปลี่ยน (ตัด p_signed_copy_path) จึงต้อง drop ของเดิมก่อน
drop function if exists public.writer_save_payout_identity(text, date, text, text, text, text, text);

-- บันทึกข้อมูลยืนยันตัวตน (ต้องมีช่องทางรับเงินก่อน) · path ต้องเป็นไฟล์ที่เจ้าของอัปโหลดจริง
create or replace function public.writer_save_payout_identity(
  p_legal_name text,
  p_birth_date date,
  p_phone text,
  p_address text,
  p_id_card_path text default null,
  p_bank_book_path text default null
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
  if idc is null or bbk is null then raise exception 'IDENTITY_DOCS_REQUIRED'; end if;

  -- ทุก path ที่ส่งมาใหม่ต้องเป็นไฟล์ที่เจ้าของอัปโหลดจริงใน bucket ของตัวเอง
  if exists (
    select 1 from unnest(array[p_id_card_path, p_bank_book_path]) as x(path)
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
    identity_submitted_at = now(),
    updated_at = now()
  where author_id = a.id;

  return public.writer_get_payout_identity();
end;
$$;

revoke all on function public.writer_save_payout_identity(text, date, text, text, text, text)
  from public, anon;
grant execute on function public.writer_save_payout_identity(text, date, text, text, text, text)
  to authenticated;
