-- LINE: ล็อกอินด้วย LINE + LINE OA (webhook / กล่องข้อความแอดมิน / เมนู) + ผูกอีเมลจริง
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)
-- ความลับของ LINE (channel secret / access token) อยู่ใน env ของ Vercel เท่านั้น ไม่เก็บใน DB

-- ── 0. อีเมลสำรองของบัญชีที่สมัครด้วย LINE ──────────────────────────────────
-- โดเมน .invalid ถูกสงวนไว้ตาม RFC 2606 จึงไม่มีวันส่งถึงใครจริง
create or replace function public.is_placeholder_email(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(coalesce(p_email, '')) like '%@line.invalid'
$$;

grant execute on function public.is_placeholder_email(text) to anon, authenticated, service_role;

-- ไม่เข้าคิวส่งเมลให้อีเมลสำรอง (ของเดิมไม่เช็ก)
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
  if mail is null or length(trim(mail)) = 0 or public.is_placeholder_email(mail) then return null; end if;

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

insert into public.email_notification_types (key, label, description, category, locked, sort) values
  ('auth.email_bind', 'ยืนยันอีเมลที่ผูกกับบัญชี LINE', 'รหัส 6 หลักยืนยันอีเมลจริงของบัญชีที่สมัครด้วย LINE', 'auth', true, 16)
on conflict (key) do update set
  label = excluded.label,
  description = excluded.description,
  category = excluded.category,
  locked = excluded.locked,
  sort = excluded.sort,
  enabled = public.email_notification_types.enabled or excluded.locked;

-- ── 1. ต้องมีอีเมลจริงก่อนถอนเงิน / สมัคร Creator (บังคับที่ฐานข้อมูล) ────────
create or replace function public.tg_require_real_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  mail text;
begin
  if tg_table_name = 'payout_requests' then
    select a.user_id into uid from public.authors a where a.id = new.author_id;
  else
    uid := new.user_id;
  end if;
  if uid is null then return new; end if;

  select u.email into mail from auth.users u where u.id = uid;
  if public.is_placeholder_email(mail) then
    raise exception 'REAL_EMAIL_REQUIRED';
  end if;
  return new;
end;
$$;

revoke all on function public.tg_require_real_email() from public, anon, authenticated, service_role;

drop trigger if exists require_real_email_payout on public.payout_requests;
create trigger require_real_email_payout
  before insert on public.payout_requests
  for each row execute function public.tg_require_real_email();

drop trigger if exists require_real_email_author_ins on public.authors;
create trigger require_real_email_author_ins
  before insert on public.authors
  for each row execute function public.tg_require_real_email();

-- ส่งใบสมัครที่ถูกปฏิเสธกลับเป็น pending ก็ต้องมีอีเมลจริงเช่นกัน
drop trigger if exists require_real_email_author_resubmit on public.authors;
create trigger require_real_email_author_resubmit
  before update of status on public.authors
  for each row
  when (new.status = 'pending' and old.status is distinct from 'pending')
  execute function public.tg_require_real_email();

-- ── 2. ผูกบัญชี LINE ───────────────────────────────────────────────────────
create table if not exists public.line_identities (
  line_user_id text primary key check (length(line_user_id) between 5 and 64),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  display_name text not null default '',
  linked_at timestamptz not null default now()
);

alter table public.line_identities enable row level security;
revoke all on public.line_identities from public, anon, authenticated;

-- ผู้ติดต่อ LINE OA (ทุกคนที่เพิ่มเพื่อน/ทักมา ไม่จำเป็นต้องมีบัญชีเว็บ)
create table if not exists public.line_contacts (
  line_user_id text primary key check (length(line_user_id) between 5 and 64),
  display_name text not null default '',
  picture_url text not null default '',
  followed boolean not null default true,
  user_id uuid references public.profiles(id) on delete set null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_ack_at timestamptz
);

create index if not exists line_contacts_user on public.line_contacts (user_id);

alter table public.line_contacts enable row level security;
revoke all on public.line_contacts from public, anon, authenticated;

-- ข้อความที่ผู้ใช้ส่งเข้า OA (เก็บเฉพาะข้อความตัวอักษร ส่วนรูป/ไฟล์ให้ดูใน LINE OA Manager)
create table if not exists public.line_support_messages (
  id uuid primary key default gen_random_uuid(),
  event_id text unique,
  line_user_id text not null references public.line_contacts(line_user_id) on delete cascade,
  kind text not null default 'text',
  body text not null default '' check (length(body) <= 2000),
  status text not null default 'new' check (status in ('new', 'handled')),
  auto_replied boolean not null default false,
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists line_support_messages_list on public.line_support_messages (status, created_at desc);
create index if not exists line_support_messages_user on public.line_support_messages (line_user_id, created_at desc);

alter table public.line_support_messages enable row level security;
revoke all on public.line_support_messages from public, anon, authenticated;

-- ── 3. ตั้งค่า (แถวเดียว) ───────────────────────────────────────────────────
create table if not exists public.line_settings (
  id boolean primary key default true check (id),
  login_enabled boolean not null default false,
  webhook_enabled boolean not null default false,
  oa_add_friend_url text not null default '',
  welcome_message text not null default E'ยินดีต้อนรับสู่ Stock Comic\nกดเมนูด้านล่างเพื่อเปิดเว็บ เติมเงิน หรือสอบถามทีมงานได้เลย',
  auto_ack_enabled boolean not null default true,
  ack_message text not null default 'ได้รับข้อความแล้ว ทีมงานจะตอบกลับในแชทนี้โดยเร็วที่สุด',
  inquiry_prompt text not null default E'พิมพ์ปัญหาหรือคำถามของคุณมาได้เลย พร้อมแจ้งอีเมลหรือชื่อที่ใช้สมัคร\nห้ามส่งรหัสผ่านหรือรหัส OTP ให้ใครรวมถึงทีมงาน',
  auto_replies jsonb not null default '[]'::jsonb,
  menu jsonb not null default '[
    {"label":"เปิดเว็บ","type":"uri","value":"/","color":"#2f6fed"},
    {"label":"เติมเงิน","type":"uri","value":"/wallet/topup","color":"#f59e0b"},
    {"label":"สอบถาม","type":"message","value":"สอบถามแอดมิน","color":"#10b981"}
  ]'::jsonb,
  menu_chat_bar_text text not null default 'เมนู',
  menu_bg text not null default '#14142b',
  rich_menu_id text not null default '',
  menu_synced_at timestamptz,
  -- เมนูแบบมีขั้นตอน: nodes = [{id, title, reply, options:[{label, next}]}] · next = id ของโหนดถัดไป หรือ 'human' (ส่งเข้ากล่องแอดมิน)
  guided_enabled boolean not null default false,
  flow_nodes jsonb not null default '[
    {"id":"root","title":"เมนูหลัก","reply":"ยินดีต้อนรับสู่ Stock Comic\nเลือกหัวข้อที่ต้องการได้เลยครับ","options":[
      {"label":"เติมเหรียญ","next":"topup"},
      {"label":"ถอนเงิน (นักเขียน)","next":"withdraw"},
      {"label":"เข้าสู่ระบบ/บัญชี","next":"account"},
      {"label":"ปัญหาอื่น ๆ","next":"human"}
    ]},
    {"id":"topup","title":"เติมเหรียญ","reply":"วิธีเติมเหรียญ: เข้าเมนูเติมเหรียญบนเว็บ เลือกแพ็กเกจแล้วชำระเงินตามขั้นตอนที่แสดงในหน้า\nถ้าเติมแล้วเหรียญยังไม่เข้า เลือกหัวข้อด้านล่างได้เลยครับ","options":[
      {"label":"เหรียญไม่เข้า","next":"topup_missing"}
    ]},
    {"id":"topup_missing","title":"เหรียญไม่เข้า","reply":"กรุณาตรวจสอบก่อน\n1) สถานะรายการในประวัติการเติมเหรียญ\n2) ชำระเงินสำเร็จแล้วหรือยัง\nถ้าตรวจแล้วยังไม่เข้า กดแจ้งทีมงานได้เลย ทีมงานจะตรวจสอบให้","options":[
      {"label":"แจ้งทีมงานตรวจสอบ","next":"human"}
    ]},
    {"id":"withdraw","title":"ถอนเงิน","reply":"การถอนเงินของนักเขียนต้องมีอีเมลจริงที่ยืนยันแล้ว และบันทึกช่องทางรับเงินให้ครบก่อนส่งคำขอ","options":[
      {"label":"ยังไม่มีอีเมลจริง","next":"email"}
    ]},
    {"id":"email","title":"ผูกอีเมลจริง","reply":"ไปที่ ตั้งค่า > LINE และอีเมล แล้วผูกอีเมลจริง ระบบจะส่งรหัส 6 หลักไปยืนยัน","options":[]},
    {"id":"account","title":"บัญชีและเข้าสู่ระบบ","reply":"เรื่องบัญชีและการเข้าสู่ระบบ เลือกหัวข้อด้านล่างได้เลยครับ","options":[
      {"label":"ลืมรหัสผ่าน","next":"forgot"},
      {"label":"เข้าด้วย LINE ไม่ได้","next":"human"}
    ]},
    {"id":"forgot","title":"ลืมรหัสผ่าน","reply":"กดลืมรหัสผ่านที่หน้าเข้าสู่ระบบ ระบบจะส่งลิงก์ไปที่อีเมลของบัญชี ถ้าไม่เจอให้ตรวจโฟลเดอร์สแปม","options":[]}
  ]'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

insert into public.line_settings (id) values (true) on conflict (id) do nothing;

alter table public.line_settings enable row level security;
revoke all on public.line_settings from public, anon, authenticated;

-- ── 4. ผูกอีเมลจริง (รหัสยืนยันของเราเอง ไม่พึ่ง secure-email-change ของ Supabase) ──
create table if not exists public.email_bind_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

alter table public.email_bind_requests enable row level security;
revoke all on public.email_bind_requests from public, anon, authenticated;

-- ── 5. RPC สาธารณะ / ผู้ใช้ ─────────────────────────────────────────────────
create or replace function public.line_public_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'login_enabled', s.login_enabled,
    'add_friend_url', s.oa_add_friend_url
  )
  from public.line_settings s
  where s.id
$$;

revoke all on function public.line_public_config() from public;
grant execute on function public.line_public_config() to anon, authenticated, service_role;

create or replace function public.my_line_identity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  mail text;
  li public.line_identities;
begin
  if uid is null then raise exception 'LOGIN_REQUIRED'; end if;
  select u.email into mail from auth.users u where u.id = uid;
  select * into li from public.line_identities where user_id = uid;
  return jsonb_build_object(
    'linked', found,
    'display_name', coalesce(li.display_name, ''),
    'linked_at', li.linked_at,
    'has_real_email', not public.is_placeholder_email(mail) and coalesce(length(mail), 0) > 0
  );
end;
$$;

revoke all on function public.my_line_identity() from public, anon;
grant execute on function public.my_line_identity() to authenticated;

create or replace function public.unlink_my_line()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  mail text;
begin
  if uid is null then raise exception 'LOGIN_REQUIRED'; end if;
  select u.email into mail from auth.users u where u.id = uid;
  -- บัญชีที่มีแต่ LINE ถ้าปลดแล้วจะเข้าบัญชีไม่ได้อีก
  if public.is_placeholder_email(mail) then raise exception 'REAL_EMAIL_REQUIRED'; end if;

  delete from public.line_identities where user_id = uid;
  update public.line_contacts set user_id = null where user_id = uid;
end;
$$;

revoke all on function public.unlink_my_line() from public, anon;
grant execute on function public.unlink_my_line() to authenticated;

-- ── 6. RPC สำหรับ API (service_role เท่านั้น) ───────────────────────────────
create or replace function public.line_find_user(p_line_user_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('user_id', i.user_id, 'email', u.email)
  from public.line_identities i
  join auth.users u on u.id = i.user_id
  where i.line_user_id = p_line_user_id
$$;

revoke all on function public.line_find_user(text) from public, anon, authenticated;
grant execute on function public.line_find_user(text) to service_role;

create or replace function public.line_link_identity(
  p_line_user_id text,
  p_user_id uuid,
  p_display_name text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing uuid;
begin
  select user_id into existing from public.line_identities where line_user_id = p_line_user_id;
  if existing is not null and existing <> p_user_id then raise exception 'LINE_ALREADY_LINKED'; end if;
  if existing is null and exists (select 1 from public.line_identities where user_id = p_user_id) then
    raise exception 'USER_ALREADY_HAS_LINE';
  end if;

  insert into public.line_identities (line_user_id, user_id, display_name)
  values (p_line_user_id, p_user_id, left(coalesce(p_display_name, ''), 120))
  on conflict (line_user_id) do update set display_name = excluded.display_name;

  update public.line_contacts set user_id = p_user_id where line_user_id = p_line_user_id;
end;
$$;

revoke all on function public.line_link_identity(text, uuid, text) from public, anon, authenticated;
grant execute on function public.line_link_identity(text, uuid, text) to service_role;

create or replace function public.line_get_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(s) - 'updated_by' from public.line_settings s where s.id
$$;

revoke all on function public.line_get_config() from public, anon, authenticated;
grant execute on function public.line_get_config() to service_role;

create or replace function public.line_upsert_contact(
  p_line_user_id text,
  p_display_name text default null,
  p_picture_url text default null,
  p_followed boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_new boolean;
  linked uuid;
begin
  select user_id into linked from public.line_identities where line_user_id = p_line_user_id;
  is_new := not exists (select 1 from public.line_contacts where line_user_id = p_line_user_id);

  insert into public.line_contacts (line_user_id, display_name, picture_url, followed, user_id)
  values (
    p_line_user_id,
    left(coalesce(p_display_name, ''), 120),
    left(coalesce(p_picture_url, ''), 500),
    coalesce(p_followed, true),
    linked
  )
  on conflict (line_user_id) do update set
    display_name = coalesce(nullif(left(coalesce(p_display_name, ''), 120), ''), public.line_contacts.display_name),
    picture_url = coalesce(nullif(left(coalesce(p_picture_url, ''), 500), ''), public.line_contacts.picture_url),
    followed = coalesce(p_followed, public.line_contacts.followed),
    user_id = coalesce(linked, public.line_contacts.user_id),
    last_seen_at = now();

  return jsonb_build_object('is_new', is_new);
end;
$$;

revoke all on function public.line_upsert_contact(text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.line_upsert_contact(text, text, text, boolean) to service_role;

-- บันทึกข้อความเข้ากล่อง คืน should_ack (ตอบรับอัตโนมัติ ไม่เกิน 1 ครั้ง / 30 นาที ต่อคน)
create or replace function public.line_insert_message(
  p_line_user_id text,
  p_event_id text,
  p_kind text,
  p_body text,
  p_auto_replied boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg public.line_settings;
  c public.line_contacts;
  new_id uuid;
  ack boolean := false;
begin
  select * into c from public.line_contacts where line_user_id = p_line_user_id for update;
  if not found then raise exception 'UNKNOWN_CONTACT'; end if;

  -- กันสแปม: เกิน 60 ข้อความ/ชั่วโมง ไม่เก็บเพิ่ม
  if (select count(*) from public.line_support_messages m
      where m.line_user_id = p_line_user_id and m.created_at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('stored', false, 'throttled', true, 'should_ack', false);
  end if;

  insert into public.line_support_messages (event_id, line_user_id, kind, body, status, auto_replied, handled_at)
  values (
    nullif(p_event_id, ''),
    p_line_user_id,
    left(coalesce(nullif(p_kind, ''), 'text'), 20),
    left(coalesce(p_body, ''), 2000),
    case when coalesce(p_auto_replied, false) then 'handled' else 'new' end,
    coalesce(p_auto_replied, false),
    case when coalesce(p_auto_replied, false) then now() end
  )
  on conflict (event_id) do nothing
  returning id into new_id;

  -- LINE ส่งซ้ำ (redelivery) → เก็บแล้ว ไม่ตอบซ้ำ
  if new_id is null then
    return jsonb_build_object('stored', false, 'duplicate', true, 'should_ack', false);
  end if;

  update public.line_contacts set last_seen_at = now() where line_user_id = p_line_user_id;

  if not coalesce(p_auto_replied, false) then
    select * into cfg from public.line_settings where id;
    if cfg.auto_ack_enabled and (c.last_ack_at is null or c.last_ack_at < now() - interval '30 minutes') then
      ack := true;
      update public.line_contacts set last_ack_at = now() where line_user_id = p_line_user_id;
    end if;
  end if;

  return jsonb_build_object('stored', true, 'id', new_id, 'should_ack', ack);
end;
$$;

revoke all on function public.line_insert_message(text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.line_insert_message(text, text, text, text, boolean) to service_role;

create or replace function public.line_set_rich_menu(p_rich_menu_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.line_settings
  set rich_menu_id = left(coalesce(p_rich_menu_id, ''), 80),
      menu_synced_at = case when coalesce(p_rich_menu_id, '') = '' then null else now() end
  where id
$$;

revoke all on function public.line_set_rich_menu(text) from public, anon, authenticated;
grant execute on function public.line_set_rich_menu(text) to service_role;

-- ── 6b. เมนูแบบมีขั้นตอน (ปุ่ม Quick Reply) ─────────────────────────────────
-- ทำให้ข้อความเทียบกันได้: ตัดช่องว่างซ้ำ + ตัวพิมพ์เล็ก (ภาษาไทยไม่มีตัวพิมพ์ใหญ่ แค่กันภาษาอังกฤษ)
create or replace function public.line_norm(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'))
$$;

grant execute on function public.line_norm(text) to anon, authenticated, service_role;

-- คำสั่งกลาง ห้ามใช้เป็นชื่อตัวเลือกในเมนู
create or replace function public.line_flow_reserved(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.line_norm(p) in ('เมนู', 'เมนูหลัก', 'คุยกับแอดมิน', 'พูดกับคน')
$$;

grant execute on function public.line_flow_reserved(text) to anon, authenticated, service_role;

-- โหนดที่ผู้ใช้อยู่ตอนนี้ (หมดอายุ 30 นาทีไม่มีกิจกรรม → กลับไปเมนูหลัก)
create table if not exists public.line_flow_states (
  line_user_id text primary key references public.line_contacts(line_user_id) on delete cascade,
  node_key text not null,
  expires_at timestamptz not null
);

alter table public.line_flow_states enable row level security;
revoke all on public.line_flow_states from public, anon, authenticated;

-- แสดงโหนด + จำตำแหน่งของผู้ใช้ (ไม่ตรวจ guided_enabled ที่นี่ ผู้เรียกตรวจแล้ว)
create or replace function public._line_flow_show(p_line_user_id text, p_node text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg public.line_settings;
  node jsonb;
  opt jsonb;
  labels jsonb := '[]'::jsonb;
begin
  select * into cfg from public.line_settings where id;

  select e.value into node from jsonb_array_elements(cfg.flow_nodes) as e(value) where e.value ->> 'id' = p_node limit 1;
  if node is null then
    select e.value into node from jsonb_array_elements(cfg.flow_nodes) as e(value) where e.value ->> 'id' = 'root' limit 1;
  end if;
  if node is null then return jsonb_build_object('action', 'none'); end if;

  for opt in select e.value from jsonb_array_elements(coalesce(node -> 'options', '[]'::jsonb)) as e(value) loop
    labels := labels || jsonb_build_array(opt ->> 'label');
  end loop;

  insert into public.line_flow_states (line_user_id, node_key, expires_at)
  values (p_line_user_id, node ->> 'id', now() + interval '30 minutes')
  on conflict (line_user_id) do update set node_key = excluded.node_key, expires_at = excluded.expires_at;

  return jsonb_build_object(
    'action', 'reply',
    'node', node ->> 'id',
    'reply', node ->> 'reply',
    'options', labels
  );
end;
$$;

revoke all on function public._line_flow_show(text, text) from public, anon, authenticated, service_role;

-- ตัดสินข้อความของผู้ใช้ในแชทบอทแบบมีขั้นตอน
-- action: none (ไม่ใช่คำสั่งของเมนู → ให้ไปทำงานต่อด้วยคีย์เวิร์ด/กล่องข้อความ) · reply (ตอบเมนูโหนดนี้) · human (ส่งเข้ากล่องแอดมิน)
create or replace function public.line_flow_step(p_line_user_id text, p_text text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg public.line_settings;
  t text := public.line_norm(p_text);
  cur text;
  node jsonb;
  opt jsonb;
  nxt text;
  hit boolean := false;
begin
  select * into cfg from public.line_settings where id;
  if not cfg.guided_enabled or t = '' then return jsonb_build_object('action', 'none'); end if;

  if t in ('เมนู', 'เมนูหลัก') then
    return public._line_flow_show(p_line_user_id, 'root');
  end if;
  if t in ('คุยกับแอดมิน', 'พูดกับคน') then
    delete from public.line_flow_states where line_user_id = p_line_user_id;
    return jsonb_build_object('action', 'human');
  end if;

  select fs.node_key into cur from public.line_flow_states fs
  where fs.line_user_id = p_line_user_id and fs.expires_at > now();

  select e.value into node from jsonb_array_elements(cfg.flow_nodes) as e(value)
  where e.value ->> 'id' = coalesce(cur, 'root') limit 1;
  if node is null then
    select e.value into node from jsonb_array_elements(cfg.flow_nodes) as e(value)
    where e.value ->> 'id' = 'root' limit 1;
  end if;
  if node is null then return jsonb_build_object('action', 'none'); end if;

  for opt in select e.value from jsonb_array_elements(coalesce(node -> 'options', '[]'::jsonb)) as e(value) loop
    if public.line_norm(opt ->> 'label') = t then
      hit := true;
      nxt := opt ->> 'next';
      exit;
    end if;
  end loop;
  if not hit then return jsonb_build_object('action', 'none'); end if;

  if nxt = 'human' then
    delete from public.line_flow_states where line_user_id = p_line_user_id;
    return jsonb_build_object('action', 'human');
  end if;
  return public._line_flow_show(p_line_user_id, nxt);
end;
$$;

revoke all on function public.line_flow_step(text, text) from public, anon, authenticated;
grant execute on function public.line_flow_step(text, text) to service_role;

-- ── 7. ผูกอีเมลจริง (service_role) ──────────────────────────────────────────
create or replace function public.email_bind_create(p_user uuid, p_email text, p_code_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur text;
  prev public.email_bind_requests;
  mail text := lower(trim(coalesce(p_email, '')));
begin
  select u.email into cur from auth.users u where u.id = p_user;
  if cur is null then raise exception 'LOGIN_REQUIRED'; end if;
  if not public.is_placeholder_email(cur) then raise exception 'NOT_LINE_ONLY'; end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(mail) > 254 or public.is_placeholder_email(mail) then
    raise exception 'INVALID_EMAIL';
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = mail) then raise exception 'EMAIL_TAKEN'; end if;

  select * into prev from public.email_bind_requests where user_id = p_user;
  if found and prev.created_at > now() - interval '60 seconds' then raise exception 'TOO_FREQUENT'; end if;

  insert into public.email_bind_requests (user_id, email, code_hash, attempts, created_at, expires_at)
  values (p_user, mail, p_code_hash, 0, now(), now() + interval '10 minutes')
  on conflict (user_id) do update set
    email = excluded.email,
    code_hash = excluded.code_hash,
    attempts = 0,
    created_at = now(),
    expires_at = excluded.expires_at;
end;
$$;

revoke all on function public.email_bind_create(uuid, text, text) from public, anon, authenticated;
grant execute on function public.email_bind_create(uuid, text, text) to service_role;

-- ถูก → คืนอีเมลที่ยืนยันแล้ว (แถวถูกลบ ใช้ซ้ำไม่ได้) · ผิด → นับครั้ง เกิน 5 ลบทิ้ง
create or replace function public.email_bind_verify(p_user uuid, p_code_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.email_bind_requests;
begin
  select * into r from public.email_bind_requests where user_id = p_user for update;
  if not found or r.expires_at < now() then
    delete from public.email_bind_requests where user_id = p_user;
    raise exception 'CODE_INVALID';
  end if;

  if r.code_hash <> p_code_hash then
    if r.attempts + 1 >= 5 then
      delete from public.email_bind_requests where user_id = p_user;
    else
      update public.email_bind_requests set attempts = attempts + 1 where user_id = p_user;
    end if;
    raise exception 'CODE_INVALID';
  end if;

  if exists (select 1 from auth.users u where lower(u.email) = lower(r.email) and u.id <> p_user) then
    delete from public.email_bind_requests where user_id = p_user;
    raise exception 'EMAIL_TAKEN';
  end if;

  delete from public.email_bind_requests where user_id = p_user;
  return r.email;
end;
$$;

revoke all on function public.email_bind_verify(uuid, text) from public, anon, authenticated;
grant execute on function public.email_bind_verify(uuid, text) to service_role;

-- ── 8. แอดมิน ───────────────────────────────────────────────────────────────
-- ดูกล่องข้อความ: แอดมินทุกระดับ · แก้ตั้งค่า/เมนู: superadmin เท่านั้น
create or replace function public.admin_line_can_manage()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin('superadmin')
$$;

revoke all on function public.admin_line_can_manage() from public, anon;
grant execute on function public.admin_line_can_manage() to authenticated;

create or replace function public.admin_line_get_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return (select to_jsonb(s) - 'updated_by' from public.line_settings s where s.id)
    || jsonb_build_object('can_manage', public.is_admin('superadmin'));
end;
$$;

revoke all on function public.admin_line_get_settings() from public, anon;
grant execute on function public.admin_line_get_settings() to authenticated;

create or replace function public.admin_line_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'new_messages', (select count(*) from public.line_support_messages where status = 'new'),
    'total_messages', (select count(*) from public.line_support_messages),
    'contacts', (select count(*) from public.line_contacts where followed),
    'linked_accounts', (select count(*) from public.line_identities)
  );
end;
$$;

revoke all on function public.admin_line_summary() from public, anon;
grant execute on function public.admin_line_summary() to authenticated;

create or replace function public.admin_line_save_settings(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb;
  ar jsonb;
  el jsonb;
  kw jsonb;
  k text;
  nd jsonb;
  s public.line_settings;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'INVALID_LINE_SETTINGS'; end if;

  if p_patch ? 'oa_add_friend_url'
     and p_patch ->> 'oa_add_friend_url' <> ''
     and (p_patch ->> 'oa_add_friend_url' !~ '^https://[^\s]+$' or length(p_patch ->> 'oa_add_friend_url') > 300) then
    raise exception 'INVALID_LINE_SETTINGS';
  end if;

  foreach k in array array['welcome_message', 'ack_message', 'inquiry_prompt'] loop
    if p_patch ? k and (length(coalesce(p_patch ->> k, '')) = 0 or length(p_patch ->> k) > 1000) then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
  end loop;

  if p_patch ? 'menu_chat_bar_text'
     and length(coalesce(p_patch ->> 'menu_chat_bar_text', '')) not between 1 and 14 then
    raise exception 'INVALID_LINE_SETTINGS';
  end if;

  if p_patch ? 'menu_bg' and coalesce(p_patch ->> 'menu_bg', '') !~ '^#[0-9a-fA-F]{6}$' then
    raise exception 'INVALID_LINE_SETTINGS';
  end if;

  if p_patch ? 'menu' then
    m := p_patch -> 'menu';
    if jsonb_typeof(m) <> 'array' or jsonb_array_length(m) not between 2 and 4 then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
    for el in select * from jsonb_array_elements(m) loop
      if jsonb_typeof(el) <> 'object'
         or length(coalesce(el ->> 'label', '')) not between 1 and 14
         or coalesce(el ->> 'type', '') not in ('uri', 'message')
         or coalesce(el ->> 'color', '') !~ '^#[0-9a-fA-F]{6}$'
         or length(coalesce(el ->> 'value', '')) not between 1 and 300 then
        raise exception 'INVALID_LINE_SETTINGS';
      end if;
      if el ->> 'type' = 'uri' and (el ->> 'value') !~ '^(/[^\s]*|https://[^\s]+)$' then
        raise exception 'INVALID_LINE_SETTINGS';
      end if;
    end loop;
  end if;

  if p_patch ? 'auto_replies' then
    ar := p_patch -> 'auto_replies';
    if jsonb_typeof(ar) <> 'array' or jsonb_array_length(ar) > 20 then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
    for el in select * from jsonb_array_elements(ar) loop
      kw := el -> 'keywords';
      if jsonb_typeof(el) <> 'object'
         or kw is null or jsonb_typeof(kw) <> 'array'
         or jsonb_array_length(kw) not between 1 and 10
         or length(coalesce(el ->> 'reply', '')) not between 1 and 1000 then
        raise exception 'INVALID_LINE_SETTINGS';
      end if;
      if exists (
        select 1 from jsonb_array_elements(kw) x
        where jsonb_typeof(x) <> 'string' or length(trim(x #>> '{}')) not between 1 and 40
      ) then
        raise exception 'INVALID_LINE_SETTINGS';
      end if;
    end loop;
  end if;

  if p_patch ? 'guided_enabled' and jsonb_typeof(p_patch -> 'guided_enabled') <> 'boolean' then
    raise exception 'INVALID_LINE_SETTINGS';
  end if;

  if p_patch ? 'flow_nodes' then
    nd := p_patch -> 'flow_nodes';
    if jsonb_typeof(nd) <> 'array' or jsonb_array_length(nd) not between 1 and 30 then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
    if exists (
      select 1 from jsonb_array_elements(nd) e
      where jsonb_typeof(e) <> 'object'
         or coalesce(e ->> 'id', '') !~ '^[a-z0-9_-]{1,32}$'
         or e ->> 'id' = 'human'
         or length(coalesce(e ->> 'reply', '')) not between 1 and 1000
         or case when jsonb_typeof(e -> 'options') = 'array'
              then jsonb_array_length(e -> 'options') > 10
              else true end
    ) then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
    if not exists (select 1 from jsonb_array_elements(nd) e where e ->> 'id' = 'root') then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
    if (select count(distinct e ->> 'id') from jsonb_array_elements(nd) e) <> jsonb_array_length(nd) then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
    if exists (
      select 1 from jsonb_array_elements(nd) e,
        lateral jsonb_array_elements(coalesce(e -> 'options', '[]'::jsonb)) o
      where jsonb_typeof(o) <> 'object'
         or length(public.line_norm(coalesce(o ->> 'label', ''))) not between 1 and 20
         or public.line_flow_reserved(o ->> 'label')
         or (coalesce(o ->> 'next', '') <> 'human'
             and not exists (select 1 from jsonb_array_elements(nd) x where x ->> 'id' = o ->> 'next'))
    ) then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
    if exists (
      select 1 from (
        select e ->> 'id' as nid, public.line_norm(o ->> 'label') as lbl
        from jsonb_array_elements(nd) e,
          lateral jsonb_array_elements(coalesce(e -> 'options', '[]'::jsonb)) o
      ) q
      group by q.nid, q.lbl
      having count(*) > 1
    ) then
      raise exception 'INVALID_LINE_SETTINGS';
    end if;
  end if;

  update public.line_settings set
    guided_enabled     = case when p_patch ? 'guided_enabled' then (p_patch ->> 'guided_enabled')::boolean else guided_enabled end,
    flow_nodes         = case when p_patch ? 'flow_nodes' then p_patch -> 'flow_nodes' else flow_nodes end,
    login_enabled      = case when p_patch ? 'login_enabled' then (p_patch ->> 'login_enabled')::boolean else login_enabled end,
    webhook_enabled    = case when p_patch ? 'webhook_enabled' then (p_patch ->> 'webhook_enabled')::boolean else webhook_enabled end,
    oa_add_friend_url  = case when p_patch ? 'oa_add_friend_url' then p_patch ->> 'oa_add_friend_url' else oa_add_friend_url end,
    welcome_message    = case when p_patch ? 'welcome_message' then p_patch ->> 'welcome_message' else welcome_message end,
    auto_ack_enabled   = case when p_patch ? 'auto_ack_enabled' then (p_patch ->> 'auto_ack_enabled')::boolean else auto_ack_enabled end,
    ack_message        = case when p_patch ? 'ack_message' then p_patch ->> 'ack_message' else ack_message end,
    inquiry_prompt     = case when p_patch ? 'inquiry_prompt' then p_patch ->> 'inquiry_prompt' else inquiry_prompt end,
    auto_replies       = case when p_patch ? 'auto_replies' then p_patch -> 'auto_replies' else auto_replies end,
    menu               = case when p_patch ? 'menu' then p_patch -> 'menu' else menu end,
    menu_chat_bar_text = case when p_patch ? 'menu_chat_bar_text' then p_patch ->> 'menu_chat_bar_text' else menu_chat_bar_text end,
    menu_bg            = case when p_patch ? 'menu_bg' then p_patch ->> 'menu_bg' else menu_bg end,
    updated_at = now(),
    updated_by = auth.uid()
  where id
  returning * into s;

  return to_jsonb(s) - 'updated_by';
end;
$$;

revoke all on function public.admin_line_save_settings(jsonb) from public, anon;
grant execute on function public.admin_line_save_settings(jsonb) to authenticated;

create or replace function public.admin_line_list_messages(
  p_status text default null,
  p_search text default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  off integer := greatest(coalesce(p_offset, 0), 0);
  q text := nullif(trim(coalesce(p_search, '')), '');
  total bigint;
  rows jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_status is not null and p_status not in ('new', 'handled') then raise exception 'INVALID_LINE_SETTINGS'; end if;

  select count(*) into total
  from public.line_support_messages m
  join public.line_contacts c on c.line_user_id = m.line_user_id
  left join public.profiles p on p.id = c.user_id
  where (p_status is null or m.status = p_status)
    and (q is null or m.body ilike '%' || q || '%' or c.display_name ilike '%' || q || '%' or p.display_name ilike '%' || q || '%');

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) into rows
  from (
    select
      m.id,
      m.kind,
      m.body,
      m.status,
      m.auto_replied,
      m.handled_at,
      m.created_at,
      c.line_user_id,
      c.display_name as line_name,
      c.picture_url,
      c.followed,
      c.user_id,
      p.display_name as site_name
    from public.line_support_messages m
    join public.line_contacts c on c.line_user_id = m.line_user_id
    left join public.profiles p on p.id = c.user_id
    where (p_status is null or m.status = p_status)
      and (q is null or m.body ilike '%' || q || '%' or c.display_name ilike '%' || q || '%' or p.display_name ilike '%' || q || '%')
    order by m.created_at desc
    limit lim offset off
  ) x;

  return jsonb_build_object('total', total, 'rows', rows);
end;
$$;

revoke all on function public.admin_line_list_messages(text, text, integer, integer) from public, anon;
grant execute on function public.admin_line_list_messages(text, text, integer, integer) to authenticated;

create or replace function public.admin_line_set_messages_status(p_ids uuid[], p_status text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('new', 'handled') then raise exception 'INVALID_LINE_SETTINGS'; end if;
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 200 then
    raise exception 'INVALID_LINE_SETTINGS';
  end if;

  update public.line_support_messages
  set status = p_status,
      handled_by = case when p_status = 'handled' then auth.uid() end,
      handled_at = case when p_status = 'handled' then now() end
  where id = any (p_ids) and status is distinct from p_status;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.admin_line_set_messages_status(uuid[], text) from public, anon;
grant execute on function public.admin_line_set_messages_status(uuid[], text) to authenticated;
