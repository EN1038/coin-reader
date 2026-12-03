-- 0108: lookup own payment by Omise charge id (QR proxy ownership check)

create or replace function public.omise_payment_by_charge(p_charge_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  pay public.gateway_payments%rowtype;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if p_charge_id is null or length(trim(p_charge_id)) < 8 then
    raise exception 'INVALID_INPUT';
  end if;

  select * into pay
  from public.gateway_payments
  where provider_charge_id = trim(p_charge_id)
    and user_id = uid;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'id', pay.id,
    'user_id', pay.user_id,
    'status', pay.status,
    'provider_charge_id', pay.provider_charge_id,
    'amount_thb', pay.amount_thb
  );
end;
$$;

revoke all on function public.omise_payment_by_charge(text)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_payment_by_charge(text) to authenticated;
