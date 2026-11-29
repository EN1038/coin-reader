-- Soft-launch: chapter pricing wins over works.free_episode_count
-- (writers set free/paid per chapter; free_episode_count must not override coin chapters)
begin;

create or replace function public.can_read_chapter(p_chapter uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.chapters c
    join public.works w on w.id = c.work_id
    where c.id = p_chapter
      and public.chapter_visible(c.id)
      and (
        c.pricing = 'free'
        or coalesce(c.coin_price, 0) <= 0
        or (
          exists (
            select 1 from public.profiles p
            where p.id = auth.uid() and p.status = 'active'
          )
          and (
            exists (
              select 1 from public.unlocks u
              where u.user_id = auth.uid() and u.chapter_id = c.id
            )
            or exists (
              select 1 from public.work_purchases wp
              where wp.user_id = auth.uid() and wp.work_id = c.work_id
            )
            or (
              coalesce(c.follow_to_read, false)
              and exists (
                select 1 from public.bookshelf b
                where b.user_id = auth.uid() and b.work_id = c.work_id
              )
            )
          )
        )
      )
  );
$$;

revoke all on function public.can_read_chapter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_read_chapter(uuid) to anon, authenticated, service_role;

-- Keep unlock_chapter free check aligned (no free_episode_count override)
create or replace function public.unlock_chapter(p_chapter uuid, p_expected_price integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  c public.chapters;
  w public.works;
  tx uuid;
  fee_bps integer;
  fee numeric;
  writer numeric;
  effective_free boolean;
begin
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;
  select * into c from public.chapters where id = p_chapter for share;
  if not found then raise exception 'CHAPTER_UNAVAILABLE'; end if;
  select * into w from public.works where id = c.work_id for share;
  if not public.chapter_visible(c.id) then raise exception 'CHAPTER_UNAVAILABLE'; end if;

  select transaction_id into tx from public.unlocks where user_id = u and chapter_id = c.id;
  if found then
    return jsonb_build_object('transaction_id', tx, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  effective_free := c.pricing = 'free' or coalesce(c.coin_price, 0) <= 0;
  if effective_free then
    return jsonb_build_object('free', true, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  if coalesce(c.follow_to_read, false)
     and exists (select 1 from public.bookshelf b where b.user_id = u and b.work_id = w.id) then
    return jsonb_build_object('free', true, 'follow', true, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  if p_expected_price is null or p_expected_price <> c.coin_price then raise exception 'PRICE_CHANGED'; end if;
  if public.wallet_balance(u) < c.coin_price then raise exception 'INSUFFICIENT_COINS'; end if;

  fee_bps := public.author_fee_bps(w.author_id);
  fee := floor(c.coin_price::numeric * fee_bps / 10000);
  writer := c.coin_price - fee;

  insert into public.ledger_transactions(kind, actor_id) values ('chapter_unlock', u) returning id into tx;
  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, -c.coin_price);
  if writer > 0 then
    insert into public.coin_ledger(transaction_id, account, author_id, amount)
    values (tx, 'writer_payable', w.author_id, writer);
  end if;
  if fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'platform_revenue', fee);
  end if;
  insert into public.unlocks(user_id, chapter_id, work_id, transaction_id, source)
  values (u, c.id, w.id, tx, 'chapter');

  perform public.author_record_sale(w.author_id, c.coin_price);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'replayed', false,
    'fee_bps', fee_bps,
    'writer_credit', writer,
    'platform_fee', fee
  );
end;
$$;

revoke all on function public.unlock_chapter(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.unlock_chapter(uuid, integer) to authenticated, service_role;

commit;
