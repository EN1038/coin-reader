-- Creator profile banner (customizable hero background on /authors/:id)

begin;

alter table public.authors
  add column if not exists banner_url text,
  add column if not exists banner_path text;

comment on column public.authors.banner_url is 'Public URL for Creator page hero background';
comment on column public.authors.banner_path is 'Storage path in avatars bucket for banner image';

grant select (banner_url, banner_path) on public.authors to anon, authenticated;

create or replace function public.author_public_card(p_author uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  av text;
  cnt integer;
  following boolean := false;
begin
  select * into a from public.authors where id = p_author and status = 'approved';
  if not found then raise exception 'NOT_FOUND'; end if;
  select nullif(trim(both from coalesce(p.avatar_url, '')), '')
    into av
  from public.profiles p
  where p.id = a.user_id and p.status = 'active';
  select count(*)::int into cnt from public.author_follows where author_id = p_author;
  if auth.uid() is not null then
    following := exists (
      select 1 from public.author_follows where user_id = auth.uid() and author_id = p_author
    );
  end if;
  return jsonb_build_object(
    'id', a.id,
    'display_name', a.display_name,
    'bio', a.bio,
    'avatar_url', av,
    'banner_url', nullif(trim(both from coalesce(a.banner_url, '')), ''),
    'follower_count', cnt,
    'following', following
  );
end;
$$;

revoke all on function public.author_public_card(uuid) from public, anon, authenticated, service_role;
grant execute on function public.author_public_card(uuid) to anon, authenticated;

create or replace function public.author_set_banner(p_url text, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  url text := nullif(trim(both from coalesce(p_url, '')), '');
  path text := nullif(trim(both from coalesce(p_path, '')), '');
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
  update public.authors
    set banner_url = url,
        banner_path = path
    where id = a.id
    returning * into a;
  return jsonb_build_object(
    'id', a.id,
    'banner_url', a.banner_url,
    'banner_path', a.banner_path
  );
end;
$$;

revoke all on function public.author_set_banner(text, text) from public, anon, authenticated, service_role;
grant execute on function public.author_set_banner(text, text) to authenticated;

commit;
