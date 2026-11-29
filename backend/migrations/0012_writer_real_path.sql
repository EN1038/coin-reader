-- Real writer path: apply / re-apply, admin review without mock gate, covers read, writer work columns, seed admin
begin;

-- Reject reason for authors
alter table public.authors
  add column if not exists reject_reason text;

-- Writer form fields on works
alter table public.works
  add column if not exists original_title text not null default '',
  add column if not exists short_synopsis text not null default '',
  add column if not exists language text not null default 'th'
    check (language in ('th', 'en')),
  add column if not exists age_rating text not null default 'all'
    check (age_rating in ('all', '13', '15', '18')),
  add column if not exists series_status text not null default 'ongoing'
    check (series_status in ('ongoing', 'completed')),
  add column if not exists category_ids text[] not null default '{}';

-- Self re-apply when rejected
drop policy if exists authors_reapply on public.authors;
create policy authors_reapply on public.authors
  for update to authenticated
  using (user_id = auth.uid() and status = 'rejected')
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and approved_at is null
  );

-- Owner can read own cover objects (signed URL preview)
drop policy if exists author_read_own_cover on storage.objects;
create policy author_read_own_cover on storage.objects
  for select to authenticated
  using (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists author_update_own_cover on storage.objects;
create policy author_update_own_cover on storage.objects
  for update to authenticated
  using (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Production admin review (no mock_enabled gate); still requires is_admin(moderator)
create or replace function public.admin_review_author(p_author uuid, p_decision text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected')
     or p_reason is null or length(trim(p_reason)) not between 10 and 1000 then
    raise exception 'INVALID_REVIEW';
  end if;
  select * into a from public.authors where id = p_author for update;
  if not found then
    raise exception 'AUTHOR_NOT_FOUND';
  end if;
  if a.status::text = p_decision then
    return jsonb_build_object(
      'author_id', a.id,
      'status', a.status,
      'approved_at', a.approved_at,
      'reject_reason', a.reject_reason,
      'replayed', true
    );
  end if;
  if a.status <> 'pending' then
    raise exception 'AUTHOR_REVIEW_CONFLICT';
  end if;
  update public.authors
  set
    status = p_decision::public.author_status,
    approved_at = case when p_decision = 'approved' then now() else null end,
    reject_reason = case when p_decision = 'rejected' then trim(p_reason) else null end
  where id = p_author
  returning * into a;
  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_AUTHOR_REVIEW',
    'authors',
    a.id::text,
    jsonb_build_object('decision', p_decision, 'reason', trim(p_reason))
  );
  return jsonb_build_object(
    'author_id', a.id,
    'status', a.status,
    'approved_at', a.approved_at,
    'reject_reason', a.reject_reason,
    'replayed', false
  );
end;
$$;

revoke all on function public.admin_review_author(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_review_author(uuid, text, text) to authenticated;

-- Seed demo@example.com as superadmin when profile exists
insert into public.app_admins(user_id, role)
select p.id, 'superadmin'
from public.profiles p
where lower(p.id::text) is not null
  and exists (
    select 1 from auth.users u
    where u.id = p.id and lower(u.email) = 'demo@example.com'
  )
on conflict (user_id) do update set role = excluded.role;

commit;
