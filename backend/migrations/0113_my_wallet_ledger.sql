-- 0113: Reader wallet history with real kinds + Omise charge reference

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
