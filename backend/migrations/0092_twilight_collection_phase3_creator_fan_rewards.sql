begin;

-- Phase 3 Creator Fan Rewards — reuses collection_items / ownership / grant engine.
-- Upload gated by collection_asset_validations + creator draft storage policies from 0090.

alter table public.collection_settings
  add column if not exists creator_rewards_enabled boolean not null default false;

-- Creator reward definition (maps 1:1 to a collection_item when approved)
create table if not exists public.creator_reward_defs (
  id uuid primary key default gen_random_uuid(),
  creator_user_id uuid not null references public.profiles(id),
  author_id uuid not null references public.authors(id),
  collection_item_id uuid references public.collection_items(id),
  scope text not null check (scope in ('work', 'creator')),
  work_id uuid references public.works(id),
  audience text not null default 'free_reader' check (audience in ('free_reader', 'supporter')),
  title text not null,
  description text not null default '',
  item_type text not null check (item_type in ('profile_frame', 'profile_background', 'achievement_badge', 'profile_title')),
  proposed_rarity text not null default 'common' check (proposed_rarity in ('common','uncommon','rare','epic','legendary')),
  approved_rarity text check (approved_rarity is null or approved_rarity in ('common','uncommon','rare','epic','legendary')),
  is_limited boolean not null default false,
  eligibility_rule text not null check (eligibility_rule in (
    'qualified_work_chapters',
    'qualified_work_completed',
    'qualified_creator_works',
    'follow_work',
    'follow_creator',
    'follow_creator_before',
    'qualified_category_chapters',
    'paid_unlock_work_chapters',
    'paid_unlock_creator_chapters',
    'work_purchase',
    'paid_gold_spent_on_creator'
  )),
  target_count integer check (target_count is null or target_count > 0),
  target_category_slug text,
  follow_before timestamptz,
  count_historical boolean not null default true,
  starts_counting_at timestamptz,
  distribution_starts_at timestamptz,
  distribution_ends_at timestamptz,
  review_status text not null default 'draft' check (review_status in ('draft','pending_review','approved','rejected','suspended')),
  distribution_status text not null default 'not_started' check (distribution_status in ('not_started','distributing','stopped','ended')),
  live_revision integer not null default 1,
  rights_attested boolean not null default false,
  rights_source text not null default '',
  rights_evidence_path text,
  reject_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  check (scope <> 'work' or work_id is not null)
);

create index if not exists creator_reward_defs_creator_idx
  on public.creator_reward_defs (creator_user_id, review_status, updated_at desc);
create index if not exists creator_reward_defs_work_idx
  on public.creator_reward_defs (work_id, review_status);

alter table public.creator_reward_defs enable row level security;
drop policy if exists creator_reward_defs_owner on public.creator_reward_defs;
create policy creator_reward_defs_owner on public.creator_reward_defs
  for all to authenticated
  using (creator_user_id = auth.uid() or public.is_admin())
  with check (creator_user_id = auth.uid() or public.is_admin('superadmin'));
drop policy if exists creator_reward_defs_public_read on public.creator_reward_defs;
create policy creator_reward_defs_public_read on public.creator_reward_defs
  for select to anon, authenticated
  using (review_status = 'approved' and distribution_status in ('distributing', 'stopped', 'ended'));
grant select on public.creator_reward_defs to anon, authenticated;
grant insert, update on public.creator_reward_defs to authenticated;

create table if not exists public.creator_reward_revisions (
  id uuid primary key default gen_random_uuid(),
  reward_id uuid not null references public.creator_reward_defs(id) on delete cascade,
  revision integer not null,
  snapshot jsonb not null,
  asset_object_path text,
  preview_object_path text,
  thumbnail_object_path text,
  review_status text not null default 'draft' check (review_status in ('draft','pending_review','approved','rejected','suspended')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (reward_id, revision)
);

alter table public.creator_reward_revisions enable row level security;
drop policy if exists creator_reward_revisions_owner on public.creator_reward_revisions;
create policy creator_reward_revisions_owner on public.creator_reward_revisions
  for all to authenticated
  using (
    exists (select 1 from public.creator_reward_defs d where d.id = reward_id and (d.creator_user_id = auth.uid() or public.is_admin()))
  )
  with check (
    exists (select 1 from public.creator_reward_defs d where d.id = reward_id and (d.creator_user_id = auth.uid() or public.is_admin('superadmin')))
  );
grant select on public.creator_reward_revisions to authenticated;

create table if not exists public.creator_reward_review_history (
  id uuid primary key default gen_random_uuid(),
  reward_id uuid not null references public.creator_reward_defs(id) on delete cascade,
  revision integer,
  action text not null check (action in ('submit','approve','reject','request_changes','suspend','resume_distribution','stop_distribution')),
  note text not null default '',
  actor_id uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

alter table public.creator_reward_review_history enable row level security;
drop policy if exists creator_reward_review_history_read on public.creator_reward_review_history;
create policy creator_reward_review_history_read on public.creator_reward_review_history
  for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.creator_reward_defs d where d.id = reward_id and d.creator_user_id = auth.uid())
  );
grant select on public.creator_reward_review_history to authenticated;

create table if not exists public.creator_reward_grants (
  id uuid primary key default gen_random_uuid(),
  reward_id uuid not null references public.creator_reward_defs(id),
  user_id uuid not null references public.profiles(id),
  collection_item_id uuid not null references public.collection_items(id),
  revision integer not null,
  rule_snapshot jsonb not null default '{}'::jsonb,
  granted_at timestamptz not null default now(),
  unique (reward_id, user_id)
);

create index if not exists creator_reward_grants_user_idx on public.creator_reward_grants (user_id, granted_at desc);
alter table public.creator_reward_grants enable row level security;
drop policy if exists creator_reward_grants_self on public.creator_reward_grants;
create policy creator_reward_grants_self on public.creator_reward_grants
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin()
    or exists (select 1 from public.creator_reward_defs d where d.id = reward_id and d.creator_user_id = auth.uid())
  );
grant select on public.creator_reward_grants to authenticated;

-- Helpers
create or replace function public.creator_owns_work(p_work uuid, p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.works w
    join public.authors a on a.id = w.author_id
    where w.id = p_work and a.user_id = p_user
  );
$$;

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
      select case when public.collection_reader_completed_work_count(p_user) > 0
        and exists (
          select 1 from public.works w where w.id = p_reward.work_id and w.completed is true
        )
        and not exists (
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
      where u.user_id=p_user and u.work_id=p_reward.work_id and u.transaction_id is not null
        and exists (select 1 from public.coin_ledger cl where cl.transaction_id=u.transaction_id and cl.amount < 0);
    when 'paid_unlock_creator_chapters' then
      select count(*)::numeric into v from public.unlocks u
      join public.works w on w.id = u.work_id
      where u.user_id=p_user and w.author_id=p_reward.author_id and u.transaction_id is not null
        and exists (select 1 from public.coin_ledger cl where cl.transaction_id=u.transaction_id and cl.amount < 0);
    when 'work_purchase' then
      select case when exists (
        select 1 from public.work_purchases wp
        where wp.user_id=p_user and wp.work_id=p_reward.work_id and wp.transaction_id is not null and wp.coins > 0
      ) then 1 else 0 end into v;
    when 'paid_gold_spent_on_creator' then
      select coalesce(sum(abs(cl.amount)),0)::numeric into v
      from public.coin_ledger cl
      where cl.user_id=p_user and cl.account='wallet' and cl.amount < 0
        and cl.author_id = p_reward.author_id;
    else
      v := 0;
  end case;
  return coalesce(v, 0);
end;
$$;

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
    rights_attested, rights_source, rights_evidence_path, review_status, updated_at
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
      updated_at = now()
  returning * into row;

  insert into public.creator_reward_revisions(reward_id, revision, snapshot, created_by, review_status)
  values (row.id, row.live_revision, to_jsonb(row), uid, 'draft')
  on conflict (reward_id, revision) do update
  set snapshot = excluded.snapshot;

  return to_jsonb(row);
end;
$$;

revoke all on function public.creator_upsert_reward(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.creator_upsert_reward(uuid, jsonb) to authenticated;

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
  update public.creator_reward_defs
  set review_status='pending_review', submitted_at=now(), updated_at=now()
  where id=p_id returning * into row;
  insert into public.creator_reward_review_history(reward_id, revision, action, note, actor_id)
  values (row.id, row.live_revision, 'submit', 'submitted for review', uid);
  return to_jsonb(row);
end;
$$;

revoke all on function public.creator_submit_reward(uuid) from public, anon, authenticated, service_role;
grant execute on function public.creator_submit_reward(uuid) to authenticated;

create or replace function public.creator_list_my_rewards(
  p_query text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns setof public.creator_reward_defs
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  return query
  select d.* from public.creator_reward_defs d
  where d.creator_user_id = auth.uid()
    and (p_query is null or d.title ilike '%'||p_query||'%')
  order by d.updated_at desc
  limit greatest(1, least(coalesce(p_limit,100), 300))
  offset greatest(0, coalesce(p_offset,0));
end;
$$;

revoke all on function public.creator_list_my_rewards(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.creator_list_my_rewards(text, integer, integer) to authenticated;

create or replace function public.creator_reward_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.creator_reward_defs where creator_user_id=uid),
    'published', (select count(*) from public.creator_reward_defs where creator_user_id=uid and review_status='approved'),
    'pending', (select count(*) from public.creator_reward_defs where creator_user_id=uid and review_status='pending_review'),
    'rejected', (select count(*) from public.creator_reward_defs where creator_user_id=uid and review_status='rejected'),
    'unique_recipients', (
      select count(distinct g.user_id) from public.creator_reward_grants g
      join public.creator_reward_defs d on d.id=g.reward_id where d.creator_user_id=uid
    ),
    'free_reader_rewards', (select count(*) from public.creator_reward_defs where creator_user_id=uid and audience='free_reader'),
    'supporter_rewards', (select count(*) from public.creator_reward_defs where creator_user_id=uid and audience='supporter')
  );
end;
$$;

revoke all on function public.creator_reward_dashboard() from public, anon, authenticated, service_role;
grant execute on function public.creator_reward_dashboard() to authenticated;

-- Admin approval (cannot approve own submission)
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
  item jsonb;
  item_id uuid;
begin
  if not public.is_admin('superadmin') and not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict row from public.creator_reward_defs where id=p_id for update;
  if row.creator_user_id = uid then
    raise exception 'SELF_APPROVAL_FORBIDDEN';
  end if;

  if p_action = 'approve' then
    if row.review_status <> 'pending_review' then raise exception 'INVALID_STATUS'; end if;
    -- Create/link collection item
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
        'asset_status', 'equippable'
      ));
      item_id := (item->>'id')::uuid;
    else
      item_id := row.collection_item_id;
    end if;

    update public.creator_reward_defs
    set review_status='approved',
        distribution_status='distributing',
        collection_item_id=item_id,
        approved_rarity=coalesce(nullif(p_rarity,''), proposed_rarity),
        reviewed_at=now(), reviewed_by=uid, updated_at=now(), reject_reason=null
    where id=p_id returning * into row;

    insert into public.creator_reward_review_history(reward_id, revision, action, note, actor_id)
    values (row.id, row.live_revision, 'approve', coalesce(p_note,''), uid);

    begin
      insert into public.user_notifications(user_id, kind, title, body)
      values (row.creator_user_id, 'creator_reward', 'ของรางวัลได้รับการอนุมัติ', row.title);
    exception when others then null;
    end;

  elsif p_action = 'reject' then
    update public.creator_reward_defs
    set review_status='rejected', reject_reason=coalesce(p_note,'rejected'),
        reviewed_at=now(), reviewed_by=uid, updated_at=now()
    where id=p_id returning * into row;
    insert into public.creator_reward_review_history(reward_id, revision, action, note, actor_id)
    values (row.id, row.live_revision, 'reject', coalesce(p_note,''), uid);
    begin
      insert into public.user_notifications(user_id, kind, title, body)
      values (row.creator_user_id, 'creator_reward', 'ของรางวัลถูกปฏิเสธ', coalesce(p_note, row.title));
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

revoke all on function public.admin_review_creator_reward(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_review_creator_reward(uuid, text, text, text) to authenticated;

create or replace function public.admin_list_creator_rewards(
  p_status text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns setof public.creator_reward_defs
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select d.* from public.creator_reward_defs d
  where p_status is null or d.review_status = p_status
  order by d.submitted_at desc nulls last, d.updated_at desc
  limit greatest(1, least(coalesce(p_limit,100), 300))
  offset greatest(0, coalesce(p_offset,0));
end;
$$;

revoke all on function public.admin_list_creator_rewards(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_creator_rewards(text, integer, integer) to authenticated;

-- Grant creator reward (idempotent; no gold/diamond side effects)
create or replace function public.collection_apply_creator_reward_grant(
  p_user uuid,
  p_reward uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.creator_reward_defs%rowtype;
  metric numeric;
  target numeric;
  g public.creator_reward_grants%rowtype;
  v_key uuid;
  v_grant public.collection_grant_events%rowtype;
  v_new boolean;
  v_own public.collection_ownership%rowtype;
begin
  select * into strict d from public.creator_reward_defs where id=p_reward;
  if d.review_status <> 'approved' then
    return jsonb_build_object('ok', false, 'reason', 'NOT_APPROVED');
  end if;
  if d.distribution_status <> 'distributing' then
    return jsonb_build_object('ok', false, 'reason', 'NOT_DISTRIBUTING');
  end if;
  if d.distribution_starts_at is not null and now() < d.distribution_starts_at then
    return jsonb_build_object('ok', false, 'reason', 'NOT_STARTED');
  end if;
  if d.distribution_ends_at is not null and now() > d.distribution_ends_at then
    return jsonb_build_object('ok', false, 'reason', 'ENDED');
  end if;
  if d.collection_item_id is null then
    return jsonb_build_object('ok', false, 'reason', 'NO_ITEM');
  end if;

  metric := public.creator_reward_metric(p_user, d);
  target := coalesce(d.target_count, 1);
  if metric < target then
    return jsonb_build_object('ok', false, 'reason', 'NOT_ELIGIBLE', 'metric', metric, 'target', target);
  end if;

  insert into public.creator_reward_grants(reward_id, user_id, collection_item_id, revision, rule_snapshot)
  values (d.id, p_user, d.collection_item_id, d.live_revision, jsonb_build_object(
    'eligibility_rule', d.eligibility_rule, 'target_count', target, 'metric', metric
  ))
  on conflict (reward_id, user_id) do nothing
  returning * into g;
  if not found then
    select * into strict g from public.creator_reward_grants where reward_id=d.id and user_id=p_user;
    return jsonb_build_object('ok', true, 'replayed', true, 'grant_id', g.id);
  end if;

  v_key := public.collection_stable_uuid('creator-reward:'||p_user::text||':'||d.id::text);
  insert into public.collection_grant_events(
    user_id, item_id, source_kind, source_ref, idempotency_key, actor_id, reason, payload
  ) values (
    p_user, d.collection_item_id, 'creator_reward', 'creator_reward:'||d.id::text, v_key, null,
    'creator fan reward', jsonb_build_object('reward_id', d.id, 'work_id', d.work_id, 'author_id', d.author_id)
  )
  on conflict (idempotency_key) do nothing
  returning * into v_grant;
  v_new := found;
  if not v_new then
    select * into v_grant from public.collection_grant_events where idempotency_key=v_key;
  else
    update public.collection_ownership
    set active_grant_count = active_grant_count + 1, last_granted_at=now(), ownership_status='active',
        revoked_at=null, revoked_by=null, revoke_reason=null
    where user_id=p_user and item_id=d.collection_item_id and ownership_status='active'
    returning * into v_own;
    if not found then
      insert into public.collection_ownership(user_id, item_id, ownership_status, active_grant_count, acquired_at, last_granted_at)
      values (p_user, d.collection_item_id, 'active', 1, now(), now())
      returning * into v_own;
    end if;
  end if;

  begin
    insert into public.user_notifications(user_id, kind, title, body)
    values (p_user, 'creator_reward', 'ได้รับของขวัญจาก Creator', d.title);
  exception when others then
    perform public.collection_enqueue_job(
      'notify_achievement',
      jsonb_build_object('user_id', p_user, 'title', d.title, 'body', 'creator_reward'),
      'notify-cr:'||p_user::text||':'||d.id::text,
      0
    );
  end;

  return jsonb_build_object('ok', true, 'replayed', false, 'grant_id', g.id, 'item_id', d.collection_item_id);
end;
$$;

revoke all on function public.collection_apply_creator_reward_grant(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.collection_evaluate_creator_rewards_for_user(
  p_user uuid,
  p_trigger text default 'manual'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
  d public.creator_reward_defs%rowtype;
  granted jsonb := '[]'::jsonb;
  gres jsonb;
  n int := 0;
begin
  if p_user is null then raise exception 'UNAUTHORIZED'; end if;
  if auth.uid() is distinct from p_user and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  select * into s from public.collection_settings where singleton=true;
  if not found or not coalesce(s.creator_rewards_enabled, false) then
    return jsonb_build_object('ok', false, 'reason', 'DISABLED');
  end if;

  for d in
    select * from public.creator_reward_defs
    where review_status='approved' and distribution_status='distributing'
  loop
    n := n + 1;
    gres := public.collection_apply_creator_reward_grant(p_user, d.id);
    if coalesce((gres->>'ok')::boolean,false) and not coalesce((gres->>'replayed')::boolean,false) then
      granted := granted || jsonb_build_array(jsonb_build_object('reward_id', d.id, 'grant', gres));
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'checked', n, 'granted', granted, 'trigger', p_trigger);
end;
$$;

revoke all on function public.collection_evaluate_creator_rewards_for_user(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.collection_evaluate_creator_rewards_for_user(uuid, text) to authenticated;

-- Hook evaluate into qualified read enqueue path via existing enqueue helper
create or replace function public.collection_enqueue_user_evaluate(
  p_user uuid,
  p_trigger text,
  p_force boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
begin
  if p_user is null then return; end if;
  select * into s from public.collection_settings where singleton = true;
  if not found then return; end if;

  if coalesce(s.achievements_enabled, true) then
    if coalesce(s.achievements_auto_grant, false) then
      begin
        perform public.collection_evaluate_user_achievements(p_user, p_trigger, false);
      exception when others then
        perform public.collection_enqueue_job(
          'evaluate_achievements',
          jsonb_build_object('user_id', p_user, 'trigger', p_trigger, 'force', p_force),
          'eval:' || p_user::text || ':' || p_trigger, 0
        );
      end;
    else
      perform public.collection_enqueue_job(
        'evaluate_achievements',
        jsonb_build_object('user_id', p_user, 'trigger', p_trigger, 'force', p_force, 'deferred', true),
        'eval:' || p_user::text || ':' || p_trigger, 0
      );
    end if;
  end if;

  if coalesce(s.creator_rewards_enabled, false) then
    begin
      perform public.collection_evaluate_creator_rewards_for_user(p_user, p_trigger);
    exception when others then
      perform public.collection_enqueue_job(
        'evaluate_creator_rewards',
        jsonb_build_object('user_id', p_user, 'trigger', p_trigger),
        'eval-cr:' || p_user::text || ':' || p_trigger, 0
      );
    end;
  end if;
end;
$$;

-- Extend outbox kind check for evaluate_creator_rewards (recreate constraint)
alter table public.collection_job_outbox drop constraint if exists collection_job_outbox_kind_check;
alter table public.collection_job_outbox add constraint collection_job_outbox_kind_check check (kind in (
  'evaluate_achievements',
  'grant_achievement_rewards',
  'recompute_affinity',
  'recompute_genre_counts',
  'notify_achievement',
  'evaluate_creator_rewards',
  -- Keep evaluate_events if already present from earlier/partial Phase 4 rows
  'evaluate_events'
));

-- Patch process_outbox handler for creator rewards
create or replace function public.collection_process_outbox(
  p_limit integer default 50,
  p_worker text default 'rpc'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.collection_job_outbox%rowtype;
  processed int := 0;
  ok_count int := 0;
  dead_count int := 0;
  gres jsonb;
  backoff_secs int;
begin
  if auth.uid() is not null and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  for job in
    select * from public.collection_job_outbox
    where status in ('pending', 'failed') and next_run_at <= now()
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update skip locked
  loop
    processed := processed + 1;
    update public.collection_job_outbox
    set status='running', attempts=attempts+1, claimed_by=left(coalesce(p_worker,'rpc'),120),
        claimed_at=now(), updated_at=now()
    where id=job.id;
    begin
      if job.kind = 'grant_achievement_rewards' then
        gres := public.collection_apply_achievement_grant(
          (job.payload->>'user_id')::uuid, (job.payload->>'achievement_id')::uuid, 'outbox-retry:'||job.id::text);
      elsif job.kind = 'evaluate_achievements' then
        gres := public.collection_evaluate_user_achievements(
          (job.payload->>'user_id')::uuid, coalesce(job.payload->>'trigger','outbox'),
          coalesce((job.payload->>'force')::boolean, false));
      elsif job.kind = 'evaluate_creator_rewards' then
        gres := public.collection_evaluate_creator_rewards_for_user(
          (job.payload->>'user_id')::uuid, coalesce(job.payload->>'trigger','outbox'));
      elsif job.kind = 'recompute_affinity' then
        gres := public.collection_recompute_category_affinity(
          (job.payload->>'user_id')::uuid, (job.payload->>'year')::int, (job.payload->>'month')::int);
      elsif job.kind = 'recompute_genre_counts' then
        gres := public.collection_recompute_genre_achievement_counts((job.payload->>'user_id')::uuid);
      elsif job.kind = 'notify_achievement' then
        insert into public.user_notifications(user_id, kind, title, body)
        values (
          (job.payload->>'user_id')::uuid,
          coalesce(nullif(job.payload->>'kind',''), 'achievement'),
          coalesce(job.payload->>'title', 'ปลดล็อกความสำเร็จ'),
          coalesce(job.payload->>'body', job.payload->>'title', 'Achievement')
        );
        gres := jsonb_build_object('ok', true);
      else
        raise exception 'UNKNOWN_KIND:%', job.kind;
      end if;
      update public.collection_job_outbox
      set status='done', last_error=null, finished_at=now(), updated_at=now() where id=job.id;
      ok_count := ok_count + 1;
    exception when others then
      backoff_secs := least(3600, (2 ^ least(job.attempts, 10)) * 15);
      if job.attempts + 1 >= 8 then
        update public.collection_job_outbox
        set status='dead', last_error=sqlerrm, finished_at=now(), updated_at=now() where id=job.id;
        dead_count := dead_count + 1;
      else
        update public.collection_job_outbox
        set status='failed', last_error=sqlerrm,
            next_run_at=now()+make_interval(secs=>backoff_secs), updated_at=now()
        where id=job.id;
      end if;
    end;
  end loop;
  return jsonb_build_object('processed', processed, 'ok', ok_count, 'dead', dead_count, 'worker', coalesce(p_worker,'rpc'));
end;
$$;

create or replace function public.collection_list_work_rewards(p_work uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(to_jsonb(d) order by d.updated_at desc)
    from public.creator_reward_defs d
    where d.work_id = p_work
      and d.review_status='approved'
      and d.distribution_status in ('distributing','stopped','ended')
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.collection_list_work_rewards(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_list_work_rewards(uuid) to anon, authenticated;

-- Extend client flags
create or replace function public.collection_client_flags()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
begin
  select * into s from public.collection_settings where singleton = true;
  if not found then
    return jsonb_build_object(
      'collection_enabled', false,
      'profile_collection_picker_enabled', false,
      'qualified_reads_enabled', false,
      'achievements_enabled', false,
      'achievements_auto_grant', false,
      'reader_stats_enabled', false,
      'creator_stats_enabled', false,
      'creator_rewards_enabled', false
    );
  end if;
  return jsonb_build_object(
    'collection_enabled', s.collection_enabled,
    'profile_collection_picker_enabled', s.profile_collection_picker_enabled,
    'qualified_reads_enabled', s.qualified_reads_enabled,
    'achievements_enabled', coalesce(s.achievements_enabled, true),
    'achievements_auto_grant', coalesce(s.achievements_auto_grant, false),
    'reader_stats_enabled', coalesce(s.reader_stats_enabled, true),
    'creator_stats_enabled', coalesce(s.creator_stats_enabled, true),
    'creator_rewards_enabled', coalesce(s.creator_rewards_enabled, false)
  );
end;
$$;

-- Enable creator rewards on test after security gate (ops can disable)
update public.collection_settings
set creator_rewards_enabled = true, updated_at = now()
where singleton = true;

-- Patch settings updater
create or replace function public.admin_update_collection_settings(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  select * into strict s from public.collection_settings where singleton = true for update;
  update public.collection_settings
  set collection_enabled = coalesce((p_patch->>'collection_enabled')::boolean, collection_enabled),
      profile_collection_picker_enabled = coalesce((p_patch->>'profile_collection_picker_enabled')::boolean, profile_collection_picker_enabled),
      qualified_reads_enabled = coalesce((p_patch->>'qualified_reads_enabled')::boolean, qualified_reads_enabled),
      achievements_enabled = coalesce((p_patch->>'achievements_enabled')::boolean, achievements_enabled),
      achievements_auto_grant = coalesce((p_patch->>'achievements_auto_grant')::boolean, achievements_auto_grant),
      reader_stats_enabled = coalesce((p_patch->>'reader_stats_enabled')::boolean, reader_stats_enabled),
      creator_stats_enabled = coalesce((p_patch->>'creator_stats_enabled')::boolean, creator_stats_enabled),
      creator_rewards_enabled = coalesce((p_patch->>'creator_rewards_enabled')::boolean, creator_rewards_enabled),
      max_asset_bytes = coalesce((p_patch->>'max_asset_bytes')::integer, max_asset_bytes),
      frame_max_width = coalesce((p_patch->>'frame_max_width')::integer, frame_max_width),
      frame_max_height = coalesce((p_patch->>'frame_max_height')::integer, frame_max_height),
      background_max_width = coalesce((p_patch->>'background_max_width')::integer, background_max_width),
      background_max_height = coalesce((p_patch->>'background_max_height')::integer, background_max_height),
      manga_threshold = coalesce((p_patch->>'manga_threshold')::numeric, manga_threshold),
      novel_threshold = coalesce((p_patch->>'novel_threshold')::numeric, novel_threshold),
      short_novel_chars = coalesce((p_patch->>'short_novel_chars')::integer, short_novel_chars),
      short_manga_pages = coalesce((p_patch->>'short_manga_pages')::integer, short_manga_pages),
      min_session_seconds_manga = coalesce((p_patch->>'min_session_seconds_manga')::integer, min_session_seconds_manga),
      min_session_seconds_novel = coalesce((p_patch->>'min_session_seconds_novel')::integer, min_session_seconds_novel),
      min_session_seconds_short = coalesce((p_patch->>'min_session_seconds_short')::integer, min_session_seconds_short),
      qualification_rule_version = coalesce((p_patch->>'qualification_rule_version')::integer, qualification_rule_version),
      updated_at = now()
  where singleton = true
  returning * into s;
  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_UPDATE_COLLECTION_SETTINGS', 'collection_settings', 'singleton', to_jsonb(s));
  return to_jsonb(s);
end;
$$;

commit;
