-- 5-level writer tier engine + unlock uses tier fee (soft-launch)
begin;

create table if not exists public.writer_tier_defs (
  id text primary key check (id in ('t1','t2','t3','t4','t5')),
  label text not null,
  level integer not null unique check (level between 1 and 5),
  promote_target integer not null check (promote_target >= 0),
  maintain_need integer not null check (maintain_need >= 0),
  fee_bps integer not null check (fee_bps between 0 and 10000)
);

insert into public.writer_tier_defs(id, label, level, promote_target, maintain_need, fee_bps) values
  ('t1', 'ระดับ 1', 1, 0, 0, 1500),
  ('t2', 'ระดับ 2', 2, 10000, 2500, 1300),
  ('t3', 'ระดับ 3', 3, 30000, 7500, 1000),
  ('t4', 'ระดับ 4', 4, 50000, 12500, 800),
  ('t5', 'ระดับ 5', 5, 100000, 20000, 500)
on conflict (id) do update set
  label = excluded.label,
  level = excluded.level,
  promote_target = excluded.promote_target,
  maintain_need = excluded.maintain_need,
  fee_bps = excluded.fee_bps;

create table if not exists public.author_tier_state (
  author_id uuid primary key references public.authors(id) on delete cascade,
  tier_id text not null references public.writer_tier_defs(id) default 't1',
  lifetime_sales numeric(18,2) not null default 0 check (lifetime_sales >= 0),
  month_key text not null,
  month_sales numeric(18,2) not null default 0 check (month_sales >= 0),
  grace_until_month text,
  updated_at timestamptz not null default now()
);

create table if not exists public.writer_tier_history (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.authors(id) on delete cascade,
  from_tier text not null references public.writer_tier_defs(id),
  to_tier text not null references public.writer_tier_defs(id),
  reason text not null check (reason in ('promote','demote','admin_override','migrate')),
  month_key text not null,
  month_sales numeric(18,2) not null default 0,
  note text,
  actor_id uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists writer_tier_history_author_idx
  on public.writer_tier_history(author_id, created_at desc);

alter table public.author_tier_state enable row level security;
alter table public.writer_tier_defs enable row level security;
alter table public.writer_tier_history enable row level security;

grant select on public.writer_tier_defs to anon, authenticated, service_role;
grant select on public.author_tier_state to authenticated, service_role;
grant select on public.writer_tier_history to authenticated, service_role;

drop policy if exists writer_tier_defs_read on public.writer_tier_defs;
create policy writer_tier_defs_read on public.writer_tier_defs
  for select to anon, authenticated using (true);

drop policy if exists author_tier_state_read on public.author_tier_state;
create policy author_tier_state_read on public.author_tier_state
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.authors a
      where a.id = author_id and a.user_id = auth.uid()
    )
  );

drop policy if exists writer_tier_history_read on public.writer_tier_history;
create policy writer_tier_history_read on public.writer_tier_history
  for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.authors a
      where a.id = author_id and a.user_id = auth.uid()
    )
  );

create or replace function public.month_key_bangkok(p_at timestamptz default now())
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(timezone('Asia/Bangkok', p_at), 'YYYY-MM');
$$;

create or replace function public.writer_tier_for_month_sales(p_sales numeric)
returns text
language sql
stable
set search_path = ''
as $$
  select id
  from public.writer_tier_defs
  where promote_target <= coalesce(p_sales, 0)
  order by level desc
  limit 1;
$$;

create or replace function public.ensure_author_tier_state(p_author uuid)
returns public.author_tier_state
language plpgsql
security definer
set search_path = ''
as $$
declare
  mk text := public.month_key_bangkok();
  row public.author_tier_state;
  prev_sales numeric;
  from_tier text;
  next_tier text;
  in_grace boolean;
  need integer;
begin
  select * into row from public.author_tier_state where author_id = p_author for update;
  if not found then
    insert into public.author_tier_state(author_id, tier_id, month_key, month_sales, grace_until_month)
    values (p_author, 't1', mk, 0, mk)
    returning * into row;
    return row;
  end if;

  if row.month_key <> mk then
    prev_sales := row.month_sales;
    from_tier := row.tier_id;
    in_grace := row.grace_until_month is not null and row.grace_until_month >= row.month_key;
    if not in_grace then
      select maintain_need into need from public.writer_tier_defs where id = from_tier;
      if coalesce(need, 0) > 0 and prev_sales < need then
        select d2.id into next_tier
        from public.writer_tier_defs d1
        join public.writer_tier_defs d2 on d2.level = d1.level - 1
        where d1.id = from_tier;
        if next_tier is not null and next_tier <> from_tier then
          insert into public.writer_tier_history(author_id, from_tier, to_tier, reason, month_key, month_sales, note)
          values (
            p_author, from_tier, next_tier, 'demote', row.month_key, prev_sales,
            format('ยอดเดือนก่อน %s ไม่ถึงเกณฑ์รักษา %s', prev_sales, need)
          );
          row.tier_id := next_tier;
        end if;
      end if;
    end if;
    row.month_key := mk;
    row.month_sales := 0;
    row.updated_at := now();
    update public.author_tier_state
    set tier_id = row.tier_id,
        month_key = row.month_key,
        month_sales = row.month_sales,
        updated_at = row.updated_at
    where author_id = p_author;
  end if;

  return row;
end;
$$;

create or replace function public.author_fee_bps(p_author uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.author_tier_state;
  fee integer;
begin
  st := public.ensure_author_tier_state(p_author);
  select fee_bps into strict fee from public.writer_tier_defs where id = st.tier_id;
  return fee;
end;
$$;

create or replace function public.author_record_sale(p_author uuid, p_gold numeric)
returns public.author_tier_state
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.author_tier_state;
  from_tier text;
  to_tier text;
begin
  st := public.ensure_author_tier_state(p_author);
  from_tier := st.tier_id;
  st.lifetime_sales := st.lifetime_sales + p_gold;
  st.month_sales := st.month_sales + p_gold;
  to_tier := public.writer_tier_for_month_sales(st.month_sales);
  if (select level from public.writer_tier_defs where id = to_tier)
     > (select level from public.writer_tier_defs where id = from_tier) then
    insert into public.writer_tier_history(author_id, from_tier, to_tier, reason, month_key, month_sales, note)
    values (
      p_author, from_tier, to_tier, 'promote', st.month_key, st.month_sales,
      format('ยอดเดือนถึง %s', st.month_sales)
    );
    st.tier_id := to_tier;
  end if;
  st.updated_at := now();
  update public.author_tier_state
  set lifetime_sales = st.lifetime_sales,
      month_sales = st.month_sales,
      tier_id = st.tier_id,
      updated_at = st.updated_at
  where author_id = p_author;
  return st;
end;
$$;

-- Seed tier state for existing approved authors
insert into public.author_tier_state(author_id, tier_id, month_key, month_sales, grace_until_month)
select a.id, 't1', public.month_key_bangkok(), 0, null
from public.authors a
where a.status = 'approved'
on conflict (author_id) do nothing;

-- On approve: set grace for current month
create or replace function public.admin_review_author(p_author uuid, p_decision text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  mk text := public.month_key_bangkok();
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected')
     or p_reason is null or length(trim(p_reason)) not between 10 and 1000 then
    raise exception 'INVALID_REVIEW';
  end if;
  select * into a from public.authors where id = p_author for update;
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  if a.status::text = p_decision then
    return jsonb_build_object(
      'author_id', a.id, 'status', a.status, 'approved_at', a.approved_at,
      'reject_reason', a.reject_reason, 'replayed', true
    );
  end if;
  if a.status <> 'pending' then raise exception 'AUTHOR_REVIEW_CONFLICT'; end if;

  update public.authors
  set
    status = p_decision::public.author_status,
    approved_at = case when p_decision = 'approved' then now() else null end,
    reject_reason = case when p_decision = 'rejected' then trim(p_reason) else null end
  where id = p_author
  returning * into a;

  if p_decision = 'approved' then
    insert into public.author_tier_state(author_id, tier_id, month_key, month_sales, grace_until_month)
    values (a.id, 't1', mk, 0, mk)
    on conflict (author_id) do update
      set grace_until_month = excluded.grace_until_month,
          updated_at = now();
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(), 'ADMIN_AUTHOR_REVIEW', 'authors', a.id::text,
    jsonb_build_object('decision', p_decision, 'reason', trim(p_reason))
  );

  return jsonb_build_object(
    'author_id', a.id, 'status', a.status, 'approved_at', a.approved_at,
    'reject_reason', a.reject_reason, 'replayed', false
  );
end;
$$;

revoke all on function public.admin_review_author(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_review_author(uuid, text, text) to authenticated;

create or replace function public.admin_set_writer_tier(
  p_author uuid,
  p_tier text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.author_tier_state;
  from_tier text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_tier is null or p_tier not in ('t1','t2','t3','t4','t5') then raise exception 'INVALID_TIER'; end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 1000 then raise exception 'INVALID_REASON'; end if;
  st := public.ensure_author_tier_state(p_author);
  from_tier := st.tier_id;
  if from_tier = p_tier then
    return jsonb_build_object('author_id', p_author, 'tier_id', p_tier, 'replayed', true);
  end if;
  update public.author_tier_state
  set tier_id = p_tier, updated_at = now()
  where author_id = p_author;
  insert into public.writer_tier_history(author_id, from_tier, to_tier, reason, month_key, month_sales, note, actor_id)
  values (p_author, from_tier, p_tier, 'admin_override', st.month_key, st.month_sales, trim(p_reason), auth.uid());
  return jsonb_build_object('author_id', p_author, 'from_tier', from_tier, 'tier_id', p_tier, 'replayed', false);
end;
$$;

revoke all on function public.admin_set_writer_tier(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_writer_tier(uuid, text, text) to authenticated;

create or replace function public.writer_achievement(p_author uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid;
  st public.author_tier_state;
  def public.writer_tier_defs;
  next_promote integer;
begin
  if p_author is null then
    select id into aid from public.authors where user_id = auth.uid();
  else
    if not public.is_admin()
       and not exists (select 1 from public.authors a where a.id = p_author and a.user_id = auth.uid()) then
      raise exception 'FORBIDDEN';
    end if;
    aid := p_author;
  end if;
  if aid is null then raise exception 'AUTHOR_NOT_FOUND'; end if;

  st := public.ensure_author_tier_state(aid);
  select * into strict def from public.writer_tier_defs where id = st.tier_id;
  select min(promote_target) into next_promote
  from public.writer_tier_defs
  where level = def.level + 1;

  return jsonb_build_object(
    'author_id', aid,
    'tier_id', st.tier_id,
    'tier_label', def.label,
    'fee_bps', def.fee_bps,
    'lifetime_sales', st.lifetime_sales,
    'month_sales', st.month_sales,
    'month_key', st.month_key,
    'maintain_need', def.maintain_need,
    'promote_target', next_promote,
    'grace_until_month', st.grace_until_month,
    'in_grace', (st.grace_until_month is not null and st.grace_until_month >= st.month_key)
  );
end;
$$;

revoke all on function public.writer_achievement(uuid) from public, anon, authenticated, service_role;
grant execute on function public.writer_achievement(uuid) to authenticated;

-- Rewrite unlock to use tier fee; free_episode_count treated as free
create or replace function public.unlock_chapter(p_chapter uuid, p_expected_price integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  c public.chapters;
  w public.works;
  tx uuid;
  fee_bps integer;
  fee numeric;
  writer numeric;
  effective_free boolean;
begin
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;
  select * into c from public.chapters where id = p_chapter for share;
  if not found then raise exception 'CHAPTER_UNAVAILABLE'; end if;
  select * into w from public.works where id = c.work_id for share;
  if not public.chapter_visible(c.id) then raise exception 'CHAPTER_UNAVAILABLE'; end if;

  select transaction_id into tx from public.unlocks where user_id = u and chapter_id = c.id;
  if found then
    return jsonb_build_object('transaction_id', tx, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  effective_free := c.pricing = 'free' or c.number <= coalesce(w.free_episode_count, 0);
  if effective_free then
    return jsonb_build_object('free', true, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  -- follow_to_read + bookshelf: no charge
  if coalesce(c.follow_to_read, false)
     and exists (select 1 from public.bookshelf b where b.user_id = u and b.work_id = w.id) then
    return jsonb_build_object('free', true, 'follow', true, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  if p_expected_price is null or p_expected_price <> c.coin_price then raise exception 'PRICE_CHANGED'; end if;
  if public.wallet_balance(u) < c.coin_price then raise exception 'INSUFFICIENT_COINS'; end if;

  fee_bps := public.author_fee_bps(w.author_id);
  fee := floor(c.coin_price::numeric * fee_bps / 10000);
  writer := c.coin_price - fee;

  insert into public.ledger_transactions(kind, actor_id) values ('chapter_unlock', u) returning id into tx;
  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, -c.coin_price);
  if writer > 0 then
    insert into public.coin_ledger(transaction_id, account, author_id, amount)
    values (tx, 'writer_payable', w.author_id, writer);
  end if;
  if fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'platform_revenue', fee);
  end if;
  insert into public.unlocks(user_id, chapter_id, work_id, transaction_id, source)
  values (u, c.id, w.id, tx, 'chapter');

  perform public.author_record_sale(w.author_id, c.coin_price);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'replayed', false,
    'fee_bps', fee_bps,
    'writer_credit', writer,
    'platform_fee', fee
  );
end;
$$;

create or replace function public.unlock_work(p_work uuid, p_expected_price integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  w public.works;
  tx uuid;
  fee_bps integer;
  fee numeric;
  writer numeric;
begin
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;
  select * into w from public.works where id = p_work for update;
  if not found or not public.work_visible(p_work) or not w.completed or w.price_full_work is null then
    raise exception 'WORK_UNAVAILABLE';
  end if;
  select transaction_id into tx from public.work_purchases where user_id = u and work_id = p_work;
  if found then
    return jsonb_build_object('transaction_id', tx, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;
  if exists (select 1 from public.unlocks where user_id = u and work_id = p_work) then
    raise exception 'PARTIAL_OWNERSHIP';
  end if;
  if not exists (
    select 1 from public.chapters
    where work_id = p_work and pricing = 'coin' and public.chapter_visible(id)
  ) then
    raise exception 'NO_PAID_CHAPTERS';
  end if;
  if exists (select 1 from public.chapters where work_id = p_work and not public.chapter_visible(id)) then
    raise exception 'WORK_NOT_FINAL';
  end if;
  if p_expected_price is null or p_expected_price <> w.price_full_work then raise exception 'PRICE_CHANGED'; end if;
  if public.wallet_balance(u) < w.price_full_work then raise exception 'INSUFFICIENT_COINS'; end if;

  fee_bps := public.author_fee_bps(w.author_id);
  fee := floor(w.price_full_work::numeric * fee_bps / 10000);
  writer := w.price_full_work - fee;

  insert into public.ledger_transactions(kind, actor_id) values ('work_unlock', u) returning id into tx;
  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, -w.price_full_work);
  if writer > 0 then
    insert into public.coin_ledger(transaction_id, account, author_id, amount)
    values (tx, 'writer_payable', w.author_id, writer);
  end if;
  if fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'platform_revenue', fee);
  end if;
  insert into public.work_purchases(user_id, work_id, transaction_id, coins)
  values (u, p_work, tx, w.price_full_work);
  insert into public.unlocks(user_id, chapter_id, work_id, transaction_id, source)
  select u, id, p_work, tx, 'work' from public.chapters where work_id = p_work and pricing = 'coin';

  perform public.author_record_sale(w.author_id, w.price_full_work);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'replayed', false,
    'fee_bps', fee_bps,
    'writer_credit', writer,
    'platform_fee', fee
  );
end;
$$;

revoke all on function public.month_key_bangkok(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.month_key_bangkok(timestamptz) to authenticated, service_role;
revoke all on function public.ensure_author_tier_state(uuid) from public, anon, authenticated, service_role;
revoke all on function public.author_fee_bps(uuid) from public, anon, authenticated, service_role;
revoke all on function public.author_record_sale(uuid, numeric) from public, anon, authenticated, service_role;
revoke all on function public.writer_tier_for_month_sales(numeric) from public, anon, authenticated, service_role;

commit;
