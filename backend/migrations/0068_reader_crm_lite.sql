-- 0068: Reader CRM-lite — cohorts, profile notes/tags, notify, win-back codes

alter table public.profiles
  add column if not exists crm_notes text not null default '',
  add column if not exists crm_tags text[] not null default '{}';

comment on column public.profiles.crm_notes is 'Admin soft-ops notes (reader CRM)';
comment on column public.profiles.crm_tags is 'Admin CRM tags e.g. soft_whale, support, winback';

-- ── Set CRM notes / tags ────────────────────────────────────────────────────
create or replace function public.admin_set_profile_crm(
  p_user uuid,
  p_notes text default null,
  p_tags text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.profiles;
  notes text;
  tags text[];
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  if p_user is null then
    raise exception 'INVALID_USER';
  end if;

  select * into row from public.profiles where id = p_user for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  notes := coalesce(p_notes, row.crm_notes);
  if length(notes) > 4000 then
    raise exception 'NOTES_TOO_LONG';
  end if;

  if p_tags is null then
    tags := row.crm_tags;
  else
    select coalesce(array_agg(distinct lower(trim(t))), '{}'::text[])
    into tags
    from unnest(p_tags) as t
    where length(trim(t)) between 1 and 40
      and trim(t) ~ '^[a-z0-9_]+$';
  end if;

  update public.profiles
  set crm_notes = notes,
      crm_tags = tags
  where id = p_user
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_SET_PROFILE_CRM',
    'profiles',
    p_user::text,
    jsonb_build_object('crm_notes', row.crm_notes, 'crm_tags', to_jsonb(row.crm_tags))
  );

  return jsonb_build_object(
    'user_id', row.id,
    'crm_notes', row.crm_notes,
    'crm_tags', to_jsonb(row.crm_tags)
  );
end;
$$;

revoke all on function public.admin_set_profile_crm(uuid, text, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_profile_crm(uuid, text, text[]) to authenticated;

-- ── Notify reader (in-app) ──────────────────────────────────────────────────
create or replace function public.admin_notify_reader(
  p_user uuid,
  p_title text,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  title text := trim(coalesce(p_title, ''));
  body text := trim(coalesce(p_body, ''));
  n public.user_notifications;
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  if p_user is null then
    raise exception 'INVALID_USER';
  end if;
  if length(title) < 1 or length(title) > 200 then
    raise exception 'INVALID_TITLE';
  end if;
  if length(body) < 1 or length(body) > 2000 then
    raise exception 'INVALID_BODY';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'NOT_FOUND';
  end if;

  insert into public.user_notifications(user_id, kind, title, body)
  values (p_user, 'system', title, body)
  returning * into n;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_NOTIFY_READER',
    'user_notifications',
    n.id::text,
    jsonb_build_object('user_id', p_user, 'title', title)
  );

  return jsonb_build_object(
    'id', n.id,
    'user_id', n.user_id,
    'kind', n.kind,
    'title', n.title,
    'body', n.body,
    'created_at', n.created_at
  );
end;
$$;

revoke all on function public.admin_notify_reader(uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_notify_reader(uuid, text, text) to authenticated;

-- ── Win-back: one-user Gold promo + optional notify ─────────────────────────
create or replace function public.admin_crm_issue_winback_code(
  p_user uuid,
  p_gold numeric default 20,
  p_label text default null,
  p_notify boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  email text;
  gold numeric(18,2);
  code text;
  label text;
  promo jsonb;
  n jsonb := null;
  try integer := 0;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_user is null then
    raise exception 'INVALID_USER';
  end if;
  gold := round(coalesce(p_gold, 0), 2);
  if gold < 0.01 or gold > 10000 then
    raise exception 'INVALID_GOLD';
  end if;

  select lower(coalesce(u.email, '')) into email
  from auth.users u where u.id = p_user;
  if email is null or length(email) < 3 then
    raise exception 'EMAIL_REQUIRED';
  end if;

  loop
    try := try + 1;
    code := 'WB' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    exit when not exists (
      select 1 from public.gold_promo_codes g where upper(g.code) = code
    );
    if try > 12 then
      raise exception 'CODE_GEN_FAILED';
    end if;
  end loop;

  label := coalesce(nullif(trim(p_label), ''), format('Win-back %s G', gold));

  promo := public.admin_upsert_gold_promo_code(
    code,
    label,
    gold,
    gold,
    true,
    1,
    array[email]
  );

  if coalesce(p_notify, true) then
    n := public.admin_notify_reader(
      p_user,
      'ของขวัญ Gold สำหรับคุณ',
      format('ใช้โค้ด %s ที่กระเป๋าเพื่อรับ %s Gold (ใช้ได้เฉพาะบัญชีนี้ · ครั้งเดียว)', code, gold)
    );
  end if;

  update public.profiles
  set crm_tags = (
    select coalesce(array_agg(distinct t), '{}'::text[])
    from unnest(coalesce(crm_tags, '{}'::text[]) || array['winback']::text[]) as t
  )
  where id = p_user;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_CRM_WINBACK_CODE',
    'gold_promo_codes',
    promo->>'id',
    jsonb_build_object('user_id', p_user, 'email', email, 'code', code, 'gold', gold)
  );

  return jsonb_build_object(
    'user_id', p_user,
    'email', email,
    'code', code,
    'gold', gold,
    'promo', promo,
    'notification', n
  );
end;
$$;

revoke all on function public.admin_crm_issue_winback_code(uuid, numeric, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_crm_issue_winback_code(uuid, numeric, text, boolean) to authenticated;

-- ── Cohort list ─────────────────────────────────────────────────────────────
create or replace function public.admin_list_reader_crm_cohort(
  p_kind text default 'inactive',
  p_days integer default 14,
  p_limit integer default 100,
  p_min_gold numeric default 100
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  days integer := greatest(1, least(coalesce(p_days, 14), 365));
  lim integer := greatest(1, least(coalesce(p_limit, 100), 500));
  min_gold numeric(18,2) := greatest(0, coalesce(p_min_gold, 100));
  kind text := lower(trim(coalesce(p_kind, 'inactive')));
  s record;
  cutoff timestamptz := timezone('utc', now()) - make_interval(days => days);
  rows jsonb;
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;

  select * into strict s from public.reader_topup_cycle_settings where singleton;

  if kind in ('near_mid', 'near_full', 'near_any') then
    select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', n.user_id,
      'display_name', n.display_name,
      'email', n.email,
      'status', 'active',
      'gold', public.wallet_balance((n.user_id)::uuid),
      'signal', n.signal,
      'last_read_at', lr.last_read_at,
      'lifetime_topup', coalesce(c.lifetime_topup, 0),
      'cycle_progress', coalesce(n.progress, 0),
      'crm_tags', to_jsonb(coalesce(p.crm_tags, '{}'::text[])),
      'crm_notes', coalesce(p.crm_notes, ''),
      'detail', format('หลอด %s', n.progress)
    )), '[]'::jsonb)
    into rows
    from jsonb_to_recordset(
      public.admin_list_near_topup_threshold(
        case when kind = 'near_any' then 'any' else kind end
      )
    ) as n(
      user_id uuid,
      display_name text,
      email text,
      progress numeric,
      mid_awarded boolean,
      signal text
    )
    left join public.profiles p on p.id = n.user_id
    left join public.reader_topup_cycle c on c.user_id = n.user_id
    left join lateral (
      select max(rp.updated_at) as last_read_at
      from public.reading_progress rp
      where rp.user_id = n.user_id
    ) lr on true;
    return coalesce(rows, '[]'::jsonb);
  end if;

  with base as (
    select
      p.id as user_id,
      p.display_name,
      coalesce(u.email, '')::text as email,
      p.status,
      public.wallet_balance(p.id) as gold,
      coalesce(c.lifetime_topup, 0)::numeric as lifetime_topup,
      coalesce(c.progress, 0)::numeric as cycle_progress,
      coalesce(c.cycles_completed, 0)::int as cycles_completed,
      coalesce(c.mid_awarded, false) as mid_awarded,
      p.crm_tags,
      p.crm_notes,
      lr.last_read_at,
      exists (
        select 1 from public.bookshelf b where b.user_id = p.id
      ) as has_shelf,
      exists (
        select 1 from public.reading_progress rp where rp.user_id = p.id
      ) as has_progress,
      exists (
        select 1
        from public.unlocks un
        where un.user_id = p.id
          and not exists (
            select 1 from public.reading_progress rp2
            where rp2.user_id = un.user_id and rp2.work_id = un.work_id
          )
      ) as has_unlocked_unread
    from public.profiles p
    left join auth.users u on u.id = p.id
    left join public.reader_topup_cycle c on c.user_id = p.id
    left join lateral (
      select max(rp.updated_at) as last_read_at
      from public.reading_progress rp
      where rp.user_id = p.id
    ) lr on true
    where p.status = 'active'
  ),
  filtered as (
    select
      b.*,
      case kind
        when 'inactive' then 'inactive'
        when 'never_topup' then 'never_topup'
        when 'one_and_done' then 'one_and_done'
        when 'gold_idle' then 'gold_idle'
        when 'stalled' then 'stalled'
        when 'unlocked_unread' then 'unlocked_unread'
        else kind
      end as signal,
      case
        when b.last_read_at is null then 'ไม่เคยอ่าน'
        else format('อ่านล่าสุด %s', to_char(b.last_read_at at time zone 'Asia/Bangkok', 'YYYY-MM-DD'))
      end as detail
    from base b
    where
      case kind
        when 'inactive' then
          (b.last_read_at is null or b.last_read_at < cutoff)
        when 'never_topup' then
          b.lifetime_topup < 0.01
        when 'one_and_done' then
          b.lifetime_topup >= 0.01
          and b.cycles_completed = 0
          and (b.last_read_at is null or b.last_read_at < cutoff)
        when 'gold_idle' then
          b.gold >= min_gold
          and (b.last_read_at is null or b.last_read_at < cutoff)
        when 'stalled' then
          (b.has_shelf or b.has_progress)
          and (b.last_read_at is null or b.last_read_at < cutoff)
        when 'unlocked_unread' then
          b.has_unlocked_unread
        else false
      end
    order by
      case when b.last_read_at is null then 0 else 1 end,
      b.last_read_at asc nulls first,
      b.gold desc
    limit lim
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', f.user_id,
    'display_name', f.display_name,
    'email', f.email,
    'status', f.status,
    'gold', f.gold,
    'signal', f.signal,
    'last_read_at', f.last_read_at,
    'lifetime_topup', f.lifetime_topup,
    'cycle_progress', f.cycle_progress,
    'crm_tags', to_jsonb(f.crm_tags),
    'crm_notes', f.crm_notes,
    'detail', f.detail
  )), '[]'::jsonb)
  into rows
  from filtered f;

  return coalesce(rows, '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_reader_crm_cohort(text, integer, integer, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_reader_crm_cohort(text, integer, integer, numeric) to authenticated;

-- ── Extend admin_list_users ─────────────────────────────────────────────────
drop function if exists public.admin_list_users();

create or replace function public.admin_list_users()
returns table (
  user_id uuid,
  email text,
  display_name text,
  status text,
  gold numeric,
  author_id uuid,
  author_status text,
  author_display_name text,
  created_at timestamptz,
  topup_deal text,
  cycle_progress numeric,
  cycle_bonus_lifetime numeric,
  last_read_at timestamptz,
  crm_notes text,
  crm_tags text[]
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return query
  select
    p.id,
    coalesce(u.email, '')::text,
    p.display_name,
    p.status,
    public.wallet_balance(p.id),
    a.id,
    a.status::text,
    a.display_name,
    p.created_at,
    coalesce(p.topup_deal, 'special')::text,
    coalesce(c.progress, 0)::numeric,
    coalesce(c.lifetime_bonus_gold, 0)::numeric,
    lr.last_read_at,
    p.crm_notes,
    p.crm_tags
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join public.authors a on a.user_id = p.id
  left join public.reader_topup_cycle c on c.user_id = p.id
  left join lateral (
    select max(rp.updated_at) as last_read_at
    from public.reading_progress rp
    where rp.user_id = p.id
  ) lr on true
  order by p.created_at desc
  limit 500;
end;
$$;

revoke all on function public.admin_list_users()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_users() to authenticated;
