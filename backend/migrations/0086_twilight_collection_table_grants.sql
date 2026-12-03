begin;

-- Table privileges for Twilight Collection (RLS already enabled in 0083/0084).
-- Additive only; does not change financial tables.

grant select on public.collection_settings to authenticated;
grant select on public.collection_items to anon, authenticated;
grant select on public.collection_grant_events to authenticated;
grant select on public.collection_grant_revocations to authenticated;
grant select on public.collection_ownership to authenticated;
grant select on public.collection_equipment to authenticated;

grant select on public.reader_qualified_read_sessions to authenticated;
grant select on public.reader_qualified_reads to authenticated;
grant select on public.reader_qualified_read_periods to authenticated;

commit;
