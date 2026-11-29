-- Creator can block readers from commenting on their works.

begin;

create table if not exists public.writer_blocks (
  author_id uuid not null references public.authors(id) on delete cascade,
  blocked_user_id uuid not null references auth.users(id) on delete cascade,
  note text,
  created_at timestamptz not null default now(),
  primary key (author_id, blocked_user_id)
);

create index if not exists writer_blocks_user_idx
  on public.writer_blocks (blocked_user_id);

alter table public.writer_blocks enable row level security;

grant select on public.writer_blocks to authenticated;
grant insert, update, delete on public.writer_blocks to authenticated;

drop policy if exists writer_blocks_owner_all on public.writer_blocks;
create policy writer_blocks_owner_all on public.writer_blocks
  for all to authenticated
  using (
    exists (
      select 1 from public.authors a
      where a.id = author_id and a.user_id = auth.uid() and a.status = 'approved'
    )
  )
  with check (
    exists (
      select 1 from public.authors a
      where a.id = author_id and a.user_id = auth.uid() and a.status = 'approved'
    )
  );

-- True when auth.uid() is blocked by the author of the chapter/work target.
create or replace function public.is_blocked_from_commenting(
  p_chapter uuid,
  p_work uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.writer_blocks wb
    where wb.blocked_user_id = auth.uid()
      and wb.author_id = coalesce(
        (select w.author_id from public.works w where w.id = p_work),
        (
          select w.author_id
          from public.chapters ch
          join public.works w on w.id = ch.work_id
          where ch.id = p_chapter
        )
      )
  );
$$;

revoke all on function public.is_blocked_from_commenting(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.is_blocked_from_commenting(uuid, uuid)
  to authenticated, anon, service_role;

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'visible'
    and not public.is_blocked_from_commenting(chapter_id, work_id)
    and (
      (chapter_id is not null and public.can_read_chapter(chapter_id))
      or (
        work_id is not null
        and (
          public.work_visible(work_id)
          or public.owns_work(work_id)
          or public.is_admin()
        )
      )
    )
  );

create or replace function public.writer_list_blocks(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := public.writer_require_author();
  lim integer := least(greatest(coalesce(p_limit, 200), 1), 500);
  out jsonb;
begin
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      wb.blocked_user_id::text as user_id,
      coalesce(p.display_name, 'ผู้อ่าน') as display_name,
      p.avatar_url,
      wb.note,
      wb.created_at
    from public.writer_blocks wb
    left join public.profiles p on p.id = wb.blocked_user_id
    where wb.author_id = aid
    order by wb.created_at desc
    limit lim
  ) x;
  return out;
end;
$$;

create or replace function public.writer_block_user(
  p_user uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := public.writer_require_author();
  note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if p_user is null then raise exception 'USER_REQUIRED'; end if;
  if p_user = auth.uid() then raise exception 'CANNOT_BLOCK_SELF'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'USER_NOT_FOUND';
  end if;

  insert into public.writer_blocks as wb (author_id, blocked_user_id, note, created_at)
  values (aid, p_user, note, now())
  on conflict (author_id, blocked_user_id) do update
  set note = excluded.note;

  -- Hide existing visible comments from this user on the creator's works
  update public.comments c
  set
    status = 'hidden',
    moderated_at = now(),
    moderated_by = auth.uid(),
    moderate_note = coalesce(note, 'blocked by creator')
  where c.user_id = p_user
    and coalesce(c.status, 'visible') = 'visible'
    and (
      exists (
        select 1 from public.works w
        where w.id = c.work_id and w.author_id = aid
      )
      or exists (
        select 1
        from public.chapters ch
        join public.works w on w.id = ch.work_id
        where ch.id = c.chapter_id and w.author_id = aid
      )
    );

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'WRITER_BLOCK_USER',
    'writer_blocks',
    p_user::text,
    jsonb_build_object('author_id', aid, 'note', note)
  );

  return jsonb_build_object('user_id', p_user::text, 'blocked', true);
end;
$$;

create or replace function public.writer_unblock_user(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid := public.writer_require_author();
  deleted integer;
begin
  if p_user is null then raise exception 'USER_REQUIRED'; end if;
  delete from public.writer_blocks
  where author_id = aid and blocked_user_id = p_user;
  get diagnostics deleted = row_count;
  if deleted = 0 then raise exception 'NOT_FOUND'; end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'WRITER_UNBLOCK_USER',
    'writer_blocks',
    p_user::text,
    jsonb_build_object('author_id', aid)
  );

  return jsonb_build_object('user_id', p_user::text, 'blocked', false);
end;
$$;

revoke all on function public.writer_list_blocks(integer) from public, anon, authenticated, service_role;
grant execute on function public.writer_list_blocks(integer) to authenticated;

revoke all on function public.writer_block_user(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.writer_block_user(uuid, text) to authenticated;

revoke all on function public.writer_unblock_user(uuid) from public, anon, authenticated, service_role;
grant execute on function public.writer_unblock_user(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
