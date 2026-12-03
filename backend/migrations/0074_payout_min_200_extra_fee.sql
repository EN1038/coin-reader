-- Creator payout: min 200–20000 · free times by tier · extra withdrawals fee 20 D

begin;

update public.platform_settings
set
  minimum_payout = 200,
  note = coalesce(nullif(trim(note), ''), 'soft-launch')
    || ' · ขั้นต่ำถอน 200 D · เกินโควต้าฟรีคิดค่าธรรมเนียม 20 D/ครั้ง',
  updated_at = now()
where singleton = true;

update public.writer_tier_defs
set
  payout_min = 200,
  payout_max = greatest(coalesce(payout_max, 20000), 20000)
where id in ('t1', 't2', 't3', 't4', 't5');

-- Ensure free-times match product (t4/t5 unlimited)
update public.writer_tier_defs set payouts_per_month = 1 where id = 't1';
update public.writer_tier_defs set payouts_per_month = 2 where id = 't2';
update public.writer_tier_defs set payouts_per_month = 4 where id = 't3';
update public.writer_tier_defs set payouts_per_month = null where id in ('t4', 't5');

alter table public.payout_requests
  add column if not exists fee_amount numeric(18,2) not null default 0
  check (fee_amount >= 0);

-- Available = ledger − reserved (amount + fee) on pending/approved
create or replace function public.writer_available(p_author uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select sum(
      case
        when amount < 0 or created_at <= now() - make_interval(days => s.hold_days) then amount
        else 0
      end
    )
    from public.coin_ledger
    where account = 'writer_payable' and author_id = p_author
  ), 0)
  - coalesce((
    select sum(amount + coalesce(fee_amount, 0))
    from public.payout_requests
    where author_id = p_author and status in ('pending', 'approved')
  ), 0)
  from public.platform_settings s;
$$;

create or replace function public.request_payout(p_amount numeric, p_bank_document uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  existing public.payout_requests;
  result uuid;
  st public.author_tier_state;
  def public.writer_tier_defs;
  profile public.author_payout_profiles;
  used integer := 0;
  platform_min numeric;
  eff_min numeric;
  eff_max numeric;
  fee numeric(18,2) := 0;
  avail numeric;
  extra_fee constant numeric := 20;
begin
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  select * into existing from public.payout_requests where author_id = a.id and client_request_id = p_request;
  if found then
    if existing.amount <> p_amount then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return existing.id;
  end if;

  select * into profile from public.author_payout_profiles where author_id = a.id;
  if not found or profile.method is null or profile.terms_accepted_at is null then
    raise exception 'PAYOUT_PROFILE_REQUIRED';
  end if;

  st := public.ensure_author_tier_state(a.id);
  select * into strict def from public.writer_tier_defs where id = st.tier_id;
  select minimum_payout into strict platform_min from public.platform_settings;
  eff_min := greatest(coalesce(def.payout_min, 200), coalesce(platform_min, 200), 200);
  eff_max := coalesce(def.payout_max, 20000);

  if p_amount is null
     or p_amount <> round(p_amount, 2)
     or p_amount < eff_min
     or p_amount > eff_max then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  if def.payouts_per_month is not null then
    select count(*)::int into used
    from public.payout_requests pr
    where pr.author_id = a.id
      and to_char(timezone('Asia/Bangkok', pr.created_at), 'YYYY-MM') = st.month_key
      and pr.status <> 'rejected';
    if used >= def.payouts_per_month then
      fee := extra_fee;
    end if;
  end if;

  avail := public.writer_available(a.id);
  if (p_amount + fee) > avail then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  if exists (select 1 from public.works where author_id = a.id and status in ('suspended', 'takedown')) then
    raise exception 'AUTHOR_FUNDS_HELD';
  end if;

  insert into public.payout_requests(author_id, amount, fee_amount, bank_document_id, client_request_id)
  values (a.id, p_amount, fee, p_bank_document, p_request)
  returning id into result;
  return result;
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;

-- When paying, debit amount + fee from writer_payable (fee stays on platform)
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
  if r.status <> 'approved'
     or not exists (select 1 from public.authors where id = aid and status = 'approved')
     or exists (select 1 from public.works where author_id = aid and status in ('suspended', 'takedown'))
     or not exists (select 1 from public.platform_settings where mock_enabled) then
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
