-- Per-chapter unique buyer counts for the creator chapter table.
-- Counts distinct unlocks.user_id (chapter buy or work buy that granted the chapter).

create or replace function public.writer_chapter_buyer_counts(p_work uuid)
returns table(chapter_id uuid, buyers integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved';
  if not found then raise exception 'FORBIDDEN'; end if;
  if not exists (
    select 1 from public.works w
    where w.id = p_work and w.author_id = a.id and w.deleted_at is null
  ) then
    raise exception 'FORBIDDEN';
  end if;

  return query
  select
    c.id as chapter_id,
    coalesce(count(distinct u.user_id), 0)::integer as buyers
  from public.chapters c
  left join public.unlocks u on u.chapter_id = c.id
  where c.work_id = p_work
  group by c.id;
end;
$$;

revoke all on function public.writer_chapter_buyer_counts(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.writer_chapter_buyer_counts(uuid) to authenticated;

notify pgrst, 'reload schema';
