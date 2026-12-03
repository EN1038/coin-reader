-- Harden chapter access rules + CMS write = admin only
begin;

-- free_episode_count / follow_to_read / bookshelf / unlocks
create or replace function public.can_read_chapter(p_chapter uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.chapters c
    join public.works w on w.id = c.work_id
    where c.id = p_chapter
      and public.chapter_visible(c.id)
      and (
        c.pricing = 'free'
        or c.number <= coalesce(w.free_episode_count, 0)
        or (
          exists (
            select 1 from public.profiles p
            where p.id = auth.uid() and p.status = 'active'
          )
          and (
            exists (
              select 1 from public.unlocks u
              where u.user_id = auth.uid() and u.chapter_id = c.id
            )
            or (
              coalesce(c.follow_to_read, false)
              and exists (
                select 1 from public.bookshelf b
                where b.user_id = auth.uid() and b.work_id = c.work_id
              )
            )
          )
        )
      )
  );
$$;

revoke all on function public.can_read_chapter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_read_chapter(uuid) to anon, authenticated, service_role;

-- hero_banners: only admins may write
drop policy if exists hero_banners_auth_write on public.hero_banners;
create policy hero_banners_admin_write on public.hero_banners
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- site_assets: only admins may write
drop policy if exists site_assets_auth_write on public.site_assets;
create policy site_assets_admin_write on public.site_assets
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- categories: allow admin write if table exists
do $$
begin
  if to_regclass('public.categories') is not null then
    execute 'drop policy if exists categories_admin_write on public.categories';
    execute $p$
      create policy categories_admin_write on public.categories
        for all to authenticated
        using (public.is_admin())
        with check (public.is_admin())
    $p$;
    execute 'grant insert, update, delete on public.categories to authenticated';
  end if;
end $$;

commit;
