-- Reader engagement soft-launch: check-in (Gold only, no tickets),
-- referral, tip, work comments, author follows, adult catalog visibility.
-- Ticket unlock path is retired (no new ticket RPCs).

begin;

-- Public profile fields for comment / author cards (display_name, avatar)
drop policy if exists profiles_public_read on public.profiles;
create policy profiles_public_read on public.profiles
  for select to anon, authenticated
  using (status = 'active');

-- ── Adult catalog: 18+ visible only to active adult profiles ───────────────
create or replace function public.work_visible(p_work uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.works w
    join public.authors a on a.id = w.author_id
    where w.id = p_work
      and w.status = 'published'
      and w.published_at is not null
      and w.published_at <= now()
      and a.status = 'approved'
      and (
        w.rating = 'general'
        or (
          w.rating = '18+'
          and auth.uid() is not null
          and exists (
            select 1 from public.profiles me
            where me.id = auth.uid()
              and me.status = 'active'
              and coalesce(me.is_adult, false)
          )
        )
      )
  );
$$;

grant execute on function public.work_visible(uuid) to anon, authenticated, service_role;

-- ── Work-level comments (Series page thread) ───────────────────────────────
alter table public.comments
  add column if not exists work_id uuid references public.works(id);

alter table public.comments
  alter column chapter_id drop not null;

alter table public.comments
  drop constraint if exists comments_target_one;

alter table public.comments
  add constraint comments_target_one
  check (num_nonnulls(chapter_id, work_id) = 1);

create index if not exists comments_work on public.comments (work_id, created_at desc);

drop policy if exists comments_read on public.comments;
drop policy if exists comments_insert on public.comments;

create policy comments_read on public.comments for select to anon, authenticated
  using (
    (chapter_id is not null and public.can_read_chapter(chapter_id))
    or (work_id is not null and public.work_visible(work_id))
  );

create policy comments_insert on public.comments for insert to authenticated
  with check (
    user_id = auth.uid()
    and (
      (chapter_id is not null and public.can_read_chapter(chapter_id))
      or (work_id is not null and public.work_visible(work_id))
    )
  );

drop policy if exists comment_likes_read on public.comment_likes;
create policy comment_likes_read on public.comment_likes for select to anon, authenticated
  using (
    exists (
      select 1 from public.comments c
      where c.id = comment_id
        and (
          (c.chapter_id is not null and public.can_read_chapter(c.chapter_id))
          or (c.work_id is not null and public.work_visible(c.work_id))
        )
    )
  );

-- ── Author follows ─────────────────────────────────────────────────────────
create table if not exists public.author_follows (
  user_id uuid not null references public.profiles(id),
  author_id uuid not null references public.authors(id),
  created_at timestamptz not null default now(),
  primary key (user_id, author_id)
);

create index if not exists author_follows_author on public.author_follows (author_id);

alter table public.author_follows enable row level security;

drop policy if exists author_follows_self on public.author_follows;
create policy author_follows_self on public.author_follows
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists author_follows_read_count on public.author_follows;
create policy author_follows_read_count on public.author_follows
  for select to anon, authenticated
  using (true);

grant select, insert, delete on public.author_follows to authenticated;
grant select on public.author_follows to anon;

-- ── Check-in (Gold only) ───────────────────────────────────────────────────
create or replace function public.check_in_calendar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  today date := (timezone('Asia/Bangkok', now()))::date;
  y text := to_char(today, 'YYYY');
  m text := to_char(today, 'MM');
  prefix text := y || '-' || m;
  claimed text[];
  dim integer;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  select coalesce(array_agg(to_char(claim_date, 'YYYY-MM-DD') order by claim_date), '{}')
    into claimed
  from public.check_ins
  where user_id = u and to_char(claim_date, 'YYYY-MM') = prefix;

  dim := extract(day from (date_trunc('month', today) + interval '1 month - 1 day'))::int;

  return jsonb_build_object(
    'month', prefix,
    'today', to_char(today, 'YYYY-MM-DD'),
    'claimed', to_jsonb(claimed),
    'claimed_today', exists (
      select 1 from public.check_ins c where c.user_id = u and c.claim_date = today
    ),
    'tickets', 0,
    'daily_coins', 2,
    'month_end_coins', 30,
    'month_end_tickets', 0,
    'days_in_month', dim
  );
end;
$$;

create or replace function public.claim_check_in()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  today date := (timezone('Asia/Bangkok', now()))::date;
  d integer := extract(day from today)::int;
  dim integer;
  coins integer;
  month_end boolean;
  tx uuid;
  bal numeric;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  if exists (select 1 from public.check_ins where user_id = u and claim_date = today) then
    return jsonb_build_object(
      'already', true,
      'coins', 0,
      'tickets', 0,
      'balance', public.wallet_balance(u),
      'ticket_balance', 0,
      'month_end', false,
      'today', to_char(today, 'YYYY-MM-DD')
    );
  end if;

  dim := extract(day from (date_trunc('month', today) + interval '1 month - 1 day'))::int;
  month_end := (d = dim);
  if month_end then
    coins := 30;
  elsif d % 7 = 0 then
    coins := 5; -- was ticket day → Gold bonus instead
  else
    coins := 2;
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values ('check_in', u, format('check-in %s +%s gold', to_char(today, 'YYYY-MM-DD'), coins))
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, coins);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'promo_clearing', -coins);

  insert into public.check_ins(user_id, claim_date, coins, tickets, transaction_id)
  values (u, today, coins, 0, tx);

  bal := public.wallet_balance(u);
  return jsonb_build_object(
    'already', false,
    'coins', coins,
    'tickets', 0,
    'balance', bal,
    'ticket_balance', 0,
    'month_end', month_end,
    'today', to_char(today, 'YYYY-MM-DD')
  );
end;
$$;

revoke all on function public.check_in_calendar() from public, anon, authenticated, service_role;
revoke all on function public.claim_check_in() from public, anon, authenticated, service_role;
grant execute on function public.check_in_calendar() to authenticated;
grant execute on function public.claim_check_in() to authenticated;

-- ── Referral ───────────────────────────────────────────────────────────────
create or replace function public.ensure_referral_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  code text;
  try integer := 0;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  select c.code into code from public.referral_codes c where c.user_id = u;
  if found then return code; end if;

  loop
    try := try + 1;
    code := upper(substr(replace(u::text, '-', ''), 1, 4) || substr(md5(u::text || try::text), 1, 4));
    begin
      insert into public.referral_codes(user_id, code) values (u, code);
      return code;
    exception when unique_violation then
      if try > 20 then raise; end if;
    end;
  end loop;
end;
$$;

create or replace function public.apply_referral_code(p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  ref uuid;
  code text := upper(trim(coalesce(p_code, '')));
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  if code = '' then return; end if;

  perform public.ensure_referral_code();

  select user_id into ref from public.referral_codes where code = code;
  if not found then raise exception 'REFERRAL_NOT_FOUND'; end if;
  if ref = u then raise exception 'REFERRAL_SELF'; end if;

  update public.referral_codes
  set referred_by = coalesce(referred_by, ref)
  where user_id = u and referred_by is null;
end;
$$;

create or replace function public.my_referral_info()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  code text;
  bps integer;
  friends jsonb;
  earned integer;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  code := public.ensure_referral_code();
  select referral_bps into strict bps from public.platform_settings;

  select coalesce(jsonb_agg(jsonb_build_object(
    'display_name', coalesce(p.display_name, 'เพื่อน'),
    'paid_coins', r.paid_coins,
    'reward_coins', r.reward_coins,
    'created_at', r.created_at
  ) order by r.created_at desc), '[]'::jsonb),
         coalesce(sum(r.reward_coins), 0)
    into friends, earned
  from public.referral_rewards r
  left join public.profiles p on p.id = r.referee_id
  where r.referrer_id = u;

  return jsonb_build_object(
    'code', code,
    'percent', round(bps / 100.0, 1),
    'earned_coins', earned,
    'friends', friends
  );
end;
$$;

revoke all on function public.ensure_referral_code() from public, anon, authenticated, service_role;
revoke all on function public.apply_referral_code(text) from public, anon, authenticated, service_role;
revoke all on function public.my_referral_info() from public, anon, authenticated, service_role;
grant execute on function public.ensure_referral_code() to authenticated;
grant execute on function public.apply_referral_code(text) to authenticated;
grant execute on function public.my_referral_info() to authenticated;

-- Allow users to insert their own referral_codes row via RPC only (no direct insert grant needed if RPC is security definer)
-- grant insert for apply path:
grant insert, update on public.referral_codes to authenticated;
drop policy if exists referral_codes_insert on public.referral_codes;
create policy referral_codes_insert on public.referral_codes
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists referral_codes_update on public.referral_codes;
create policy referral_codes_update on public.referral_codes
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ── Tip writer ─────────────────────────────────────────────────────────────
create or replace function public.tip_writer(p_work uuid, p_amount integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  w public.works;
  fee_bps integer;
  fee integer;
  writer integer;
  tx uuid;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 100000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  select * into w from public.works where id = p_work and status = 'published';
  if not found then raise exception 'WORK_UNAVAILABLE'; end if;

  if public.wallet_balance(u) < p_amount then
    raise exception 'INSUFFICIENT_COINS';
  end if;

  fee_bps := public.author_fee_bps(w.author_id);
  fee := floor(p_amount::numeric * fee_bps / 10000);
  writer := p_amount - fee;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values ('tip', u, format('tip work %s amount %s', p_work, p_amount))
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, -p_amount);
  if writer > 0 then
    insert into public.coin_ledger(transaction_id, account, author_id, amount)
    values (tx, 'writer_payable', w.author_id, writer);
  end if;
  if fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'platform_revenue', fee);
  end if;

  perform public.author_record_sale(w.author_id, p_amount);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u)
  );
end;
$$;

revoke all on function public.tip_writer(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.tip_writer(uuid, integer) to authenticated;

-- ── Soft-close account ─────────────────────────────────────────────────────
create or replace function public.close_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  update public.profiles
  set status = 'closed', display_name = coalesce(nullif(trim(display_name), ''), 'closed')
  where id = auth.uid();
end;
$$;

revoke all on function public.close_my_account() from public, anon, authenticated, service_role;
grant execute on function public.close_my_account() to authenticated;

-- ── Author public + follow helpers ─────────────────────────────────────────
create or replace function public.author_follow_toggle(p_author uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  following boolean;
  cnt integer;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  if not exists (select 1 from public.authors where id = p_author and status = 'approved') then
    raise exception 'NOT_FOUND';
  end if;

  if exists (select 1 from public.author_follows where user_id = u and author_id = p_author) then
    delete from public.author_follows where user_id = u and author_id = p_author;
    following := false;
  else
    insert into public.author_follows(user_id, author_id) values (u, p_author);
    following := true;
  end if;

  select count(*)::int into cnt from public.author_follows where author_id = p_author;
  return jsonb_build_object('following', following, 'follower_count', cnt);
end;
$$;

create or replace function public.author_public_card(p_author uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  cnt integer;
  following boolean := false;
begin
  select * into a from public.authors where id = p_author and status = 'approved';
  if not found then raise exception 'NOT_FOUND'; end if;
  select count(*)::int into cnt from public.author_follows where author_id = p_author;
  if auth.uid() is not null then
    following := exists (
      select 1 from public.author_follows where user_id = auth.uid() and author_id = p_author
    );
  end if;
  return jsonb_build_object(
    'id', a.id,
    'display_name', a.display_name,
    'bio', a.bio,
    'follower_count', cnt,
    'following', following
  );
end;
$$;

revoke all on function public.author_follow_toggle(uuid) from public, anon, authenticated, service_role;
revoke all on function public.author_public_card(uuid) from public, anon, authenticated, service_role;
grant execute on function public.author_follow_toggle(uuid) to authenticated;
grant execute on function public.author_public_card(uuid) to anon, authenticated;

-- ── Rate work (updates works.score / rating_count) ─────────────────────────
create or replace function public.rate_work(p_work uuid, p_stars integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  avg_score numeric;
  cnt integer;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'VALIDATION'; end if;
  if not public.work_visible(p_work) then raise exception 'NOT_FOUND'; end if;

  insert into public.work_ratings(user_id, work_id, stars, updated_at)
  values (u, p_work, p_stars, now())
  on conflict (user_id, work_id) do update
    set stars = excluded.stars, updated_at = now();

  select coalesce(avg(stars), 0), count(*)::int
    into avg_score, cnt
  from public.work_ratings
  where work_id = p_work;

  update public.works
  set score = round(avg_score::numeric, 1),
      rating_count = cnt
  where id = p_work;

  return jsonb_build_object(
    'score', round(avg_score::numeric, 1),
    'rating_count', cnt,
    'mine', p_stars
  );
end;
$$;

revoke all on function public.rate_work(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.rate_work(uuid, integer) to authenticated;

commit;
