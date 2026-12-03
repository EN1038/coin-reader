-- Fix: table GRANT was missing after 0071 (RLS alone is not enough).
grant select on public.reader_rank_defs to authenticated, service_role;
notify pgrst, 'reload schema';
