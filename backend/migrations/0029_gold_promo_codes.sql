-- Admin Gold promo codes: named code, gold per user, total gold pool, one redeem per user
begin;

create table if not exists public.gold_promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  label text not null default '',
  gold_per_redeem integer not null check (gold_per_redeem between 1 and 100000),
  total_gold_limit integer not null check (total_gold_limit between 1 and 100000000),
  gold_redeemed integer not null default 0 check (gold_redeemed >= 0),
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(trim(code)) between 2 and 40),
  check (total_gold_limit >= gold_per_redeem),
  check (gold_redeemed <= total_gold_limit)
);

create unique index if not exists gold_promo_codes_code_uq
  on public.gold_promo_codes (upper(trim(code)));

create table if not exists public.gold_promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.gold_promo_codes(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  gold_amount integer not null check (gold_amount > 0),
  transaction_id uuid references public.ledger_transactions(id),
  created_at timestamptz not null default now(),
  unique (code_id, user_id)
);

create index if not exists gold_promo_redemptions_user_idx
  on public.gold_promo_redemptions (user_id, created_at desc);

alter table public.gold_promo_codes enable row level security;
alter table public.gold_promo_redemptions enable row level security;

grant select on public.gold_promo_codes to authenticated;
grant select on public.gold_promo_redemptions to authenticated;

drop policy if exists gold_promo_codes_admin_read on public.gold_promo_codes;
create policy gold_promo_codes_admin_read on public.gold_promo_codes
  for select to authenticated
  using (public.is_admin());

drop policy if exists gold_promo_redemptions_self on public.gold_promo_redemptions;
create policy gold_promo_redemptions_self on public.gold_promo_redemptions
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Admin create / update promo code
create or replace function public.admin_upsert_gold_promo_code(
  p_code text,
  p_label text,
  p_gold_per_redeem integer,
  p_total_gold_limit integer,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := upper(trim(coalesce(p_code, '')));
  row public.gold_promo_codes;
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
  if p_gold_per_redeem is null or p_gold_per_redeem < 1 or p_gold_per_redeem > 100000 then
    raise exception 'INVALID_GOLD_PER';
  end if;
  if p_total_gold_limit is null or p_total_gold_limit < p_gold_per_redeem then
    raise exception 'INVALID_TOTAL_LIMIT';
  end if;

  select * into row from public.gold_promo_codes where upper(trim(code)) = c for update;
  if found then
    if p_total_gold_limit < row.gold_redeemed then
      raise exception 'TOTAL_BELOW_REDEEMED';
    end if;
    if p_total_gold_limit < p_gold_per_redeem then
      raise exception 'INVALID_TOTAL_LIMIT';
    end if;
    update public.gold_promo_codes
    set label = coalesce(nullif(trim(p_label), ''), label),
        gold_per_redeem = p_gold_per_redeem,
        total_gold_limit = p_total_gold_limit,
        active = coalesce(p_active, active),
        updated_at = now()
    where id = row.id
    returning * into row;
  else
    insert into public.gold_promo_codes(
      code, label, gold_per_redeem, total_gold_limit, active, created_by
    ) values (
      c,
      coalesce(nullif(trim(p_label), ''), c),
      p_gold_per_redeem,
      p_total_gold_limit,
      coalesce(p_active, true),
      auth.uid()
    )
    returning * into row;
  end if;

  return jsonb_build_object(
    'id', row.id,
    'code', row.code,
    'label', row.label,
    'gold_per_redeem', row.gold_per_redeem,
    'total_gold_limit', row.total_gold_limit,
    'gold_redeemed', row.gold_redeemed,
    'redeem_count', (row.gold_redeemed / greatest(row.gold_per_redeem, 1)),
    'max_redeems', (row.total_gold_limit / greatest(row.gold_per_redeem, 1)),
    'active', row.active,
    'created_at', row.created_at,
    'updated_at', row.updated_at
  );
end;
$$;

revoke all on function public.admin_upsert_gold_promo_code(text, text, integer, integer, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_gold_promo_code(text, text, integer, integer, boolean)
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
      'redeem_count', (c.gold_redeemed / greatest(c.gold_per_redeem, 1)),
      'max_redeems', (c.total_gold_limit / greatest(c.gold_per_redeem, 1)),
      'active', c.active,
      'created_at', c.created_at,
      'updated_at', c.updated_at
    ) order by c.created_at desc)
    from public.gold_promo_codes c
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_gold_promo_codes()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_gold_promo_codes() to authenticated;

-- User redeems a code (once per user, until pool empty)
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
  next_total integer;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if length(c) < 2 then raise exception 'INVALID_CODE'; end if;

  select * into row from public.gold_promo_codes where upper(trim(code)) = c for update;
  if not found then raise exception 'CODE_NOT_FOUND'; end if;
  if not row.active then raise exception 'CODE_INACTIVE'; end if;

  next_total := row.gold_redeemed + row.gold_per_redeem;
  if next_total > row.total_gold_limit then
    raise exception 'CODE_EXHAUSTED';
  end if;

  if exists (
    select 1 from public.gold_promo_redemptions r
    where r.code_id = row.id and r.user_id = u
  ) then
    raise exception 'ALREADY_REDEEMED';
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

  update public.gold_promo_codes
  set gold_redeemed = next_total,
      updated_at = now(),
      active = case when next_total + row.gold_per_redeem > total_gold_limit then false else active end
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

revoke all on function public.redeem_gold_promo_code(text)
  from public, anon, authenticated, service_role;
grant execute on function public.redeem_gold_promo_code(text) to authenticated;

commit;
