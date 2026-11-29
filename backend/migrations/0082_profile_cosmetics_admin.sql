-- Admin-assigned profile cosmetics.
-- Decouple reader-facing decoration from top-up ranks / cycle progress.

alter table public.profiles
  add column if not exists profile_frame text
    check (profile_frame is null or profile_frame in ('none', 'bronze', 'silver', 'gold', 'platinum'));

comment on column public.profiles.profile_frame is
  'Admin-assigned decorative frame for profile/comments. Not derived from top-up rank.';

drop function if exists public.admin_list_users();

create or replace function public.admin_list_users()
returns table (
  user_id uuid,
  email text,
  display_name text,
  status text,
  gold numeric,
  avatar_url text,
  profile_frame text,
  author_id uuid,
  author_status text,
  author_display_name text,
  author_banner_url text,
  created_at timestamptz,
  topup_deal text,
  cycle_progress numeric,
  cycle_bonus_lifetime numeric,
  last_read_at timestamptz,
  crm_notes text,
  crm_tags text[]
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
    p.avatar_url,
    coalesce(p.profile_frame, 'none')::text,
    a.id,
    a.status::text,
    a.display_name,
    nullif(trim(both from coalesce(a.banner_url, '')), '')::text,
    p.created_at,
    coalesce(p.topup_deal, 'special')::text,
    coalesce(c.progress, 0)::numeric,
    coalesce(c.lifetime_bonus_gold, 0)::numeric,
    lr.last_read_at,
    p.crm_notes,
    p.crm_tags
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join public.authors a on a.user_id = p.id
  left join public.reader_topup_cycle c on c.user_id = p.id
  left join lateral (
    select max(rp.updated_at) as last_read_at
    from public.reading_progress rp
    where rp.user_id = p.id
  ) lr on true
  order by p.created_at desc
  limit 500;
end;
$$;

revoke all on function public.admin_list_users()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_users() to authenticated;

create or replace function public.admin_set_profile_cosmetics(
  p_user uuid,
  p_avatar_url text default null,
  p_profile_frame text default null,
  p_author_banner_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  frame text := coalesce(nullif(trim(both from coalesce(p_profile_frame, '')), ''), 'none');
  avatar text := nullif(trim(both from coalesce(p_avatar_url, '')), '');
  banner text := nullif(trim(both from coalesce(p_author_banner_url, '')), '');
  author_rows integer := 0;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_user is null then
    raise exception 'USER_REQUIRED';
  end if;
  if frame not in ('none', 'bronze', 'silver', 'gold', 'platinum') then
    raise exception 'INVALID_FRAME';
  end if;

  update public.profiles
  set avatar_url = avatar,
      profile_frame = frame
  where id = p_user;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  update public.authors
  set banner_url = banner,
      banner_path = null
  where user_id = p_user;
  get diagnostics author_rows = row_count;

  return jsonb_build_object(
    'user_id', p_user,
    'avatar_url', avatar,
    'comment_frame', frame,
    'author_banner_url', case when author_rows > 0 then banner else null end
  );
end;
$$;

revoke all on function public.admin_set_profile_cosmetics(uuid, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_profile_cosmetics(uuid, text, text, text) to authenticated;
