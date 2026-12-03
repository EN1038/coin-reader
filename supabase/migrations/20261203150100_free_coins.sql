-- เหรียญฟรี (แจกจากโค้ด Gold) แยกออกจากการเงินหลัก
--
-- หลักการ
--  1) เหรียญฟรีอยู่ในบัญชี ledger แยก `free_wallet` (ไม่ปนกับ `wallet` ที่เป็นเหรียญที่เติมเงินจริง)
--  2) ออกเหรียญ: free_wallet +X / promo_clearing -X   (เสกเงิน ไม่มีเงินจริงเข้า)
--  3) ใช้เหรียญฟรีก่อนเสมอ (ล็อตที่ใกล้หมดอายุก่อน) ที่เหลือจึงตัดจาก wallet
--  4) ครีเอเตอร์ได้ส่วนแบ่งตามระดับเหมือนปกติ (writer_payable)
--     แต่ค่าคอมของเราจากส่วนที่เป็นเหรียญฟรีลง promo_clearing ไม่ลง platform_revenue → ไม่นับเป็นกำไร
--  5) หมดอายุตามจำนวนวันที่ตั้งใน platform_settings.free_coin_expiry_days (ค่าเริ่มต้น 7) นับจากวันที่ได้รับ
--     ตัวเลขวันถูกบันทึกลงล็อตตอนออกเหรียญ จึงเปลี่ยนค่าแล้วมีผลกับเหรียญที่ออกหลังจากนั้น
--  6) ทิป (tip_writer) ใช้ wallet เท่านั้น เหรียญฟรีใช้ทิปไม่ได้ (ไม่แก้ฟังก์ชันนั้น)
--
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

-- ── 1. ตั้งค่า: จำนวนวันหมดอายุ ───────────────────────────────────────────────
alter table public.platform_settings
  add column if not exists free_coin_expiry_days integer not null default 7;
alter table public.platform_settings drop constraint if exists platform_settings_free_coin_expiry_days_check;
alter table public.platform_settings
  add constraint platform_settings_free_coin_expiry_days_check
  check (free_coin_expiry_days between 1 and 3650);

-- ── 2. coin_ledger: ให้ free_wallet ผูกกับ user ได้ (แทน check เดิมที่รู้จักแค่ wallet) ──
do $$
declare r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.coin_ledger'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%writer_payable%'
  loop
    execute format('alter table public.coin_ledger drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.coin_ledger drop constraint if exists coin_ledger_account_shape;
alter table public.coin_ledger
  add constraint coin_ledger_account_shape check (
    (account in ('wallet', 'free_wallet') and user_id is not null and author_id is null)
    or (account = 'writer_payable' and author_id is not null and user_id is null)
    or (account not in ('wallet', 'free_wallet', 'writer_payable') and user_id is null and author_id is null)
  );

create index if not exists ledger_free_wallet on public.coin_ledger (user_id, id) where account = 'free_wallet';

-- ── 3. ตาราง ───────────────────────────────────────────────────────────────
create table if not exists public.free_coin_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  source text not null default 'promo_code' check (source in ('promo_code')),
  source_ref text not null default '',
  amount numeric(18, 2) not null check (amount > 0),
  remaining numeric(18, 2) not null check (remaining >= 0),
  expired_amount numeric(18, 2) not null default 0 check (expired_amount >= 0),
  granted_at timestamptz not null default now(),
  expiry_days integer not null check (expiry_days between 1 and 3650),
  expires_at timestamptz not null,
  grant_tx uuid not null references public.ledger_transactions(id),
  expired_at timestamptz,
  expire_tx uuid references public.ledger_transactions(id),
  check (remaining + expired_amount <= amount)
);

create index if not exists free_coin_lots_user_exp on public.free_coin_lots (user_id, expires_at) where remaining > 0;
create index if not exists free_coin_lots_exp on public.free_coin_lots (expires_at) where remaining > 0;
create index if not exists free_coin_lots_granted on public.free_coin_lots (granted_at desc);

create table if not exists public.free_coin_spends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  transaction_id uuid not null unique references public.ledger_transactions(id),
  kind text not null check (kind in ('chapter', 'work', 'auto')),
  price numeric(18, 2) not null check (price > 0),
  amount numeric(18, 2) not null check (amount > 0),        -- ส่วนที่จ่ายด้วยเหรียญฟรี
  paid_part numeric(18, 2) not null default 0 check (paid_part >= 0), -- ส่วนที่จ่ายด้วยเหรียญจริง
  writer_amount numeric(18, 2) not null check (writer_amount >= 0),   -- ไดมอนด์ที่ครีเอเตอร์ได้จากส่วนฟรี
  fee_amount numeric(18, 2) not null check (fee_amount >= 0),         -- ค่าคอมของเราจากส่วนฟรี (ไม่นับเป็นกำไร)
  author_id uuid references public.authors(id),
  work_id uuid references public.works(id),
  chapter_id uuid references public.chapters(id),
  allocations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists free_coin_spends_created on public.free_coin_spends (created_at desc);
create index if not exists free_coin_spends_user on public.free_coin_spends (user_id, created_at desc);

alter table public.free_coin_lots enable row level security;
alter table public.free_coin_spends enable row level security;

drop policy if exists free_coin_lots_select on public.free_coin_lots;
create policy free_coin_lots_select on public.free_coin_lots
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin('finance') or public.is_admin());

drop policy if exists free_coin_spends_select on public.free_coin_spends;
create policy free_coin_spends_select on public.free_coin_spends
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin('finance') or public.is_admin());

revoke all on public.free_coin_lots, public.free_coin_spends from public, anon, authenticated;
grant select on public.free_coin_lots, public.free_coin_spends to authenticated;

-- ── 4. ยอดและการหมดอายุ ─────────────────────────────────────────────────────
create or replace function public.free_wallet_balance(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(remaining), 0)::numeric
  from public.free_coin_lots
  where user_id = p_user and remaining > 0 and expires_at > now();
$$;

revoke all on function public.free_wallet_balance(uuid) from public, anon, authenticated, service_role;

-- ตัดล็อตที่หมดอายุออกจาก free_wallet (ลง ledger ให้ครบ) ผู้ใช้คนเดียวหรือทุกคน (p_user null)
create or replace function public.expire_free_coins_for(p_user uuid default null)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  lot public.free_coin_lots;
  tx uuid;
  total numeric(18, 2) := 0;
begin
  for lot in
    select * from public.free_coin_lots
    where remaining > 0 and expires_at <= now()
      and (p_user is null or user_id = p_user)
    order by expires_at, id
    for update skip locked
  loop
    insert into public.ledger_transactions(kind, actor_id, reason)
    values ('free_expire', lot.user_id, format('เหรียญฟรีหมดอายุ %s Gold (%s)', lot.remaining, lot.source_ref))
    returning id into tx;

    insert into public.coin_ledger(transaction_id, account, user_id, amount)
    values (tx, 'free_wallet', lot.user_id, -lot.remaining);
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'promo_clearing', lot.remaining);

    update public.free_coin_lots
    set expired_amount = expired_amount + remaining,
        remaining = 0,
        expired_at = now(),
        expire_tx = tx
    where id = lot.id;

    total := total + lot.remaining;
  end loop;
  return total;
end;
$$;

revoke all on function public.expire_free_coins_for(uuid) from public, anon, authenticated, service_role;

-- ── 5. จ่ายค่าซื้อ: เหรียญฟรีก่อน ที่เหลือตัด wallet และแบ่งค่าคอม ─────────────────
-- เรียกหลังสร้าง ledger_transactions (p_tx) แล้ว และผู้เรียกล็อกแถว profiles ของผู้ใช้ไว้แล้ว
create or replace function public.spend_gold_for_purchase(
  p_user uuid,
  p_price numeric,
  p_author uuid,
  p_tx uuid,
  p_work uuid,
  p_chapter uuid,
  p_kind text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  price numeric(18, 2) := round(p_price, 2);
  fee_bps integer;
  fee_total numeric(18, 2);
  free_avail numeric(18, 2);
  free_use numeric(18, 2);
  paid_use numeric(18, 2);
  free_fee numeric(18, 2) := 0;
  free_writer numeric(18, 2) := 0;
  paid_fee numeric(18, 2);
  paid_writer numeric(18, 2);
  lot record;
  take numeric(18, 2);
  left_to_take numeric(18, 2);
  alloc jsonb := '[]'::jsonb;
begin
  if price <= 0 then raise exception 'INVALID_AMOUNT'; end if;

  fee_bps := public.author_fee_bps(p_author);
  fee_total := round(price * fee_bps / 10000.0, 2);

  select coalesce(sum(remaining), 0) into free_avail
  from public.free_coin_lots
  where user_id = p_user and remaining > 0 and expires_at > now();

  free_use := least(price, free_avail);
  paid_use := price - free_use;
  if paid_use > public.wallet_balance(p_user) then raise exception 'INSUFFICIENT_COINS'; end if;

  -- แบ่งค่าคอมตามสัดส่วน: ส่วนเหรียญฟรีไม่นับเป็นรายได้
  if free_use > 0 then
    free_fee := least(fee_total, round(free_use * fee_bps / 10000.0, 2));
  end if;
  paid_fee := fee_total - free_fee;
  if paid_fee > paid_use then
    paid_fee := paid_use;
    free_fee := fee_total - paid_fee;
  end if;
  free_writer := free_use - free_fee;
  paid_writer := paid_use - paid_fee;

  if paid_use > 0 then
    insert into public.coin_ledger(transaction_id, account, user_id, amount)
    values (p_tx, 'wallet', p_user, -paid_use);
  end if;
  if free_use > 0 then
    insert into public.coin_ledger(transaction_id, account, user_id, amount)
    values (p_tx, 'free_wallet', p_user, -free_use);
  end if;
  if free_writer + paid_writer > 0 then
    insert into public.coin_ledger(transaction_id, account, author_id, amount)
    values (p_tx, 'writer_payable', p_author, free_writer + paid_writer);
  end if;
  if paid_fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (p_tx, 'platform_revenue', paid_fee);
  end if;
  if free_fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (p_tx, 'promo_clearing', free_fee);
  end if;

  if free_use > 0 then
    left_to_take := free_use;
    for lot in
      select * from public.free_coin_lots
      where user_id = p_user and remaining > 0 and expires_at > now()
      order by expires_at, id
      for update
    loop
      take := least(lot.remaining, left_to_take);
      update public.free_coin_lots set remaining = remaining - take where id = lot.id;
      alloc := alloc || jsonb_build_object('lot_id', lot.id, 'source_ref', lot.source_ref, 'amount', take);
      left_to_take := left_to_take - take;
      exit when left_to_take <= 0;
    end loop;

    insert into public.free_coin_spends(
      user_id, transaction_id, kind, price, amount, paid_part, writer_amount, fee_amount,
      author_id, work_id, chapter_id, allocations
    ) values (
      p_user, p_tx, p_kind, price, free_use, paid_use, free_writer, free_fee,
      p_author, p_work, p_chapter, alloc
    );
  end if;

  return jsonb_build_object(
    'fee_bps', fee_bps,
    'free_used', free_use,
    'paid_used', paid_use,
    'writer_credit', free_writer + paid_writer,
    'platform_fee', paid_fee,
    'free_fee', free_fee
  );
end;
$$;

revoke all on function public.spend_gold_for_purchase(uuid, numeric, uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;

-- ── 6. ปลดล็อกตอน / ซื้อทั้งเรื่อง (จาก 0058 + ใช้เหรียญฟรีก่อน) ───────────────────
create or replace function public.unlock_chapter(p_chapter uuid, p_expected_price numeric)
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
  price numeric(18, 2);
  effective_free boolean;
  r jsonb;
begin
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;
  select * into c from public.chapters where id = p_chapter for share;
  if not found then raise exception 'CHAPTER_UNAVAILABLE'; end if;
  select * into w from public.works where id = c.work_id for share;
  if not public.chapter_visible(c.id) then raise exception 'CHAPTER_UNAVAILABLE'; end if;

  select transaction_id into tx from public.unlocks where user_id = u and chapter_id = c.id;
  if found then
    return jsonb_build_object('transaction_id', tx, 'balance', public.wallet_balance(u),
      'free_balance', public.free_wallet_balance(u), 'replayed', true);
  end if;

  price := round(coalesce(c.coin_price, 0), 2);
  effective_free := c.pricing = 'free' or price <= 0;
  if effective_free then
    return jsonb_build_object('free', true, 'balance', public.wallet_balance(u),
      'free_balance', public.free_wallet_balance(u), 'replayed', true);
  end if;

  if coalesce(c.follow_to_read, false)
     and exists (select 1 from public.bookshelf b where b.user_id = u and b.work_id = w.id) then
    return jsonb_build_object('free', true, 'follow', true, 'balance', public.wallet_balance(u),
      'free_balance', public.free_wallet_balance(u), 'replayed', true);
  end if;

  if p_expected_price is null or round(p_expected_price, 2) <> price then
    raise exception 'PRICE_CHANGED';
  end if;

  perform public.expire_free_coins_for(u);
  if public.wallet_balance(u) + public.free_wallet_balance(u) < price then
    raise exception 'INSUFFICIENT_COINS';
  end if;

  insert into public.ledger_transactions(kind, actor_id) values ('chapter_unlock', u) returning id into tx;
  r := public.spend_gold_for_purchase(u, price, w.author_id, tx, w.id, c.id, 'chapter');
  insert into public.unlocks(user_id, chapter_id, work_id, transaction_id, source)
  values (u, c.id, w.id, tx, 'chapter');

  perform public.author_record_sale(w.author_id, price);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'free_balance', public.free_wallet_balance(u),
    'replayed', false,
    'fee_bps', r -> 'fee_bps',
    'writer_credit', r -> 'writer_credit',
    'platform_fee', r -> 'platform_fee',
    'free_used', r -> 'free_used'
  );
end;
$$;

revoke all on function public.unlock_chapter(uuid, numeric) from public, anon, authenticated, service_role;
grant execute on function public.unlock_chapter(uuid, numeric) to authenticated, service_role;

create or replace function public.unlock_work(p_work uuid, p_expected_price numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  w public.works;
  tx uuid;
  price numeric(18, 2);
  r jsonb;
begin
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;
  select * into w from public.works where id = p_work for update;
  if not found or not public.work_visible(p_work) or not w.completed or w.price_full_work is null then
    raise exception 'WORK_UNAVAILABLE';
  end if;
  select transaction_id into tx from public.work_purchases where user_id = u and work_id = p_work;
  if found then
    return jsonb_build_object('transaction_id', tx, 'balance', public.wallet_balance(u),
      'free_balance', public.free_wallet_balance(u), 'replayed', true);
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

  price := round(w.price_full_work, 2);
  if p_expected_price is null or round(p_expected_price, 2) <> price then
    raise exception 'PRICE_CHANGED';
  end if;

  perform public.expire_free_coins_for(u);
  if public.wallet_balance(u) + public.free_wallet_balance(u) < price then
    raise exception 'INSUFFICIENT_COINS';
  end if;

  insert into public.ledger_transactions(kind, actor_id) values ('work_unlock', u) returning id into tx;
  r := public.spend_gold_for_purchase(u, price, w.author_id, tx, w.id, null, 'work');
  insert into public.work_purchases(user_id, work_id, transaction_id, coins)
  values (u, p_work, tx, price);
  insert into public.unlocks(user_id, chapter_id, work_id, transaction_id, source)
  select u, id, p_work, tx, 'work' from public.chapters where work_id = p_work and pricing = 'coin';

  perform public.author_record_sale(w.author_id, price);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'free_balance', public.free_wallet_balance(u),
    'replayed', false,
    'fee_bps', r -> 'fee_bps',
    'writer_credit', r -> 'writer_credit',
    'platform_fee', r -> 'platform_fee',
    'free_used', r -> 'free_used'
  );
end;
$$;

revoke all on function public.unlock_work(uuid, numeric) from public, anon, authenticated, service_role;
grant execute on function public.unlock_work(uuid, numeric) to authenticated, service_role;

-- ── 7. แลกโค้ดแจก Gold → เหรียญฟรี (จาก 0059 เปลี่ยนปลายทางเป็น free_wallet) ──────
create or replace function public.redeem_gold_promo_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  c text := upper(trim(coalesce(p_code, '')));
  row public.gold_promo_codes;
  tx uuid;
  next_total numeric(18, 2);
  used_count integer := 0;
  user_email text;
  exp_days integer;
  exp_at timestamptz;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if length(c) < 2 then raise exception 'INVALID_CODE'; end if;

  select * into row from public.gold_promo_codes where upper(trim(code)) = c for update;
  if not found then raise exception 'CODE_NOT_FOUND'; end if;
  if not row.active then raise exception 'CODE_INACTIVE'; end if;

  next_total := round(row.gold_redeemed + row.gold_per_redeem, 2);
  if next_total > row.total_gold_limit then
    raise exception 'CODE_EXHAUSTED';
  end if;

  select count(*)::int into used_count
  from public.gold_promo_redemptions r where r.code_id = row.id;
  if row.max_users is not null and used_count >= row.max_users then
    raise exception 'CODE_USER_LIMIT';
  end if;

  if exists (
    select 1 from public.gold_promo_redemptions r
    where r.code_id = row.id and r.user_id = u
  ) then
    raise exception 'ALREADY_REDEEMED';
  end if;

  if coalesce(cardinality(row.allowed_emails), 0) > 0 then
    select lower(trim(au.email)) into user_email
    from auth.users au where au.id = u;
    if user_email is null
       or not (user_email = any (row.allowed_emails)) then
      raise exception 'CODE_NOT_ALLOWED';
    end if;
  end if;

  perform 1 from public.profiles where id = u for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  select free_coin_expiry_days into exp_days from public.platform_settings where singleton = true;
  exp_days := coalesce(exp_days, 7);
  exp_at := now() + make_interval(days => exp_days);

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'free_grant',
    u,
    format('แลกโค้ดแจก Gold · %s · ได้เหรียญฟรี %s Gold (หมดอายุ %s วัน)', row.code, row.gold_per_redeem, exp_days)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'free_wallet', u, row.gold_per_redeem);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'promo_clearing', -row.gold_per_redeem);

  insert into public.free_coin_lots(user_id, source, source_ref, amount, remaining, expiry_days, expires_at, grant_tx)
  values (u, 'promo_code', row.code, row.gold_per_redeem, row.gold_per_redeem, exp_days, exp_at, tx);

  insert into public.gold_promo_redemptions(code_id, user_id, gold_amount, transaction_id)
  values (row.id, u, row.gold_per_redeem, tx);

  used_count := used_count + 1;

  update public.gold_promo_codes
  set gold_redeemed = next_total,
      updated_at = now(),
      active = case
        when next_total + row.gold_per_redeem > total_gold_limit then false
        when max_users is not null and used_count >= max_users then false
        else active
      end
  where id = row.id
  returning * into row;

  return jsonb_build_object(
    'code', row.code,
    'gold', row.gold_per_redeem,
    'free', true,
    'expires_at', exp_at,
    'expiry_days', exp_days,
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'free_balance', public.free_wallet_balance(u),
    'gold_redeemed', row.gold_redeemed,
    'total_gold_limit', row.total_gold_limit
  );
end;
$$;

revoke all on function public.redeem_gold_promo_code(text) from public, anon, authenticated, service_role;
grant execute on function public.redeem_gold_promo_code(text) to authenticated;

-- ── 8. ฝั่งผู้ใช้: ยอดเหรียญฟรี ─────────────────────────────────────────────────
create or replace function public.my_free_wallet()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  bal numeric(18, 2);
  nearest timestamptz;
  lots jsonb;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  perform public.expire_free_coins_for(u);

  bal := public.free_wallet_balance(u);
  select min(expires_at) into nearest
  from public.free_coin_lots where user_id = u and remaining > 0 and expires_at > now();

  select coalesce(jsonb_agg(row_to_json(l)::jsonb), '[]'::jsonb) into lots
  from (
    select
      id::text as id,
      source_ref,
      amount,
      remaining,
      expired_amount,
      granted_at,
      expires_at,
      case
        when expired_amount > 0 then 'expired'
        when remaining <= 0 then 'used'
        else 'active'
      end as status
    from public.free_coin_lots
    where user_id = u
    order by granted_at desc
    limit 20
  ) l;

  return jsonb_build_object('balance', bal, 'nearest_expires_at', nearest, 'lots', lots);
end;
$$;

revoke all on function public.my_free_wallet() from public, anon, authenticated, service_role;
grant execute on function public.my_free_wallet() to authenticated;

-- ── 9. แอดมิน ───────────────────────────────────────────────────────────────
create or replace function public.admin_free_coin_summary()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  exp_days integer;
  granted numeric;
  granted_lots integer;
  granted_users integer;
  spent numeric;
  spent_users integer;
  spent_count integer;
  expired numeric;
  outstanding numeric;
  creator_cost numeric;
  fee_free numeric;
  revenue numeric;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select free_coin_expiry_days into exp_days from public.platform_settings where singleton = true;

  select coalesce(sum(amount), 0), count(*)::int, count(distinct user_id)::int
  into granted, granted_lots, granted_users from public.free_coin_lots;

  select coalesce(sum(amount), 0), count(distinct user_id)::int, count(*)::int
  into spent, spent_users, spent_count from public.free_coin_spends;

  select
    coalesce(sum(case when expired_amount > 0 then expired_amount
                      when remaining > 0 and expires_at <= now() then remaining
                      else 0 end), 0),
    coalesce(sum(case when remaining > 0 and expires_at > now() then remaining else 0 end), 0)
  into expired, outstanding from public.free_coin_lots;

  select coalesce(sum(writer_amount), 0), coalesce(sum(fee_amount), 0)
  into creator_cost, fee_free from public.free_coin_spends;

  select coalesce(sum(amount), 0) into revenue from public.coin_ledger where account = 'platform_revenue';

  return jsonb_build_object(
    'expiry_days', coalesce(exp_days, 7),
    'granted_total', granted,
    'granted_lots', granted_lots,
    'granted_users', granted_users,
    'spent_total', spent,
    'spent_count', spent_count,
    'spent_users', spent_users,
    'expired_total', expired,
    'outstanding_total', outstanding,
    -- ค่าคอมของเราที่มาจากเหรียญฟรี: ไม่ได้รวมอยู่ใน platform_revenue (ไม่ต้องหักออกอีก แค่ห้ามเอามานับเป็นกำไร)
    'fee_not_counted_total', fee_free,
    -- ไดมอนด์ที่ครีเอเตอร์ได้จากเหรียญฟรี = เงินจริงที่เราต้องจ่ายให้ครีเอเตอร์ → หักออกจากกำไร
    'creator_cost_total', creator_cost,
    'platform_revenue_total', revenue,
    'profit_after_free_cost', revenue - creator_cost
  );
end;
$$;

revoke all on function public.admin_free_coin_summary() from public, anon, service_role;
grant execute on function public.admin_free_coin_summary() to authenticated;

create or replace function public.admin_list_free_coin_spends(p_limit integer default 100, p_search text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  q text := nullif(trim(coalesce(p_search, '')), '');
  rows jsonb;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) into rows
  from (
    select
      s.id::text as id,
      s.user_id::text as user_id,
      coalesce(p.email, '') as email,
      coalesce(p.display_name, '') as display_name,
      s.kind,
      s.price,
      s.amount as free_used,
      s.paid_part as paid_used,
      s.writer_amount,
      s.fee_amount,
      coalesce(a.display_name, '') as author_name,
      coalesce(w.title, '') as work_title,
      coalesce(c.title, '') as chapter_title,
      c.number as chapter_number,
      s.allocations,
      s.created_at
    from public.free_coin_spends s
    left join public.profiles p on p.id = s.user_id
    left join public.authors a on a.id = s.author_id
    left join public.works w on w.id = s.work_id
    left join public.chapters c on c.id = s.chapter_id
    where q is null
      or p.email ilike '%' || q || '%'
      or p.display_name ilike '%' || q || '%'
      or w.title ilike '%' || q || '%'
      or s.allocations::text ilike '%' || q || '%'
    order by s.created_at desc
    limit lim
  ) r;

  return rows;
end;
$$;

revoke all on function public.admin_list_free_coin_spends(integer, text) from public, anon, service_role;
grant execute on function public.admin_list_free_coin_spends(integer, text) to authenticated;

create or replace function public.admin_list_free_coin_lots(p_status text default null, p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  st text := nullif(trim(coalesce(p_status, '')), '');
  rows jsonb;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) into rows
  from (
    select * from (
      select
        l.id::text as id,
        l.user_id::text as user_id,
        coalesce(p.email, '') as email,
        coalesce(p.display_name, '') as display_name,
        l.source_ref,
        l.amount,
        l.remaining,
        case
          when l.expired_amount > 0 then l.expired_amount
          when l.remaining > 0 and l.expires_at <= now() then l.remaining
          else 0
        end as expired_amount,
        l.amount - l.remaining - l.expired_amount as spent_amount,
        l.expiry_days,
        l.granted_at,
        l.expires_at,
        case
          when l.expired_amount > 0 or (l.remaining > 0 and l.expires_at <= now()) then 'expired'
          when l.remaining <= 0 then 'used'
          else 'active'
        end as status
      from public.free_coin_lots l
      left join public.profiles p on p.id = l.user_id
    ) x
    where st is null or x.status = st
    order by x.granted_at desc
    limit lim
  ) r;

  return rows;
end;
$$;

revoke all on function public.admin_list_free_coin_lots(text, integer) from public, anon, service_role;
grant execute on function public.admin_list_free_coin_lots(text, integer) to authenticated;

create or replace function public.admin_set_free_coin_expiry_days(p_days integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  if p_days is null or p_days < 1 or p_days > 3650 then
    raise exception 'INVALID_DAYS';
  end if;
  update public.platform_settings set free_coin_expiry_days = p_days, updated_at = now() where singleton = true;
  return p_days;
end;
$$;

revoke all on function public.admin_set_free_coin_expiry_days(integer) from public, anon, service_role;
grant execute on function public.admin_set_free_coin_expiry_days(integer) to authenticated;

-- แอดมินสั่งกวาดเหรียญหมดอายุทั้งระบบ (ลง ledger) คืนจำนวนเหรียญที่ตัด
create or replace function public.admin_expire_free_coins()
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  return public.expire_free_coins_for(null);
end;
$$;

revoke all on function public.admin_expire_free_coins() from public, anon, service_role;
grant execute on function public.admin_expire_free_coins() to authenticated;

-- ไม่ตั้ง pg_cron: การกวาดเหรียญหมดอายุลง ledger ทำด้วยมือจากหน้าแอดมิน (admin_expire_free_coins)
-- เหรียญหมดอายุใช้ไม่ได้อยู่แล้วตอนตรวจตอนซื้อ จึงไม่กระทบยอดใช้งาน

notify pgrst, 'reload schema';
