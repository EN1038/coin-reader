begin;

-- Fix revision approve: admin_upsert_collection_item requires name+slug on update.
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
  item_slug text;
  item_name text;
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
      select i.slug, i.name into item_slug, item_name
      from public.collection_items i where i.id = item_id;

      if rev.asset_object_path is not null or rev.preview_object_path is not null
         or coalesce(rev.snapshot->>'title','') <> '' then
        if rev.asset_object_path is not null or rev.preview_object_path is not null then
          if not public.collection_require_validated_asset(coalesce(rev.asset_object_path, rev.preview_object_path)) then
            raise exception 'ASSET_NOT_SERVER_VALIDATED';
          end if;
        end if;
        perform public.admin_upsert_collection_item(item_id, jsonb_build_object(
          'slug', item_slug,
          'name', coalesce(nullif(row.title,''), item_name),
          'description', row.description,
          'rarity', coalesce(nullif(p_rarity,''), row.proposed_rarity, 'common'),
          'preview_object_path', coalesce(rev.preview_object_path, row.preview_object_path),
          'asset_object_path', coalesce(rev.asset_object_path, row.asset_object_path),
          'thumbnail_object_path', coalesce(rev.thumbnail_object_path, row.thumbnail_object_path),
          'asset_status', 'equippable',
          'distribution_status', 'distributing',
          'review_status', 'approved'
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
      select i.slug, i.name into item_slug, item_name from public.collection_items i where i.id = row.collection_item_id;
      perform public.admin_upsert_collection_item(row.collection_item_id, jsonb_build_object(
        'slug', item_slug,
        'name', item_name,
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

commit;
