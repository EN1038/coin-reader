-- Public reader pages load owner-selected banners. Keep those URLs in our own
-- storage bucket so a profile cannot make visitors request an external tracker.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_banner_public_url_check'
  ) then
    alter table public.profiles
  add constraint profiles_banner_public_url_check
  check (
    banner_url is null
    or (
      left(banner_url, length('https://shimkosdlzrbcodmdrur.supabase.co/storage/v1/object/public/avatars/'))
        = 'https://shimkosdlzrbcodmdrur.supabase.co/storage/v1/object/public/avatars/'
      and banner_url !~ '\.\.'
    )
  );
  end if;
end;
$$;
