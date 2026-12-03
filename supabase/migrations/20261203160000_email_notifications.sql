-- ระบบเมลแจ้งเหตุการณ์: คิว + บันทึกการส่ง + ตั้งค่าเปิด/ปิดรายประเภท
-- - email_log เป็นทั้งคิวส่งและประวัติ (queued → sending → sent / failed / skipped)
-- - email_notification_types: ประเภทที่ locked = ฟังก์ชันหลัก บังคับเปิด (constraint ที่ฐานข้อมูล ปิดไม่ได้แม้เรียกตรง)
-- - ทริกเกอร์เข้าคิวเมื่อสถานะของถอนเงิน / Creator / ชำระเงิน / สลิป เปลี่ยน (พังแล้วไม่ทำให้รายการหลักล้ม)
-- - ตัวส่งจริงคือ api/email-worker (ยังไม่ได้ตั้ง cron) เรียก email_claim_batch / email_mark_result ด้วย service_role
-- - ไม่เก็บรหัส OTP / token / ลิงก์ใดๆ ใน log
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

-- ── 1. ประเภทเมล ────────────────────────────────────────────────────────────
create table if not exists public.email_notification_types (
  key text primary key,
  label text not null,
  description text not null default '',
  category text not null check (category in ('auth', 'payout', 'topup', 'creator', 'free_coin')),
  enabled boolean not null default true,
  locked boolean not null default false,
  sort integer not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  -- ประเภทที่ล็อกต้องเปิดเสมอ
  constraint email_type_locked_enabled check (not locked or enabled)
);

insert into public.email_notification_types (key, label, description, category, locked, sort) values
  ('auth.signup',           'ยืนยันอีเมลตอนสมัคร',        'รหัส 6 หลักยืนยันอีเมล',                   'auth',      true,  10),
  ('auth.magiclink',        'รหัสเข้าสู่ระบบ / OTP',      'รหัส OTP เช่น ยืนยันก่อนถอนเงิน',           'auth',      true,  11),
  ('auth.recovery',         'รีเซ็ตรหัสผ่าน',            'ลิงก์ตั้งรหัสผ่านใหม่',                      'auth',      true,  12),
  ('auth.email_change',     'ยืนยันการเปลี่ยนอีเมล',      'รหัสยืนยันอีเมลใหม่',                       'auth',      true,  13),
  ('auth.reauthentication', 'ยืนยันตัวตนก่อนทำรายการ',    'รหัสยืนยันตัวตนก่อนทำรายการสำคัญ',          'auth',      true,  14),
  ('auth.invite',           'คำเชิญเข้าใช้งาน',           'ลิงก์เชิญตั้งรหัสผ่าน',                      'auth',      true,  15),
  ('payout.requested',      'ได้รับคำขอถอน Diamond',      'แจ้ง Creator ว่าระบบได้รับคำขอถอนแล้ว',      'payout',    true,  20),
  ('payout.approved',       'อนุมัติคำขอถอน',            'แจ้ง Creator ว่าคำขอถอนได้รับอนุมัติ',        'payout',    true,  21),
  ('payout.rejected',       'ปฏิเสธคำขอถอน',            'แจ้ง Creator ว่าคำขอถอนถูกปฏิเสธ พร้อมเหตุผล', 'payout',    true,  22),
  ('payout.paid',           'โอนเงินถอนแล้ว',            'แจ้ง Creator ว่าโอนเงินแล้ว',                'payout',    true,  23),
  ('topup.receipt',         'ใบเสร็จเติมเงินสำเร็จ',      'แจ้งผู้ใช้ว่าเติม Gold สำเร็จ',              'topup',     true,  30),
  ('topup.slip_reviewed',   'ตรวจสลิปเติมเงินแล้ว',       'แจ้งผู้ใช้ว่าทีมงานตรวจสลิปที่แนบแล้ว',       'topup',     false, 31),
  ('creator.approved',      'Creator ผ่านการอนุมัติ',     'แจ้งผู้สมัครว่าได้รับอนุมัติเป็น Creator',    'creator',   true,  40),
  ('creator.rejected',      'Creator ไม่ผ่านการอนุมัติ',   'แจ้งผู้สมัครว่าไม่ผ่านการอนุมัติ',            'creator',   true,  41),
  ('free_coin.expiring',    'เหรียญฟรีใกล้หมดอายุ',       'เตือนล่วงหน้า 24 ชั่วโมงก่อนเหรียญฟรีหมดอายุ', 'free_coin', false, 50)
on conflict (key) do update set
  label = excluded.label,
  description = excluded.description,
  category = excluded.category,
  locked = excluded.locked,
  sort = excluded.sort,
  -- ไม่ทับค่าที่แอดมินตั้งไว้ ยกเว้นประเภทที่ล็อกต้องเปิดเสมอ
  enabled = public.email_notification_types.enabled or excluded.locked;

alter table public.email_notification_types enable row level security;
revoke all on public.email_notification_types from public, anon, authenticated;

-- ── 2. คิว + ประวัติ ───────────────────────────────────────────────────────
create table if not exists public.email_log (
  id uuid primary key default gen_random_uuid(),
  type_key text not null references public.email_notification_types(key),
  user_id uuid references public.profiles(id),
  recipient_email text not null,
  recipient_name text not null default '',
  subject text not null default '',
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text not null default '',
  dedupe_key text unique,
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists email_log_created on public.email_log (created_at desc);
create index if not exists email_log_queue on public.email_log (status, next_attempt_at);
create index if not exists email_log_type_created on public.email_log (type_key, created_at desc);

alter table public.email_log enable row level security;
revoke all on public.email_log from public, anon, authenticated;

-- ── 3. helper ภายใน (ไม่เปิดให้ role ใดเรียกตรง) ──────────────────────────────
create or replace function public.enqueue_email(
  p_type text,
  p_user uuid,
  p_payload jsonb default '{}'::jsonb,
  p_dedupe text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.email_notification_types;
  mail text;
  nm text;
  new_id uuid;
begin
  select * into t from public.email_notification_types where key = p_type;
  if not found then raise exception 'UNKNOWN_EMAIL_TYPE'; end if;

  select u.email, coalesce(p.display_name, '')
  into mail, nm
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = p_user;
  if mail is null or length(trim(mail)) = 0 then return null; end if;

  insert into public.email_log (type_key, user_id, recipient_email, recipient_name, payload, status, last_error, dedupe_key)
  values (
    p_type,
    p_user,
    mail,
    nm,
    coalesce(p_payload, '{}'::jsonb),
    case when t.enabled or t.locked then 'queued' else 'skipped' end,
    case when t.enabled or t.locked then '' else 'ปิดการส่งประเภทนี้ไว้' end,
    p_dedupe
  )
  on conflict (dedupe_key) do nothing
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.enqueue_email(text, uuid, jsonb, text) from public, anon, authenticated, service_role;

-- ── 4. ทริกเกอร์เข้าคิว ─────────────────────────────────────────────────────
-- ห่อด้วย exception: ถ้าเข้าคิวไม่สำเร็จ ต้องไม่ทำให้การอนุมัติถอนเงิน/ชำระเงิน ฯลฯ ล้ม

create or replace function public.tg_email_payout()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  begin
    select a.user_id into uid from public.authors a where a.id = new.author_id;
    if uid is null then return new; end if;

    if tg_op = 'INSERT' then
      perform public.enqueue_email(
        'payout.requested', uid,
        jsonb_build_object('payout_id', new.id, 'amount', new.amount),
        'payout.requested:' || new.id::text
      );
    elsif new.status in ('approved', 'rejected', 'paid') then
      perform public.enqueue_email(
        'payout.' || new.status::text, uid,
        jsonb_build_object(
          'payout_id', new.id,
          'amount', new.amount,
          -- หมายเหตุใส่เฉพาะกรณีปฏิเสธ (เหตุผลที่ผู้ขอควรรู้)
          'note', case when new.status = 'rejected' then coalesce(new.admin_notes, '') else '' end,
          'paid_at', new.paid_at
        ),
        'payout.' || new.status::text || ':' || new.id::text
      );
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;

revoke all on function public.tg_email_payout() from public, anon, authenticated, service_role;

drop trigger if exists email_payout_ins on public.payout_requests;
create trigger email_payout_ins
  after insert on public.payout_requests
  for each row execute function public.tg_email_payout();

drop trigger if exists email_payout_upd on public.payout_requests;
create trigger email_payout_upd
  after update of status on public.payout_requests
  for each row when (old.status is distinct from new.status)
  execute function public.tg_email_payout();

create or replace function public.tg_email_creator()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.enqueue_email(
      'creator.' || new.status::text, new.user_id,
      jsonb_build_object('display_name', new.display_name),
      -- เปลี่ยนสถานะได้หลายรอบ (เช่น ระงับแล้วอนุมัติใหม่) จึงใส่เวลาเข้า key
      'creator.' || new.status::text || ':' || new.id::text || ':' || floor(extract(epoch from now()))::bigint::text
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;

revoke all on function public.tg_email_creator() from public, anon, authenticated, service_role;

drop trigger if exists email_creator_status on public.authors;
create trigger email_creator_status
  after update of status on public.authors
  for each row when (old.status is distinct from new.status and new.status in ('approved', 'rejected'))
  execute function public.tg_email_creator();

create or replace function public.tg_email_topup_receipt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.enqueue_email(
      'topup.receipt', new.user_id,
      jsonb_build_object(
        'payment_id', new.id,
        'amount_thb', new.amount_thb,
        'coins', new.coins,
        'bonus_coins', new.bonus_coins,
        'charge_id', coalesce(new.provider_charge_id, ''),
        'completed_at', new.completed_at
      ),
      'topup.receipt:' || new.id::text
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;

revoke all on function public.tg_email_topup_receipt() from public, anon, authenticated, service_role;

drop trigger if exists email_topup_receipt on public.gateway_payments;
create trigger email_topup_receipt
  after update of status on public.gateway_payments
  for each row when (new.status = 'successful' and old.status is distinct from 'successful')
  execute function public.tg_email_topup_receipt();

create or replace function public.tg_email_slip_reviewed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.enqueue_email(
      'topup.slip_reviewed', new.user_id,
      jsonb_build_object('slip_id', new.id, 'payment_id', new.payment_id),
      'topup.slip_reviewed:' || new.id::text
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;

revoke all on function public.tg_email_slip_reviewed() from public, anon, authenticated, service_role;

drop trigger if exists email_slip_reviewed on public.topup_slips;
create trigger email_slip_reviewed
  after update of status on public.topup_slips
  for each row when (new.status = 'reviewed' and old.status is distinct from 'reviewed')
  execute function public.tg_email_slip_reviewed();

-- ── 5. เตือนเหรียญฟรีใกล้หมดอายุ (เรียกโดย worker ทุกรอบ) ───────────────────────
create or replace function public.enqueue_free_coin_expiring(p_hours integer default 24)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
  hrs integer := least(greatest(coalesce(p_hours, 24), 1), 24 * 30);
  qid uuid;
begin
  for r in
    select l.user_id, sum(l.remaining) as total, min(l.expires_at) as nearest
    from public.free_coin_lots l
    where l.remaining > 0
      and l.expires_at > now()
      and l.expires_at <= now() + make_interval(hours => hrs)
    group by l.user_id
  loop
    qid := public.enqueue_email(
      'free_coin.expiring', r.user_id,
      jsonb_build_object('amount', r.total, 'expires_at', r.nearest),
      -- หนึ่งผู้ใช้ต่อหนึ่งวันหมดอายุ ส่งครั้งเดียว
      'free_coin.expiring:' || r.user_id::text || ':' || to_char(r.nearest at time zone 'UTC', 'YYYYMMDD')
    );
    if qid is not null then n := n + 1; end if;
  end loop;
  return n;
end;
$$;

revoke all on function public.enqueue_free_coin_expiring(integer) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_free_coin_expiring(integer) to service_role;

-- ── 6. ตัวส่ง (service_role เท่านั้น) ──────────────────────────────────────────
create or replace function public.email_claim_batch(p_limit integer default 15)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 15), 1), 50);
  rows jsonb;
begin
  -- งานที่ค้างสถานะ sending เกิน 10 นาที (worker ตายกลางคัน) → กลับเข้าคิว
  update public.email_log
  set status = 'queued', last_error = 'ค้างระหว่างส่ง ลองใหม่'
  where status = 'sending' and next_attempt_at < now() - interval '10 minutes';

  -- แอดมินปิดประเภทนี้หลังเข้าคิวแล้ว → ข้าม (ประเภทที่ล็อกข้ามไม่ได้)
  update public.email_log e
  set status = 'skipped', last_error = 'ปิดการส่งประเภทนี้ไว้'
  from public.email_notification_types t
  where t.key = e.type_key and e.status = 'queued' and not t.enabled and not t.locked;

  with picked as (
    select id from public.email_log
    where status = 'queued' and next_attempt_at <= now()
    order by created_at
    limit lim
    for update skip locked
  ),
  upd as (
    update public.email_log e
    set status = 'sending', attempts = e.attempts + 1, next_attempt_at = now()
    from picked
    where e.id = picked.id
    returning e.id, e.type_key, e.recipient_email, e.recipient_name, e.payload, e.attempts
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', upd.id,
    'type_key', upd.type_key,
    'email', upd.recipient_email,
    'name', upd.recipient_name,
    'payload', upd.payload,
    'attempts', upd.attempts
  )), '[]'::jsonb) into rows from upd;

  return rows;
end;
$$;

revoke all on function public.email_claim_batch(integer) from public, anon, authenticated, service_role;
grant execute on function public.email_claim_batch(integer) to service_role;

create or replace function public.email_mark_result(
  p_id uuid,
  p_ok boolean,
  p_subject text default '',
  p_error text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(p_ok, false) then
    update public.email_log
    set status = 'sent', sent_at = now(), subject = left(coalesce(p_subject, ''), 200), last_error = ''
    where id = p_id and status = 'sending';
  else
    update public.email_log
    set subject = coalesce(nullif(left(coalesce(p_subject, ''), 200), ''), subject),
        last_error = left(coalesce(p_error, ''), 300),
        status = case when attempts >= 3 then 'failed' else 'queued' end,
        next_attempt_at = now() + (attempts * interval '5 minutes')
    where id = p_id and status = 'sending';
  end if;
end;
$$;

revoke all on function public.email_mark_result(uuid, boolean, text, text) from public, anon, authenticated, service_role;
grant execute on function public.email_mark_result(uuid, boolean, text, text) to service_role;

-- บันทึกเมลที่ส่งทันที (เมลยืนยันตัวตนจาก Send Email Hook) — ไม่รับ/ไม่เก็บ token
create or replace function public.email_record_direct(
  p_type text,
  p_email text,
  p_user uuid,
  p_subject text,
  p_ok boolean,
  p_error text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  nm text;
  new_id uuid;
begin
  if not exists (select 1 from public.email_notification_types where key = p_type) then
    raise exception 'UNKNOWN_EMAIL_TYPE';
  end if;

  select p.id, coalesce(p.display_name, '') into uid, nm from public.profiles p where p.id = p_user;

  insert into public.email_log (type_key, user_id, recipient_email, recipient_name, subject, status, attempts, last_error, sent_at)
  values (
    p_type,
    uid,
    left(coalesce(p_email, ''), 320),
    coalesce(nm, ''),
    left(coalesce(p_subject, ''), 200),
    case when coalesce(p_ok, false) then 'sent' else 'failed' end,
    1,
    left(coalesce(p_error, ''), 300),
    case when coalesce(p_ok, false) then now() end
  )
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.email_record_direct(text, text, uuid, text, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.email_record_direct(text, text, uuid, text, boolean, text) to service_role;

-- ── 7. แอดมิน ───────────────────────────────────────────────────────────────
create or replace function public.admin_email_summary(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s jsonb;
  by_type jsonb;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select jsonb_build_object(
    'total', count(*),
    'sent', count(*) filter (where e.status = 'sent'),
    'failed', count(*) filter (where e.status = 'failed'),
    'queued', count(*) filter (where e.status in ('queued', 'sending')),
    'skipped', count(*) filter (where e.status = 'skipped'),
    'unique_recipients', count(distinct lower(e.recipient_email))
  ) into s
  from public.email_log e
  where (p_from is null or e.created_at >= p_from)
    and (p_to is null or e.created_at < p_to);

  select coalesce(jsonb_agg(to_jsonb(x) order by x.total desc), '[]'::jsonb) into by_type
  from (
    select
      e.type_key,
      t.label,
      count(*) as total,
      count(*) filter (where e.status = 'sent') as sent,
      count(*) filter (where e.status = 'failed') as failed,
      count(*) filter (where e.status = 'skipped') as skipped
    from public.email_log e
    join public.email_notification_types t on t.key = e.type_key
    where (p_from is null or e.created_at >= p_from)
      and (p_to is null or e.created_at < p_to)
    group by e.type_key, t.label
  ) x;

  return s || jsonb_build_object('by_type', by_type);
end;
$$;

revoke all on function public.admin_email_summary(timestamptz, timestamptz) from public, anon, service_role;
grant execute on function public.admin_email_summary(timestamptz, timestamptz) to authenticated;

create or replace function public.admin_list_email_log(
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_type text default null,
  p_status text default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  off integer := greatest(coalesce(p_offset, 0), 0);
  q text := nullif(trim(coalesce(p_search, '')), '');
  ty text := nullif(trim(coalesce(p_type, '')), '');
  st text := nullif(trim(coalesce(p_status, '')), '');
  rows jsonb;
  total bigint;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select
    coalesce(jsonb_agg(to_jsonb(r) - 'total_count' order by r.created_at desc), '[]'::jsonb),
    coalesce(max(r.total_count), 0)
  into rows, total
  from (
    select
      e.id::text as id,
      e.type_key,
      t.label as type_label,
      coalesce(e.user_id::text, '') as user_id,
      e.recipient_email,
      e.recipient_name,
      e.subject,
      e.status,
      e.attempts,
      e.last_error,
      e.created_at,
      e.sent_at,
      count(*) over () as total_count
    from public.email_log e
    join public.email_notification_types t on t.key = e.type_key
    where (p_from is null or e.created_at >= p_from)
      and (p_to is null or e.created_at < p_to)
      and (ty is null or e.type_key = ty)
      and (st is null or e.status = st)
      and (q is null or e.recipient_email ilike '%' || q || '%' or e.recipient_name ilike '%' || q || '%')
    order by e.created_at desc
    limit lim offset off
  ) r;

  return jsonb_build_object('total', total, 'rows', rows);
end;
$$;

revoke all on function public.admin_list_email_log(timestamptz, timestamptz, text, text, text, integer, integer) from public, anon, service_role;
grant execute on function public.admin_list_email_log(timestamptz, timestamptz, text, text, text, integer, integer) to authenticated;

create or replace function public.admin_list_email_types()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rows jsonb;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.sort, t.key), '[]'::jsonb) into rows
  from (
    select key, label, description, category, enabled, locked, sort, updated_at
    from public.email_notification_types
  ) t;

  return rows;
end;
$$;

revoke all on function public.admin_list_email_types() from public, anon, service_role;
grant execute on function public.admin_list_email_types() to authenticated;

create or replace function public.admin_set_email_type_enabled(p_key text, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.email_notification_types;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select * into t from public.email_notification_types where key = p_key for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if t.locked and not coalesce(p_enabled, false) then raise exception 'LOCKED_TYPE'; end if;

  update public.email_notification_types
  set enabled = coalesce(p_enabled, false), updated_at = now(), updated_by = auth.uid()
  where key = p_key;
end;
$$;

revoke all on function public.admin_set_email_type_enabled(text, boolean) from public, anon, service_role;
grant execute on function public.admin_set_email_type_enabled(text, boolean) to authenticated;

-- ส่งซ้ำเมลที่ล้มเหลว (เข้าคิวใหม่ ให้ worker รอบถัดไปส่ง)
create or replace function public.admin_retry_email(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  update public.email_log
  set status = 'queued', attempts = 0, last_error = '', next_attempt_at = now()
  where id = p_id and status = 'failed' and type_key not like 'auth.%';
  if not found then raise exception 'NOT_FOUND'; end if;
end;
$$;

revoke all on function public.admin_retry_email(uuid) from public, anon, service_role;
grant execute on function public.admin_retry_email(uuid) to authenticated;

notify pgrst, 'reload schema';
