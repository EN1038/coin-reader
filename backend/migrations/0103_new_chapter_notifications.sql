-- New-chapter in-app notifications for bookshelf followers ("follow work").
-- Fires when a chapter first becomes published; readers can list / mark-read their own rows.

begin;

-- ── Kind: new_chapter ───────────────────────────────────────────────────────
alter table public.user_notifications drop constraint if exists user_notifications_kind_check;
alter table public.user_notifications add constraint user_notifications_kind_check
  check (kind in (
    'admin_chapter',
    'system',
    'payout',
    'author',
    'achievement',
    'collection',
    'creator_reward',
    'new_chapter'
  ));

-- Avoid duplicate fan-out for the same chapter → same reader
create unique index if not exists user_notifications_new_chapter_uniq
  on public.user_notifications (user_id, chapter_id)
  where kind = 'new_chapter' and chapter_id is not null;

-- Readers may update only their own read_at (mark-as-read)
drop policy if exists user_notifications_self_update on public.user_notifications;
create policy user_notifications_self_update on public.user_notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant update (read_at) on public.user_notifications to authenticated;

-- ── Fan-out helper ──────────────────────────────────────────────────────────
create or replace function public.notify_bookshelf_new_chapter(p_chapter uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
  w public.works;
  author_uid uuid;
  title text;
  body text;
  n integer := 0;
begin
  select * into c from public.chapters where id = p_chapter;
  if not found then return 0; end if;
  if c.status <> 'published' then return 0; end if;

  select * into w from public.works where id = c.work_id;
  if not found then return 0; end if;
  if w.status <> 'published' then return 0; end if;

  select a.user_id into author_uid
  from public.authors a
  where a.id = w.author_id;

  title := format('ตอนใหม่ · %s', left(trim(w.title), 160));
  if length(trim(coalesce(c.title, ''))) > 0 then
    body := format('ตอนที่ %s · %s', c.number, left(trim(c.title), 180));
  else
    body := format('อัปเดตตอนที่ %s แล้ว — แตะเพื่ออ่าน', c.number);
  end if;

  insert into public.user_notifications (user_id, kind, title, body, work_id, chapter_id)
  select
    b.user_id,
    'new_chapter',
    title,
    body,
    w.id,
    c.id
  from public.bookshelf b
  where b.work_id = w.id
    and (author_uid is null or b.user_id is distinct from author_uid)
  on conflict do nothing;

  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.notify_bookshelf_new_chapter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.notify_bookshelf_new_chapter(uuid) to service_role;

-- ── Trigger: first transition → published ───────────────────────────────────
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
       and coalesce(old.status, '') is distinct from 'published' then
      perform public.notify_bookshelf_new_chapter(new.id);
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_new_chapter on public.chapters;
create trigger trg_notify_new_chapter
  after insert or update of status on public.chapters
  for each row
  execute function public.trg_notify_new_chapter();

-- ── List / mark-read RPCs (enriched + single-id mark) ───────────────────────
create or replace function public.list_my_notifications(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  lim integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  out jsonb;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      n.id::text as id,
      n.user_id::text as user_id,
      n.kind,
      n.title,
      n.body,
      n.work_id::text as work_id,
      n.chapter_id::text as chapter_id,
      w.slug as work_slug,
      w.kind as work_kind,
      c.number as chapter_number,
      n.created_at,
      (n.read_at is not null) as read
    from public.user_notifications n
    left join public.works w on w.id = n.work_id
    left join public.chapters c on c.id = n.chapter_id
    where n.user_id = u
    order by n.created_at desc
    limit lim
  ) x;

  return out;
end;
$$;

create or replace function public.mark_my_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  n integer;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  update public.user_notifications
  set read_at = coalesce(read_at, now())
  where user_id = u and read_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.mark_my_notification_read(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  n integer;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if p_id is null then raise exception 'VALIDATION'; end if;

  update public.user_notifications
  set read_at = coalesce(read_at, now())
  where id = p_id
    and user_id = u;

  get diagnostics n = row_count;
  return n > 0;
end;
$$;

revoke all on function public.list_my_notifications(integer) from public, anon, authenticated, service_role;
revoke all on function public.mark_my_notifications_read() from public, anon, authenticated, service_role;
revoke all on function public.mark_my_notification_read(uuid) from public, anon, authenticated, service_role;

grant execute on function public.list_my_notifications(integer) to authenticated;
grant execute on function public.mark_my_notifications_read() to authenticated;
grant execute on function public.mark_my_notification_read(uuid) to authenticated;

commit;
