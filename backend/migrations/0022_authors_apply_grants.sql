-- Fix writer apply: grant missing insert columns on authors
begin;

grant insert (
  user_id, display_name, bio, contract_version, contract_accepted_at,
  content_types, preferred_genres, portfolio_url
) on public.authors to authenticated;

grant update (
  display_name, bio, contract_version, contract_accepted_at,
  status, approved_at, reject_reason,
  content_types, preferred_genres, portfolio_url
) on public.authors to authenticated;

commit;
