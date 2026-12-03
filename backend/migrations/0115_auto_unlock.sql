-- 0115: Auto-unlock (ปลดล็อกตอนอัตโนมัติ)
--
-- - profiles: auto settings (enabled, consent version, optional total limit, spent)
-- - ledger_transactions.auto: flag on chapter_unlock rows (kind unchanged so
--   admin dashboards 0078 / 0114 keep counting these as chapter unlocks)
-- - can_read_chapter: buyers of a whole work get chapters published BEFORE the
--   purchase; chapters published AFTER the purchase must be paid (per product decision)
-- - my_wallet_ledger: returns `auto` flag so the wallet history can label it
-- - RPCs: set_auto_unlock, my_auto_unlock_state, auto_unlock_chapter
--
-- LOCAL TEST ONLY until approved. Do not apply to production from this file alone.

begin;

-- ── 1. Profile settings (no direct client grant; written only via set_auto_unlock) ──
alter table public.profiles
  add column if not exists auto_unlock_enabled boolean not null default false,
  add column if not exists auto_unlock_enabled_at timestamptz,
  add column if not exists auto_unlock_consent_version text,
  add column if not exists auto_unlock_limit numeric(18,2),
  add column if not exists auto_unlock_spent numeric(18,2) not null default 0;

alter table public.profiles drop constraint if exists profiles_auto_unlock_limit_check;
alter table public.profiles drop constraint if exists profiles_auto_unlock_spent_check;
alter table public.profiles
  add constraint profiles_auto_unlock_limit_check
    check (auto_unlock_limit is null or auto_unlock_limit > 0),
  add constraint profiles_auto_unlock_spent_check
    check (auto_unlock_spent >= 0);

-- ── 2. Ledger flag ──────────────────────────────────────────────────────────
alter table public.ledger_transactions
  add column if not exists auto boolean not null default false;

-- ── 3. can_read_chapter: whole-work purchase covers only chapters published before it ──
create or replace function public.can_read_chapter(p_chapter uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.chapters c
    join public.works w on w.id = c.work_id
    where c.id = p_chapter
      and (
        public.is_admin()
        or public.owns_work(c.work_id)
        or (
          public.chapter_visible(c.id)
          and (
            c.pricing = 'free'
            or coalesce(c.coin_price, 0) <= 0
            or (
              exists (
                select 1 from public.profiles p
                where p.id = auth.uid() and p.status = 'active'
              )
              and (
                exists (
                  select 1 from public.unlocks u
                  where u.user_id = auth.uid() and u.chapter_id = c.id
                )
                or exists (
                  select 1 from public.work_purchases wp
                  where wp.user_id = auth.uid()
                    and wp.work_id = c.work_id
                    and c.publish_at <= wp.created_at
                )
                or (
                  coalesce(c.follow_to_read, false)
                  and exists (
                    select 1 from public.bookshelf b
                    where b.user_id = auth.uid() and b.work_id = c.work_id
                  )
                )
              )
            )
          )
        )
      )
  );
$$;

revoke all on function public.can_read_chapter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_read_chapter(uuid) to anon, authenticated, service_role;

-- ── 4. my_wallet_ledger: add auto flag (body otherwise identical to 0113) ───
create or replace function public.my_wallet_ledger(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  lim integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  rows jsonb;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) into rows
  from (
    select
      cl.id::text as id,
      cl.transaction_id::text as transaction_id,
      cl.amount,
      coalesce(cl.currency, 'gold') as currency,
      lt.kind::text as tx_kind,
      lt.auto as auto,
      coalesce(nullif(trim(lt.reason), ''), lt.kind::text) as reason,
      lt.created_at,
      gp.provider_charge_id as provider_charge_id,
      gp.amount_thb as gateway_amount_thb
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    left join public.gateway_payments gp
      on gp.user_id = uid
     and (
       gp.transaction_id = cl.transaction_id
       or gp.bonus_transaction_id = cl.transaction_id
     )
    where cl.account = 'wallet'
      and cl.user_id = uid
    order by lt.created_at desc, cl.id desc
    limit lim
  ) r;

  return rows;
end;
$$;

revoke all on function public.my_wallet_ledger(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.my_wallet_ledger(integer)
  to authenticated;

-- ── 5. State read ───────────────────────────────────────────────────────────
create or replace function public.my_auto_unlock_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'enabled', p.auto_unlock_enabled,
        'limit', p.auto_unlock_limit,
        'spent', p.auto_unlock_spent,
        'consent_version', p.auto_unlock_consent_version,
        'enabled_at', p.auto_unlock_enabled_at
      )
      from public.profiles p
      where p.id = auth.uid()
    ),
    jsonb_build_object('enabled', false, 'limit', null, 'spent', 0, 'consent_version', null, 'enabled_at', null)
  );
$$;

revoke all on function public.my_auto_unlock_state()
  from public, anon, authenticated, service_role;
grant execute on function public.my_auto_unlock_state()
  to authenticated;

-- ── 6. Turn on / off. Turning on resets spent and sets the total limit (null = unlimited). ──
create or replace function public.set_auto_unlock(
  p_enabled boolean,
  p_limit numeric default null,
  p_consent_version text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;

  if coalesce(p_enabled, false) then
    if p_consent_version is null or length(trim(p_consent_version)) = 0 then
      raise exception 'CONSENT_REQUIRED';
    end if;
    if p_limit is not null and p_limit <= 0 then
      raise exception 'INVALID_LIMIT';
    end if;
    update public.profiles
       set auto_unlock_enabled = true,
           auto_unlock_enabled_at = now(),
           auto_unlock_consent_version = trim(p_consent_version),
           auto_unlock_limit = case when p_limit is null then null else round(p_limit, 2) end,
           auto_unlock_spent = 0
     where id = u;
  else
    update public.profiles set auto_unlock_enabled = false where id = u;
  end if;

  return public.my_auto_unlock_state();
end;
$$;

revoke all on function public.set_auto_unlock(boolean, numeric, text)
  from public, anon, authenticated, service_role;
grant execute on function public.set_auto_unlock(boolean, numeric, text)
  to authenticated;

-- ── 7. Auto-unlock one chapter. Server decides; price comes from DB and must match what the reader saw. ──
create or replace function public.auto_unlock_chapter(p_chapter uuid, p_expected_price numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  p public.profiles;
  c public.chapters;
  w public.works;
  tx uuid;
  fee_bps integer;
  fee numeric(18,2);
  writer numeric(18,2);
  price numeric(18,2);
  r jsonb;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;

  -- Same per-user row lock as unlock_chapter: serialises spends for this user (no double charge across tabs).
  select * into p from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;
  if not p.auto_unlock_enabled then raise exception 'AUTO_UNLOCK_OFF'; end if;

  select * into c from public.chapters where id = p_chapter for share;
  if not found then raise exception 'CHAPTER_UNAVAILABLE'; end if;
  select * into w from public.works where id = c.work_id for share;
  if not public.chapter_visible(c.id) then raise exception 'CHAPTER_UNAVAILABLE'; end if;

  select transaction_id into tx from public.unlocks where user_id = u and chapter_id = c.id;
  if found then
    return jsonb_build_object('transaction_id', tx, 'balance', public.wallet_balance(u),
      'free_balance', public.free_wallet_balance(u), 'replayed', true, 'auto', true);
  end if;

  price := round(coalesce(c.coin_price, 0), 2);
  if c.pricing = 'free' or price <= 0 then
    return jsonb_build_object('free', true, 'balance', public.wallet_balance(u),
      'free_balance', public.free_wallet_balance(u), 'replayed', true);
  end if;

  -- Already readable (free, follow, whole-work purchase covering this chapter, owner): nothing to charge.
  if public.can_read_chapter(c.id) then
    return jsonb_build_object('free', true, 'already', true, 'balance', public.wallet_balance(u),
      'free_balance', public.free_wallet_balance(u), 'replayed', true);
  end if;

  if p_expected_price is null or round(p_expected_price, 2) <> price then
    raise exception 'PRICE_CHANGED';
  end if;
  if p.auto_unlock_limit is not null and p.auto_unlock_spent + price > p.auto_unlock_limit then
    raise exception 'AUTO_LIMIT_REACHED';
  end if;
  -- เหรียญฟรี (ที่ยังไม่หมดอายุ) + เหรียญที่เติมเอง ต้องพอรวมกัน (ต้องรัน supabase/migrations/20261203150*_free_coins ก่อนไฟล์นี้)
  perform public.expire_free_coins_for(u);
  if public.wallet_balance(u) + public.free_wallet_balance(u) < price then
    raise exception 'INSUFFICIENT_COINS';
  end if;

  insert into public.ledger_transactions(kind, actor_id, auto) values ('chapter_unlock', u, true) returning id into tx;
  -- ตัดเหรียญฟรีก่อน แล้วค่อยตัดเหรียญจริง; ค่าคอมส่วนเหรียญฟรีไม่เข้า platform_revenue
  r := public.spend_gold_for_purchase(u, price, w.author_id, tx, w.id, c.id, 'auto');
  fee_bps := (r ->> 'fee_bps')::integer;
  fee := (r ->> 'platform_fee')::numeric;
  writer := (r ->> 'writer_credit')::numeric;
  insert into public.unlocks(user_id, chapter_id, work_id, transaction_id, source)
  values (u, c.id, w.id, tx, 'chapter');

  perform public.author_record_sale(w.author_id, price);

  update public.profiles
     set auto_unlock_spent = auto_unlock_spent + price
   where id = u;

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'free_balance', public.free_wallet_balance(u),
    'replayed', false,
    'auto', true,
    'fee_bps', fee_bps,
    'writer_credit', writer,
    'platform_fee', fee,
    'spent', p.auto_unlock_spent + price,
    'limit', p.auto_unlock_limit
  );
end;
$$;

revoke all on function public.auto_unlock_chapter(uuid, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.auto_unlock_chapter(uuid, numeric)
  to authenticated;

commit;
