-- Admin-authored creator news, with per-creator popup receipts.
create table if not exists public.creator_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  image_paths text[] not null default '{}',
  is_published boolean not null default false,
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_announcement_image_paths check (
    array_position(image_paths, null) is null
    and array_to_string(image_paths, ',') !~ '\.\.'
  )
);

create index if not exists creator_announcements_published_idx
  on public.creator_announcements (published_at desc, id desc)
  where is_published;

alter table public.creator_announcements enable row level security;
drop policy if exists creator_announcements_admin_all on public.creator_announcements;
create policy creator_announcements_admin_all on public.creator_announcements
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists creator_announcements_writer_read on public.creator_announcements;
create policy creator_announcements_writer_read on public.creator_announcements
  for select to authenticated using (
    is_published and published_at <= now()
    and exists (
      select 1 from public.authors a
      where a.user_id = auth.uid() and a.status = 'approved'
    )
  );

create table if not exists public.creator_announcement_reads (
  announcement_id uuid not null references public.creator_announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
alter table public.creator_announcement_reads enable row level security;
drop policy if exists creator_announcement_reads_owner_select on public.creator_announcement_reads;
create policy creator_announcement_reads_owner_select on public.creator_announcement_reads
  for select to authenticated using (user_id = auth.uid());
drop policy if exists creator_announcement_reads_owner_insert on public.creator_announcement_reads;
create policy creator_announcement_reads_owner_insert on public.creator_announcement_reads
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.creator_announcements n
      where n.id = announcement_id and n.is_published and n.published_at <= now()
    )
  );

grant select, insert, update, delete on public.creator_announcements to authenticated;
grant select, insert on public.creator_announcement_reads to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('creator-announcements', 'creator-announcements', true, 5242880,
  array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists creator_announcement_images_admin_insert on storage.objects;
create policy creator_announcement_images_admin_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'creator-announcements' and public.is_admin() and name !~ '\.\.'
  );
drop policy if exists creator_announcement_images_admin_delete on storage.objects;
create policy creator_announcement_images_admin_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'creator-announcements' and public.is_admin()
  );
