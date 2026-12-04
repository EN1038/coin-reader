-- ช่องทางติดต่อ (Facebook / LINE / X) แสดงเป็นโลโก้ท้ายเว็บ — แอดมินตั้งค่า URL เองที่ /admin/contact
-- - อ่านสาธารณะผ่าน get_site_contact_links() (ไม่เปิดตารางตรง)
-- - บันทึกผ่าน admin_save_site_contact_links() เฉพาะแอดมิน · รับเฉพาะ http(s):// หรือค่าว่าง (ว่าง = ไม่แสดงโลโก้)
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

create table if not exists public.site_contact_links (
  key text primary key check (key in ('facebook', 'line', 'x')),
  url text not null default '' check (length(url) <= 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.site_contact_links enable row level security;
revoke all on public.site_contact_links from public, anon, authenticated, service_role;

insert into public.site_contact_links (key, url)
values ('facebook', ''), ('line', ''), ('x', '')
on conflict (key) do nothing;

-- อ่านได้ทุกคน (ท้ายเว็บ) · คืนครบทั้ง 3 ช่องทาง ค่าว่างหมายถึงยังไม่ตั้ง
create or replace function public.get_site_contact_links()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object('key', c.key, 'url', c.url)
      order by case c.key when 'facebook' then 1 when 'line' then 2 else 3 end
    ),
    '[]'::jsonb
  )
  from public.site_contact_links c;
$$;

-- แอดมินบันทึก (ส่งมาเฉพาะช่องที่ต้องการแก้ก็ได้) · ทำในธุรกรรมเดียว
create or replace function public.admin_save_site_contact_links(p_links jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  raw text;
  val text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_links is null or jsonb_typeof(p_links) <> 'object' then raise exception 'INVALID_INPUT'; end if;

  for k, raw in select e.key, e.value from jsonb_each_text(p_links) e loop
    if k not in ('facebook', 'line', 'x') then raise exception 'INVALID_CONTACT_KEY'; end if;
    val := trim(coalesce(raw, ''));
    if val <> '' and (length(val) > 500 or val !~* '^https?://[^\s]+$') then
      raise exception 'INVALID_URL';
    end if;

    insert into public.site_contact_links as c (key, url, updated_at, updated_by)
    values (k, val, now(), auth.uid())
    on conflict (key) do update
    set url = excluded.url,
        updated_at = now(),
        updated_by = auth.uid();
  end loop;

  insert into public.audit_log (actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_SAVE_SITE_CONTACT_LINKS',
    'site_contact_links',
    'all',
    p_links
  );

  return public.get_site_contact_links();
end;
$$;

revoke all on function public.get_site_contact_links() from public, anon, authenticated, service_role;
grant execute on function public.get_site_contact_links() to anon, authenticated;

revoke all on function public.admin_save_site_contact_links(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_save_site_contact_links(jsonb) to authenticated;

notify pgrst, 'reload schema';
