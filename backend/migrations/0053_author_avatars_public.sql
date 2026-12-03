-- Public author avatars for catalog cards / comments.
-- Root cause: authors SELECT is authenticated-only (authors_self), and
-- profiles_public_read (0040) lacked GRANT SELECT for anon — hydrateWorkAuthorAvatars 401s.

begin;

-- Catalog-safe columns for approved authors (needed to join profiles.avatar_url)
grant select (id, user_id, display_name, bio, status, approved_at, created_at)
  on public.authors to anon;

drop policy if exists authors_public_approved on public.authors;
create policy authors_public_approved on public.authors
  for select to anon, authenticated
  using (status = 'approved');

-- 0040 added profiles_public_read for anon but never granted SELECT to anon
grant select (id, display_name, avatar_url, status)
  on public.profiles to anon;

-- Batch avatar lookup (1 round-trip for home rails)
create or replace function public.list_author_avatars(p_author_ids uuid[])
returns table(author_id uuid, avatar_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    a.id as author_id,
    nullif(trim(both from coalesce(p.avatar_url, '')), '') as avatar_url
  from public.authors a
  join public.profiles p on p.id = a.user_id
  where a.id = any (p_author_ids)
    and a.status = 'approved'
    and p.status = 'active';
$$;

revoke all on function public.list_author_avatars(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.list_author_avatars(uuid[]) to anon, authenticated, service_role;

-- Include avatar on public author card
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
    'follower_count', cnt,
    'following', following
  );
end;
$$;

revoke all on function public.author_public_card(uuid) from public, anon, authenticated, service_role;
grant execute on function public.author_public_card(uuid) to anon, authenticated;

commit;
