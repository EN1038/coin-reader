-- Writer apply: marketing referral code (promo / quotation)
begin;

alter table public.authors
  add column if not exists marketing_code text;

alter table public.authors
  drop constraint if exists authors_marketing_code_check;
alter table public.authors
  add constraint authors_marketing_code_check
  check (marketing_code is null or length(trim(marketing_code)) between 1 and 40);

grant insert (
  user_id, display_name, bio, contract_version, contract_accepted_at,
  content_types, preferred_genres, portfolio_url, marketing_code
) on public.authors to authenticated;

grant update (
  display_name, bio, contract_version, contract_accepted_at,
  status, approved_at, reject_reason,
  content_types, preferred_genres, portfolio_url, marketing_code
) on public.authors to authenticated;

commit;
