-- Admin comment moderation: hide / restore / soft-delete
begin;

alter table public.comments
  add column if not exists status text not null default 'visible'
    check (status in ('visible', 'hidden', 'deleted'));

alter table public.comments
  add column if not exists moderated_at timestamptz;

alter table public.comments
  add column if not exists moderated_by uuid references public.profiles(id);

alter table public.comments
  add column if not exists moderate_note text;

create index if not exists comments_status_created_idx
  on public.comments (status, created_at desc);

-- Public only sees visible comments
drop policy if exists comments_read on public.comments;
create policy comments_read on public.comments for select to anon, authenticated
  using (
    status = 'visible'
    and (
      (chapter_id is not null and public.can_read_chapter(chapter_id))
      or (work_id is not null and public.work_visible(work_id))
    )
  );

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'visible'
    and (
      (chapter_id is not null and public.can_read_chapter(chapter_id))
      or (work_id is not null and public.work_visible(work_id))
    )
  );

drop policy if exists comment_likes_read on public.comment_likes;
create policy comment_likes_read on public.comment_likes for select to anon, authenticated
  using (
    exists (
      select 1 from public.comments c
      where c.id = comment_id
        and c.status = 'visible'
        and (
          (c.chapter_id is not null and public.can_read_chapter(c.chapter_id))
          or (c.work_id is not null and public.work_visible(c.work_id))
        )
    )
  );

-- Admin list
create or replace function public.admin_list_comments(
  p_status text default null,
  p_q text default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 300);
  st text := nullif(trim(coalesce(p_status, '')), '');
  q text := nullif(trim(coalesce(p_q, '')), '');
  out jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if st in ('all', '') then st := null; end if;
  if st is not null and st not in ('visible', 'hidden', 'deleted') then
    raise exception 'INVALID_STATUS';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      c.id::text as id,
      c.chapter_id::text as chapter_id,
      c.work_id::text as work_id,
      c.user_id::text as user_id,
      coalesce(p.display_name, 'ผู้อ่าน') as display_name,
      c.body,
      c.status,
      c.created_at,
      c.moderated_at,
      c.moderate_note,
      coalesce(w.title, w2.title) as work_title,
      coalesce(w.slug, w2.slug) as work_slug,
      ch.number as chapter_number,
      ch.title as chapter_title,
      (select count(*)::int from public.comment_likes cl where cl.comment_id = c.id) as like_count
    from public.comments c
    left join public.profiles p on p.id = c.user_id
    left join public.works w on w.id = c.work_id
    left join public.chapters ch on ch.id = c.chapter_id
    left join public.works w2 on w2.id = ch.work_id
    where (st is null or c.status = st)
      and (
        q is null
        or c.body ilike '%' || q || '%'
        or coalesce(p.display_name, '') ilike '%' || q || '%'
        or coalesce(w.title, w2.title, '') ilike '%' || q || '%'
      )
    order by c.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

-- Admin set status: visible | hidden | deleted
create or replace function public.admin_set_comment_status(
  p_comment uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st text := trim(coalesce(p_status, ''));
  note text := nullif(trim(coalesce(p_note, '')), '');
  c public.comments;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if st not in ('visible', 'hidden', 'deleted') then
    raise exception 'INVALID_STATUS';
  end if;

  select * into c from public.comments where id = p_comment for update;
  if not found then raise exception 'NOT_FOUND'; end if;

  update public.comments
  set
    status = st,
    moderated_at = now(),
    moderated_by = auth.uid(),
    moderate_note = note
  where id = p_comment
  returning * into c;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_COMMENT_STATUS',
    'comments',
    p_comment::text,
    jsonb_build_object('status', st, 'note', note, 'body', left(c.body, 120))
  );

  return jsonb_build_object(
    'id', c.id,
    'status', c.status,
    'moderated_at', c.moderated_at
  );
end;
$$;

revoke all on function public.admin_list_comments(text, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_set_comment_status(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_comments(text, text, integer) to authenticated;
grant execute on function public.admin_set_comment_status(uuid, text, text) to authenticated;

commit;
