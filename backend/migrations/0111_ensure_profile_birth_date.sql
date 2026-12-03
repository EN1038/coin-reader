-- 0111: Ensure profiles.birth_date exists (idempotent; 0069 may be missing on some envs).
-- Prod symptom: GET profiles → 400 "column profiles.birth_date does not exist"

alter table public.profiles
  add column if not exists birth_date date;

comment on column public.profiles.birth_date is
  'Reader date of birth from signup; used to set is_adult (age ≥ 18)';

grant update (display_name, avatar_url, is_adult, birth_date) on public.profiles to authenticated;
