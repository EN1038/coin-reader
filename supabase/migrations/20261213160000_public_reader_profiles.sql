-- Reader profiles expose only fields intentionally shown on their public page.
-- Private profile columns, wallet data, and reading history stay under their
-- existing owner-only policies.
alter table public.profiles add column if not exists bio text;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_bio_length'
  ) then
    alter table public.profiles
      add constraint profiles_bio_length check (char_length(coalesce(bio, '')) <= 500);
  end if;
end;
$$;
grant update (bio) on public.profiles to authenticated;

create or replace function public.profile_public_slug(p_email text, p_name text, p_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  with parts as (
    select
      trim(both '-' from regexp_replace(
        regexp_replace(lower(btrim(split_part(coalesce(p_email, ''), '@', 1))), '[^a-z0-9._-]', '', 'g'),
        '-+', '-', 'g')) as email_part,
      trim(both '-' from regexp_replace(
        regexp_replace(regexp_replace(lower(btrim(coalesce(p_name, ''))), '\s+', '-', 'g'),
          '[^a-z0-9._-]', '', 'g'), '-+', '-', 'g')) as name_part
  )
  select case
    when char_length(email_part) >= 3 then left(email_part, 24)
    when char_length(name_part) >= 3 then left(name_part, 24)
    else left(replace(p_id::text, '-', ''), 10)
  end
  from parts;
$$;

create or replace function public.get_public_reader_profile(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'slug', public.profile_public_slug(u.email, p.display_name, p.id),
    'display_name', case
      when p.display_name ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
        then split_part(p.display_name, '@', 1)
      else p.display_name
    end,
    'avatar_url', p.avatar_url,
    'banner_url', p.banner_url,
    'bio', p.bio,
    'author_id', a.id
  )
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.authors a on a.user_id = p.id and a.status = 'approved'
  where p.status = 'active'
    and (
      p.id::text = p_slug
      or public.profile_public_slug(u.email, p.display_name, p.id) = lower(p_slug)
    )
  order by p.created_at, p.id
  limit 1;
$$;

revoke all on function public.get_public_reader_profile(text) from public, anon, authenticated, service_role;
grant execute on function public.get_public_reader_profile(text) to anon, authenticated;
