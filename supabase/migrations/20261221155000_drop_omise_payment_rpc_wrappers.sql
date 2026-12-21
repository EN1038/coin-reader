-- The live app now calls gateway_* payment RPCs.
-- Remove the temporary Omise-named wrappers from the previous migration.

drop function if exists public.omise_prepare_topup(uuid, uuid);
drop function if exists public.omise_prepare_custom_topup(integer, uuid);
drop function if exists public.omise_get_my_payment(uuid);
drop function if exists public.omise_attach_my_charge(uuid, text);
drop function if exists public.omise_attach_charge(uuid, text);
drop function if exists public.omise_complete_topup(text, text, bigint, text);
drop function if exists public.omise_mark_topup_failed(text, text, text);
drop function if exists public.omise_get_payment_status(uuid);
drop function if exists public.omise_get_payment_admin(uuid);
drop function if exists public.omise_payment_by_charge(text);
drop function if exists public.omise_complete_my_topup(uuid, text, bigint, text);

notify pgrst, 'reload schema';
