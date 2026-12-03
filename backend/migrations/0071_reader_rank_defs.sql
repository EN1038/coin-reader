-- Reader cosmetic ranks (P4) as editable defs — mirrors writer_tier_defs pattern.

create table if not exists public.reader_rank_defs (
  id text primary key
    check (id in ('none', 'bronze', 'silver', 'gold', 'platinum')),
  label text not null,
  sort_order integer not null unique,
  min_lifetime numeric(18,2) not null default 0 check (min_lifetime >= 0),
  min_cycles integer not null default 0 check (min_cycles >= 0),
  frame text not null
    check (frame in ('none', 'bronze', 'silver', 'gold', 'platinum')),
  updated_at timestamptz not null default now()
);

alter table public.reader_rank_defs enable row level security;

grant select on public.reader_rank_defs to authenticated, service_role;

drop policy if exists reader_rank_defs_admin_read on public.reader_rank_defs;
create policy reader_rank_defs_admin_read on public.reader_rank_defs
  for select to authenticated using (public.is_admin('moderator'));

insert into public.reader_rank_defs (id, label, sort_order, min_lifetime, min_cycles, frame)
values
  ('none', 'ทั่วไป', 0, 0, 0, 'none'),
  ('bronze', 'Bronze', 1, 500, 1, 'bronze'),
  ('silver', 'Silver', 2, 2000, 2, 'silver'),
  ('gold', 'Gold', 3, 5000, 5, 'gold'),
  ('platinum', 'Platinum', 4, 10000, 10, 'platinum')
on conflict (id) do nothing;

-- Rank helpers now read from table (STABLE).
create or replace function public.reader_cosmetic_rank(
  p_lifetime numeric,
  p_cycles integer
)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (
      select id
      from public.reader_rank_defs
      where coalesce(p_lifetime, 0) >= min_lifetime
         or coalesce(p_cycles, 0) >= min_cycles
      order by sort_order desc
      limit 1
    ),
    'none'
  );
$$;

create or replace function public.reader_rank_label(p_rank text)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select label from public.reader_rank_defs where id = p_rank),
    'ทั่วไป'
  );
$$;

create or replace function public.admin_list_reader_rank_defs()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  return coalesce(
    (
      select jsonb_agg(to_jsonb(r) order by r.sort_order)
      from public.reader_rank_defs r
    ),
    '[]'::jsonb
  );
end;
$$;

revoke all on function public.admin_list_reader_rank_defs()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_reader_rank_defs() to authenticated;

create or replace function public.admin_upsert_reader_rank_def(
  p_id text,
  p_label text,
  p_min_lifetime numeric,
  p_min_cycles integer,
  p_frame text default null,
  p_sort_order integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.reader_rank_defs%rowtype;
  refreshed integer := 0;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_id is null or p_id not in ('none', 'bronze', 'silver', 'gold', 'platinum') then
    raise exception 'INVALID_RANK_ID';
  end if;
  if coalesce(trim(p_label), '') = '' then
    raise exception 'LABEL_REQUIRED';
  end if;
  if coalesce(p_min_lifetime, -1) < 0 or coalesce(p_min_cycles, -1) < 0 then
    raise exception 'INVALID_THRESHOLDS';
  end if;
  if p_frame is not null and p_frame not in ('none', 'bronze', 'silver', 'gold', 'platinum') then
    raise exception 'INVALID_FRAME';
  end if;

  update public.reader_rank_defs
  set label = trim(p_label),
      min_lifetime = round(p_min_lifetime, 2),
      min_cycles = p_min_cycles,
      frame = coalesce(nullif(trim(p_frame), ''), frame, p_id),
      sort_order = coalesce(p_sort_order, sort_order),
      updated_at = now()
  where id = p_id
  returning * into row;

  if not found then
    raise exception 'RANK_NOT_FOUND';
  end if;

  -- Refresh cosmetic frames for users who have a cycle row.
  update public.profiles p
  set comment_frame = public.reader_cosmetic_rank(c.lifetime_topup, c.cycles_completed)
  from public.reader_topup_cycle c
  where c.user_id = p.id;
  get diagnostics refreshed = row_count;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPSERT_READER_RANK',
    'reader_rank_defs',
    p_id,
    jsonb_build_object(
      'label', row.label,
      'min_lifetime', row.min_lifetime,
      'min_cycles', row.min_cycles,
      'frame', row.frame,
      'refreshed_profiles', refreshed
    )
  );

  return to_jsonb(row) || jsonb_build_object('refreshed_profiles', refreshed);
end;
$$;

revoke all on function public.admin_upsert_reader_rank_def(text, text, numeric, integer, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_reader_rank_def(text, text, numeric, integer, text, integer)
  to authenticated;

notify pgrst, 'reload schema';
