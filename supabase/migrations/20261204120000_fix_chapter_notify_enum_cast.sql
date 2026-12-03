-- Fix: publishing / submitting a chapter failed with
--   invalid input value for enum public.content_status: ""
-- Cause: trg_notify_new_chapter (backend/migrations/0103) used
--   coalesce(old.status, '') — '' is coerced to the content_status enum, which is not a valid label.
-- Fix: compare the enum directly (same pattern as trg_collection_on_chapter_publish).

create or replace function public.trg_notify_new_chapter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'published' then
      perform public.notify_bookshelf_new_chapter(new.id);
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status = 'published'
       and old.status is distinct from 'published' then
      perform public.notify_bookshelf_new_chapter(new.id);
    end if;
    return new;
  end if;

  return new;
end;
$$;
