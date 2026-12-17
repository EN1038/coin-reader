-- Announcements: optional end of the popup (modal) window.
-- null = the popup keeps showing until each user acknowledges it (previous behaviour).
-- After popup_until the announcement no longer pops up, but stays in the news archive.
alter table public.creator_announcements
  add column if not exists popup_until timestamptz;

comment on column public.creator_announcements.popup_until is
  'Show as a popup until this time (null = until each user acknowledges); the archive keeps it after.';
