-- A successful chapter read counted only on chapters, while catalog and
-- creator pages display works.views. Keep both counters in the same transaction.
create or replace function public.record_chapter_view(p_chapter uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v integer;
  v_work uuid;
begin
  select work_id into v_work from public.chapters where id = p_chapter;
  if not public.chapter_visible(p_chapter) then
    return coalesce((select views from public.chapters where id = p_chapter), 0);
  end if;
  if public.owns_work(v_work) then
    return coalesce((select views from public.chapters where id = p_chapter), 0);
  end if;
  update public.chapters set views = views + 1 where id = p_chapter returning views into v;
  update public.works set views = views + 1 where id = v_work;
  return coalesce(v, 0);
end;
$$;

-- Existing chapter reads occurred before the work counter was connected.
update public.works w
set views = greatest(w.views, chapter_totals.total_views)
from (
  select work_id, sum(views)::integer as total_views
  from public.chapters
  group by work_id
) chapter_totals
where w.id = chapter_totals.work_id
  and w.views < chapter_totals.total_views;
