begin;

-- The creator registration form documents 000 as the no-referral default.
-- Restore it if it was removed, and reactivate it if it was suspended.
insert into public.writer_deal_codes (
  code,
  label,
  start_tier_id,
  lock_months,
  active,
  note,
  updated_at
)
values (
  '000',
  'ไม่มีดีล / เริ่มมาตรฐาน',
  't1',
  0,
  true,
  'ใส่เมื่อไม่มีรหัสแนะนำจากเซลล์',
  now()
)
on conflict (code) do update
set label = excluded.label,
    start_tier_id = excluded.start_tier_id,
    lock_months = excluded.lock_months,
    active = true,
    note = excluded.note,
    updated_at = now();

-- Newer schemas also have a status column used by lookup_writer_deal.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'writer_deal_codes'
      and column_name = 'status'
  ) then
    execute $sql$
      update public.writer_deal_codes
      set status = 'active'
      where code = '000'
    $sql$;
  end if;
end;
$$;

commit;
