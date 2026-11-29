-- Approved Creator can update public bio (and pen name)

begin;

create or replace function public.author_set_profile(
  p_bio text default null,
  p_display_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  v_bio text;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into a from public.authors
    where user_id = auth.uid() and status = 'approved'
    for update;
  if not found then
    raise exception 'FORBIDDEN';
  end if;

  if p_bio is null then
    v_bio := a.bio;
  else
    v_bio := nullif(trim(both from p_bio), '');
    if v_bio is not null and length(v_bio) > 2000 then
      raise exception 'BIO_TOO_LONG';
    end if;
  end if;

  if p_display_name is null then
    v_name := a.display_name;
  else
    v_name := trim(both from p_display_name);
    if length(v_name) < 1 or length(v_name) > 80 then
      raise exception 'INVALID_DISPLAY_NAME';
    end if;
  end if;

  update public.authors
    set bio = v_bio,
        display_name = v_name
    where id = a.id
    returning * into a;

  return jsonb_build_object(
    'id', a.id,
    'display_name', a.display_name,
    'bio', a.bio
  );
end;
$$;

revoke all on function public.author_set_profile(text, text) from public, anon, authenticated, service_role;
grant execute on function public.author_set_profile(text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
