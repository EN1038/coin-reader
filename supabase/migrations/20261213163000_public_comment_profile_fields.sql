-- Comment cards use the same public image and cosmetic fields as reader profiles.
-- profiles_public_read still limits anonymous reads to active accounts.
grant select (banner_url, profile_frame) on public.profiles to anon;
