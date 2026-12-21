-- Allow Beam charges on the existing gateway payment rows.
-- Credit still goes through omise_complete_topup, keyed by provider_charge_id.

do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.gateway_payments'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%provider%'
  loop
    execute format('alter table public.gateway_payments drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.gateway_payments
  add constraint gateway_payments_provider_check
  check (provider in ('omise', 'beam'));
