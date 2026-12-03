-- Age ratings aligned with descriptive labels (all / 7 / 13 / 17 / 18)
begin;

-- Map legacy 15 → 17 before tightening the check
update public.works set age_rating = '17' where age_rating = '15';

alter table public.works drop constraint if exists works_age_rating_check;
alter table public.works
  add constraint works_age_rating_check
  check (age_rating in ('all', '7', '13', '17', '18'));

commit;
