-- LINE Rich menu: ปุ่มแต่ละปุ่มใช้รูปพื้นหลังแทนสีได้ (ไม่บังคับ)
-- รูปเก็บใน bucket private "line-menu" (เฉพาะ superadmin) · menu[i].bg_image = พาธในบักเก็ต เช่น btn/xxx.jpg หรือ null
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('line-menu', 'line-menu', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- เฉพาะ superadmin (ผู้มีสิทธิ์แก้เมนู) อัปโหลด/อ่าน/ลบรูปเมนู
drop policy if exists line_menu_superadmin_select on storage.objects;
create policy line_menu_superadmin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'line-menu' and public.is_admin('superadmin'));

drop policy if exists line_menu_superadmin_insert on storage.objects;
create policy line_menu_superadmin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'line-menu' and public.is_admin('superadmin'));

drop policy if exists line_menu_superadmin_delete on storage.objects;
create policy line_menu_superadmin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'line-menu' and public.is_admin('superadmin'));

-- บันทึกเมนู: เหมือนเวอร์ชันก่อนหน้า + ตรวจ bg_image (ต้องเป็นพาธ btn/… ที่มีไฟล์จริงในบักเก็ต line-menu)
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
      -- uri ต้อง ASCII ล้วน (LINE ตอบ 400 เมื่อมีอักษรไทย/ช่องว่างตรง ๆ)
      if el ->> 'type' = 'uri' and (el ->> 'value') !~ '^(/[!-~]*|https://[!-~]+)$' then
        raise exception 'INVALID_LINE_SETTINGS';
      end if;
      -- รูปพื้นหลังปุ่ม (ไม่บังคับ) ต้องเป็นไฟล์ที่อัปโหลดไว้จริงในบักเก็ต line-menu
      if coalesce(el ->> 'bg_image', '') <> '' and (
           (el ->> 'bg_image') !~ '^btn/[A-Za-z0-9._-]{1,120}$'
           or not exists (
             select 1 from storage.objects o
             where o.bucket_id = 'line-menu' and o.name = el ->> 'bg_image'
           )
         ) then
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
