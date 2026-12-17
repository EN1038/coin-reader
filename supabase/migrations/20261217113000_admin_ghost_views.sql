-- Admin accounts are "ghost" readers: opening a work/chapter must not inflate views.
-- Owners already skip; extend the same rule to anyone in app_admins (via is_admin()).

create or replace function public.record_work_view(p_work uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v integer;
begin
  if not public.work_visible(p_work)
     or public.owns_work(p_work)
     or public.is_admin() then
    return coalesce((select views from public.works where id = p_work), 0);
  end if;
  update public.works set views = views + 1 where id = p_work returning views into v;
  return coalesce(v, 0);
end;
$$;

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
  if public.owns_work(v_work) or public.is_admin() then
    return coalesce((select views from public.chapters where id = p_chapter), 0);
  end if;
  update public.chapters set views = views + 1 where id = p_chapter returning views into v;
  update public.works set views = views + 1 where id = v_work;
  return coalesce(v, 0);
end;
$$;

notify pgrst, 'reload schema';
