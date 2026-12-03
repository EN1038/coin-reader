-- 0101: Allow admin to mark payout paid when mock_enabled is false.
--
-- Soft-launch intentionally keeps platform_settings.mock_enabled = false so
-- mock top-up providers stay off. admin_mock_pay_payout still gated on that
-- flag (from 0001 / 0074), so "ทำเครื่องหมายจ่ายแล้ว" always raised
-- PAYOUT_UNAVAILABLE in production-like soft launch.
--
-- Marking paid is an admin ledger settlement (debit writer_payable), not a
-- mock payment-provider call. Drop the mock_enabled gate. Keep finance admin,
-- note length, author/work hold checks, and idempotent paid→same tx.
-- Also accept pending (UI "บันทึกจ่ายเลย") in addition to approved.

begin;

create or replace function public.admin_mock_pay_payout(p_payout uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.payout_requests;
  aid uuid;
  tx uuid;
  fee numeric(18,2);
begin
  if not public.is_admin('finance') then raise exception 'FORBIDDEN'; end if;
  if p_note is null or length(trim(p_note)) < 10 then raise exception 'NOTE_REQUIRED'; end if;
  select author_id into aid from public.payout_requests where id = p_payout;
  perform 1 from public.authors where id = aid for update;
  select * into r from public.payout_requests where id = p_payout for update;
  if not found then raise exception 'PAYOUT_UNAVAILABLE'; end if;
  if r.status = 'paid' then return r.transaction_id; end if;
  if r.status not in ('approved', 'pending')
     or not exists (select 1 from public.authors where id = aid and status = 'approved')
     or exists (select 1 from public.works where author_id = aid and status in ('suspended', 'takedown')) then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;
  fee := coalesce(r.fee_amount, 0);
  insert into public.ledger_transactions(kind, actor_id, reason) values ('mock_payout', auth.uid(), p_note)
  returning id into tx;
  insert into public.coin_ledger(transaction_id, account, author_id, amount)
  values (tx, 'writer_payable', aid, -(r.amount + fee));
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'payout_clearing', r.amount);
  if fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'platform_revenue', fee);
  end if;
  update public.payout_requests
  set status = 'paid', transaction_id = tx, paid_at = now(), admin_notes = p_note
  where id = p_payout;
  return tx;
end;
$$;

revoke all on function public.admin_mock_pay_payout(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_mock_pay_payout(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
