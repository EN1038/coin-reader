-- Profile owners may set their own public card background.
alter table public.profiles add column if not exists banner_url text;
grant update (banner_url) on public.profiles to authenticated;
