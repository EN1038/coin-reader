-- Creator pen name (authors.display_name):
-- * validated on every write that sets it: trimmed, 1–80 chars, never an e-mail address
--   (pen names are public: on work cards, work pages and search results);
-- * copied to works.author_name whenever it changes, so every work card follows a rename
--   (author_set_profile already lets an approved Creator rename themselves; the copy on
--   each work was a snapshot taken at work creation and never refreshed).

begin;

create or replace function public.tg_author_pen_name_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.display_name is not distinct from old.display_name then
    return new;
  end if;
  new.display_name := btrim(regexp_replace(coalesce(new.display_name, ''), '\s+', ' ', 'g'));
  if char_length(new.display_name) < 1 or char_length(new.display_name) > 80 then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  if new.display_name ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  return new;
end;
$$;

drop trigger if exists author_pen_name_validate on public.authors;
create trigger author_pen_name_validate
  before insert or update of display_name on public.authors
  for each row execute function public.tg_author_pen_name_validate();

create or replace function public.tg_author_pen_name_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.works
     set author_name = new.display_name
   where author_id = new.id
     and author_name is distinct from new.display_name;
  return null;
end;
$$;

revoke all on function public.tg_author_pen_name_sync() from public, anon, authenticated;

drop trigger if exists author_pen_name_sync on public.authors;
create trigger author_pen_name_sync
  after update of display_name on public.authors
  for each row
  when (new.display_name is distinct from old.display_name)
  execute function public.tg_author_pen_name_sync();

-- One-off: bring any drifted copies in line with the current pen name.
update public.works w
   set author_name = a.display_name
  from public.authors a
 where a.id = w.author_id
   and w.author_name is distinct from a.display_name;

notify pgrst, 'reload schema';

commit;
