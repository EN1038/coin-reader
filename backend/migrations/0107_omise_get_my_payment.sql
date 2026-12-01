-- 0107: authenticated lookup of own gateway payment (for Omise create-charge API)

create or replace function public.omise_get_my_payment(p_payment_id uuid)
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
  if p_payment_id is null then
    raise exception 'INVALID_INPUT';
  end if;

  select * into pay
  from public.gateway_payments
  where id = p_payment_id
    and user_id = uid;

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

revoke all on function public.omise_get_my_payment(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_get_my_payment(uuid) to authenticated;

-- Owner can attach Omise charge id (avoids service_role REST/key issues on Vercel)
create or replace function public.omise_attach_my_charge(
  p_payment_id uuid,
  p_charge_id text
)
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
  if p_payment_id is null or p_charge_id is null or length(trim(p_charge_id)) < 8 then
    raise exception 'INVALID_INPUT';
  end if;

  select * into pay
  from public.gateway_payments
  where id = p_payment_id
    and user_id = uid
  for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  if pay.status <> 'pending' then
    raise exception 'PAYMENT_NOT_PENDING';
  end if;
  if pay.provider_charge_id is not null and pay.provider_charge_id <> trim(p_charge_id) then
    raise exception 'CHARGE_ALREADY_ATTACHED';
  end if;

  update public.gateway_payments
  set provider_charge_id = trim(p_charge_id),
      metadata = metadata || jsonb_build_object('charge_attached_at', now())
  where id = p_payment_id
  returning * into pay;

  return jsonb_build_object(
    'payment_id', pay.id,
    'provider_charge_id', pay.provider_charge_id,
    'status', pay.status
  );
end;
$$;

revoke all on function public.omise_attach_my_charge(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_attach_my_charge(uuid, text) to authenticated;
