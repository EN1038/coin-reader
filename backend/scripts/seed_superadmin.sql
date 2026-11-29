-- Soft-launch: promote one Auth user to superadmin + disable public mock topup.
-- Run once in Supabase SQL editor after the user has signed up (auth.users row exists).
-- Replace the email below with your admin account.

begin;

-- 1) Attach superadmin role (trusted SQL only — users cannot self-assign)
insert into public.app_admins(user_id, role)
select u.id, 'superadmin'
from auth.users u
where lower(u.email) = lower('admin@admin.com')
on conflict (user_id) do update set role = excluded.role;

-- 2) Soft-launch: money in only via admin_grant_gold (no public gateway)
update public.platform_settings
set mock_enabled = false,
    note = coalesce(note, '') || ' · soft-launch admin credit'
where singleton = true;

commit;

-- Verify:
-- select a.user_id, a.role, u.email
-- from public.app_admins a
-- join auth.users u on u.id = a.user_id;
