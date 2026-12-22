-- Keep three age ratings. Map the removed bands onto the nearest remaining one.

update public.works
set age_rating = '13'
where age_rating = '7';

update public.works
set age_rating = '18',
    rating = '18+'::public.content_rating
where age_rating in ('15', '17');

alter table public.works drop constraint if exists works_age_rating_check;
alter table public.works
  add constraint works_age_rating_check
  check (age_rating in ('all', '13', '18'));
