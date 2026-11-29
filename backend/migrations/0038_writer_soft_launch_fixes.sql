-- Soft-launch writer fixes:
-- 1) Allow metadata edits on published works (status unchanged)
-- 2) Writer unlock count (security definer — unlocks RLS is reader-only)
-- 3) Convert Diamond → Gold 1:1 from available balance

begin;

create or replace function public.writer_upsert_work(p_payload jsonb)
returns public.works
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  wid uuid := nullif(p_payload->>'id', '')::uuid;
  row public.works;
  v_slug text := trim(coalesce(p_payload->>'slug', ''));
  v_origin text := coalesce(nullif(trim(p_payload->>'origin'), ''), 'original');
  v_attest boolean := coalesce((p_payload->>'rights_attested')::boolean, false);
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;

  select * into a
  from public.authors
  where user_id = auth.uid() and status = 'approved'
  for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  if v_origin not in ('original', 'translation') then
    raise exception 'INVALID_ORIGIN';
  end if;
  if v_origin = 'original' and not v_attest and wid is null then
    raise exception 'RIGHTS_REQUIRED';
  end if;

  if wid is not null then
    update public.works w set
      title = trim(p_payload->>'title'),
      original_title = trim(coalesce(p_payload->>'original_title', '')),
      slug = v_slug,
      short_synopsis = left(trim(coalesce(p_payload->>'short_synopsis', '')), 140),
      synopsis = trim(coalesce(p_payload->>'synopsis', '')),
      kind = (p_payload->>'kind')::public.work_kind,
      category = coalesce(nullif(trim(p_payload->>'category'), ''), w.category),
      category_ids = coalesce(
        (select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload->'category_ids', '[]'::jsonb)) as t(x)),
        w.category_ids
      ),
      age_rating = coalesce(p_payload->>'age_rating', w.age_rating),
      language = coalesce(p_payload->>'language', w.language),
      series_status = coalesce(p_payload->>'series_status', w.series_status),
      completed = coalesce((p_payload->>'series_status') = 'completed', w.completed),
      rating = (case when coalesce(p_payload->>'age_rating', w.age_rating) = '18' then '18+' else 'general' end)::public.content_rating,
      free_episode_count = coalesce((p_payload->>'free_episode_count')::int, w.free_episode_count),
      cover_path = case when p_payload ? 'cover_path' then nullif(p_payload->>'cover_path', '') else w.cover_path end,
      cover_url = case when p_payload ? 'cover_url' then nullif(p_payload->>'cover_url', '') else w.cover_url end,
      author_name = a.display_name,
      -- origin locked after first publish/approve
      origin = case when w.status = 'published' then w.origin else v_origin end,
      rights_attested_at = case
        when v_attest then coalesce(w.rights_attested_at, now())
        else w.rights_attested_at
      end
    where w.id = wid
      and w.author_id = a.id
      and w.status in ('draft', 'pending_review', 'published')
    returning * into row;
    if not found then raise exception 'NOT_FOUND'; end if;
    return row;
  end if;

  insert into public.works (
    author_id, author_name, title, original_title, slug, short_synopsis, synopsis,
    kind, category, category_ids, age_rating, language, series_status, completed,
    rating, free_episode_count, status, is_example_data, cover_path, cover_url,
    origin, rights_attested_at
  ) values (
    a.id,
    a.display_name,
    trim(p_payload->>'title'),
    trim(coalesce(p_payload->>'original_title', '')),
    v_slug,
    left(trim(coalesce(p_payload->>'short_synopsis', '')), 140),
    trim(coalesce(p_payload->>'synopsis', '')),
    (p_payload->>'kind')::public.work_kind,
    coalesce(nullif(trim(p_payload->>'category'), ''), ''),
    coalesce(
      (select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload->'category_ids', '[]'::jsonb)) as t(x)),
      '{}'::text[]
    ),
    coalesce(p_payload->>'age_rating', 'all'),
    coalesce(p_payload->>'language', 'th'),
    coalesce(p_payload->>'series_status', 'ongoing'),
    coalesce(p_payload->>'series_status', 'ongoing') = 'completed',
    (case when coalesce(p_payload->>'age_rating', 'all') = '18' then '18+' else 'general' end)::public.content_rating,
    greatest(coalesce((p_payload->>'free_episode_count')::int, 0), 0),
    'draft',
    false,
    nullif(p_payload->>'cover_path', ''),
    nullif(p_payload->>'cover_url', ''),
    v_origin,
    case when v_attest then now() else null end
  )
  returning * into row;

  return row;
end;
$$;

revoke all on function public.writer_upsert_work(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.writer_upsert_work(jsonb) to authenticated;

create or replace function public.writer_unlock_count()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  n integer := 0;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved';
  if not found then return 0; end if;

  select count(*)::int into n
  from public.unlocks u
  join public.works w on w.id = u.work_id
  where w.author_id = a.id;

  return coalesce(n, 0);
end;
$$;

revoke all on function public.writer_unlock_count() from public, anon, authenticated, service_role;
grant execute on function public.writer_unlock_count() to authenticated;

create or replace function public.convert_diamond_to_gold(p_amount integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  tx uuid;
  avail numeric;
  gold_bal numeric;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  select * into a
  from public.authors
  where user_id = auth.uid() and status = 'approved'
  for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  perform 1 from public.profiles where id = auth.uid() and status = 'active' for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  if exists (select 1 from public.works where author_id = a.id and status in ('suspended', 'takedown')) then
    raise exception 'AUTHOR_FUNDS_HELD';
  end if;

  avail := public.writer_available(a.id);
  if p_amount::numeric > avail then
    raise exception 'INSUFFICIENT_DIAMOND';
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'admin_adjustment',
    auth.uid(),
    format('convert diamond to gold 1:1 amount %s', p_amount)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, author_id, amount)
  values (tx, 'writer_payable', a.id, -p_amount);

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', auth.uid(), p_amount);

  gold_bal := public.wallet_balance(auth.uid());

  return jsonb_build_object(
    'transaction_id', tx,
    'amount', p_amount,
    'gold_balance', gold_bal,
    'diamond_available', public.writer_available(a.id)
  );
end;
$$;

revoke all on function public.convert_diamond_to_gold(integer) from public, anon, authenticated, service_role;
grant execute on function public.convert_diamond_to_gold(integer) to authenticated;

commit;
