-- Restore the deal-code admin RPC in the Supabase migration stream.
-- The legacy `backend/migrations` history was not applied to this project, so
-- the table existed without the RPC used by AdminTiersPage.

alter table public.writer_deal_codes add column if not exists status text;

update public.writer_deal_codes
set status = case when active then 'active' else 'suspended' end
where status is null or status = '';

alter table public.writer_deal_codes
  alter column status set default 'active',
  alter column status set not null;

alter table public.writer_deal_codes drop constraint if exists writer_deal_codes_status_check;
alter table public.writer_deal_codes add constraint writer_deal_codes_status_check
  check (status in ('active', 'suspended', 'cancelled'));

update public.writer_deal_codes set active = (status = 'active');

create or replace function public.lookup_writer_deal(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_deal public.writer_deal_codes%rowtype;
  v_code text := upper(trim(coalesce(p_code, '')));
begin
  if v_code = '' then v_code := '000'; end if;
  select * into v_deal from public.writer_deal_codes
  where upper(code) = v_code and status = 'active' and active = true;
  if not found then return null; end if;
  return jsonb_build_object(
    'code', v_deal.code, 'label', v_deal.label,
    'start_tier_id', v_deal.start_tier_id, 'lock_months', v_deal.lock_months,
    'active', v_deal.active, 'status', v_deal.status, 'note', v_deal.note
  );
end;
$$;

revoke all on function public.lookup_writer_deal(text) from public, anon, authenticated, service_role;
grant execute on function public.lookup_writer_deal(text) to anon, authenticated;

create or replace function public.admin_upsert_writer_deal_code(
  p_code text,
  p_label text,
  p_tier text,
  p_lock_months integer,
  p_active boolean default true,
  p_status text default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deal public.writer_deal_codes%rowtype;
  v_code text := upper(trim(coalesce(p_code, '')));
  v_status text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if v_code = '' or length(v_code) > 40 then raise exception 'INVALID_CODE'; end if;
  if p_tier is null or not exists (select 1 from public.writer_tier_defs where id = p_tier) then
    raise exception 'INVALID_TIER';
  end if;
  if p_lock_months is null or p_lock_months < 0 or p_lock_months > 36 then
    raise exception 'INVALID_LOCK_MONTHS';
  end if;

  v_status := lower(trim(coalesce(
    nullif(trim(coalesce(p_status, '')), ''),
    case when coalesce(p_active, true) then 'active' else 'suspended' end
  )));
  if v_status not in ('active', 'suspended', 'cancelled') then raise exception 'INVALID_DEAL_STATUS'; end if;
  if v_code = '000' and v_status <> 'active' then raise exception 'DEFAULT_DEAL_LOCKED'; end if;

  insert into public.writer_deal_codes (code, label, start_tier_id, lock_months, active, status, note, updated_at)
  values (
    v_code, coalesce(nullif(trim(p_label), ''), v_code), p_tier, p_lock_months,
    v_status = 'active', v_status, coalesce(trim(p_note), ''), now()
  )
  on conflict (code) do update set
    label = excluded.label,
    start_tier_id = excluded.start_tier_id,
    lock_months = excluded.lock_months,
    active = excluded.active,
    status = excluded.status,
    note = excluded.note,
    updated_at = now()
  returning * into v_deal;

  return jsonb_build_object(
    'code', v_deal.code, 'label', v_deal.label,
    'start_tier_id', v_deal.start_tier_id, 'lock_months', v_deal.lock_months,
    'active', v_deal.active, 'status', v_deal.status, 'note', v_deal.note
  );
end;
$$;

revoke all on function public.admin_upsert_writer_deal_code(text, text, text, integer, boolean, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_writer_deal_code(text, text, text, integer, boolean, text, text)
  to authenticated;

drop policy if exists writer_deal_codes_read on public.writer_deal_codes;
create policy writer_deal_codes_read on public.writer_deal_codes
  for select to anon, authenticated using (status = 'active' or public.is_admin());

notify pgrst, 'reload schema';

