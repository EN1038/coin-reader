-- Writer chapter real path: fields, storage read, publish/hide RPCs, edit log, page replace
begin;

alter table public.chapters
  add column if not exists description text not null default '',
  add column if not exists reading_format text not null default 'webtoon'
    check (reading_format in ('webtoon', 'page')),
  add column if not exists page_count integer not null default 0 check (page_count >= 0),
  add column if not exists views integer not null default 0 check (views >= 0);

create table if not exists public.chapter_edit_log (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  actor_id uuid references public.profiles(id),
  summary text not null check (length(trim(summary)) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.chapter_edit_log enable row level security;
grant select on public.chapter_edit_log to authenticated;
grant insert on public.chapter_edit_log to authenticated, service_role;

drop policy if exists chapter_edit_log_owner_read on public.chapter_edit_log;
create policy chapter_edit_log_owner_read on public.chapter_edit_log
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.chapters c
      where c.id = chapter_id and public.owns_work(c.work_id)
    )
  );

drop policy if exists chapter_edit_log_owner_insert on public.chapter_edit_log;
create policy chapter_edit_log_owner_insert on public.chapter_edit_log
  for insert to authenticated
  with check (
    actor_id = auth.uid()
    and exists (
      select 1 from public.chapters c
      where c.id = chapter_id and public.owns_work(c.work_id)
    )
  );

-- Owner can read/write own manga page objects (draft + post-publish edit)
drop policy if exists author_read_own_pages on storage.objects;
create policy author_read_own_pages on storage.objects
  for select to authenticated
  using (
    bucket_id = 'manga-pages'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists author_update_own_pages on storage.objects;
create policy author_update_own_pages on storage.objects
  for update to authenticated
  using (
    bucket_id = 'manga-pages'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'manga-pages'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists author_delete_own_pages on storage.objects;
create policy author_delete_own_pages on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'manga-pages'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists author_upload_page on storage.objects;
create policy author_upload_page on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'manga-pages'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.chapters c
      where c.id::text = (storage.foldername(name))[2]
        and c.content_type = 'manga'
        and public.owns_work(c.work_id)
    )
    and name !~ '\.\.'
  );

create or replace function public.log_chapter_edit(p_chapter uuid, p_summary text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  if not exists (select 1 from public.chapters c where c.id = p_chapter and public.owns_work(c.work_id))
     and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  insert into public.chapter_edit_log(chapter_id, actor_id, summary)
  values (p_chapter, auth.uid(), left(trim(p_summary), 500));
end;
$$;

revoke all on function public.log_chapter_edit(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.log_chapter_edit(uuid, text) to authenticated;

-- Publish chapter (and promote parent work if still draft)
create or replace function public.publish_chapter(p_chapter uuid, p_publish_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
  w public.works;
  when_at timestamptz := coalesce(p_publish_at, now());
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.owns_work(c.work_id) then raise exception 'FORBIDDEN'; end if;
  select * into w from public.works where id = c.work_id for update;
  if w.kind = 'manga' and c.page_count < 1
     and not exists (select 1 from public.chapter_pages p where p.chapter_id = c.id) then
    raise exception 'NO_PAGES';
  end if;
  if w.kind = 'novel'
     and not exists (select 1 from public.chapter_contents cc where cc.chapter_id = c.id and length(trim(cc.body)) > 0) then
    raise exception 'NO_CONTENT';
  end if;

  update public.chapters
  set status = 'published',
      publish_at = when_at,
      page_count = coalesce((select count(*)::int from public.chapter_pages p where p.chapter_id = c.id), c.page_count)
  where id = c.id
  returning * into c;

  if w.status = 'draft' then
    update public.works
    set status = 'published',
        published_at = least(coalesce(w.published_at, when_at), when_at),
        chapter_count = (select count(*)::int from public.chapters ch where ch.work_id = w.id and ch.status = 'published'),
        latest_at = when_at
    where id = w.id;
  else
    update public.works
    set chapter_count = (select count(*)::int from public.chapters ch where ch.work_id = w.id and ch.status = 'published'),
        latest_at = greatest(coalesce(w.latest_at, when_at), when_at)
    where id = w.id;
  end if;

  perform public.log_chapter_edit(c.id, 'publish');
  return jsonb_build_object(
    'chapter_id', c.id,
    'status', c.status,
    'publish_at', c.publish_at,
    'work_id', c.work_id
  );
end;
$$;

revoke all on function public.publish_chapter(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.publish_chapter(uuid, timestamptz) to authenticated;

-- Hide published chapter (suspended)
create or replace function public.hide_chapter(p_chapter uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.owns_work(c.work_id) and not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.chapters set status = 'suspended' where id = c.id returning * into c;
  update public.works
  set chapter_count = (select count(*)::int from public.chapters ch where ch.work_id = c.work_id and ch.status = 'published')
  where id = c.work_id;
  perform public.log_chapter_edit(c.id, 'hide');
  return jsonb_build_object('chapter_id', c.id, 'status', c.status);
end;
$$;

revoke all on function public.hide_chapter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.hide_chapter(uuid) to authenticated;

-- Update metadata on published/draft chapter
create or replace function public.writer_update_chapter(
  p_chapter uuid,
  p_title text,
  p_description text,
  p_number integer,
  p_pricing text,
  p_coin_price integer,
  p_reading_format text,
  p_follow_to_read boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
  pricing_v public.pricing_kind;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.owns_work(c.work_id) then raise exception 'FORBIDDEN'; end if;
  if p_title is null or length(trim(p_title)) < 1 then raise exception 'INVALID_TITLE'; end if;
  if p_number is null or p_number < 1 then raise exception 'INVALID_NUMBER'; end if;
  if p_pricing not in ('free', 'coin') then raise exception 'INVALID_PRICING'; end if;
  if p_reading_format is not null and p_reading_format not in ('webtoon', 'page') then raise exception 'INVALID_FORMAT'; end if;
  pricing_v := p_pricing::public.pricing_kind;
  if pricing_v = 'free' then
    p_coin_price := 0;
  elsif coalesce(p_coin_price, 0) <= 0 then
    raise exception 'INVALID_PRICE';
  end if;

  update public.chapters
  set title = left(trim(p_title), 200),
      description = coalesce(p_description, ''),
      number = p_number,
      pricing = pricing_v,
      coin_price = coalesce(p_coin_price, 0),
      reading_format = coalesce(p_reading_format, reading_format),
      follow_to_read = coalesce(p_follow_to_read, follow_to_read)
  where id = c.id
  returning * into c;

  perform public.log_chapter_edit(c.id, 'update_meta');
  return jsonb_build_object('chapter_id', c.id, 'status', c.status, 'number', c.number);
end;
$$;

revoke all on function public.writer_update_chapter(uuid, text, text, integer, text, integer, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.writer_update_chapter(uuid, text, text, integer, text, integer, text, boolean)
  to authenticated;

-- Replace all pages for a chapter (draft or published owner)
create or replace function public.writer_set_chapter_pages(
  p_chapter uuid,
  p_paths text[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
  i integer;
  path text;
  uid text := auth.uid()::text;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.owns_work(c.work_id) then raise exception 'FORBIDDEN'; end if;
  if c.content_type <> 'manga' then raise exception 'NOT_MANGA'; end if;
  if p_paths is null then raise exception 'INVALID_PAGES'; end if;

  delete from public.chapter_pages where chapter_id = c.id;

  i := 1;
  foreach path in array p_paths loop
    if path is null or path !~ ('^' || uid || '/' || c.id::text || '/') then
      raise exception 'INVALID_PATH';
    end if;
    if path ~ '\.\.' then raise exception 'INVALID_PATH'; end if;
    insert into public.chapter_pages(chapter_id, page_number, storage_path)
    values (c.id, i, path);
    i := i + 1;
  end loop;

  update public.chapters set page_count = coalesce(array_length(p_paths, 1), 0) where id = c.id;
  perform public.log_chapter_edit(c.id, 'set_pages:' || coalesce(array_length(p_paths, 1), 0)::text);
  return jsonb_build_object('chapter_id', c.id, 'page_count', coalesce(array_length(p_paths, 1), 0));
end;
$$;

revoke all on function public.writer_set_chapter_pages(uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.writer_set_chapter_pages(uuid, text[]) to authenticated;

-- Novel body replace (draft or published owner)
create or replace function public.writer_set_chapter_content(
  p_chapter uuid,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.owns_work(c.work_id) then raise exception 'FORBIDDEN'; end if;
  if c.content_type <> 'novel' then raise exception 'NOT_NOVEL'; end if;
  insert into public.chapter_contents(chapter_id, body)
  values (c.id, coalesce(p_body, ''))
  on conflict (chapter_id) do update set body = excluded.body;
  perform public.log_chapter_edit(c.id, 'set_content');
  return jsonb_build_object('chapter_id', c.id);
end;
$$;

revoke all on function public.writer_set_chapter_content(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.writer_set_chapter_content(uuid, text) to authenticated;

-- Reader view counter (owner preview does not inflate via client skip)
create or replace function public.record_chapter_view(p_chapter uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v integer;
begin
  if not public.chapter_visible(p_chapter) then
    return coalesce((select views from public.chapters where id = p_chapter), 0);
  end if;
  if public.owns_work((select work_id from public.chapters where id = p_chapter)) then
    return coalesce((select views from public.chapters where id = p_chapter), 0);
  end if;
  update public.chapters set views = views + 1 where id = p_chapter returning views into v;
  return coalesce(v, 0);
end;
$$;

revoke all on function public.record_chapter_view(uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_chapter_view(uuid) to anon, authenticated;

commit;
