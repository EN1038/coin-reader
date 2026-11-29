-- CMS legal pages: tos / privacy / coins — editable from admin.

begin;

create table if not exists public.legal_pages (
  id text primary key check (id in ('tos', 'privacy', 'coins')),
  title text not null,
  version text not null default '',
  effective_label text not null default '',
  body_html text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.legal_pages enable row level security;

grant select on public.legal_pages to anon, authenticated;
grant insert, update on public.legal_pages to authenticated;

drop policy if exists legal_pages_public_read on public.legal_pages;
create policy legal_pages_public_read on public.legal_pages
  for select to anon, authenticated
  using (true);

drop policy if exists legal_pages_admin_write on public.legal_pages;
create policy legal_pages_admin_write on public.legal_pages
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

insert into public.legal_pages (id, title, version, effective_label, body_html)
values
  (
    'tos',
    'ข้อกำหนดการใช้',
    'tos-v2',
    '16 พ.ย. 2569 10:00 (Asia/Bangkok)',
    '<p>เนื้อหาเริ่มต้น — แอดมินแก้ไขได้ที่หลังบ้าน (นโยบาย)</p>'
  ),
  (
    'privacy',
    'ความเป็นส่วนตัว',
    'privacy-v2',
    '16 พ.ย. 2569 (Asia/Bangkok)',
    '<p>เนื้อหาเริ่มต้น — แอดมินแก้ไขได้ที่หลังบ้าน (นโยบาย)</p>'
  ),
  (
    'coins',
    'นโยบายเหรียญ',
    'coins-v1',
    '15 พ.ย. 2569',
    '<p>เนื้อหาเริ่มต้น — แอดมินแก้ไขได้ที่หลังบ้าน (นโยบาย)</p>'
  )
on conflict (id) do nothing;

create or replace function public.get_legal_page(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.legal_pages%rowtype;
begin
  if p_id is null or p_id not in ('tos', 'privacy', 'coins') then
    raise exception 'INVALID_LEGAL_PAGE';
  end if;
  select * into row from public.legal_pages where id = p_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', row.id,
    'title', row.title,
    'version', row.version,
    'effective_label', row.effective_label,
    'body_html', row.body_html,
    'updated_at', row.updated_at
  );
end;
$$;

create or replace function public.admin_list_legal_pages()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rows jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(row_to_json(r)::jsonb order by
    case r.id when 'tos' then 1 when 'privacy' then 2 else 3 end
  ), '[]'::jsonb)
  into rows
  from (
    select id, title, version, effective_label, body_html, updated_at
    from public.legal_pages
  ) r;
  return rows;
end;
$$;

create or replace function public.admin_upsert_legal_page(
  p_id text,
  p_title text,
  p_version text,
  p_effective_label text,
  p_body_html text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.legal_pages%rowtype;
  body text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_id is null or p_id not in ('tos', 'privacy', 'coins') then
    raise exception 'INVALID_LEGAL_PAGE';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'TITLE_REQUIRED'; end if;
  body := coalesce(p_body_html, '');
  if length(body) > 500000 then raise exception 'BODY_TOO_LARGE'; end if;

  insert into public.legal_pages as lp (id, title, version, effective_label, body_html, updated_at, updated_by)
  values (
    p_id,
    trim(p_title),
    coalesce(trim(p_version), ''),
    coalesce(trim(p_effective_label), ''),
    body,
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set title = excluded.title,
      version = excluded.version,
      effective_label = excluded.effective_label,
      body_html = excluded.body_html,
      updated_at = now(),
      updated_by = auth.uid()
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPSERT_LEGAL_PAGE',
    'legal_pages',
    p_id,
    jsonb_build_object(
      'title', row.title,
      'version', row.version,
      'effective_label', row.effective_label,
      'body_len', length(row.body_html)
    )
  );

  return jsonb_build_object(
    'id', row.id,
    'title', row.title,
    'version', row.version,
    'effective_label', row.effective_label,
    'body_html', row.body_html,
    'updated_at', row.updated_at
  );
end;
$$;

revoke all on function public.get_legal_page(text) from public, anon, authenticated, service_role;
grant execute on function public.get_legal_page(text) to anon, authenticated;

revoke all on function public.admin_list_legal_pages() from public, anon, authenticated, service_role;
grant execute on function public.admin_list_legal_pages() to authenticated;

revoke all on function public.admin_upsert_legal_page(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_legal_page(text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
