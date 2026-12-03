-- Admin list all works (bypasses SELECT RLS edge-cases on draft/pending)
create or replace function public.admin_list_works()
returns setof public.works
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  return query
    select w.*
    from public.works w
    order by w.created_at desc nulls last;
end;
$$;

revoke all on function public.admin_list_works() from public, anon, authenticated, service_role;
grant execute on function public.admin_list_works() to authenticated;
