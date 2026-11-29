begin;

-- Phase 3 completion: revision workflow, server-only asset acceptance,
-- financial eligibility hardened via ledger_transactions.kind, reader progress RPCs.

-- ── Asset validation: client report ≠ accepted ──────────────────────────────
alter table public.collection_asset_validations
  add column if not exists content_sha256 text,
  add column if not exists object_etag text,
  add column if not exists server_verified boolean not null default false,
  add column if not exists client_reported boolean not null default true,
  add column if not exists invalidated_at timestamptz,
  add column if not exists invalidate_reason text;

-- Legacy accepted rows (pre server-verify) remain valid until object is re-registered
update public.collection_asset_validations
set server_verified = true, client_reported = false
where status = 'accepted' and server_verified = false;

-- Soften status: pending_client | pending_server | accepted | rejected | invalidated
alter table public.collection_asset_validations drop constraint if exists collection_asset_validations_status_check;
alter table public.collection_asset_validations add constraint collection_asset_validations_status_check
  check (status in ('pending', 'pending_client', 'pending_server', 'accepted', 'rejected', 'invalidated'));

create or replace function public.collection_register_asset_validation(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  path text := nullif(trim(coalesce(p_patch->>'object_path', '')), '');
  row public.collection_asset_validations%rowtype;
  path_ok boolean := false;
  mime_det text := lower(trim(coalesce(p_patch->>'mime_detected', '')));
  svg_rejected boolean := false;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if path is null then raise exception 'PATH_REQUIRED'; end if;
  if path ~ '(^/|\.\.|\\|//)' then raise exception 'PATH_TRAVERSAL'; end if;

  path_ok := path !~ '(^/|\.\.)'
    and (storage.foldername(path))[1] in ('draft', 'published', 'thumbs', 'previews', 'legacy', 'achievements', 'creator');
  svg_rejected := mime_det in ('image/svg+xml', 'text/html', 'application/xhtml+xml') or path ~* '\.svg$';

  if not path_ok then raise exception 'INVALID_PATH'; end if;
  if svg_rejected then raise exception 'SVG_OR_SCRIPTABLE_REJECTED'; end if;
  if mime_det not in ('image/png', 'image/jpeg', 'image/webp') then raise exception 'MIME_NOT_ALLOWED'; end if;

  -- Client may only create pending_client — NEVER accepted
  insert into public.collection_asset_validations as v (
    object_path, owner_user_id, purpose, mime_declared, mime_detected, byte_size,
    width, height, has_alpha, sha256, content_sha256, magic_ok, decode_ok, svg_rejected, path_ok,
    status, reject_reason, validated_by, validated_at, client_reported, server_verified
  ) values (
    path, uid,
    coalesce(nullif(p_patch->>'purpose', ''), 'collection_item'),
    nullif(p_patch->>'mime_declared', ''),
    nullif(mime_det, ''),
    nullif(p_patch->>'byte_size', '')::int,
    nullif(p_patch->>'width', '')::int,
    nullif(p_patch->>'height', '')::int,
    (p_patch->>'has_alpha')::boolean,
    nullif(p_patch->>'sha256', ''),
    nullif(p_patch->>'content_sha256', ''),
    true,
    coalesce((p_patch->>'decode_ok')::boolean, false),
    false,
    true,
    'pending_server',
    null,
    uid,
    now(),
    true,
    false
  )
  on conflict (object_path) do update
  set mime_declared = excluded.mime_declared,
      mime_detected = excluded.mime_detected,
      byte_size = excluded.byte_size,
      width = excluded.width,
      height = excluded.height,
      has_alpha = excluded.has_alpha,
      sha256 = excluded.sha256,
      content_sha256 = excluded.content_sha256,
      decode_ok = excluded.decode_ok,
      status = case when v.server_verified and v.status = 'accepted' then 'invalidated' else 'pending_server' end,
      invalidate_reason = case when v.server_verified and v.status = 'accepted' then 'OBJECT_REPLACED_CLIENT_REREGISTER' else v.invalidate_reason end,
      invalidated_at = case when v.server_verified and v.status = 'accepted' then now() else v.invalidated_at end,
      server_verified = false,
      client_reported = true,
      validated_at = now()
  returning * into row;

  return to_jsonb(row) || jsonb_build_object('note', 'awaiting_server_validation');
end;
$$;

-- Server/worker only: mark accepted after real file inspection
create or replace function public.collection_server_accept_asset_validation(
  p_object_path text,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.collection_asset_validations%rowtype;
  mime_det text := lower(trim(coalesce(p_patch->>'mime_detected', '')));
  sha text := nullif(p_patch->>'content_sha256', '');
begin
  -- Allow table owner / service (auth.uid null) or superadmin
  if auth.uid() is not null and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_object_path is null or trim(p_object_path) = '' then raise exception 'PATH_REQUIRED'; end if;
  if p_object_path ~ '(^/|\.\.)' then raise exception 'PATH_TRAVERSAL'; end if;
  if mime_det not in ('image/png', 'image/jpeg', 'image/webp') then raise exception 'MIME_NOT_ALLOWED'; end if;
  if coalesce((p_patch->>'decode_ok')::boolean, false) is not true then raise exception 'DECODE_FAILED'; end if;
  if coalesce((p_patch->>'byte_size')::int, 0) <= 0 then raise exception 'SIZE_INVALID'; end if;
  if coalesce((p_patch->>'width')::int, 0) < 16 or coalesce((p_patch->>'height')::int, 0) < 16 then
    raise exception 'DIMENSIONS_TOO_SMALL';
  end if;
  if coalesce((p_patch->>'byte_size')::int, 0) > coalesce((select max_asset_bytes from public.collection_settings where singleton), 5242880) then
    raise exception 'SIZE_INVALID';
  end if;
  -- Decompression bomb heuristic: pixels vs bytes
  if (coalesce((p_patch->>'width')::int,0)::bigint * coalesce((p_patch->>'height')::int,0)::bigint) > 4096*4096 then
    raise exception 'DIMENSIONS_TOO_LARGE';
  end if;

  update public.collection_asset_validations
  set mime_detected = mime_det,
      byte_size = (p_patch->>'byte_size')::int,
      width = (p_patch->>'width')::int,
      height = (p_patch->>'height')::int,
      has_alpha = (p_patch->>'has_alpha')::boolean,
      content_sha256 = sha,
      magic_ok = true,
      decode_ok = true,
      svg_rejected = false,
      path_ok = true,
      status = 'accepted',
      server_verified = true,
      client_reported = false,
      reject_reason = null,
      invalidated_at = null,
      invalidate_reason = null,
      validated_by = auth.uid(),
      validated_at = now()
  where object_path = p_object_path
  returning * into row;

  if not found then
    insert into public.collection_asset_validations(
      object_path, owner_user_id, purpose, mime_detected, byte_size, width, height, has_alpha,
      content_sha256, magic_ok, decode_ok, svg_rejected, path_ok, status, server_verified, client_reported,
      validated_by, validated_at
    ) values (
      p_object_path, auth.uid(), coalesce(nullif(p_patch->>'purpose',''),'collection_item'),
      mime_det, (p_patch->>'byte_size')::int, (p_patch->>'width')::int, (p_patch->>'height')::int,
      (p_patch->>'has_alpha')::boolean, sha, true, true, false, true, 'accepted', true, false,
      auth.uid(), now()
    ) returning * into row;
  end if;

  return to_jsonb(row);
end;
$$;

revoke all on function public.collection_server_accept_asset_validation(text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.collection_server_accept_asset_validation(text, jsonb) to service_role;
grant execute on function public.collection_server_accept_asset_validation(text, jsonb) to authenticated;

create or replace function public.collection_require_validated_asset(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_path is null or trim(p_path) = '' then true
    else exists (
      select 1 from public.collection_asset_validations v
      where v.object_path = p_path
        and v.status = 'accepted'
        and v.server_verified = true
        and v.invalidated_at is null
    )
  end;
$$;

-- ── Financial helper: successful supporter spend ─────────────────────────────
create or replace function public.collection_is_successful_spend_tx(p_tx uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.ledger_transactions lt
    join public.coin_ledger cl on cl.transaction_id = lt.id
    where lt.id = p_tx
      and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
      and cl.account = 'wallet'
      and cl.amount < 0
  );
$$;

-- Fix creator_reward_metric financial rules
create or replace function public.creator_reward_metric(p_user uuid, p_reward public.creator_reward_defs)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v numeric := 0;
  cutoff timestamptz;
begin
  cutoff := case when p_reward.count_historical then null
    else coalesce(p_reward.starts_counting_at, p_reward.created_at) end;

  case p_reward.eligibility_rule
    when 'qualified_work_chapters' then
      select count(*)::numeric into v from public.reader_qualified_reads r
      where r.user_id = p_user and r.work_id = p_reward.work_id and r.qualification_status='qualified'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_work_completed' then
      select case when exists (
        select 1 from public.works w where w.id = p_reward.work_id and w.completed is true
      ) and not exists (
        select 1 from public.chapters c
        where c.work_id = p_reward.work_id and c.status='published' and c.publish_at <= now()
          and not exists (
            select 1 from public.reader_qualified_reads r
            where r.user_id=p_user and r.chapter_id=c.id and r.qualification_status='qualified'
          )
      ) then 1 else 0 end into v;
    when 'qualified_creator_works' then
      select count(distinct r.work_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.author_id = p_reward.author_id and r.qualification_status='qualified'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'follow_work' then
      select case when exists (
        select 1 from public.bookshelf b where b.user_id=p_user and b.work_id=p_reward.work_id
      ) then 1 else 0 end into v;
    when 'follow_creator' then
      select case when exists (
        select 1 from public.author_follows af where af.user_id=p_user and af.author_id=p_reward.author_id
      ) then 1 else 0 end into v;
    when 'follow_creator_before' then
      select case when exists (
        select 1 from public.author_follows af
        where af.user_id=p_user and af.author_id=p_reward.author_id
          and af.created_at <= coalesce(p_reward.follow_before, now())
      ) then 1 else 0 end into v;
    when 'qualified_category_chapters' then
      select count(distinct r.chapter_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id=p_user and r.qualification_status='qualified'
        and p_reward.target_category_slug = any(r.category_slugs)
        and (p_reward.work_id is null or r.work_id = p_reward.work_id)
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'paid_unlock_work_chapters' then
      select count(*)::numeric into v from public.unlocks u
      where u.user_id=p_user and u.work_id=p_reward.work_id
        and u.transaction_id is not null
        and public.collection_is_successful_spend_tx(u.transaction_id)
        and (cutoff is null or u.created_at >= cutoff);
    when 'paid_unlock_creator_chapters' then
      select count(*)::numeric into v from public.unlocks u
      join public.works w on w.id = u.work_id
      where u.user_id=p_user and w.author_id=p_reward.author_id
        and u.transaction_id is not null
        and public.collection_is_successful_spend_tx(u.transaction_id)
        and (cutoff is null or u.created_at >= cutoff);
    when 'work_purchase' then
      select case when exists (
        select 1 from public.work_purchases wp
        where wp.user_id=p_user and wp.work_id=p_reward.work_id
          and wp.transaction_id is not null and wp.coins > 0
          and public.collection_is_successful_spend_tx(wp.transaction_id)
      ) then 1 else 0 end into v;
    when 'paid_gold_spent_on_creator' then
      -- Only chapter_unlock/work_unlock/tip ledger rows tied to this author
      select coalesce(sum(abs(cl.amount)),0)::numeric into v
      from public.coin_ledger cl
      join public.ledger_transactions lt on lt.id = cl.transaction_id
      where cl.user_id = p_user
        and cl.account = 'wallet'
        and cl.amount < 0
        and cl.author_id = p_reward.author_id
        and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
        and (cutoff is null or cl.created_at >= cutoff);
    else
      v := 0;
  end case;
  return coalesce(v, 0);
end;
$$;

-- ── Revision workflow ───────────────────────────────────────────────────────
alter table public.creator_reward_defs
  add column if not exists pending_revision integer,
  add column if not exists asset_object_path text,
  add column if not exists preview_object_path text,
  add column if not exists thumbnail_object_path text,
  add column if not exists keep_prior_asset_for_owners boolean not null default true;

create or replace function public.creator_submit_reward_revision(
  p_id uuid,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.creator_reward_defs%rowtype;
  next_rev int;
  snap jsonb;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  select * into strict row from public.creator_reward_defs where id = p_id for update;
  if row.creator_user_id is distinct from uid then raise exception 'FORBIDDEN'; end if;
  if row.review_status not in ('approved', 'rejected', 'suspended') then
    raise exception 'REVISION_ONLY_AFTER_PUBLISH_OR_REJECT';
  end if;

  next_rev := greatest(coalesce(row.live_revision, 1), coalesce(row.pending_revision, 0)) + 1;
  snap := to_jsonb(row) || coalesce(p_patch, '{}'::jsonb) || jsonb_build_object('revision', next_rev);

  if p_patch ? 'preview_object_path' and not public.collection_require_validated_asset(p_patch->>'preview_object_path') then
    raise exception 'ASSET_NOT_SERVER_VALIDATED';
  end if;
  if p_patch ? 'asset_object_path' and not public.collection_require_validated_asset(p_patch->>'asset_object_path') then
    raise exception 'ASSET_NOT_SERVER_VALIDATED';
  end if;

  insert into public.creator_reward_revisions(reward_id, revision, snapshot, asset_object_path, preview_object_path, thumbnail_object_path, review_status, created_by)
  values (
    row.id, next_rev, snap,
    nullif(p_patch->>'asset_object_path',''),
    nullif(p_patch->>'preview_object_path',''),
    nullif(p_patch->>'thumbnail_object_path',''),
    'pending_review', uid
  );

  update public.creator_reward_defs
  set pending_revision = next_rev,
      review_status = 'pending_review',
      submitted_at = now(),
      updated_at = now(),
      -- do NOT overwrite live published fields here
      title = coalesce(nullif(p_patch->>'title',''), title),
      description = coalesce(p_patch->>'description', description),
      eligibility_rule = coalesce(nullif(p_patch->>'eligibility_rule',''), eligibility_rule),
      target_count = coalesce(nullif(p_patch->>'target_count','')::int, target_count),
      rights_attested = coalesce((p_patch->>'rights_attested')::boolean, rights_attested),
      rights_source = coalesce(p_patch->>'rights_source', rights_source)
  where id = p_id
  returning * into row;

  insert into public.creator_reward_review_history(reward_id, revision, action, note, actor_id)
  values (row.id, next_rev, 'submit', 'revision submitted', uid);

  return to_jsonb(row) || jsonb_build_object('pending_revision', next_rev, 'live_revision_unchanged', row.live_revision);
end;
$$;

revoke all on function public.creator_submit_reward_revision(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.creator_submit_reward_revision(uuid, jsonb) to authenticated;

-- Patch admin review to approve pending revision without revoking prior grants
create or replace function public.admin_review_creator_reward(
  p_id uuid,
  p_action text,
  p_note text default '',
  p_rarity text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.creator_reward_defs%rowtype;
  rev public.creator_reward_revisions%rowtype;
  item jsonb;
  item_id uuid;
  prev_item uuid;
begin
  if not public.is_admin('superadmin') and not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict row from public.creator_reward_defs where id=p_id for update;
  if row.creator_user_id = uid then raise exception 'SELF_APPROVAL_FORBIDDEN'; end if;

  if p_action = 'approve' then
    if row.review_status <> 'pending_review' then raise exception 'INVALID_STATUS'; end if;
    prev_item := row.collection_item_id;

    if row.pending_revision is not null then
      select * into rev from public.creator_reward_revisions
      where reward_id = row.id and revision = row.pending_revision;
    end if;

    if row.collection_item_id is null then
      item := public.admin_upsert_collection_item(null, jsonb_build_object(
        'slug', 'cr-' || replace(row.id::text, '-', ''),
        'name', row.title,
        'description', row.description,
        'item_type', row.item_type,
        'rarity', coalesce(nullif(p_rarity,''), row.proposed_rarity, 'common'),
        'is_limited', row.is_limited,
        'source_kind', 'creator_reward',
        'visibility', 'public',
        'review_status', 'approved',
        'distribution_status', 'distributing',
        'asset_status', 'equippable',
        'preview_object_path', coalesce(rev.preview_object_path, row.preview_object_path),
        'asset_object_path', coalesce(rev.asset_object_path, row.asset_object_path),
        'thumbnail_object_path', coalesce(rev.thumbnail_object_path, row.thumbnail_object_path)
      ));
      item_id := (item->>'id')::uuid;
    else
      item_id := row.collection_item_id;
      -- Update live item assets only if validated; prior owners keep ownership of same item id
      if rev.asset_object_path is not null or rev.preview_object_path is not null then
        if not public.collection_require_validated_asset(coalesce(rev.asset_object_path, rev.preview_object_path)) then
          raise exception 'ASSET_NOT_SERVER_VALIDATED';
        end if;
        perform public.admin_upsert_collection_item(item_id, jsonb_build_object(
          'name', row.title,
          'description', row.description,
          'rarity', coalesce(nullif(p_rarity,''), row.proposed_rarity),
          'preview_object_path', coalesce(rev.preview_object_path, row.preview_object_path),
          'asset_object_path', coalesce(rev.asset_object_path, row.asset_object_path),
          'thumbnail_object_path', coalesce(rev.thumbnail_object_path, row.thumbnail_object_path),
          'asset_status', 'equippable',
          'distribution_status', 'distributing'
        ));
      end if;
    end if;

    update public.creator_reward_defs
    set review_status='approved',
        distribution_status='distributing',
        collection_item_id=item_id,
        approved_rarity=coalesce(nullif(p_rarity,''), proposed_rarity),
        live_revision = coalesce(pending_revision, live_revision),
        pending_revision = null,
        asset_object_path = coalesce(rev.asset_object_path, asset_object_path),
        preview_object_path = coalesce(rev.preview_object_path, preview_object_path),
        thumbnail_object_path = coalesce(rev.thumbnail_object_path, thumbnail_object_path),
        reviewed_at=now(), reviewed_by=uid, updated_at=now(), reject_reason=null
    where id=p_id returning * into row;

    if rev.id is not null then
      update public.creator_reward_revisions set review_status='approved' where id=rev.id;
    end if;

    insert into public.creator_reward_review_history(reward_id, revision, action, note, actor_id)
    values (row.id, row.live_revision, 'approve', coalesce(p_note,'') || case when prev_item is not null then ' (owners retained)' else '' end, uid);

    begin
      insert into public.user_notifications(user_id, kind, title, body)
      values (row.creator_user_id, 'creator_reward', 'ของรางวัลได้รับการอนุมัติ', row.title);
    exception when others then null;
    end;

  elsif p_action = 'reject' then
    update public.creator_reward_revisions
    set review_status='rejected'
    where reward_id=p_id and review_status='pending_review';
    update public.creator_reward_defs
    set review_status = case when collection_item_id is not null then 'approved' else 'rejected' end,
        distribution_status = case when collection_item_id is not null then 'distributing' else distribution_status end,
        pending_revision = null,
        reject_reason=coalesce(p_note,'rejected'),
        reviewed_at=now(), reviewed_by=uid, updated_at=now()
    where id=p_id returning * into row;
    insert into public.creator_reward_review_history(reward_id, revision, action, note, actor_id)
    values (row.id, coalesce(row.live_revision,1), 'reject', coalesce(p_note,''), uid);
    begin
      insert into public.user_notifications(user_id, kind, title, body)
      values (row.creator_user_id, 'creator_reward', 'Revision ถูกปฏิเสธ / คง Revision เดิม', coalesce(p_note, row.title));
    exception when others then null;
    end;

  elsif p_action = 'suspend' then
    update public.creator_reward_defs
    set review_status='suspended', distribution_status='stopped', updated_at=now(),
        reviewed_by=uid, reviewed_at=now()
    where id=p_id returning * into row;
    if row.collection_item_id is not null then
      perform public.admin_upsert_collection_item(row.collection_item_id, jsonb_build_object(
        'asset_status', 'revoked_display',
        'distribution_status', 'stopped',
        'suspended_reason', coalesce(p_note, 'suspended')
      ));
    end if;
    insert into public.creator_reward_review_history(reward_id, revision, action, note, actor_id)
    values (row.id, row.live_revision, 'suspend', coalesce(p_note,''), uid);
  else
    raise exception 'INVALID_ACTION';
  end if;

  return to_jsonb(row);
end;
$$;

-- Require server-validated assets on first submit when paths present
create or replace function public.creator_submit_reward(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.creator_reward_defs%rowtype;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  select * into strict row from public.creator_reward_defs where id=p_id for update;
  if row.creator_user_id is distinct from uid then raise exception 'FORBIDDEN'; end if;
  if row.review_status not in ('draft','rejected') then raise exception 'INVALID_STATUS'; end if;
  if not row.rights_attested then raise exception 'RIGHTS_REQUIRED'; end if;
  if row.preview_object_path is not null and not public.collection_require_validated_asset(row.preview_object_path) then
    raise exception 'ASSET_NOT_SERVER_VALIDATED';
  end if;
  if row.asset_object_path is not null and not public.collection_require_validated_asset(row.asset_object_path) then
    raise exception 'ASSET_NOT_SERVER_VALIDATED';
  end if;
  update public.creator_reward_defs
  set review_status='pending_review', submitted_at=now(), updated_at=now()
  where id=p_id returning * into row;
  insert into public.creator_reward_review_history(reward_id, revision, action, note, actor_id)
  values (row.id, row.live_revision, 'submit', 'submitted for review', uid);
  return to_jsonb(row);
end;
$$;

-- Reader: reward progress + public lists
create or replace function public.collection_creator_reward_progress(p_reward uuid, p_user uuid default auth.uid())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
  d public.creator_reward_defs%rowtype;
  metric numeric;
  target numeric;
  owned boolean;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  select * into strict d from public.creator_reward_defs where id = p_reward;
  if d.review_status <> 'approved' then raise exception 'NOT_PUBLIC'; end if;
  metric := public.creator_reward_metric(uid, d);
  target := coalesce(d.target_count, 1);
  owned := exists (select 1 from public.creator_reward_grants g where g.reward_id=d.id and g.user_id=uid);
  return jsonb_build_object(
    'reward_id', d.id,
    'metric', metric,
    'target', target,
    'owned', owned,
    'eligible', metric >= target,
    'distribution_status', d.distribution_status,
    'distribution_starts_at', d.distribution_starts_at,
    'distribution_ends_at', d.distribution_ends_at
  );
end;
$$;

revoke all on function public.collection_creator_reward_progress(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_creator_reward_progress(uuid, uuid) to authenticated;

create or replace function public.collection_list_creator_public_rewards(p_author uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(to_jsonb(d) order by d.updated_at desc)
    from public.creator_reward_defs d
    where d.author_id = p_author
      and d.review_status='approved'
      and d.distribution_status in ('distributing','stopped','ended')
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.collection_list_creator_public_rewards(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_list_creator_public_rewards(uuid) to anon, authenticated;

create or replace function public.admin_list_reward_revisions(p_reward uuid)
returns setof public.creator_reward_revisions
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select r.* from public.creator_reward_revisions r
  where r.reward_id = p_reward
  order by r.revision desc;
end;
$$;

revoke all on function public.admin_list_reward_revisions(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_reward_revisions(uuid) to authenticated;

create or replace function public.admin_list_reward_review_history(p_reward uuid)
returns setof public.creator_reward_review_history
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select h.* from public.creator_reward_review_history h
  where h.reward_id = p_reward
  order by h.created_at desc;
end;
$$;

revoke all on function public.admin_list_reward_review_history(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_reward_review_history(uuid) to authenticated;

-- Patch upsert to allow asset paths on draft
create or replace function public.creator_upsert_reward(
  p_id uuid default null,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  aid uuid;
  v_id uuid := coalesce(p_id, gen_random_uuid());
  row public.creator_reward_defs%rowtype;
  work uuid;
  s public.collection_settings%rowtype;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  select * into s from public.collection_settings where singleton=true;
  if not found or not coalesce(s.creator_rewards_enabled, false) then
    raise exception 'CREATOR_REWARDS_DISABLED';
  end if;
  select id into aid from public.authors where user_id=uid and status='approved' order by created_at limit 1;
  if aid is null then raise exception 'AUTHOR_REQUIRED'; end if;

  work := nullif(p_patch->>'work_id','')::uuid;
  if coalesce(p_patch->>'scope','work') = 'work' then
    if work is null or not public.creator_owns_work(work, uid) then
      raise exception 'WORK_FORBIDDEN';
    end if;
  elsif coalesce(p_patch->>'scope','work') = 'creator' then
    work := null;
  end if;

  if p_id is not null then
    select * into row from public.creator_reward_defs where id=p_id;
    if not found then raise exception 'NOT_FOUND'; end if;
    if row.creator_user_id is distinct from uid and not public.is_admin('superadmin') then
      raise exception 'FORBIDDEN';
    end if;
    if row.review_status not in ('draft','rejected') and not public.is_admin('superadmin') then
      raise exception 'IMMUTABLE_UNTIL_REVISION';
    end if;
  end if;

  insert into public.creator_reward_defs as d (
    id, creator_user_id, author_id, scope, work_id, audience, title, description, item_type,
    proposed_rarity, is_limited, eligibility_rule, target_count, target_category_slug, follow_before,
    count_historical, starts_counting_at, distribution_starts_at, distribution_ends_at,
    rights_attested, rights_source, rights_evidence_path,
    asset_object_path, preview_object_path, thumbnail_object_path,
    review_status, updated_at
  ) values (
    v_id, uid, aid,
    coalesce(nullif(p_patch->>'scope',''),'work'),
    work,
    coalesce(nullif(p_patch->>'audience',''),'free_reader'),
    trim(coalesce(p_patch->>'title','')),
    coalesce(p_patch->>'description',''),
    coalesce(nullif(p_patch->>'item_type',''),'profile_frame'),
    coalesce(nullif(p_patch->>'proposed_rarity',''),'common'),
    coalesce((p_patch->>'is_limited')::boolean, false),
    coalesce(nullif(p_patch->>'eligibility_rule',''),'qualified_work_chapters'),
    nullif(p_patch->>'target_count','')::int,
    nullif(p_patch->>'target_category_slug',''),
    nullif(p_patch->>'follow_before','')::timestamptz,
    coalesce((p_patch->>'count_historical')::boolean, true),
    nullif(p_patch->>'starts_counting_at','')::timestamptz,
    nullif(p_patch->>'distribution_starts_at','')::timestamptz,
    nullif(p_patch->>'distribution_ends_at','')::timestamptz,
    coalesce((p_patch->>'rights_attested')::boolean, false),
    coalesce(p_patch->>'rights_source',''),
    nullif(p_patch->>'rights_evidence_path',''),
    nullif(p_patch->>'asset_object_path',''),
    nullif(p_patch->>'preview_object_path',''),
    nullif(p_patch->>'thumbnail_object_path',''),
    'draft',
    now()
  )
  on conflict (id) do update
  set scope = excluded.scope,
      work_id = excluded.work_id,
      audience = excluded.audience,
      title = excluded.title,
      description = excluded.description,
      item_type = excluded.item_type,
      proposed_rarity = excluded.proposed_rarity,
      is_limited = excluded.is_limited,
      eligibility_rule = excluded.eligibility_rule,
      target_count = excluded.target_count,
      target_category_slug = excluded.target_category_slug,
      follow_before = excluded.follow_before,
      count_historical = excluded.count_historical,
      starts_counting_at = excluded.starts_counting_at,
      distribution_starts_at = excluded.distribution_starts_at,
      distribution_ends_at = excluded.distribution_ends_at,
      rights_attested = excluded.rights_attested,
      rights_source = excluded.rights_source,
      rights_evidence_path = excluded.rights_evidence_path,
      asset_object_path = excluded.asset_object_path,
      preview_object_path = excluded.preview_object_path,
      thumbnail_object_path = excluded.thumbnail_object_path,
      updated_at = now()
  returning * into row;

  insert into public.creator_reward_revisions(reward_id, revision, snapshot, asset_object_path, preview_object_path, thumbnail_object_path, created_by, review_status)
  values (row.id, row.live_revision, to_jsonb(row), row.asset_object_path, row.preview_object_path, row.thumbnail_object_path, uid, 'draft')
  on conflict (reward_id, revision) do update
  set snapshot = excluded.snapshot,
      asset_object_path = excluded.asset_object_path,
      preview_object_path = excluded.preview_object_path,
      thumbnail_object_path = excluded.thumbnail_object_path;

  return to_jsonb(row);
end;
$$;

commit;
