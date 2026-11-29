-- Guest category dropdown 401: categories_public_read EXISTS() reads profiles.is_adult,
-- but anon only had column GRANT on id/display_name/avatar_url/status (0053).
begin;

grant select (id, display_name, avatar_url, status, is_adult)
  on public.profiles to anon;

commit;
