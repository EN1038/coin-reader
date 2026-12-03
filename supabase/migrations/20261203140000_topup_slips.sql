-- สลิปโอนเงินเติม Gold (PromptPay): ผู้ใช้แนบสลิปเป็นหลักฐาน เผื่อจ่ายแล้วเหรียญไม่เข้า / webhook ล้มเหลว
-- ไฟล์อยู่ใน bucket ส่วนตัว topup-slips (โฟลเดอร์ = user id) ผู้ใช้เห็นเฉพาะของตัวเอง แอดมินการเงินเห็นทั้งหมด
-- สลิปไม่ได้ทำให้ Gold เข้าอัตโนมัติ เป็นแค่หลักฐานให้แอดมินตรวจย้อนหลัง
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('topup-slips', 'topup-slips', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists topup_slips_owner_insert on storage.objects;
create policy topup_slips_owner_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'topup-slips'
    and (storage.foldername(name))[1] = auth.uid()::text
    and name !~ '\.\.'
  );

drop policy if exists topup_slips_read on storage.objects;
create policy topup_slips_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'topup-slips'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin('finance')
      or public.is_admin()
    )
  );

create table if not exists public.topup_slips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  payment_id uuid references public.gateway_payments(id),
  storage_path text not null unique,
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'new' check (status in ('new', 'reviewed')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists topup_slips_status_created on public.topup_slips (status, created_at desc);
create index if not exists topup_slips_payment on public.topup_slips (payment_id);
create index if not exists topup_slips_user_created on public.topup_slips (user_id, created_at desc);

alter table public.topup_slips enable row level security;

drop policy if exists topup_slips_select on public.topup_slips;
create policy topup_slips_select on public.topup_slips
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin('finance') or public.is_admin());

revoke all on public.topup_slips from public, anon, authenticated;
grant select on public.topup_slips to authenticated;

-- ผู้ใช้ส่งสลิป: ไฟล์ต้องอัปโหลดขึ้น bucket แล้ว (โฟลเดอร์ตัวเอง) และผูกกับรายการชำระของตัวเอง
create or replace function public.submit_topup_slip(p_payment uuid, p_path text, p_note text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_id uuid;
  v_note text := left(trim(coalesce(p_note, '')), 500);
begin
  if uid is null then raise exception 'LOGIN_REQUIRED'; end if;
  if p_payment is null or coalesce(p_path, '') = '' then raise exception 'INVALID_INPUT'; end if;
  if p_path like '%..%' or split_part(p_path, '/', 1) <> uid::text then raise exception 'INVALID_INPUT'; end if;

  perform 1 from public.gateway_payments where id = p_payment and user_id = uid;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;

  perform 1 from storage.objects where bucket_id = 'topup-slips' and name = p_path;
  if not found then raise exception 'UPLOAD_MISSING'; end if;

  -- ส่งซ้ำไฟล์เดิม (retry) → คืน id เดิม
  select id into v_id from public.topup_slips where storage_path = p_path and user_id = uid;
  if found then return v_id; end if;

  if (select count(*) from public.topup_slips where payment_id = p_payment) >= 5 then
    raise exception 'TOO_MANY_SLIPS';
  end if;
  if (select count(*) from public.topup_slips where user_id = uid and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'TOO_MANY_SLIPS';
  end if;

  insert into public.topup_slips (user_id, payment_id, storage_path, note)
  values (uid, p_payment, p_path, v_note)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.submit_topup_slip(uuid, text, text) from public, anon, service_role;
grant execute on function public.submit_topup_slip(uuid, text, text) to authenticated;

-- แอดมินการเงิน: รายการสลิป (ใหม่ก่อน) พร้อมสถานะรายการชำระเพื่อตรวจว่า Gold เข้าหรือยัง
create or replace function public.admin_list_topup_slips(p_status text default null, p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  rows jsonb;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) into rows
  from (
    select
      s.id::text as id,
      s.user_id::text as user_id,
      coalesce(p.email, '') as email,
      coalesce(p.display_name, '') as display_name,
      s.payment_id::text as payment_id,
      coalesce(gp.provider_charge_id, '') as charge_id,
      coalesce(gp.status, '') as payment_status,
      coalesce(gp.amount_thb, 0) as amount_thb,
      coalesce(gp.coins, 0) + coalesce(gp.bonus_coins, 0) as coins,
      coalesce(cp.name, '') as pack_name,
      s.storage_path,
      s.note,
      s.status,
      s.created_at,
      s.reviewed_at
    from public.topup_slips s
    left join public.profiles p on p.id = s.user_id
    left join public.gateway_payments gp on gp.id = s.payment_id
    left join public.coin_packs cp on cp.id = gp.pack_id
    where p_status is null or p_status = '' or s.status = p_status
    order by (s.status = 'new') desc, s.created_at desc
    limit lim
  ) r;

  return rows;
end;
$$;

revoke all on function public.admin_list_topup_slips(text, integer) from public, anon, service_role;
grant execute on function public.admin_list_topup_slips(text, integer) to authenticated;

create or replace function public.admin_review_topup_slip(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  update public.topup_slips
  set status = 'reviewed', reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id and status = 'new';
  if not found then
    perform 1 from public.topup_slips where id = p_id;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;
end;
$$;

revoke all on function public.admin_review_topup_slip(uuid) from public, anon, service_role;
grant execute on function public.admin_review_topup_slip(uuid) to authenticated;

notify pgrst, 'reload schema';
