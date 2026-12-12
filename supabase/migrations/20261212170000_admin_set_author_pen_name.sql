-- Admins (moderator and up) can change a Creator's pen name.
-- Rules and the copy to every work come from the authors pen-name triggers
-- (20261212150000_author_pen_name_sync): trimmed, 1–80 chars, never an e-mail
-- (INVALID_DISPLAY_NAME), and works.author_name follows the change.

create or replace function public.admin_set_author_pen_name(p_author uuid, p_display_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  before_name text;
begin
  if not public.is_admin('moderator') then raise exception 'FORBIDDEN'; end if;

  select * into a from public.authors where id = p_author for update;
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  before_name := a.display_name;

  update public.authors
     set display_name = coalesce(p_display_name, '')
   where id = p_author
  returning * into a;

  if a.display_name is distinct from before_name then
    insert into public.audit_log(actor_id, action, target_table, target_id, before_data, after_data)
    values (
      auth.uid(),
      'ADMIN_AUTHOR_PEN_NAME',
      'authors',
      p_author::text,
      jsonb_build_object('display_name', before_name),
      jsonb_build_object('display_name', a.display_name)
    );
  end if;

  return jsonb_build_object('author_id', a.id, 'display_name', a.display_name);
end;
$$;

revoke all on function public.admin_set_author_pen_name(uuid, text) from public, anon;
grant execute on function public.admin_set_author_pen_name(uuid, text) to authenticated;
