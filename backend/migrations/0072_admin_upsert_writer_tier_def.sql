-- Allow superadmin to edit Creator tier defs (fee / promote / maintain / payout caps).

create or replace function public.admin_upsert_writer_tier_def(
  p_id text,
  p_label text,
  p_promote_target integer,
  p_maintain_need integer,
  p_fee_bps integer,
  p_payouts_per_month integer default null,
  p_payout_min integer default null,
  p_payout_max integer default null,
  p_can_promo_banner boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.writer_tier_defs%rowtype;
  fee integer;
  promo integer;
  maintain integer;
  pmin integer;
  pmax integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_id is null or p_id not in ('t1', 't2', 't3', 't4', 't5') then
    raise exception 'INVALID_TIER_ID';
  end if;
  if coalesce(trim(p_label), '') = '' then
    raise exception 'LABEL_REQUIRED';
  end if;

  fee := coalesce(p_fee_bps, -1);
  promo := coalesce(p_promote_target, -1);
  maintain := coalesce(p_maintain_need, -1);
  if fee < 0 or fee > 10000 then
    raise exception 'INVALID_FEE_BPS';
  end if;
  if promo < 0 or maintain < 0 then
    raise exception 'INVALID_TARGETS';
  end if;
  if p_payouts_per_month is not null and p_payouts_per_month < 1 then
    raise exception 'INVALID_PAYOUTS_PER_MONTH';
  end if;

  select * into row from public.writer_tier_defs where id = p_id;
  if not found then
    raise exception 'TIER_NOT_FOUND';
  end if;

  pmin := coalesce(p_payout_min, row.payout_min, 500);
  pmax := coalesce(p_payout_max, row.payout_max, 20000);
  if pmin < 0 or pmax < pmin then
    raise exception 'INVALID_PAYOUT_RANGE';
  end if;

  update public.writer_tier_defs
  set label = trim(p_label),
      promote_target = promo,
      maintain_need = maintain,
      fee_bps = fee,
      payouts_per_month = p_payouts_per_month,
      payout_min = pmin,
      payout_max = pmax,
      can_promo_banner = coalesce(p_can_promo_banner, can_promo_banner)
  where id = p_id
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPSERT_WRITER_TIER_DEF',
    'writer_tier_defs',
    p_id,
    to_jsonb(row)
  );

  return to_jsonb(row);
end;
$$;

revoke all on function public.admin_upsert_writer_tier_def(
  text, text, integer, integer, integer, integer, integer, integer, boolean
) from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_writer_tier_def(
  text, text, integer, integer, integer, integer, integer, integer, boolean
) to authenticated;

notify pgrst, 'reload schema';
