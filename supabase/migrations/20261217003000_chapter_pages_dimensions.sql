-- Store natural width/height per manga page so the reader can size frames
-- before images load (no letterbox jump). Old rows stay null; client falls back
-- to onLoad natural dimensions.

alter table public.chapter_pages
  add column if not exists width integer,
  add column if not exists height integer;

alter table public.chapter_pages
  drop constraint if exists chapter_pages_width_check;
alter table public.chapter_pages
  drop constraint if exists chapter_pages_height_check;
alter table public.chapter_pages
  add constraint chapter_pages_width_check check (width is null or width > 0);
alter table public.chapter_pages
  add constraint chapter_pages_height_check check (height is null or height > 0);

-- Replace 2-arg overload with optional dimension arrays (same call site still works).
drop function if exists public.writer_set_chapter_pages(uuid, text[]);

create or replace function public.writer_set_chapter_pages(
  p_chapter uuid,
  p_paths text[],
  p_widths integer[] default null,
  p_heights integer[] default null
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
  w integer;
  h integer;
  n integer;
  uid text := auth.uid()::text;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.owns_work(c.work_id) then raise exception 'FORBIDDEN'; end if;
  if c.content_type <> 'manga' then raise exception 'NOT_MANGA'; end if;
  if p_paths is null then raise exception 'INVALID_PAGES'; end if;

  n := coalesce(array_length(p_paths, 1), 0);
  if p_widths is not null and coalesce(array_length(p_widths, 1), 0) <> n then
    raise exception 'INVALID_PAGES';
  end if;
  if p_heights is not null and coalesce(array_length(p_heights, 1), 0) <> n then
    raise exception 'INVALID_PAGES';
  end if;

  delete from public.chapter_pages where chapter_id = c.id;

  i := 1;
  foreach path in array p_paths loop
    if path is null or path !~ ('^' || uid || '/' || c.id::text || '/') then
      raise exception 'INVALID_PATH';
    end if;
    if path ~ '\.\.' then raise exception 'INVALID_PATH'; end if;

    w := null;
    h := null;
    if p_widths is not null then w := p_widths[i]; end if;
    if p_heights is not null then h := p_heights[i]; end if;
    if w is not null and w <= 0 then w := null; end if;
    if h is not null and h <= 0 then h := null; end if;

    insert into public.chapter_pages(chapter_id, page_number, storage_path, width, height)
    values (c.id, i, path, w, h);
    i := i + 1;
  end loop;

  update public.chapters set page_count = n where id = c.id;
  perform public.log_chapter_edit(c.id, 'set_pages:' || n::text);
  return jsonb_build_object('chapter_id', c.id, 'page_count', n);
end;
$$;

revoke all on function public.writer_set_chapter_pages(uuid, text[], integer[], integer[])
  from public, anon, authenticated, service_role;
grant execute on function public.writer_set_chapter_pages(uuid, text[], integer[], integer[])
  to authenticated;

notify pgrst, 'reload schema';
