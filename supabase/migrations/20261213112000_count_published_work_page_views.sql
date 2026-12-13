-- Count visits to a published work page even when it has no readable chapters.
-- The browser limits repeated calls per tab; owners never increase their own count.
create or replace function public.record_work_view(p_work uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v integer;
begin
  if not exists (select 1 from public.works where id = p_work and status = 'published')
     or public.owns_work(p_work) then
    return coalesce((select views from public.works where id = p_work), 0);
  end if;
  update public.works set views = views + 1 where id = p_work returning views into v;
  return coalesce(v, 0);
end;
$$;

revoke all on function public.record_work_view(uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_work_view(uuid) to anon, authenticated;
