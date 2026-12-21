-- Profile posts: the profile owner writes on their public page; visitors comment and like.
-- Separate from chapter/work comments. Images live in the public profile-posts bucket.

create table if not exists public.profile_posts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 2000),
  status text not null default 'visible' check (status in ('visible', 'hidden', 'deleted')),
  moderated_at timestamptz,
  moderated_by uuid references public.profiles(id),
  moderate_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (author_id = profile_id)
);

create index if not exists profile_posts_profile_created_idx
  on public.profile_posts (profile_id, created_at desc);

create table if not exists public.profile_post_images (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.profile_posts(id) on delete cascade,
  storage_path text not null check (storage_path !~ '(^/|\.\.)'),
  sort_order integer not null check (sort_order between 0 and 9),
  unique (post_id, sort_order),
  unique (storage_path)
);

create table if not exists public.profile_post_likes (
  post_id uuid not null references public.profile_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.profile_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.profile_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  parent_id uuid references public.profile_post_comments(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  status text not null default 'visible' check (status in ('visible', 'hidden', 'deleted')),
  moderated_at timestamptz,
  moderated_by uuid references public.profiles(id),
  moderate_note text,
  created_at timestamptz not null default now()
);

create index if not exists profile_post_comments_post_created_idx
  on public.profile_post_comments (post_id, created_at);

create table if not exists public.profile_post_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid references public.profile_posts(id) on delete cascade,
  comment_id uuid references public.profile_post_comments(id) on delete cascade,
  reason text not null check (char_length(trim(reason)) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'reviewed')),
  created_at timestamptz not null default now(),
  check (num_nonnulls(post_id, comment_id) = 1)
);

create unique index if not exists profile_post_reports_post_uniq
  on public.profile_post_reports (reporter_id, post_id)
  where post_id is not null;

create unique index if not exists profile_post_reports_comment_uniq
  on public.profile_post_reports (reporter_id, comment_id)
  where comment_id is not null;

alter table public.profile_posts enable row level security;
alter table public.profile_post_images enable row level security;
alter table public.profile_post_likes enable row level security;
alter table public.profile_post_comments enable row level security;
alter table public.profile_post_reports enable row level security;

revoke all on public.profile_posts from public, anon, authenticated;
revoke all on public.profile_post_images from public, anon, authenticated;
revoke all on public.profile_post_likes from public, anon, authenticated;
revoke all on public.profile_post_comments from public, anon, authenticated;
revoke all on public.profile_post_reports from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-posts',
  'profile-posts',
  true,
  2097152,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists profile_post_images_select on storage.objects;
create policy profile_post_images_select on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'profile-posts');

drop policy if exists profile_post_images_insert on storage.objects;
create policy profile_post_images_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'profile-posts'
    and split_part(name, '/', 1) = auth.uid()::text
    and name !~ '\.\.'
  );

drop policy if exists profile_post_images_update on storage.objects;
create policy profile_post_images_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'profile-posts'
    and split_part(name, '/', 1) = auth.uid()::text
  )
  with check (
    bucket_id = 'profile-posts'
    and split_part(name, '/', 1) = auth.uid()::text
  );

drop policy if exists profile_post_images_delete on storage.objects;
create policy profile_post_images_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'profile-posts'
    and (
      split_part(name, '/', 1) = auth.uid()::text
      or public.is_admin()
    )
  );

create or replace function public.profile_post_display_name(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p.display_name ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      then split_part(p.display_name, '@', 1)
    else coalesce(nullif(trim(p.display_name), ''), 'ผู้อ่าน')
  end
  from public.profiles p
  where p.id = p_id;
$$;

create or replace function public.profile_post_is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.status = 'active'
  );
$$;

create or replace function public.profile_post_json(p_post public.profile_posts)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_post.id,
    'profile_id', p_post.profile_id,
    'author_id', p_post.author_id,
    'display_name', public.profile_post_display_name(p_post.author_id),
    'avatar_url', (select avatar_url from public.profiles where id = p_post.author_id),
    'body', p_post.body,
    'status', p_post.status,
    'created_at', p_post.created_at,
    'updated_at', p_post.updated_at,
    'like_count', (
      select count(*)::int from public.profile_post_likes l where l.post_id = p_post.id
    ),
    'liked_by_me', exists (
      select 1 from public.profile_post_likes l
      where l.post_id = p_post.id and l.user_id = auth.uid()
    ),
    'comment_count', (
      select count(*)::int
      from public.profile_post_comments c
      where c.post_id = p_post.id and c.status = 'visible'
    ),
    'images', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', i.id, 'storage_path', i.storage_path, 'sort_order', i.sort_order)
        order by i.sort_order
      )
      from public.profile_post_images i
      where i.post_id = p_post.id
    ), '[]'::jsonb)
  );
$$;

create or replace function public.list_profile_posts(
  p_profile uuid,
  p_limit integer default 20,
  p_before timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  out jsonb;
begin
  if p_profile is null then raise exception 'VALIDATION'; end if;
  if not exists (
    select 1 from public.profiles p where p.id = p_profile and p.status = 'active'
  ) then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(public.profile_post_json(picked.post) order by picked.created_at desc), '[]'::jsonb)
    into out
  from (
    select post, post.created_at
    from public.profile_posts post
    where post.profile_id = p_profile
      and post.status = 'visible'
      and (p_before is null or post.created_at < p_before)
      and (
        length(trim(post.body)) > 0
        or exists (select 1 from public.profile_post_images i where i.post_id = post.id)
      )
    order by post.created_at desc
    limit lim
  ) picked;

  return out;
end;
$$;

create or replace function public.get_profile_post(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  post public.profile_posts;
begin
  if p_post is null then raise exception 'VALIDATION'; end if;
  select * into post from public.profile_posts where id = p_post;
  if not found then raise exception 'NOT_FOUND'; end if;
  if post.status <> 'visible' and post.author_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'NOT_FOUND';
  end if;
  if not exists (
    select 1 from public.profiles p where p.id = post.profile_id and p.status = 'active'
  ) and post.author_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'NOT_FOUND';
  end if;
  return public.profile_post_json(post);
end;
$$;

create or replace function public.create_profile_post(p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  post public.profile_posts;
  body text := trim(coalesce(p_body, ''));
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.profile_post_is_active_user() then raise exception 'FORBIDDEN'; end if;
  if char_length(body) > 2000 then raise exception 'VALIDATION'; end if;

  insert into public.profile_posts (profile_id, author_id, body)
  values (u, u, body)
  returning * into post;

  return public.profile_post_json(post);
end;
$$;

create or replace function public.attach_profile_post_images(p_post uuid, p_paths text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  post public.profile_posts;
  path text;
  idx integer := 0;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if p_post is null or p_paths is null then raise exception 'VALIDATION'; end if;
  if coalesce(array_length(p_paths, 1), 0) < 1 or array_length(p_paths, 1) > 10 then
    raise exception 'VALIDATION';
  end if;

  select * into post from public.profile_posts where id = p_post for update;
  if not found or post.status = 'deleted' then raise exception 'NOT_FOUND'; end if;
  if post.author_id <> u then raise exception 'FORBIDDEN'; end if;
  if exists (select 1 from public.profile_post_images i where i.post_id = p_post) then
    raise exception 'VALIDATION';
  end if;

  foreach path in array p_paths loop
    if path is null
      or path !~ ('^' || u::text || '/' || p_post::text || '/[0-9]{1,2}\.(webp|jpg|jpeg|png)$')
    then
      raise exception 'VALIDATION';
    end if;
    insert into public.profile_post_images (post_id, storage_path, sort_order)
    values (p_post, path, idx);
    idx := idx + 1;
  end loop;

  update public.profile_posts set updated_at = now() where id = p_post returning * into post;
  return public.profile_post_json(post);
end;
$$;

create or replace function public.update_profile_post(p_post uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  post public.profile_posts;
  body text := trim(coalesce(p_body, ''));
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if p_post is null then raise exception 'VALIDATION'; end if;
  if char_length(body) > 2000 then raise exception 'VALIDATION'; end if;

  select * into post from public.profile_posts where id = p_post for update;
  if not found or post.status = 'deleted' then raise exception 'NOT_FOUND'; end if;
  if post.author_id <> u then raise exception 'FORBIDDEN'; end if;
  if body = '' and not exists (select 1 from public.profile_post_images i where i.post_id = p_post) then
    raise exception 'VALIDATION';
  end if;

  update public.profile_posts
  set body = body, updated_at = now()
  where id = p_post
  returning * into post;

  return public.profile_post_json(post);
end;
$$;

create or replace function public.delete_profile_post(p_post uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  post public.profile_posts;
  paths jsonb;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if p_post is null then raise exception 'VALIDATION'; end if;

  select * into post from public.profile_posts where id = p_post for update;
  if not found or post.status = 'deleted' then raise exception 'NOT_FOUND'; end if;
  if post.author_id <> u and not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select coalesce(jsonb_agg(i.storage_path order by i.sort_order), '[]'::jsonb)
    into paths
  from public.profile_post_images i
  where i.post_id = p_post;

  update public.profile_posts
  set status = 'deleted', updated_at = now()
  where id = p_post;

  return jsonb_build_object('id', p_post, 'paths', paths);
end;
$$;

create or replace function public.toggle_profile_post_like(p_post uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  post public.profile_posts;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.profile_post_is_active_user() then raise exception 'FORBIDDEN'; end if;
  if p_post is null then raise exception 'VALIDATION'; end if;

  select * into post from public.profile_posts where id = p_post;
  if not found or post.status <> 'visible' then raise exception 'NOT_FOUND'; end if;

  if exists (
    select 1 from public.profile_post_likes l where l.post_id = p_post and l.user_id = u
  ) then
    delete from public.profile_post_likes where post_id = p_post and user_id = u;
  else
    insert into public.profile_post_likes (post_id, user_id) values (p_post, u);
  end if;

  return public.profile_post_json(post);
end;
$$;

create or replace function public.list_profile_post_comments(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  post public.profile_posts;
  out jsonb;
begin
  if p_post is null then raise exception 'VALIDATION'; end if;
  select * into post from public.profile_posts where id = p_post;
  if not found then raise exception 'NOT_FOUND'; end if;
  if post.status <> 'visible' and post.author_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'NOT_FOUND';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at), '[]'::jsonb)
    into out
  from (
    select
      c.id,
      c.post_id,
      c.user_id,
      c.parent_id,
      public.profile_post_display_name(c.user_id) as display_name,
      (select avatar_url from public.profiles where id = c.user_id) as avatar_url,
      c.body,
      c.status,
      c.created_at
    from public.profile_post_comments c
    where c.post_id = p_post
      and c.status = 'visible'
      and (
        c.parent_id is null
        or exists (
          select 1 from public.profile_post_comments parent
          where parent.id = c.parent_id and parent.status = 'visible'
        )
      )
    order by c.created_at
  ) x;

  return out;
end;
$$;

create or replace function public.add_profile_post_comment(
  p_post uuid,
  p_body text,
  p_parent uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  post public.profile_posts;
  parent public.profile_post_comments;
  row public.profile_post_comments;
  body text := trim(coalesce(p_body, ''));
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.profile_post_is_active_user() then raise exception 'FORBIDDEN'; end if;
  if p_post is null then raise exception 'VALIDATION'; end if;
  if char_length(body) < 1 or char_length(body) > 1000 then raise exception 'VALIDATION'; end if;

  select * into post from public.profile_posts where id = p_post;
  if not found or post.status <> 'visible' then raise exception 'NOT_FOUND'; end if;

  if p_parent is not null then
    select * into parent from public.profile_post_comments where id = p_parent;
    if not found or parent.post_id <> p_post or parent.status <> 'visible' or parent.parent_id is not null then
      raise exception 'VALIDATION';
    end if;
  end if;

  insert into public.profile_post_comments (post_id, user_id, parent_id, body)
  values (p_post, u, p_parent, body)
  returning * into row;

  return jsonb_build_object(
    'id', row.id,
    'post_id', row.post_id,
    'user_id', row.user_id,
    'parent_id', row.parent_id,
    'display_name', public.profile_post_display_name(row.user_id),
    'avatar_url', (select avatar_url from public.profiles where id = row.user_id),
    'body', row.body,
    'status', row.status,
    'created_at', row.created_at
  );
end;
$$;

create or replace function public.delete_profile_post_comment(p_comment uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  row public.profile_post_comments;
  post public.profile_posts;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if p_comment is null then raise exception 'VALIDATION'; end if;

  select * into row from public.profile_post_comments where id = p_comment for update;
  if not found or row.status = 'deleted' then raise exception 'NOT_FOUND'; end if;
  select * into post from public.profile_posts where id = row.post_id;
  if row.user_id <> u and post.profile_id <> u and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  update public.profile_post_comments
  set status = 'deleted'
  where id = p_comment or parent_id = p_comment;

  return jsonb_build_object('id', p_comment, 'post_id', row.post_id);
end;
$$;

create or replace function public.report_profile_post(
  p_reason text,
  p_post uuid default null,
  p_comment uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  reason text := trim(coalesce(p_reason, ''));
  row public.profile_post_reports;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.profile_post_is_active_user() then raise exception 'FORBIDDEN'; end if;
  if char_length(reason) < 1 or char_length(reason) > 500 then raise exception 'VALIDATION'; end if;
  if (p_post is null) = (p_comment is null) then raise exception 'VALIDATION'; end if;

  if p_post is not null then
    if not exists (
      select 1 from public.profile_posts p where p.id = p_post and p.status = 'visible'
    ) then
      raise exception 'NOT_FOUND';
    end if;
  else
    if not exists (
      select 1 from public.profile_post_comments c where c.id = p_comment and c.status = 'visible'
    ) then
      raise exception 'NOT_FOUND';
    end if;
  end if;

  insert into public.profile_post_reports (reporter_id, post_id, comment_id, reason)
  values (u, p_post, p_comment, reason)
  on conflict do nothing
  returning * into row;

  if row.id is null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  return jsonb_build_object('id', row.id, 'ok', true, 'already', false);
end;
$$;

create or replace function public.admin_list_profile_posts(
  p_status text default null,
  p_q text default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  q text := nullif(trim(coalesce(p_q, '')), '');
  out jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      post.id,
      post.profile_id,
      post.author_id,
      public.profile_post_display_name(post.author_id) as display_name,
      post.body,
      post.status,
      post.created_at,
      post.moderated_at,
      post.moderate_note,
      (select count(*)::int from public.profile_post_likes l where l.post_id = post.id) as like_count,
      (select count(*)::int from public.profile_post_comments c where c.post_id = post.id and c.status = 'visible') as comment_count,
      (select count(*)::int from public.profile_post_images i where i.post_id = post.id) as image_count,
      (select count(*)::int from public.profile_post_reports r where r.post_id = post.id and r.status = 'open') as report_count
    from public.profile_posts post
    where (p_status is null or post.status = p_status)
      and (
        q is null
        or post.body ilike '%' || q || '%'
        or public.profile_post_display_name(post.author_id) ilike '%' || q || '%'
      )
    order by post.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

create or replace function public.admin_set_profile_post_status(
  p_post uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  post public.profile_posts;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_post is null or p_status not in ('visible', 'hidden', 'deleted') then
    raise exception 'VALIDATION';
  end if;

  update public.profile_posts
  set status = p_status,
      moderated_at = now(),
      moderated_by = auth.uid(),
      moderate_note = nullif(trim(coalesce(p_note, '')), ''),
      updated_at = now()
  where id = p_post
  returning * into post;

  if not found then raise exception 'NOT_FOUND'; end if;
  return jsonb_build_object('id', post.id, 'status', post.status);
end;
$$;

create or replace function public.admin_list_profile_post_comments(
  p_status text default null,
  p_q text default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  q text := nullif(trim(coalesce(p_q, '')), '');
  out jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      c.id,
      c.post_id,
      post.profile_id,
      c.user_id,
      public.profile_post_display_name(c.user_id) as display_name,
      c.body,
      c.status,
      c.created_at,
      c.moderated_at,
      c.moderate_note,
      (select count(*)::int from public.profile_post_reports r where r.comment_id = c.id and r.status = 'open') as report_count
    from public.profile_post_comments c
    join public.profile_posts post on post.id = c.post_id
    where (p_status is null or c.status = p_status)
      and (
        q is null
        or c.body ilike '%' || q || '%'
        or public.profile_post_display_name(c.user_id) ilike '%' || q || '%'
      )
    order by c.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

create or replace function public.admin_set_profile_post_comment_status(
  p_comment uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.profile_post_comments;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_comment is null or p_status not in ('visible', 'hidden', 'deleted') then
    raise exception 'VALIDATION';
  end if;

  update public.profile_post_comments
  set status = p_status,
      moderated_at = now(),
      moderated_by = auth.uid(),
      moderate_note = nullif(trim(coalesce(p_note, '')), '')
  where id = p_comment
  returning * into row;

  if not found then raise exception 'NOT_FOUND'; end if;
  return jsonb_build_object('id', row.id, 'status', row.status);
end;
$$;

alter table public.user_notifications drop constraint if exists user_notifications_kind_check;
alter table public.user_notifications add constraint user_notifications_kind_check
  check (kind in (
    'admin_chapter',
    'system',
    'payout',
    'author',
    'achievement',
    'collection',
    'creator_reward',
    'new_chapter',
    'profile_post'
  ));

alter table public.user_notifications add column if not exists href text;

create or replace function public.trg_profile_post_comment_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  post public.profile_posts;
  parent public.profile_post_comments;
  actor_name text;
  link text;
  note_title text;
begin
  if new.status <> 'visible' then
    return new;
  end if;

  select * into post from public.profile_posts where id = new.post_id;
  if not found or post.status <> 'visible' then
    return new;
  end if;

  actor_name := coalesce(public.profile_post_display_name(new.user_id), 'ผู้อ่าน');
  link := '/u/' || post.profile_id::text || '?view=public&tab=posts&post=' || post.id::text;

  if new.parent_id is null then
    if post.profile_id is distinct from new.user_id then
      note_title := left(actor_name || ' แสดงความคิดเห็นในโพสต์ของคุณ', 200);
      insert into public.user_notifications (user_id, kind, title, body, href)
      values (post.profile_id, 'profile_post', note_title, left(trim(new.body), 2000), link);
    end if;
  else
    select * into parent from public.profile_post_comments where id = new.parent_id;
    if found and parent.user_id is distinct from new.user_id then
      note_title := left(actor_name || ' ตอบกลับความคิดเห็นของคุณ', 200);
      insert into public.user_notifications (user_id, kind, title, body, href)
      values (parent.user_id, 'profile_post', note_title, left(trim(new.body), 2000), link);
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profile_post_comment_notify on public.profile_post_comments;
create trigger trg_profile_post_comment_notify
  after insert on public.profile_post_comments
  for each row
  execute function public.trg_profile_post_comment_notify();

create or replace function public.list_my_notifications(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  out jsonb;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      n.id::text as id,
      n.user_id::text as user_id,
      n.kind,
      n.title,
      n.body,
      n.work_id::text as work_id,
      n.chapter_id::text as chapter_id,
      w.slug as work_slug,
      w.kind as work_kind,
      c.number as chapter_number,
      n.href,
      n.created_at,
      (n.read_at is not null) as read
    from public.user_notifications n
    left join public.works w on w.id = n.work_id
    left join public.chapters c on c.id = n.chapter_id
    where n.user_id = u
    order by n.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

revoke all on function public.profile_post_display_name(uuid) from public, anon, authenticated, service_role;
revoke all on function public.profile_post_is_active_user() from public, anon, authenticated, service_role;
revoke all on function public.profile_post_json(public.profile_posts) from public, anon, authenticated, service_role;
revoke all on function public.list_profile_posts(uuid, integer, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.get_profile_post(uuid) from public, anon, authenticated, service_role;
revoke all on function public.create_profile_post(text) from public, anon, authenticated, service_role;
revoke all on function public.attach_profile_post_images(uuid, text[]) from public, anon, authenticated, service_role;
revoke all on function public.update_profile_post(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.delete_profile_post(uuid) from public, anon, authenticated, service_role;
revoke all on function public.toggle_profile_post_like(uuid) from public, anon, authenticated, service_role;
revoke all on function public.list_profile_post_comments(uuid) from public, anon, authenticated, service_role;
revoke all on function public.add_profile_post_comment(uuid, text, uuid) from public, anon, authenticated, service_role;
revoke all on function public.delete_profile_post_comment(uuid) from public, anon, authenticated, service_role;
revoke all on function public.report_profile_post(text, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.admin_list_profile_posts(text, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_set_profile_post_status(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.admin_list_profile_post_comments(text, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_set_profile_post_comment_status(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.trg_profile_post_comment_notify() from public, anon, authenticated, service_role;
revoke all on function public.list_my_notifications(integer) from public, anon, authenticated, service_role;

grant execute on function public.list_profile_posts(uuid, integer, timestamptz) to anon, authenticated;
grant execute on function public.get_profile_post(uuid) to anon, authenticated;
grant execute on function public.list_profile_post_comments(uuid) to anon, authenticated;
grant execute on function public.create_profile_post(text) to authenticated;
grant execute on function public.attach_profile_post_images(uuid, text[]) to authenticated;
grant execute on function public.update_profile_post(uuid, text) to authenticated;
grant execute on function public.delete_profile_post(uuid) to authenticated;
grant execute on function public.toggle_profile_post_like(uuid) to authenticated;
grant execute on function public.add_profile_post_comment(uuid, text, uuid) to authenticated;
grant execute on function public.delete_profile_post_comment(uuid) to authenticated;
grant execute on function public.report_profile_post(text, uuid, uuid) to authenticated;
grant execute on function public.admin_list_profile_posts(text, text, integer) to authenticated;
grant execute on function public.admin_set_profile_post_status(uuid, text, text) to authenticated;
grant execute on function public.admin_list_profile_post_comments(text, text, integer) to authenticated;
grant execute on function public.admin_set_profile_post_comment_status(uuid, text, text) to authenticated;
grant execute on function public.list_my_notifications(integer) to authenticated;
