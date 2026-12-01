-- 0110: CRITICAL — stop free-Gold exploit
-- omise_complete_my_topup must NOT be callable by authenticated clients.
-- Only service_role (Vercel api/omise-webhook + api/omise-sync-payment after Omise verify).

revoke all on function public.omise_complete_my_topup(uuid, text, bigint, text)
  from public, anon, authenticated, service_role;

grant execute on function public.omise_complete_my_topup(uuid, text, bigint, text)
  to service_role;

comment on function public.omise_complete_my_topup(uuid, text, bigint, text) is
  'Service-role only. Call only after Omise charge retrieve confirms successful+paid and amount match.';
