-- Admin reports read account email from auth.users; profiles has no email column.
do $$
declare
  sig text;
  source_sql text;
  updated_sql text;
begin
  foreach sig in array array[
    'public.admin_list_free_coin_spends(integer,text)',
    'public.admin_list_free_coin_lots(text,integer)',
    'public.admin_list_topup_slips(text,integer)',
    'public.admin_list_ledger(integer)',
    'public.admin_list_payments(integer)'
  ] loop
    source_sql := pg_get_functiondef(sig::regprocedure);
    if position('p.email' in source_sql) > 0 then
      updated_sql := replace(source_sql, 'p.email', 'email_user.email');
      updated_sql := regexp_replace(updated_sql,
        'left join public.profiles p on p.id = ([a-z]+)\.user_id',
        '\& left join auth.users email_user on email_user.id = p.id');
      if position('left join auth.users email_user' in updated_sql) = 0 then
        raise exception 'PROFILE_JOIN_NOT_FOUND: %', sig;
      end if;
      execute updated_sql;
    end if;
  end loop;
end $$;
