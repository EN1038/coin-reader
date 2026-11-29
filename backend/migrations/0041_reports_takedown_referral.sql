-- Soft-launch: admin reports/takedown queues, referral Gold on grant,
-- takedown submit RPC (work resolve + contact in claim).
begin;

-- ── Referral reward (called from admin_grant_gold) ──────────────────────────
create or replace function public.credit_referral_reward(
  p_referee uuid,
  p_paid_coins integer,
  p_source_tx uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  referrer uuid;
  bps integer;
  reward integer;
  tx uuid;
begin
  if p_referee is null or p_paid_coins is null or p_paid_coins < 1 then
    return jsonb_build_object('credited', false, 'reason', 'skip');
  end if;
  if p_source_tx is null then
    return jsonb_build_object('credited', false, 'reason', 'no_source');
  end if;

  -- already paid for this source purchase
  if exists (
    select 1 from public.referral_rewards r where r.source_transaction_id = p_source_tx
  ) then
    return jsonb_build_object('credited', false, 'reason', 'already');
  end if;

  select referred_by into referrer
  from public.referral_codes
  where user_id = p_referee;

  if referrer is null or referrer = p_referee then
    return jsonb_build_object('credited', false, 'reason', 'no_referrer');
  end if;

  select referral_bps into strict bps from public.platform_settings;
  reward := floor(p_paid_coins::numeric * bps / 10000)::integer;
  if reward < 1 then
    return jsonb_build_object('credited', false, 'reason', 'zero_reward');
  end if;

  perform 1 from public.profiles where id = referrer and status = 'active' for update;
  if not found then
    return jsonb_build_object('credited', false, 'reason', 'referrer_unavailable');
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'referral_reward',
    referrer,
    format('referral %s%% of %s gold (referee %s)', round(bps / 100.0, 1), p_paid_coins, p_referee)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', referrer, reward);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'promo_clearing', -reward);

  insert into public.referral_rewards(
    referrer_id, referee_id, source_transaction_id, paid_coins, reward_coins, transaction_id
  ) values (
    referrer, p_referee, p_source_tx, p_paid_coins, reward, tx
  );

  return jsonb_build_object(
    'credited', true,
    'referrer_id', referrer,
    'reward_coins', reward,
    'transaction_id', tx
  );
end;
$$;

revoke all on function public.credit_referral_reward(uuid, integer, uuid)
  from public, anon, authenticated, service_role;
-- only other security definer RPCs call this (no direct client grant)

create or replace function public.admin_grant_gold(
  p_user uuid,
  p_amount integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx uuid;
  bal numeric;
  ref jsonb;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_user is null or p_amount is null or p_amount < 1 or p_amount > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 1000 then
    raise exception 'INVALID_REASON';
  end if;

  perform 1 from public.profiles where id = p_user for update;
  if not found then
    raise exception 'ACCOUNT_UNAVAILABLE';
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values ('admin_adjustment', auth.uid(), trim(p_reason))
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', p_user, p_amount);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'adjustment_clearing', -p_amount);

  -- Soft-launch: admin grant stands in for paid topup → referral %
  ref := public.credit_referral_reward(p_user, p_amount, tx);

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_GRANT_GOLD',
    'profiles',
    p_user::text,
    jsonb_build_object(
      'transaction_id', tx,
      'amount', p_amount,
      'reason', trim(p_reason),
      'referral', ref
    )
  );

  bal := public.wallet_balance(p_user);
  return jsonb_build_object(
    'transaction_id', tx,
    'user_id', p_user,
    'amount', p_amount,
    'balance', bal,
    'referral', ref
  );
end;
$$;

revoke all on function public.admin_grant_gold(uuid, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_grant_gold(uuid, integer, text) to authenticated;

-- ── Help reports (admin queue) ─────────────────────────────────────────────
create or replace function public.admin_list_reports(p_status text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      r.id,
      r.reporter_id,
      coalesce(p.display_name, '') as reporter_name,
      coalesce(u.email, '') as reporter_email,
      r.reason,
      r.status::text as status,
      r.created_at,
      r.work_id,
      r.chapter_id,
      r.target_user_id
    from public.reports r
    left join public.profiles p on p.id = r.reporter_id
    left join auth.users u on u.id = r.reporter_id
    where (p_status is null or p_status = '' or p_status = 'all' or r.status::text = p_status)
    order by r.created_at desc
    limit 200
  ) x;

  return out;
end;
$$;

create or replace function public.admin_review_report(
  p_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.case_status;
  row public.reports;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('open', 'reviewing', 'resolved', 'rejected') then
    raise exception 'INVALID_STATUS';
  end if;
  st := p_status::public.case_status;

  update public.reports
  set status = st
  where id = p_id
  returning * into row;
  if not found then raise exception 'NOT_FOUND'; end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_REVIEW_REPORT',
    'reports',
    p_id::text,
    jsonb_build_object('status', st, 'note', nullif(trim(coalesce(p_note, '')), ''))
  );

  return jsonb_build_object('id', row.id, 'status', row.status);
end;
$$;

revoke all on function public.admin_list_reports(text) from public, anon, authenticated, service_role;
revoke all on function public.admin_review_report(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_reports(text) to authenticated;
grant execute on function public.admin_review_report(uuid, text, text) to authenticated;

-- ── Takedown submit + admin queue ──────────────────────────────────────────
alter table public.takedown_requests
  add column if not exists work_url text;

alter table public.takedown_requests
  alter column work_id drop not null;

alter table public.takedown_requests
  drop constraint if exists takedown_requests_work_target;

alter table public.takedown_requests
  add constraint takedown_requests_work_target
  check (work_id is not null or (work_url is not null and length(trim(work_url)) >= 3));

grant insert (requester_id, work_id, work_url, claim, evidence_path) on public.takedown_requests to authenticated;

create or replace function public.submit_takedown(
  p_work_url text,
  p_claim text,
  p_evidence text,
  p_reporter_name text,
  p_reporter_email text,
  p_reporter_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  wid uuid;
  slug text;
  url text := trim(coalesce(p_work_url, ''));
  claim_body text;
  evidence text := trim(coalesce(p_evidence, ''));
  evid_path text;
  row public.takedown_requests;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  if length(url) < 3 then raise exception 'INVALID_WORK_URL'; end if;
  if length(trim(coalesce(p_claim, ''))) < 20 then raise exception 'CLAIM_TOO_SHORT'; end if;
  if length(trim(coalesce(p_reporter_name, ''))) < 2 then raise exception 'INVALID_NAME'; end if;
  if length(trim(coalesce(p_reporter_email, ''))) < 5 then raise exception 'INVALID_EMAIL'; end if;

  -- extract slug from /works/{slug} or bare slug
  slug := nullif(substring(url from '/works/([A-Za-z0-9_-]+)'), '');
  if slug is null and url !~* '^https?://' and url !~* '/' then
    slug := url;
  end if;
  if slug is not null then
    select id into wid from public.works where slug = slug limit 1;
  end if;

  claim_body := format(
    E'ชื่อผู้แจ้ง: %s\nอีเมล: %s\nโทร: %s\nURL/slug: %s\n\n%s\n\nหลักฐาน:\n%s',
    trim(p_reporter_name),
    trim(p_reporter_email),
    coalesce(nullif(trim(coalesce(p_reporter_phone, '')), ''), '-'),
    url,
    trim(p_claim),
    coalesce(nullif(evidence, ''), '(ไม่มี)')
  );
  if length(claim_body) > 5000 then
    claim_body := left(claim_body, 5000);
  end if;

  evid_path := u::text || '/inline-' || replace(gen_random_uuid()::text, '-', '') || '.txt';

  insert into public.takedown_requests(requester_id, work_id, work_url, claim, evidence_path, status)
  values (u, wid, url, claim_body, evid_path, 'open')
  returning * into row;

  return jsonb_build_object(
    'id', row.id,
    'work_id', row.work_id,
    'status', row.status,
    'created_at', row.created_at
  );
end;
$$;

create or replace function public.admin_list_takedowns(p_status text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  out jsonb;
  st text := nullif(trim(coalesce(p_status, '')), '');
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  -- UI "received" maps to DB "open"
  if st = 'received' then st := 'open'; end if;
  if st = 'all' then st := null; end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into out
  from (
    select
      t.id,
      t.requester_id,
      t.work_id,
      t.work_url,
      w.title as work_title,
      w.slug as work_slug,
      t.claim,
      t.evidence_path,
      case when t.status = 'open' then 'received' else t.status::text end as status,
      t.admin_notes,
      t.created_at,
      coalesce(p.display_name, '') as reporter_name,
      coalesce(u.email, '') as reporter_email
    from public.takedown_requests t
    left join public.works w on w.id = t.work_id
    left join public.profiles p on p.id = t.requester_id
    left join auth.users u on u.id = t.requester_id
    where (st is null or t.status::text = st)
    order by t.created_at desc
    limit 200
  ) x;

  return out;
end;
$$;

create or replace function public.admin_review_takedown(
  p_id uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  want text := lower(trim(coalesce(p_status, '')));
  st public.case_status;
  row public.takedown_requests;
  note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if want = 'received' then want := 'open'; end if;
  if want not in ('open', 'reviewing', 'resolved', 'rejected') then
    raise exception 'INVALID_STATUS';
  end if;
  st := want::public.case_status;

  update public.takedown_requests
  set status = st,
      admin_notes = coalesce(note, admin_notes)
  where id = p_id
  returning * into row;
  if not found then raise exception 'NOT_FOUND'; end if;

  -- Resolved → mark work as takedown (no reader refund)
  if st = 'resolved' and row.work_id is not null then
    update public.works
    set status = 'takedown'
    where id = row.work_id;
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_REVIEW_TAKEDOWN',
    'takedown_requests',
    p_id::text,
    jsonb_build_object('status', st, 'note', note, 'work_id', row.work_id)
  );

  return jsonb_build_object(
    'id', row.id,
    'status', case when row.status = 'open' then 'received' else row.status::text end,
    'work_id', row.work_id
  );
end;
$$;

create or replace function public.admin_moderation_counts()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'reports_open', (select count(*)::int from public.reports where status in ('open', 'reviewing')),
    'takedowns_open', (select count(*)::int from public.takedown_requests where status in ('open', 'reviewing'))
  );
end;
$$;

revoke all on function public.submit_takedown(text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function public.admin_list_takedowns(text) from public, anon, authenticated, service_role;
revoke all on function public.admin_review_takedown(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.admin_moderation_counts() from public, anon, authenticated, service_role;
grant execute on function public.submit_takedown(text, text, text, text, text, text) to authenticated;
grant execute on function public.admin_list_takedowns(text) to authenticated;
grant execute on function public.admin_review_takedown(uuid, text, text) to authenticated;
grant execute on function public.admin_moderation_counts() to authenticated;

commit;
