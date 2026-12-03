-- Extend legal_pages CMS with the user guide (id = guide, public page /guide).
-- Content is edited from /admin/legal (tab "คู่มือการใช้งาน"). Re-running keeps edited content.

begin;

alter table public.legal_pages drop constraint if exists legal_pages_id_check;
alter table public.legal_pages
  add constraint legal_pages_id_check
  check (id in ('tos', 'privacy', 'coins', 'writer', 'guide'));

insert into public.legal_pages (id, title, version, effective_label, body_html)
values (
  'guide',
  'คู่มือการใช้งาน',
  'guide-v1',
  '',
  '<p>กำลังจัดทำคู่มือการใช้งาน — เร็ว ๆ นี้</p>'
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
  if p_id is null or p_id not in ('tos', 'privacy', 'coins', 'writer', 'guide') then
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
    case r.id
      when 'tos' then 1
      when 'privacy' then 2
      when 'coins' then 3
      when 'writer' then 4
      when 'guide' then 5
      else 9
    end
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
  if p_id is null or p_id not in ('tos', 'privacy', 'coins', 'writer', 'guide') then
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
