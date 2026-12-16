-- Mirror supabase/migrations/20261216230000_author_public_card_profile_banner.sql
-- Prefer profiles.banner_url on Creator public card; fall back to authors.banner_url.

begin;

create or replace function public.author_public_card(p_author uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  av text;
  banner text;
  p_display text;
  p_email text;
  cnt integer;
  following boolean := false;
begin
  select * into a from public.authors where id = p_author and status = 'approved';
  if not found then raise exception 'NOT_FOUND'; end if;

  select
    nullif(trim(both from coalesce(p.avatar_url, '')), ''),
    nullif(trim(both from coalesce(p.banner_url, '')), ''),
    nullif(trim(both from coalesce(p.display_name, '')), ''),
    nullif(trim(both from coalesce(u.email, '')), '')
  into av, banner, p_display, p_email
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = a.user_id and p.status = 'active';

  if banner is null then
    banner := nullif(trim(both from coalesce(a.banner_url, '')), '');
  end if;

  select count(*)::int into cnt from public.author_follows where author_id = p_author;
  if auth.uid() is not null then
    following := exists (
      select 1 from public.author_follows where user_id = auth.uid() and author_id = p_author
    );
  end if;

  return jsonb_build_object(
    'id', a.id,
    'user_id', a.user_id,
    'display_name', a.display_name,
    'bio', a.bio,
    'avatar_url', av,
    'banner_url', banner,
    'portfolio_url', nullif(trim(both from coalesce(a.portfolio_url, '')), ''),
    'profile_display_name', coalesce(p_display, a.display_name),
    'profile_email', coalesce(p_email, ''),
    'follower_count', cnt,
    'following', following
  );
end;
$$;

revoke all on function public.author_public_card(uuid) from public, anon, authenticated, service_role;
grant execute on function public.author_public_card(uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
