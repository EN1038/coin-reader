-- แก้ "แก้ไขแพ็กไม่ได้" (SYS-999): admin_upsert_coin_pack ส่วน update ใช้ตัวแปร local ชื่อ coins/bonus/thb
-- ซ้ำกับชื่อคอลัมน์ใน public.coin_packs เช่น `set coins = coins` ทำให้ plpgsql (variable_conflict = error)
-- โยน 42702 "column reference coins is ambiguous" → client ไม่รู้จักรหัสจึงแสดง SYS-999
-- การสร้างแพ็กใหม่ (insert ... values) ไม่ชนกัน จึงยังทำงานได้
-- แนวทางเดียวกับ 0100: เปลี่ยนชื่อตัวแปรเท่านั้น · signature, การตรวจค่า, ค่าที่คืน และสิทธิ์เดิมไม่เปลี่ยน
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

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
  v_coins numeric(18,2);
  v_bonus numeric(18,2);
  v_thb numeric(12,2);
  v_name text;
  v_limit integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  v_name := trim(coalesce(p_name, ''));
  if length(v_name) < 1 or length(v_name) > 80 then
    raise exception 'INVALID_NAME';
  end if;

  v_coins := round(coalesce(p_coins, 0), 2);
  v_bonus := round(coalesce(p_bonus_coins, 0), 2);
  v_thb := round(coalesce(p_amount_thb, 0), 2);
  v_limit := coalesce(p_bonus_claim_limit, 0);

  if v_coins < 0.01 or v_coins > 1000000 then
    raise exception 'INVALID_COINS';
  end if;
  if v_bonus < 0 or v_bonus > 1000000 then
    raise exception 'INVALID_BONUS';
  end if;
  if v_thb < 0.01 or v_thb > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;
  if v_limit < 0 or v_limit > 1000000 then
    raise exception 'INVALID_BONUS_LIMIT';
  end if;

  if p_id is not null then
    select * into row from public.coin_packs where id = p_id for update;
    if not found then
      raise exception 'NOT_FOUND';
    end if;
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
    )
    returning * into row;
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
