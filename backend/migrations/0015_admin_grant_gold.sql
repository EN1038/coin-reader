-- Superadmin-only Gold credit + admin user listing (no payment gateway)
begin;

create or replace function public.admin_grant_gold(
  p_user uuid,
  p_amount integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx uuid;
  bal numeric;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_user is null or p_amount is null or p_amount < 1 or p_amount > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 1000 then
    raise exception 'INVALID_REASON';
  end if;

  perform 1 from public.profiles where id = p_user for update;
  if not found then
    raise exception 'ACCOUNT_UNAVAILABLE';
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values ('admin_adjustment', auth.uid(), trim(p_reason))
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', p_user, p_amount);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'adjustment_clearing', -p_amount);

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_GRANT_GOLD',
    'profiles',
    p_user::text,
    jsonb_build_object(
      'transaction_id', tx,
      'amount', p_amount,
      'reason', trim(p_reason)
    )
  );

  bal := public.wallet_balance(p_user);
  return jsonb_build_object(
    'transaction_id', tx,
    'user_id', p_user,
    'amount', p_amount,
    'balance', bal
  );
end;
$$;

revoke all on function public.admin_grant_gold(uuid, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_grant_gold(uuid, integer, text) to authenticated;

-- List users for admin console (includes auth email)
create or replace function public.admin_list_users()
returns table (
  user_id uuid,
  email text,
  display_name text,
  status text,
  gold numeric,
  author_id uuid,
  author_status text,
  author_display_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return query
  select
    p.id,
    coalesce(u.email, '')::text,
    p.display_name,
    p.status,
    public.wallet_balance(p.id),
    a.id,
    a.status::text,
    a.display_name,
    p.created_at
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join public.authors a on a.user_id = p.id
  order by p.created_at desc
  limit 500;
end;
$$;

revoke all on function public.admin_list_users()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_users() to authenticated;

-- Soft-launch: disable mock payment flag when settings row exists
update public.platform_settings
set mock_enabled = false,
    minimum_payout = least(minimum_payout, 100),
    note = coalesce(nullif(trim(note), ''), 'prod soft-launch: admin credit only'),
    updated_at = now()
where singleton = true;

commit;
