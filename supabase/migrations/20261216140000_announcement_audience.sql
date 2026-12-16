-- Site announcements: target creators, readers, or both from the same admin CMS.
alter table public.creator_announcements
  add column if not exists audience text not null default 'creator';

alter table public.creator_announcements
  drop constraint if exists creator_announcements_audience_check;

alter table public.creator_announcements
  add constraint creator_announcements_audience_check
  check (audience in ('creator', 'reader', 'both'));

comment on column public.creator_announcements.audience is
  'Who sees this announcement: creator | reader | both';

-- Creators only see creator/both; readers only see reader/both.
drop policy if exists creator_announcements_writer_read on public.creator_announcements;
create policy creator_announcements_writer_read on public.creator_announcements
  for select to authenticated using (
    is_published
    and published_at <= now()
    and audience in ('creator', 'both')
    and exists (
      select 1 from public.authors a
      where a.user_id = auth.uid() and a.status = 'approved'
    )
  );

drop policy if exists creator_announcements_reader_read on public.creator_announcements;
create policy creator_announcements_reader_read on public.creator_announcements
  for select to authenticated using (
    is_published
    and published_at <= now()
    and audience in ('reader', 'both')
    and auth.uid() is not null
  );
