-- Deal codes: active | suspended | cancelled (keep active boolean in sync for lookup)
begin;

alter table public.writer_deal_codes
  add column if not exists status text;

update public.writer_deal_codes
set status = case when active then 'active' else 'suspended' end
where status is null or status = '';

alter table public.writer_deal_codes
  alter column status set default 'active';

alter table public.writer_deal_codes
  alter column status set not null;

alter table public.writer_deal_codes
  drop constraint if exists writer_deal_codes_status_check;

alter table public.writer_deal_codes
  add constraint writer_deal_codes_status_check
  check (status in ('active', 'suspended', 'cancelled'));

-- Keep boolean aligned with status
update public.writer_deal_codes
set active = (status = 'active');

create or replace function public.lookup_writer_deal(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  row public.writer_deal_codes;
  raw text := upper(trim(coalesce(p_code, '')));
begin
  if raw = '' then
    raw := '000';
  end if;
  select * into row
  from public.writer_deal_codes
  where upper(code) = raw
    and status = 'active'
    and active = true;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'code', row.code,
    'label', row.label,
    'start_tier_id', row.start_tier_id,
    'lock_months', row.lock_months,
    'status', row.status,
    'note', row.note
  );
end;
$$;

revoke all on function public.lookup_writer_deal(text) from public, anon, authenticated, service_role;
grant execute on function public.lookup_writer_deal(text) to authenticated, anon;

create or replace function public.admin_upsert_writer_deal_code(
  p_code text,
  p_label text,
  p_tier text,
  p_lock_months integer,
  p_active boolean default true,
  p_note text default '',
  p_status text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := upper(trim(coalesce(p_code, '')));
  st text;
  row public.writer_deal_codes;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if length(c) < 1 or length(c) > 40 then raise exception 'INVALID_CODE'; end if;
  if p_tier is null or p_tier not in ('t1','t2','t3','t4','t5') then raise exception 'INVALID_TIER'; end if;
  if p_lock_months is null or p_lock_months < 0 or p_lock_months > 36 then raise exception 'INVALID_LOCK_MONTHS'; end if;

  st := lower(trim(coalesce(nullif(trim(coalesce(p_status, '')), ''), '')));
  if st = '' then
    st := case when coalesce(p_active, true) then 'active' else 'suspended' end;
  end if;
  if st not in ('active', 'suspended', 'cancelled') then
    raise exception 'INVALID_DEAL_STATUS';
  end if;

  -- Default fallback code must stay usable for applicants without a sales deal
  if c = '000' and st <> 'active' then
    raise exception 'DEFAULT_DEAL_LOCKED';
  end if;

  insert into public.writer_deal_codes(code, label, start_tier_id, lock_months, active, status, note, updated_at)
  values (
    c,
    coalesce(nullif(trim(p_label), ''), c),
    p_tier,
    p_lock_months,
    st = 'active',
    st,
    coalesce(trim(p_note), ''),
    now()
  )
  on conflict (code) do update
    set label = excluded.label,
        start_tier_id = excluded.start_tier_id,
        lock_months = excluded.lock_months,
        active = excluded.active,
        status = excluded.status,
        note = excluded.note,
        updated_at = now()
  returning * into row;

  return jsonb_build_object(
    'code', row.code,
    'label', row.label,
    'start_tier_id', row.start_tier_id,
    'lock_months', row.lock_months,
    'active', row.active,
    'status', row.status,
    'note', row.note
  );
end;
$$;

revoke all on function public.admin_upsert_writer_deal_code(text, text, text, integer, boolean, text)
  from public, anon, authenticated, service_role;
revoke all on function public.admin_upsert_writer_deal_code(text, text, text, integer, boolean, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_writer_deal_code(text, text, text, integer, boolean, text, text)
  to authenticated;

-- Prefer status for admin read policy (inactive codes still visible to admins)
drop policy if exists writer_deal_codes_read on public.writer_deal_codes;
create policy writer_deal_codes_read on public.writer_deal_codes
  for select to anon, authenticated
  using (status = 'active' or public.is_admin());

commit;
