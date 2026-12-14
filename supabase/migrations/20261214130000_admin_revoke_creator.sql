-- Admin can demote an approved/suspended Creator back to reader application state:
-- status=rejected, approved_at cleared (required by authors_reapply), published works hidden.
-- Also one-shot demote for stockcomic.com/u/porrsan4 (PB Punnavich) per ops request.

create or replace function public.admin_revoke_creator(
  p_author uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  why text := trim(coalesce(p_reason, ''));
  hidden_n integer := 0;
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;

  if length(why) < 10 then
    why := 'ถอดสิทธิ์ Creator โดยแอดมิน · ให้สมัครใหม่ในฐานะนักอ่าน';
  end if;
  why := left(why, 1000);

  select * into a from public.authors where id = p_author for update;
  if not found then
    raise exception 'AUTHOR_NOT_FOUND';
  end if;

  if a.status = 'pending' then
    raise exception 'AUTHOR_REVIEW_CONFLICT';
  end if;

  if a.status = 'rejected' and a.approved_at is null then
    return jsonb_build_object(
      'author_id', a.id,
      'status', a.status,
      'reject_reason', a.reject_reason,
      'works_suspended', 0,
      'replayed', true
    );
  end if;

  update public.authors
  set
    status = 'rejected',
    approved_at = null,
    reject_reason = why
  where id = p_author
  returning * into a;

  update public.works
  set status = 'suspended'
  where author_id = p_author
    and status = 'published';
  get diagnostics hidden_n = row_count;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_AUTHOR_REVOKE',
    'authors',
    p_author::text,
    jsonb_build_object(
      'status', a.status,
      'reason', why,
      'display_name', a.display_name,
      'works_suspended', hidden_n
    )
  );

  return jsonb_build_object(
    'author_id', a.id,
    'status', a.status,
    'reject_reason', a.reject_reason,
    'works_suspended', hidden_n,
    'replayed', false
  );
end;
$$;

revoke all on function public.admin_revoke_creator(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_revoke_creator(uuid, text) to authenticated;

-- Keep set-status path consistent: rejecting an approved Creator must clear approved_at
-- and hide published works so re-apply (authors_reapply) works.
create or replace function public.admin_set_author_status(
  p_author uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.author_status;
  a public.authors;
  why text := trim(coalesce(p_reason, ''));
  hidden_n integer := 0;
begin
  if not public.is_admin('moderator') then raise exception 'FORBIDDEN'; end if;
  if p_status is null or p_status not in ('approved', 'suspended', 'rejected') then
    raise exception 'INVALID_STATUS';
  end if;
  st := p_status::public.author_status;
  if length(why) < 10 then
    why := case
      when st = 'suspended' then 'ระงับโดยแอดมิน · ตรวจพฤติกรรม/เอกสาร'
      when st = 'approved' then 'เปิดใช้งานอีกครั้งโดยแอดมิน'
      when st = 'rejected' then 'ถอดสิทธิ์ Creator โดยแอดมิน · ให้สมัครใหม่ในฐานะนักอ่าน'
      else 'อัปเดตสถานะโดยแอดมิน'
    end;
  end if;
  why := left(why, 1000);

  select * into a from public.authors where id = p_author for update;
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  if a.status = 'pending' then
    raise exception 'AUTHOR_REVIEW_CONFLICT';
  end if;

  update public.authors
  set
    status = st,
    approved_at = case
      when st = 'approved' then coalesce(a.approved_at, now())
      when st = 'rejected' then null
      else a.approved_at
    end,
    reject_reason = case when st in ('suspended', 'rejected') then why else null end
  where id = p_author
  returning * into a;

  if st in ('suspended', 'rejected') then
    update public.works
    set status = 'suspended'
    where author_id = p_author and status = 'published';
    get diagnostics hidden_n = row_count;
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_AUTHOR_STATUS',
    'authors',
    p_author::text,
    jsonb_build_object(
      'status', st,
      'reason', why,
      'display_name', a.display_name,
      'works_suspended', hidden_n
    )
  );

  return jsonb_build_object(
    'author_id', a.id,
    'status', a.status,
    'reject_reason', a.reject_reason,
    'works_suspended', hidden_n
  );
end;
$$;

-- One-shot ops: demote public profile /u/porrsan4 if still approved.
do $$
declare
  aid uuid;
  res jsonb;
begin
  select a.id into aid
  from public.authors a
  join public.profiles p on p.id = a.user_id
  left join auth.users u on u.id = p.id
  where a.status in ('approved', 'suspended')
    and (
      public.profile_public_slug(u.email, p.display_name, p.id) = 'porrsan4'
      or lower(coalesce(a.display_name, '')) like 'pb punnavich%'
      or a.user_id::text like '5cba8bb3%'
    )
  order by a.approved_at desc nulls last
  limit 1;

  if aid is null then
    raise notice 'admin_revoke_creator one-shot: no matching approved/suspended author for porrsan4';
    return;
  end if;

  -- Call body inline (auth.uid() is null in migration — write audit with null actor).
  update public.authors
  set
    status = 'rejected',
    approved_at = null,
    reject_reason = 'ถอดสิทธิ์ Creator ตามคำขอแอดมิน · ให้สมัครใหม่ในฐานะนักอ่าน'
  where id = aid;

  update public.works
  set status = 'suspended'
  where author_id = aid and status = 'published';

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    null,
    'ADMIN_AUTHOR_REVOKE',
    'authors',
    aid::text,
    jsonb_build_object(
      'status', 'rejected',
      'reason', 'ถอดสิทธิ์ Creator ตามคำขอแอดมิน · ให้สมัครใหม่ในฐานะนักอ่าน',
      'source', 'migration_one_shot_porrsan4'
    )
  );

  raise notice 'admin_revoke_creator one-shot: revoked author %', aid;
end;
$$;
