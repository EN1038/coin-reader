create or replace function public.writer_set_work_publication(p_work_id uuid, p_status text)
returns public.works
language plpgsql security definer set search_path = ''
as $$
declare
  v_author uuid;
  v_work public.works;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  select id into v_author from public.authors where user_id = auth.uid() and status = 'approved';
  if v_author is null then raise exception 'AUTHOR_UNAVAILABLE'; end if;
  if p_status is null or p_status not in ('draft', 'pending_review') then
    raise exception 'INVALID_PUBLICATION_STATUS';
  end if;
  select * into v_work from public.works where id = p_work_id and author_id = v_author for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_work.status not in ('draft', 'pending_review', 'published') then raise exception 'WORK_RESTRICTED'; end if;
  if p_status = 'pending_review' and v_work.status = 'published' then raise exception 'INVALID_PUBLICATION_STATUS'; end if;
  update public.works set status = p_status::public.content_status where id = v_work.id returning * into v_work;
  return v_work;
end;
$$;
revoke all on function public.writer_set_work_publication(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.writer_set_work_publication(uuid,text) to authenticated;