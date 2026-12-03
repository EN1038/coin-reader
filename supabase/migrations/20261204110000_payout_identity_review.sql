-- ถอนเงิน: บันทึกครั้งเดียว (ข้อมูลรับเงิน + ยืนยันตัวตน) → แอดมินตรวจและอนุมัติก่อน จึงแจ้งถอนได้
--  • ที่อยู่แยกช่อง: ที่อยู่ / จังหวัด / อำเภอ-เขต / ตำบล-แขวง / รหัสไปรษณีย์ (address รวมเป็นข้อความเดียวไว้ให้แอดมินอ่าน)
--  • สถานะยืนยันตัวตน: pending → approved | rejected (แก้ข้อมูลสำคัญแล้วกลับเป็น pending)
--  • บังคับที่ฐานข้อมูล: ขอถอนไม่ได้ถ้ายังไม่ approved
--  • คริปโต (USDT) ถอนขั้นต่ำ 3,000 D (ที่ request_payout)
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

alter table public.author_payout_profiles
  add column if not exists address_line text,
  add column if not exists province text,
  add column if not exists district text,
  add column if not exists subdistrict text,
  add column if not exists postcode text,
  add column if not exists identity_status text
    check (identity_status in ('pending', 'approved', 'rejected')),
  add column if not exists identity_reviewed_at timestamptz,
  add column if not exists identity_reviewed_by uuid,
  add column if not exists identity_review_note text;

-- ข้อมูลที่ส่งไว้ก่อนมีขั้นตอนอนุมัติ: ถ้าครบแล้วให้เข้าคิวตรวจ (pending)
update public.author_payout_profiles p
set identity_status = 'pending'
where p.identity_status is null
  and p.identity_submitted_at is not null
  and public.payout_identity_complete(p.author_id);

-- ── บังคับอนุมัติก่อนขอถอน ──────────────────────────────────────────────
create or replace function public.tg_require_payout_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  st text;
begin
  if not public.payout_identity_complete(new.author_id) then
    raise exception 'PAYOUT_IDENTITY_REQUIRED';
  end if;
  select p.identity_status into st
  from public.author_payout_profiles p
  where p.author_id = new.author_id;
  if st = 'rejected' then
    raise exception 'PAYOUT_IDENTITY_REJECTED';
  end if;
  if st is distinct from 'approved' then
    raise exception 'PAYOUT_IDENTITY_PENDING';
  end if;
  return new;
end;
$$;

revoke all on function public.tg_require_payout_identity() from public, anon, authenticated, service_role;

-- ── คริปโตขั้นต่ำ 3,000 D (ต่อจากการเช็ก OTP เดิม) ──────────────────────
create or replace function public.request_payout(p_amount numeric, p_bank_document uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fresh_otp boolean;
  v_method text;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;

  select exists (
    select 1
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) as m(entry)
    where m.entry ->> 'method' in ('otp', 'magiclink')
      and (m.entry ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - 900
  ) into v_fresh_otp;

  if not coalesce(v_fresh_otp, false) then
    raise exception 'REAUTH_REQUIRED';
  end if;

  select pp.method into v_method
  from public.author_payout_profiles pp
  join public.authors a on a.id = pp.author_id
  where a.user_id = auth.uid();

  if v_method = 'crypto' and (p_amount is null or p_amount < 3000) then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  return public.request_payout_core(p_amount, p_bank_document, p_request);
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;

-- ── อ่านสถานะของตัวเอง ───────────────────────────────────────────────────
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
    'status', coalesce(p.identity_status, 'none'),
    'review_note', case when p.identity_status = 'rejected' then p.identity_review_note else null end,
    'legal_name', coalesce(p.legal_name, ''),
    'birth_date', p.birth_date,
    'phone', coalesce(p.phone, ''),
    'address', coalesce(p.address, ''),
    'address_line', coalesce(p.address_line, ''),
    'province', coalesce(p.province, ''),
    'district', coalesce(p.district, ''),
    'subdistrict', coalesce(p.subdistrict, ''),
    'postcode', coalesce(p.postcode, ''),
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

-- ── บันทึกครั้งเดียว: ข้อมูลรับเงิน + ยืนยันตัวตน (ธุรกรรมเดียว) ─────────────
drop function if exists public.writer_save_payout_identity(text, date, text, text, text[], text[]);

create or replace function public.writer_save_payout_settings(
  p_method text,
  p_currency text,
  p_bank_name text,
  p_account_name text,
  p_bank_account_number text,
  p_crypto_network text,
  p_crypto_address text,
  p_accept_terms boolean,
  p_legal_name text,
  p_birth_date date,
  p_phone text,
  p_address_line text,
  p_province text,
  p_district text,
  p_subdistrict text,
  p_postcode text,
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
  prev public.author_payout_profiles;
  p public.author_payout_profiles;
  uid_text text := auth.uid()::text;
  nm text := trim(coalesce(p_legal_name, ''));
  ph text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  line text := trim(coalesce(p_address_line, ''));
  prov text := trim(coalesce(p_province, ''));
  dist text := trim(coalesce(p_district, ''));
  subd text := trim(coalesce(p_subdistrict, ''));
  zip text := trim(coalesce(p_postcode, ''));
  ad text;
  idc text[];
  bbk text[];
  changed boolean;
  keep_approved boolean;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  select * into prev from public.author_payout_profiles where author_id = a.id for update;

  -- ตรวจข้อมูลยืนยันตัวตนก่อน (ข้อมูลรับเงินตรวจใน writer_upsert_payout_profile)
  if length(nm) not between 2 and 120 then raise exception 'INVALID_LEGAL_NAME'; end if;
  if p_birth_date is null or p_birth_date > current_date or p_birth_date < date '1900-01-01' then
    raise exception 'INVALID_BIRTH_DATE';
  end if;
  if ph !~ '^0[0-9]{8,9}$' then raise exception 'INVALID_PHONE'; end if;
  if length(line) not between 3 and 300
     or length(prov) not between 2 and 80
     or length(dist) not between 1 and 80
     or length(subd) not between 1 and 80
     or zip !~ '^[0-9]{5}$' then
    raise exception 'INVALID_ADDRESS';
  end if;
  ad := line || ' ' || subd || ' ' || dist || ' ' || prov || ' ' || zip;
  if length(ad) not between 10 and 500 then raise exception 'INVALID_ADDRESS'; end if;

  -- ข้อมูลรับเงิน (ตรวจ/บันทึกตามกติกาเดิม ในธุรกรรมเดียวกัน)
  perform public.writer_upsert_payout_profile(
    p_method, p_currency, p_bank_name, p_account_name, p_bank_account_number,
    p_crypto_network, p_crypto_address, p_accept_terms
  );

  select * into p from public.author_payout_profiles where author_id = a.id for update;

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

  -- แก้ข้อมูลสำคัญหลังอนุมัติ → ต้องให้แอดมินตรวจใหม่ · ไม่มีการแก้ → คงสถานะอนุมัติ
  changed := prev.author_id is null
    or prev.method is distinct from p.method
    or prev.bank_name is distinct from p.bank_name
    or prev.bank_account_name is distinct from p.bank_account_name
    or prev.bank_account_number is distinct from p.bank_account_number
    or prev.crypto_network is distinct from p.crypto_network
    or prev.crypto_address is distinct from p.crypto_address
    or prev.legal_name is distinct from nm
    or prev.birth_date is distinct from p_birth_date
    or prev.phone is distinct from ph
    or prev.address is distinct from ad
    or prev.id_card_paths is distinct from idc
    or prev.bank_book_paths is distinct from bbk;
  keep_approved := (not changed) and prev.identity_status = 'approved';

  update public.author_payout_profiles set
    legal_name = nm,
    birth_date = p_birth_date,
    phone = ph,
    address = ad,
    address_line = line,
    province = prov,
    district = dist,
    subdistrict = subd,
    postcode = zip,
    id_card_paths = idc,
    bank_book_paths = bbk,
    id_card_path = idc[1],
    bank_book_path = bbk[1],
    identity_status = case when keep_approved then 'approved' else 'pending' end,
    identity_submitted_at = case when keep_approved then identity_submitted_at else now() end,
    identity_reviewed_at = case when keep_approved then identity_reviewed_at else null end,
    identity_reviewed_by = case when keep_approved then identity_reviewed_by else null end,
    identity_review_note = case when keep_approved then identity_review_note else null end,
    updated_at = now()
  where author_id = a.id;

  return public.writer_get_payout_identity();
end;
$$;

revoke all on function public.writer_save_payout_settings(
  text, text, text, text, text, text, text, boolean,
  text, date, text, text, text, text, text, text, text[], text[]
) from public, anon;
grant execute on function public.writer_save_payout_settings(
  text, text, text, text, text, text, text, boolean,
  text, date, text, text, text, text, text, text, text[], text[]
) to authenticated;

-- ── แอดมินการเงิน ────────────────────────────────────────────────────────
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
    'status', coalesce(p.identity_status, 'none'),
    'legal_name', p.legal_name,
    'birth_date', p.birth_date,
    'phone', p.phone,
    'address', p.address,
    'address_line', p.address_line,
    'province', p.province,
    'district', p.district,
    'subdistrict', p.subdistrict,
    'postcode', p.postcode,
    'id_card_paths', to_jsonb(p.id_card_paths),
    'bank_book_paths', to_jsonb(p.bank_book_paths),
    'submitted_at', p.identity_submitted_at,
    'reviewed_at', p.identity_reviewed_at,
    'review_note', p.identity_review_note,
    'complete', public.payout_identity_complete(p_author),
    'payout_method', p.method,
    'payout_currency', p.currency
  );
end;
$$;

revoke all on function public.admin_author_identity(uuid) from public, anon;
grant execute on function public.admin_author_identity(uuid) to authenticated;

-- อนุมัติ / ไม่อนุมัติ การยืนยันตัวตน (ไม่อนุมัติต้องมีเหตุผล)
create or replace function public.admin_review_payout_identity(
  p_author uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.author_payout_profiles;
  note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_admin('finance') then raise exception 'FORBIDDEN'; end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'INVALID_STATUS';
  end if;
  if p_decision = 'rejected' and (note is null or length(note) not between 5 and 1000) then
    raise exception 'NOTE_REQUIRED';
  end if;
  if note is not null and length(note) > 1000 then raise exception 'NOTE_REQUIRED'; end if;

  select * into p from public.author_payout_profiles where author_id = p_author for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.payout_identity_complete(p_author) then raise exception 'INVALID_STATUS'; end if;

  update public.author_payout_profiles
  set identity_status = p_decision,
      identity_reviewed_at = now(),
      identity_reviewed_by = auth.uid(),
      identity_review_note = note,
      updated_at = now()
  where author_id = p_author
  returning * into p;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(), 'ADMIN_REVIEW_PAYOUT_IDENTITY', 'author_payout_profiles', p_author::text,
    jsonb_build_object('decision', p_decision, 'note', note)
  );

  return jsonb_build_object(
    'author_id', p_author,
    'status', p.identity_status,
    'reviewed_at', p.identity_reviewed_at
  );
end;
$$;

revoke all on function public.admin_review_payout_identity(uuid, text, text) from public, anon;
grant execute on function public.admin_review_payout_identity(uuid, text, text) to authenticated;

-- คิวยืนยันตัวตน (เรียงตามเวลาที่ส่ง)
create or replace function public.admin_list_payout_identities(p_status text default 'pending')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('finance') then raise exception 'FORBIDDEN'; end if;
  return coalesce((
    select jsonb_agg(row_json order by submitted_at asc nulls last)
    from (
      select
        p.identity_submitted_at as submitted_at,
        jsonb_build_object(
          'author_id', a.id,
          'display_name', a.display_name,
          'legal_name', p.legal_name,
          'status', coalesce(p.identity_status, 'none'),
          'submitted_at', p.identity_submitted_at
        ) as row_json
      from public.author_payout_profiles p
      join public.authors a on a.id = p.author_id
      where p.identity_status is not null
        and (p_status is null or p_status = 'all' or p.identity_status = p_status)
      order by p.identity_submitted_at asc nulls last
      limit 200
    ) q
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_payout_identities(text) from public, anon;
grant execute on function public.admin_list_payout_identities(text) to authenticated;
