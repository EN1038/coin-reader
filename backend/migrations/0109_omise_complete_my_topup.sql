-- 0109: owner-scoped complete after server verified Omise charge is paid
-- (avoids broken service_role HTTP keys on Vercel for webhook/sync)

create or replace function public.omise_complete_my_topup(
  p_payment_id uuid,
  p_event_id text,
  p_amount_satang bigint,
  p_currency text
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
  if p_payment_id is null then
    raise exception 'INVALID_INPUT';
  end if;

  select * into pay
  from public.gateway_payments
  where id = p_payment_id
  for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  if pay.user_id <> uid then
    raise exception 'FORBIDDEN';
  end if;
  if pay.provider_charge_id is null then
    raise exception 'CHARGE_NOT_ATTACHED';
  end if;

  -- Delegate to the service complete using the attached charge id
  return public.omise_complete_topup(
    pay.provider_charge_id,
    coalesce(nullif(trim(p_event_id), ''), 'sync:' || pay.provider_charge_id),
    p_amount_satang,
    p_currency
  );
end;
$$;

revoke all on function public.omise_complete_my_topup(uuid, text, bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_complete_my_topup(uuid, text, bigint, text) to authenticated;
