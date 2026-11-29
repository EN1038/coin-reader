-- Admin global ledger + payment history (for refunds/ops views).

begin;

create or replace function public.admin_list_ledger(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  rows jsonb;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) into rows
  from (
    select
      cl.id::text as id,
      cl.transaction_id::text as transaction_id,
      cl.account::text as account,
      cl.amount,
      coalesce(cl.currency, case
        when cl.account::text = 'wallet' then 'gold'
        when cl.account::text in ('writer_payable', 'platform_revenue') then 'diamond'
        else 'gold'
      end) as currency,
      cl.user_id,
      cl.author_id,
      lt.kind::text as kind,
      coalesce(nullif(trim(lt.reason), ''), lt.kind::text) as label,
      lt.created_at,
      coalesce(p.email, '') as email,
      coalesce(p.display_name, '') as display_name,
      coalesce(a.display_name, '') as author_name
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    left join public.profiles p on p.id = cl.user_id
    left join public.authors a on a.id = cl.author_id
    order by lt.created_at desc, cl.id desc
    limit lim
  ) r;

  return rows;
end;
$$;

create or replace function public.admin_list_payments(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  rows jsonb;
begin
  if not public.is_admin('finance') and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) into rows
  from (
    select
      mp.id::text as id,
      mp.user_id,
      coalesce(p.email, '') as email,
      coalesce(p.display_name, '') as display_name,
      mp.pack_id,
      coalesce(cp.name, '') as pack_name,
      mp.provider,
      mp.provider_ref,
      mp.status,
      mp.coins,
      mp.amount_thb,
      mp.transaction_id::text as transaction_id,
      mp.created_at
    from public.mock_payments mp
    left join public.profiles p on p.id = mp.user_id
    left join public.coin_packs cp on cp.id = mp.pack_id
    order by mp.created_at desc
    limit lim
  ) r;

  return rows;
end;
$$;

revoke all on function public.admin_list_ledger(integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_ledger(integer) to authenticated;

revoke all on function public.admin_list_payments(integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_payments(integer) to authenticated;

notify pgrst, 'reload schema';

commit;
