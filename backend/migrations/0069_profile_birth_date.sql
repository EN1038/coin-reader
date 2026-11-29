-- 0069: Store reader date of birth (signup); is_adult derived from age ≥ 18

alter table public.profiles
  add column if not exists birth_date date;

comment on column public.profiles.birth_date is
  'Reader date of birth from signup; used to set is_adult (age ≥ 18)';

-- Allow self-update of birth_date (once at signup / rare corrections)
grant update (display_name, avatar_url, is_adult, birth_date) on public.profiles to authenticated;
