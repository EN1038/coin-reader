-- Reader 18+ flag + categories that only show to adult-confirmed readers
begin;

alter table public.profiles
  add column if not exists is_adult boolean not null default false;

grant update (display_name, avatar_url, is_adult) on public.profiles to authenticated;

alter table public.categories
  add column if not exists requires_adult boolean not null default false;

-- Adult categories visible only to confirmed adults (or admin)
drop policy if exists categories_public_read on public.categories;
create policy categories_public_read on public.categories
  for select
  using (
    public.is_admin()
    or (
      active = true
      and (
        not requires_adult
        or exists (
          select 1 from public.profiles p
          where p.id = auth.uid() and p.is_adult = true
        )
      )
    )
  );

-- Seed/mark adult taxonomy
update public.categories
set requires_adult = true
where slug in ('adult', 'ecchi') and requires_adult = false;

insert into public.categories (name, slug, icon_key, sort_order, active, requires_adult) values
  ('Adult ผู้ใหญ่', 'adult', 'ghost', 90, true, true)
on conflict (slug) do update
  set requires_adult = true,
      updated_at = now();

commit;
