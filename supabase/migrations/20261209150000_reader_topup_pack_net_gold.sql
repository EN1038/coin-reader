-- Persist package Gold after applying the server-managed top-up fee.
-- The minimum package is lowered to THB 20 so a THB 20 / 15 Gold pack can be sold.

update public.reader_topup_pricing_settings
set minimum_thb = 20,
    custom_minimum_thb = greatest(custom_minimum_thb, 20),
    fee_threshold_thb = greatest(fee_threshold_thb, 20),
    updated_at = now()
where singleton = true;

update public.coin_packs p
set coins = greatest(
  0,
  p.amount_thb - case
    when p.amount_thb < s.fee_threshold_thb then s.fee_gold
    else 0
  end
)
from public.reader_topup_pricing_settings s
where s.singleton = true
  and p.id <> '00000000-0000-4000-8000-00000000c0c1';

create or replace function public.admin_upsert_coin_pack(
  p_id uuid,
  p_name text,
  p_coins numeric,
  p_bonus_coins numeric,
  p_amount_thb numeric,
  p_active boolean default true,
  p_bonus_claim_limit integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.coin_packs;
  pricing public.reader_topup_pricing_settings%rowtype;
  v_coins numeric(18,2);
  v_bonus numeric(18,2);
  v_thb numeric(12,2);
  v_name text;
  v_limit integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict pricing from public.reader_topup_pricing_settings where singleton = true;
  v_name := trim(coalesce(p_name, ''));
  if length(v_name) < 1 or length(v_name) > 80 then
    raise exception 'INVALID_NAME';
  end if;

  v_thb := round(coalesce(p_amount_thb, 0), 2);
  if v_thb < 0.01 or v_thb > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;
  if coalesce(p_active, true) and (v_thb < pricing.minimum_thb or v_thb > pricing.maximum_thb) then
    raise exception 'INVALID_AMOUNT';
  end if;

  -- Never trust the client-calculated p_coins: derive the persisted Gold amount
  -- from the current server pricing settings, exactly as payment preparation does.
  v_coins := greatest(0, round(v_thb - case
    when v_thb < pricing.fee_threshold_thb then pricing.fee_gold
    else 0
  end, 2));
  v_bonus := round(coalesce(p_bonus_coins, 0), 2);
  v_limit := coalesce(p_bonus_claim_limit, 0);
  if v_coins < 0.01 then raise exception 'INVALID_COINS'; end if;
  if v_bonus < 0 or v_bonus > 1000000 then raise exception 'INVALID_BONUS'; end if;
  if v_limit < 0 or v_limit > 1000000 then raise exception 'INVALID_BONUS_LIMIT'; end if;

  if p_id is not null then
    select * into row from public.coin_packs where id = p_id for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    update public.coin_packs
    set name = v_name,
        coins = v_coins,
        bonus_coins = v_bonus,
        amount_thb = v_thb,
        active = coalesce(p_active, active),
        bonus_claim_limit = v_limit,
        is_example_data = false
    where id = p_id
    returning * into row;
  else
    insert into public.coin_packs (
      name, coins, bonus_coins, amount_thb, active, bonus_claim_limit, is_example_data
    ) values (
      v_name, v_coins, v_bonus, v_thb, coalesce(p_active, true), v_limit, false
    ) returning * into row;
  end if;

  return jsonb_build_object(
    'id', row.id,
    'name', row.name,
    'coins', row.coins,
    'bonus_coins', row.bonus_coins,
    'bonus_claim_limit', row.bonus_claim_limit,
    'amount_thb', row.amount_thb,
    'active', row.active,
    'is_example_data', row.is_example_data
  );
end;
$$;

revoke all on function public.admin_upsert_coin_pack(uuid, text, numeric, numeric, numeric, boolean, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_coin_pack(uuid, text, numeric, numeric, numeric, boolean, integer)
  to authenticated;

-- Make the existing THB 20 package match the current rule and make it available.
update public.coin_packs p
set coins = greatest(0, p.amount_thb - case
      when p.amount_thb < s.fee_threshold_thb then s.fee_gold
      else 0
    end),
    active = true
from public.reader_topup_pricing_settings s
where s.singleton = true
  and p.id = '10000000-0000-4000-8000-000000000020'
  and p.amount_thb >= s.minimum_thb
  and p.amount_thb <= s.maximum_thb;
