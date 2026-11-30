-- Copyright Act (No. 5) B.E. 2565 safe harbor:
-- anonymous notice-and-takedown, designated agent contact (s.43/4(3)).
-- Additive only. Does not rewrite earlier migrations.
--
-- BEFORE PRODUCTION Kamalat must replace the placeholder copyright_contact row
-- (Admin → นโยบาย / Legal → ผู้รับแจ้งละเมิด ม.43/4(3), or admin_upsert_copyright_contact).

begin;

-- ── Designated agent (public). Placeholders are intentionally obvious. ──
create table if not exists public.copyright_contact (
  singleton boolean primary key default true check (singleton),
  agent_name text not null,
  address text not null,
  phone text not null,
  email text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table public.copyright_contact enable row level security;

revoke all on table public.copyright_contact from public, anon, authenticated;
grant select on table public.copyright_contact to anon, authenticated;

drop policy if exists copyright_contact_public_read on public.copyright_contact;
create policy copyright_contact_public_read on public.copyright_contact
  for select to anon, authenticated
  using (true);

insert into public.copyright_contact (singleton, agent_name, address, phone, email)
values (
  true,
  '[กรอกก่อนเปิดตัว] ชื่อผู้ให้บริการ / ผู้รับมอบหมาย',
  '[กรอกก่อนเปิดตัว] ที่อยู่สำหรับรับหนังสือแจ้งละเมิดลิขสิทธิ์',
  '[กรอกก่อนเปิดตัว] 0x-xxx-xxxx',
  '[กรอกก่อนเปิดตัว] copyright@example.com'
)
on conflict (singleton) do nothing;

-- ── Takedown rows: guest notices have no profile. ──
alter table public.takedown_requests
  alter column requester_id drop not null;

alter table public.takedown_requests
  add column if not exists reporter_name text,
  add column if not exists reporter_email text,
  add column if not exists reporter_phone text,
  add column if not exists good_faith boolean not null default false;

alter table public.takedown_requests
  drop constraint if exists takedown_reporter_email_len;
alter table public.takedown_requests
  add constraint takedown_reporter_email_len
  check (reporter_email is null or length(reporter_email) between 5 and 200);

create index if not exists takedown_email_recent
  on public.takedown_requests (lower(reporter_email), created_at desc);

-- Anon must not read or write the queue directly. Submission is only via RPC.
revoke all on table public.takedown_requests from anon;
drop policy if exists takedown_anon_read on public.takedown_requests;
drop policy if exists takedown_anon_write on public.takedown_requests;

-- Brand string in any already-seeded legal HTML (table exists from 0080).
do $$
begin
  if to_regclass('public.legal_pages') is not null then
    update public.legal_pages
    set body_html = replace(body_html, 'Stock Manga', 'Stock Comic'),
        title = replace(title, 'Stock Manga', 'Stock Comic')
    where body_html like '%Stock Manga%' or title like '%Stock Manga%';
  end if;
end $$;

create or replace function public.get_copyright_contact()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.copyright_contact%rowtype;
begin
  select * into row from public.copyright_contact where singleton = true;
  if not found then
    return jsonb_build_object(
      'agent_name', '[กรอกก่อนเปิดตัว] ชื่อผู้ให้บริการ / ผู้รับมอบหมาย',
      'address', '[กรอกก่อนเปิดตัว] ที่อยู่สำหรับรับหนังสือแจ้งละเมิดลิขสิทธิ์',
      'phone', '[กรอกก่อนเปิดตัว] 0x-xxx-xxxx',
      'email', '[กรอกก่อนเปิดตัว] copyright@example.com'
    );
  end if;
  return jsonb_build_object(
    'agent_name', row.agent_name,
    'address', row.address,
    'phone', row.phone,
    'email', row.email,
    'updated_at', row.updated_at
  );
end;
$$;

create or replace function public.admin_upsert_copyright_contact(
  p_agent_name text,
  p_address text,
  p_phone text,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.copyright_contact%rowtype;
  agent text := trim(coalesce(p_agent_name, ''));
  addr text := trim(coalesce(p_address, ''));
  tel text := trim(coalesce(p_phone, ''));
  mail text := trim(coalesce(p_email, ''));
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if length(agent) < 2 or length(agent) > 200 then raise exception 'INVALID_AGENT_NAME'; end if;
  if length(addr) < 8 or length(addr) > 500 then raise exception 'INVALID_ADDRESS'; end if;
  if length(tel) < 8 or length(tel) > 40 then raise exception 'INVALID_PHONE'; end if;
  if mail !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(mail) > 200 then
    raise exception 'INVALID_EMAIL';
  end if;

  insert into public.copyright_contact as c (singleton, agent_name, address, phone, email, updated_at, updated_by)
  values (true, agent, addr, tel, mail, now(), auth.uid())
  on conflict (singleton) do update
  set agent_name = excluded.agent_name,
      address = excluded.address,
      phone = excluded.phone,
      email = excluded.email,
      updated_at = now(),
      updated_by = auth.uid()
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPSERT_COPYRIGHT_CONTACT',
    'copyright_contact',
    'singleton',
    jsonb_build_object('agent_name', row.agent_name, 'email', row.email, 'phone', row.phone)
  );

  return jsonb_build_object(
    'agent_name', row.agent_name,
    'address', row.address,
    'phone', row.phone,
    'email', row.email,
    'updated_at', row.updated_at
  );
end;
$$;

drop function if exists public.submit_takedown(text, text, text, text, text, text);

create or replace function public.submit_takedown(
  p_work_url text,
  p_claim text,
  p_evidence text,
  p_reporter_name text,
  p_reporter_email text,
  p_reporter_phone text default null,
  p_good_faith boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  wid uuid;
  v_slug text;
  url text := trim(coalesce(p_work_url, ''));
  person text := trim(coalesce(p_reporter_name, ''));
  mail text := lower(trim(coalesce(p_reporter_email, '')));
  phone text := nullif(trim(coalesce(p_reporter_phone, '')), '');
  claim_text text := trim(coalesce(p_claim, ''));
  evidence text := trim(coalesce(p_evidence, ''));
  claim_body text;
  evid_path text;
  recent int;
  row public.takedown_requests;
begin
  if coalesce(p_good_faith, false) is not true then raise exception 'GOOD_FAITH_REQUIRED'; end if;
  if length(person) < 2 or length(person) > 200 then raise exception 'INVALID_NAME'; end if;
  if mail !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(mail) > 200 then
    raise exception 'INVALID_EMAIL';
  end if;
  if phone is not null and length(phone) > 40 then raise exception 'INVALID_PHONE'; end if;
  if length(url) < 3 or length(url) > 500 then raise exception 'INVALID_WORK_URL'; end if;
  if length(claim_text) < 20 or length(claim_text) > 4000 then raise exception 'CLAIM_TOO_SHORT'; end if;
  if length(evidence) > 2000 then raise exception 'EVIDENCE_TOO_LONG'; end if;

  select count(*)::int into recent
  from public.takedown_requests
  where lower(reporter_email) = mail
    and created_at > now() - interval '24 hours';
  if recent >= 5 then raise exception 'RATE_LIMIT'; end if;

  v_slug := nullif(substring(url from '/works/([A-Za-z0-9_-]+)'), '');
  if v_slug is null and url !~* '^https?://' and url !~* '/' then
    v_slug := url;
  end if;
  if v_slug is not null then
    select w.id into wid from public.works w where w.slug = v_slug limit 1;
  end if;

  claim_body := format(
    E'ชื่อผู้แจ้ง: %s\nอีเมล: %s\nโทร: %s\nURL/slug: %s\nคำรับรองโดยสุจริต: ใช่\nบัญชีผู้ใช้: %s\n\n%s\n\nหลักฐาน:\n%s',
    person,
    mail,
    coalesce(phone, '-'),
    url,
    coalesce(u::text, 'ไม่เข้าสู่ระบบ'),
    claim_text,
    coalesce(nullif(evidence, ''), '(ไม่มี)')
  );
  if length(claim_body) > 5000 then
    claim_body := left(claim_body, 5000);
  end if;

  evid_path := coalesce(u::text, 'anon') || '/inline-' || replace(gen_random_uuid()::text, '-', '') || '.txt';

  insert into public.takedown_requests(
    requester_id, work_id, work_url, claim, evidence_path, status,
    reporter_name, reporter_email, reporter_phone, good_faith
  )
  values (u, wid, url, claim_body, evid_path, 'open', person, mail, phone, true)
  returning * into row;

  return jsonb_build_object(
    'id', row.id,
    'work_id', row.work_id,
    'status', row.status,
    'created_at', row.created_at
  );
end;
$$;

create or replace function public.admin_list_takedowns(p_status text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
  st text := nullif(trim(coalesce(p_status, '')), '');
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if st = 'received' then st := 'open'; end if;
  if st = 'all' then st := null; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      t.id,
      t.requester_id,
      t.work_id,
      t.work_url,
      w.title as work_title,
      w.slug as work_slug,
      t.claim,
      t.evidence_path,
      case when t.status = 'open' then 'received' else t.status::text end as status,
      t.admin_notes,
      t.created_at,
      coalesce(nullif(t.reporter_name, ''), p.display_name, '') as reporter_name,
      coalesce(nullif(t.reporter_email, ''), u.email::text, '') as reporter_email
    from public.takedown_requests t
    left join public.works w on w.id = t.work_id
    left join public.profiles p on p.id = t.requester_id
    left join auth.users u on u.id = t.requester_id
    where (st is null or t.status::text = st)
    order by t.created_at desc
    limit 200
  ) x;

  return out;
end;
$$;

revoke all on function public.get_copyright_contact() from public, anon, authenticated, service_role;
grant execute on function public.get_copyright_contact() to anon, authenticated;

revoke all on function public.admin_upsert_copyright_contact(text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_copyright_contact(text, text, text, text) to authenticated;

revoke all on function public.submit_takedown(text, text, text, text, text, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.submit_takedown(text, text, text, text, text, text, boolean)
  to anon, authenticated;

revoke all on function public.admin_list_takedowns(text) from public, anon;
grant execute on function public.admin_list_takedowns(text) to authenticated;

notify pgrst, 'reload schema';

commit;
