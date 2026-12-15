-- Creator soft-delete: hide work from their list + public catalog; keep rows for purchase history.

alter table public.works
  add column if not exists deleted_at timestamptz;

create index if not exists works_author_alive
  on public.works (author_id, created_at desc)
  where deleted_at is null;

create or replace function public.writer_delete_work(p_work_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author uuid;
  v_work public.works;
  ch_n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'LOGIN_REQUIRED';
  end if;

  select id into v_author
  from public.authors
  where user_id = auth.uid() and status = 'approved';
  if v_author is null then
    raise exception 'AUTHOR_UNAVAILABLE';
  end if;

  select * into v_work
  from public.works
  where id = p_work_id and author_id = v_author
  for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if v_work.deleted_at is not null then
    return jsonb_build_object(
      'work_id', v_work.id,
      'deleted', true,
      'replayed', true
    );
  end if;

  if v_work.status in ('suspended', 'takedown') then
    raise exception 'WORK_RESTRICTED';
  end if;

  update public.works
  set
    deleted_at = now(),
    status = 'draft'::public.content_status,
    published_at = null
  where id = v_work.id
  returning * into v_work;

  update public.chapters
  set status = 'suspended'::public.content_status
  where work_id = v_work.id
    and status = 'published'::public.content_status;
  get diagnostics ch_n = row_count;

  update public.works
  set chapter_count = 0
  where id = v_work.id;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'WRITER_WORK_DELETE',
    'works',
    v_work.id::text,
    jsonb_build_object(
      'title', v_work.title,
      'chapters_suspended', ch_n
    )
  );

  return jsonb_build_object(
    'work_id', v_work.id,
    'deleted', true,
    'chapters_suspended', ch_n,
    'replayed', false
  );
end;
$$;

revoke all on function public.writer_delete_work(uuid) from public, anon, authenticated, service_role;
grant execute on function public.writer_delete_work(uuid) to authenticated;
