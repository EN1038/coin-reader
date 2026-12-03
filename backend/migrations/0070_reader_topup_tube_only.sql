-- Soft-launch: all readers use the tube (special) deal only — retire per-user 15% switch in ops UI.
update public.profiles
set topup_deal = 'special'
where coalesce(topup_deal, '') <> 'special';

comment on column public.profiles.topup_deal is
  'Reader top-up path. Soft-launch: all users special (tube +5/+20). standard reserved / unused in product UI.';
