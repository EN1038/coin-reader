-- Client-side error log (error-messages spec §3.8 / Phase 5).
-- ผู้ใช้เขียนได้ผ่าน RPC log_client_error เท่านั้น · อ่านได้เฉพาะ admin (RLS) · ไม่มี insert ตรงจาก client.
-- เก็บ 30 วัน: ลบด้วยมือหรือ cron  delete from public.client_error_log where created_at < now() - interval '30 days';
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

create table if not exists public.client_error_log (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  user_id      uuid references auth.users(id) on delete set null,
  actor_key    text not null,
  request_id   text not null,
  code         text not null,
  scope        text,
  source       text,
  raw_code     text,
  http_status  int,
  raw_message  text,
  route        text,
  app_version  text,
  constraint client_error_log_code_chk check (code ~ '^[A-Z]{2,5}-[0-9]{3}$'),
  constraint client_error_log_len_chk check (
    char_length(request_id) <= 64 and char_length(coalesce(scope, '')) <= 64 and
    char_length(coalesce(source, '')) <= 16 and char_length(coalesce(raw_code, '')) <= 64 and
    char_length(coalesce(raw_message, '')) <= 300 and char_length(coalesce(route, '')) <= 200 and
    char_length(coalesce(app_version, '')) <= 40)
);

create index if not exists client_error_log_created_idx on public.client_error_log (created_at desc);
create index if not exists client_error_log_code_idx    on public.client_error_log (code, created_at desc);
create index if not exists client_error_log_actor_idx   on public.client_error_log (actor_key, created_at desc);

alter table public.client_error_log enable row level security;
revoke all on public.client_error_log from anon, authenticated;
grant select on public.client_error_log to authenticated;  -- ผ่าน RLS: เฉพาะ admin
drop policy if exists client_error_log_admin_read on public.client_error_log;
create policy client_error_log_admin_read on public.client_error_log
  for select to authenticated using (public.is_admin());

create or replace function public.log_client_error(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_ip     text := '';
  v_key    text;
  v_recent int;
begin
  begin
    v_ip := split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1);
  exception when others then
    v_ip := '';
  end;
  v_key := coalesce(v_uid::text, 'ip:' || nullif(v_ip, ''), 'anon');

  -- ไม่ raise เมื่อข้อมูลไม่ถูกต้อง/เกินโควต้า (กัน client วนซ้ำ และไม่ให้ log ทำให้ผู้ใช้เจอ error ซ้อน)
  if coalesce(p ->> 'code', '') !~ '^[A-Z]{2,5}-[0-9]{3}$' then return; end if;
  if coalesce(p ->> 'request_id', '') = '' then return; end if;

  select count(*) into v_recent from public.client_error_log
   where actor_key = v_key and created_at > now() - interval '1 minute';
  if v_recent >= (case when v_uid is null then 10 else 30 end) then return; end if;

  insert into public.client_error_log
    (user_id, actor_key, request_id, code, scope, source, raw_code, http_status, raw_message, route, app_version)
  values
    (v_uid, v_key, left(p ->> 'request_id', 64), p ->> 'code', left(p ->> 'scope', 64), left(p ->> 'source', 16),
     left(p ->> 'raw_code', 64),
     case when (p ->> 'http_status') ~ '^[0-9]{3}$' then (p ->> 'http_status')::int end,
     left(p ->> 'raw_message', 300), left(p ->> 'route', 200), left(p ->> 'app_version', 40));
end;
$$;

revoke all on function public.log_client_error(jsonb) from public;
grant execute on function public.log_client_error(jsonb) to anon, authenticated;
