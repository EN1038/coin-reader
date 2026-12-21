-- Admin-authored creator learning articles. Approved creators can read published rows.
-- Images live in the public creator-learn bucket; only admins may upload or delete them.

create table if not exists public.creator_learn_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  excerpt text not null default '' check (char_length(excerpt) <= 280),
  category text not null default 'start' check (category in ('start', 'publish', 'money', 'tips', 'update')),
  cover_url text not null default '',
  body_html text not null check (char_length(btrim(body_html)) between 1 and 200000),
  is_published boolean not null default false,
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_learn_cover_url check (
    cover_url = '' or cover_url ~ '^https://'
  )
);

create index if not exists creator_learn_posts_published_idx
  on public.creator_learn_posts (published_at desc, id desc)
  where is_published;

alter table public.creator_learn_posts enable row level security;
drop policy if exists creator_learn_posts_admin_all on public.creator_learn_posts;
create policy creator_learn_posts_admin_all on public.creator_learn_posts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists creator_learn_posts_writer_read on public.creator_learn_posts;
create policy creator_learn_posts_writer_read on public.creator_learn_posts
  for select to authenticated using (
    is_published and published_at <= now()
    and exists (
      select 1 from public.authors a
      where a.user_id = auth.uid() and a.status = 'approved'
    )
  );

grant select, insert, update, delete on public.creator_learn_posts to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('creator-learn', 'creator-learn', true, 5242880,
  array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists creator_learn_images_public_read on storage.objects;
create policy creator_learn_images_public_read on storage.objects
  for select to public using (bucket_id = 'creator-learn');
drop policy if exists creator_learn_images_admin_insert on storage.objects;
create policy creator_learn_images_admin_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'creator-learn' and public.is_admin() and name !~ '\.\.'
  );
drop policy if exists creator_learn_images_admin_delete on storage.objects;
create policy creator_learn_images_admin_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'creator-learn' and public.is_admin()
  );
