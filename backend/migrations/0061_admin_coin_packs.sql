-- Admin CRUD for top-up coin packs
begin;

create or replace function public.admin_list_coin_packs()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'coins', p.coins,
      'bonus_coins', p.bonus_coins,
      'amount_thb', p.amount_thb,
      'active', p.active,
      'is_example_data', p.is_example_data
    ) order by p.amount_thb asc, p.name asc)
    from public.coin_packs p
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_coin_packs() from public, anon, authenticated, service_role;
grant execute on function public.admin_list_coin_packs() to authenticated;

create or replace function public.admin_upsert_coin_pack(
  p_id uuid,
  p_name text,
  p_coins numeric,
  p_bonus_coins numeric,
  p_amount_thb numeric,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.coin_packs;
  coins numeric(18,2);
  bonus numeric(18,2);
  thb numeric(12,2);
  nm text;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  nm := trim(coalesce(p_name, ''));
  if length(nm) < 1 or length(nm) > 80 then
    raise exception 'INVALID_NAME';
  end if;

  coins := round(coalesce(p_coins, 0), 2);
  bonus := round(coalesce(p_bonus_coins, 0), 2);
  thb := round(coalesce(p_amount_thb, 0), 2);

  if coins < 0.01 or coins > 1000000 then
    raise exception 'INVALID_COINS';
  end if;
  if bonus < 0 or bonus > 1000000 then
    raise exception 'INVALID_BONUS';
  end if;
  if thb < 0.01 or thb > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  if p_id is not null then
    select * into row from public.coin_packs where id = p_id for update;
    if not found then
      raise exception 'NOT_FOUND';
    end if;
    update public.coin_packs
    set name = nm,
        coins = coins,
        bonus_coins = bonus,
        amount_thb = thb,
        active = coalesce(p_active, active),
        is_example_data = false
    where id = p_id
    returning * into row;
  else
    insert into public.coin_packs (name, coins, bonus_coins, amount_thb, active, is_example_data)
    values (nm, coins, bonus, thb, coalesce(p_active, true), false)
    returning * into row;
  end if;

  return jsonb_build_object(
    'id', row.id,
    'name', row.name,
    'coins', row.coins,
    'bonus_coins', row.bonus_coins,
    'amount_thb', row.amount_thb,
    'active', row.active,
    'is_example_data', row.is_example_data
  );
end;
$$;

revoke all on function public.admin_upsert_coin_pack(uuid, text, numeric, numeric, numeric, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_coin_pack(uuid, text, numeric, numeric, numeric, boolean)
  to authenticated;

commit;
