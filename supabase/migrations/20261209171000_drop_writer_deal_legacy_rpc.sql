-- Remove the stale six-argument overload so PostgREST resolves the named
-- p_status/p_note payload to the current seven-argument RPC unambiguously.
drop function if exists public.admin_upsert_writer_deal_code(text, text, text, integer, boolean, text);
notify pgrst, 'reload schema';

