-- Soft-launch: no payout hold; withdraw any available balance (min 1 Diamond)
begin;

update public.platform_settings
set
  hold_days = 0,
  minimum_payout = 1,
  note = coalesce(nullif(trim(note), ''), 'soft-launch')
    || ' · hold 0 วัน · ขั้นต่ำถอน 1 Diamond',
  updated_at = now()
where singleton = true;

update public.writer_tier_defs
set payout_min = 1
where payout_min > 1;

-- Drop method floors (bank 500 / crypto 3000); keep tier max + available check
create or replace function public.request_payout(p_amount numeric, p_bank_document uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  existing public.payout_requests;
  result uuid;
  st public.author_tier_state;
  def public.writer_tier_defs;
  profile public.author_payout_profiles;
  used integer := 0;
  platform_min numeric;
  eff_min numeric;
begin
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  select * into existing from public.payout_requests where author_id = a.id and client_request_id = p_request;
  if found then
    if existing.amount <> p_amount then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return existing.id;
  end if;

  select * into profile from public.author_payout_profiles where author_id = a.id;
  if not found or profile.method is null or profile.terms_accepted_at is null then
    raise exception 'PAYOUT_PROFILE_REQUIRED';
  end if;

  st := public.ensure_author_tier_state(a.id);
  select * into strict def from public.writer_tier_defs where id = st.tier_id;
  select minimum_payout into strict platform_min from public.platform_settings;
  eff_min := greatest(coalesce(def.payout_min, 1), coalesce(platform_min, 1), 1);

  if p_amount is null
     or p_amount <> round(p_amount, 2)
     or p_amount < eff_min
     or p_amount > def.payout_max
     or p_amount > public.writer_available(a.id) then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  if def.payouts_per_month is not null then
    select count(*)::int into used
    from public.payout_requests pr
    where pr.author_id = a.id
      and to_char(timezone('Asia/Bangkok', pr.created_at), 'YYYY-MM') = st.month_key
      and pr.status <> 'rejected';
    if used >= def.payouts_per_month then
      raise exception 'PAYOUT_MONTHLY_LIMIT';
    end if;
  end if;

  if exists (select 1 from public.works where author_id = a.id and status in ('suspended', 'takedown')) then
    raise exception 'AUTHOR_FUNDS_HELD';
  end if;

  insert into public.payout_requests(author_id, amount, bank_document_id, client_request_id)
  values (a.id, p_amount, p_bank_document, p_request)
  returning id into result;
  return result;
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;

commit;
