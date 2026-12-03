-- Soft-launch: 6 top-up packs starting at ฿20 (1 THB ≈ 1 Gold base + tiered bonus)
begin;

-- Hide previous packs (keep rows for historical mock_payments FKs)
update public.coin_packs set active = false where active = true;

insert into public.coin_packs (id, name, coins, bonus_coins, amount_thb, active, is_example_data)
values
  ('10000000-0000-4000-8000-000000000020', 'แพ็กทดลอง',      20,    0,   20, true, true),
  ('10000000-0000-4000-8000-000000000050', 'แพ็กเริ่มต้น',     50,    0,   50, true, true),
  ('10000000-0000-4000-8000-000000000100', 'แพ็กมาตรฐาน',    100,    5,  100, true, true),
  ('10000000-0000-4000-8000-000000000300', 'แพ็กแนะนำ',      300,   30,  300, true, true),
  ('10000000-0000-4000-8000-000000000500', 'แพ็กใหญ่',       500,   60,  500, true, true),
  ('10000000-0000-4000-8000-000000001000', 'แพ็กคุ้มสุด',   1000,  150, 1000, true, true)
on conflict (id) do update set
  name = excluded.name,
  coins = excluded.coins,
  bonus_coins = excluded.bonus_coins,
  amount_thb = excluded.amount_thb,
  active = true,
  is_example_data = excluded.is_example_data;

-- Ensure no other active packs remain
update public.coin_packs
set active = false
where id not in (
  '10000000-0000-4000-8000-000000000020',
  '10000000-0000-4000-8000-000000000050',
  '10000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000300',
  '10000000-0000-4000-8000-000000000500',
  '10000000-0000-4000-8000-000000001000'
);

commit;
