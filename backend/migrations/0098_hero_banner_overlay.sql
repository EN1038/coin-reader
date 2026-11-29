-- Optional overlay copy on homepage hero banners (empty = hide on homepage)
begin;

alter table public.hero_banners
  add column if not exists badge text not null default '',
  add column if not exists cta_label text not null default '';

commit;
