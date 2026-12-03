-- Fix guest catalog: anon must SELECT active non-adult categories.
-- Home page was empty for logged-out users when categories returned 401.

begin;

grant select on public.categories to anon, authenticated, service_role;

drop policy if exists categories_public_read on public.categories;
create policy categories_public_read on public.categories
  for select
  to anon, authenticated
  using (
    public.is_admin()
    or (
      active = true
      and (
        not requires_adult
        or (
          auth.uid() is not null
          and exists (
            select 1
            from public.profiles p
            where p.id = auth.uid()
              and p.status = 'active'
              and coalesce(p.is_adult, false)
          )
        )
      )
    )
  );

commit;
