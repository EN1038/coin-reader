-- The monthly subquery exposes "month", not "month_key".
do $$
declare v_sql text;
begin
 select pg_get_functiondef('public.admin_dashboard_stats()'::regprocedure) into v_sql;
 if position('row_to_json(s)::jsonb order by s.month_key' in v_sql) > 0 then
   execute replace(v_sql, 'row_to_json(s)::jsonb order by s.month_key', 'row_to_json(s)::jsonb order by s.month');
 end if;
end $$;
