-- Optional end time for announcement popups. After ends_at, readers/creators no longer see it.
alter table public.creator_announcements
  add column if not exists ends_at timestamptz;

comment on column public.creator_announcements.ends_at is
  'When set, popup is hidden after this instant (null = no expiry)';

drop policy if exists creator_announcements_writer_read on public.creator_announcements;
create policy creator_announcements_writer_read on public.creator_announcements
  for select to authenticated using (
    is_published
    and published_at <= now()
    and (ends_at is null or ends_at >= now())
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
    and (ends_at is null or ends_at >= now())
    and audience in ('reader', 'both')
    and auth.uid() is not null
  );

drop policy if exists creator_announcement_reads_owner_insert on public.creator_announcement_reads;
create policy creator_announcement_reads_owner_insert on public.creator_announcement_reads
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.creator_announcements n
      where n.id = announcement_id
        and n.is_published
        and n.published_at <= now()
        and (n.ends_at is null or n.ends_at >= now())
    )
  );

notify pgrst, 'reload schema';
