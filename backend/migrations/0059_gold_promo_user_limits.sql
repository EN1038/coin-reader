-- Promo codes: max users + optional email allowlist
begin;

alter table public.gold_promo_codes
  add column if not exists max_users integer
    check (max_users is null or max_users >= 1),
  add column if not exists allowed_emails text[] not null default '{}';

comment on column public.gold_promo_codes.max_users is
  'Max distinct redeemers; null = limited only by total_gold_limit';
comment on column public.gold_promo_codes.allowed_emails is
  'Lowercased emails allowed to redeem; empty = anyone';

drop function if exists public.admin_upsert_gold_promo_code(text, text, numeric, numeric, boolean);

create or replace function public.admin_upsert_gold_promo_code(
  p_code text,
  p_label text,
  p_gold_per_redeem numeric,
  p_total_gold_limit numeric,
  p_active boolean default true,
  p_max_users integer default null,
  p_allowed_emails text[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := upper(trim(coalesce(p_code, '')));
  row public.gold_promo_codes;
  per numeric(18,2);
  lim numeric(18,2);
  emails text[];
  used_count integer := 0;
  pool_max integer;
  eff_max integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if length(c) < 2 or length(c) > 40 then
    raise exception 'INVALID_CODE';
  end if;
  if c !~ '^[A-Z0-9_-]+$' then
    raise exception 'INVALID_CODE_CHARS';
  end if;
  per := round(coalesce(p_gold_per_redeem, 0), 2);
  lim := round(coalesce(p_total_gold_limit, 0), 2);
  if per < 0.01 or per > 1000000 then
    raise exception 'INVALID_GOLD_PER';
  end if;
  if lim < per then
    raise exception 'INVALID_TOTAL_LIMIT';
  end if;
  if p_max_users is not null and p_max_users < 1 then
    raise exception 'INVALID_MAX_USERS';
  end if;

  select coalesce(array_agg(distinct lower(trim(e))), '{}'::text[])
  into emails
  from unnest(coalesce(p_allowed_emails, '{}'::text[])) as e
  where length(trim(e)) > 0;

  select * into row from public.gold_promo_codes where upper(trim(code)) = c for update;
  if found then
    if lim < row.gold_redeemed then
      raise exception 'TOTAL_BELOW_REDEEMED';
    end if;
    select count(*)::int into used_count
    from public.gold_promo_redemptions r where r.code_id = row.id;
    if p_max_users is not null and p_max_users < used_count then
      raise exception 'MAX_USERS_BELOW_USED';
    end if;
    update public.gold_promo_codes
    set label = coalesce(nullif(trim(p_label), ''), label),
        gold_per_redeem = per,
        total_gold_limit = lim,
        active = coalesce(p_active, active),
        max_users = p_max_users,
        allowed_emails = emails,
        updated_at = now()
    where id = row.id
    returning * into row;
  else
    insert into public.gold_promo_codes(
      code, label, gold_per_redeem, total_gold_limit, active, max_users, allowed_emails, created_by
    ) values (
      c,
      coalesce(nullif(trim(p_label), ''), c),
      per,
      lim,
      coalesce(p_active, true),
      p_max_users,
      emails,
      auth.uid()
    )
    returning * into row;
  end if;

  select count(*)::int into used_count
  from public.gold_promo_redemptions r where r.code_id = row.id;
  pool_max := floor(row.total_gold_limit / greatest(row.gold_per_redeem, 0.01))::int;
  eff_max := case
    when row.max_users is null then pool_max
    else least(pool_max, row.max_users)
  end;

  return jsonb_build_object(
    'id', row.id,
    'code', row.code,
    'label', row.label,
    'gold_per_redeem', row.gold_per_redeem,
    'total_gold_limit', row.total_gold_limit,
    'gold_redeemed', row.gold_redeemed,
    'redeem_count', used_count,
    'max_redeems', eff_max,
    'max_users', row.max_users,
    'allowed_emails', row.allowed_emails,
    'active', row.active,
    'created_at', row.created_at,
    'updated_at', row.updated_at
  );
end;
$$;

revoke all on function public.admin_upsert_gold_promo_code(text, text, numeric, numeric, boolean, integer, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_gold_promo_code(text, text, numeric, numeric, boolean, integer, text[])
  to authenticated;

create or replace function public.admin_list_gold_promo_codes()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id,
      'code', c.code,
      'label', c.label,
      'gold_per_redeem', c.gold_per_redeem,
      'total_gold_limit', c.total_gold_limit,
      'gold_redeemed', c.gold_redeemed,
      'redeem_count', (
        select count(*)::int from public.gold_promo_redemptions r where r.code_id = c.id
      ),
      'max_redeems', case
        when c.max_users is null then floor(c.total_gold_limit / greatest(c.gold_per_redeem, 0.01))::int
        else least(
          floor(c.total_gold_limit / greatest(c.gold_per_redeem, 0.01))::int,
          c.max_users
        )
      end,
      'max_users', c.max_users,
      'allowed_emails', c.allowed_emails,
      'active', c.active,
      'created_at', c.created_at,
      'updated_at', c.updated_at
    ) order by c.created_at desc)
    from public.gold_promo_codes c
  ), '[]'::jsonb);
end;
$$;

create or replace function public.redeem_gold_promo_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  c text := upper(trim(coalesce(p_code, '')));
  row public.gold_promo_codes;
  tx uuid;
  bal numeric;
  next_total numeric(18,2);
  used_count integer := 0;
  user_email text;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if length(c) < 2 then raise exception 'INVALID_CODE'; end if;

  select * into row from public.gold_promo_codes where upper(trim(code)) = c for update;
  if not found then raise exception 'CODE_NOT_FOUND'; end if;
  if not row.active then raise exception 'CODE_INACTIVE'; end if;

  next_total := round(row.gold_redeemed + row.gold_per_redeem, 2);
  if next_total > row.total_gold_limit then
    raise exception 'CODE_EXHAUSTED';
  end if;

  select count(*)::int into used_count
  from public.gold_promo_redemptions r where r.code_id = row.id;
  if row.max_users is not null and used_count >= row.max_users then
    raise exception 'CODE_USER_LIMIT';
  end if;

  if exists (
    select 1 from public.gold_promo_redemptions r
    where r.code_id = row.id and r.user_id = u
  ) then
    raise exception 'ALREADY_REDEEMED';
  end if;

  if coalesce(cardinality(row.allowed_emails), 0) > 0 then
    select lower(trim(au.email)) into user_email
    from auth.users au where au.id = u;
    if user_email is null
       or not (user_email = any (row.allowed_emails)) then
      raise exception 'CODE_NOT_ALLOWED';
    end if;
  end if;

  perform 1 from public.profiles where id = u for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'admin_adjustment',
    u,
    format('แลกโค้ดแจก Gold · %s · ได้ %s Gold', row.code, row.gold_per_redeem)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, row.gold_per_redeem);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'adjustment_clearing', -row.gold_per_redeem);

  insert into public.gold_promo_redemptions(code_id, user_id, gold_amount, transaction_id)
  values (row.id, u, row.gold_per_redeem, tx);

  used_count := used_count + 1;

  update public.gold_promo_codes
  set gold_redeemed = next_total,
      updated_at = now(),
      active = case
        when next_total + row.gold_per_redeem > total_gold_limit then false
        when max_users is not null and used_count >= max_users then false
        else active
      end
  where id = row.id
  returning * into row;

  bal := public.wallet_balance(u);
  return jsonb_build_object(
    'code', row.code,
    'gold', row.gold_per_redeem,
    'transaction_id', tx,
    'balance', bal,
    'gold_redeemed', row.gold_redeemed,
    'total_gold_limit', row.total_gold_limit
  );
end;
$$;

revoke all on function public.redeem_gold_promo_code(text) from public, anon, authenticated, service_role;
grant execute on function public.redeem_gold_promo_code(text) to authenticated;

commit;
