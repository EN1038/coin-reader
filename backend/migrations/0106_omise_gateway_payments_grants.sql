-- 0106: service_role can read gateway_payments + admin lookup RPC for Omise charge API

grant select, update on public.gateway_payments to service_role;

create or replace function public.omise_get_payment_admin(p_payment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.gateway_payments%rowtype;
begin
  if p_payment_id is null then
    raise exception 'INVALID_INPUT';
  end if;

  select * into pay
  from public.gateway_payments
  where id = p_payment_id;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'id', pay.id,
    'user_id', pay.user_id,
    'pack_id', pay.pack_id,
    'client_request_id', pay.client_request_id,
    'provider_charge_id', pay.provider_charge_id,
    'status', pay.status,
    'amount_thb', pay.amount_thb,
    'coins', pay.coins,
    'bonus_coins', pay.bonus_coins,
    'currency', pay.currency,
    'transaction_id', pay.transaction_id,
    'created_at', pay.created_at,
    'completed_at', pay.completed_at
  );
end;
$$;

revoke all on function public.omise_get_payment_admin(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_get_payment_admin(uuid) to service_role;
