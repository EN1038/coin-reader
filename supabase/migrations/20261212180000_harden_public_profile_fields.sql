-- Hardening after the 2026-12-12 probe (mass sign-ups from disposable e-mails, XSS payloads in
-- names, avatars pointing at an external tracker, names impersonating staff):
-- * profiles.avatar_url: only files in this project's public `avatars` bucket (or empty);
-- * public names (profiles.display_name, authors.display_name): no '<' / '>', no staff-like
--   words (admin, official, support, Stock Comic, ทีมงาน, …); admins are exempt;
-- * profiles.is_adult: follows birth_date when one is known;
-- * sign-up with a disposable e-mail domain is refused.
-- Checks run only when a value is set or changed, so existing rows keep working.

create or replace function public.is_reserved_public_name(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_name, '') ~ '[<>]'
      or lower(regexp_replace(coalesce(p_name, ''), '[[:space:][:punct:]·✦★☆✓✔]+', '', 'g'))
         ~ '(admin|administrator|moderator|official|stockcomic|support|staff|system|แอดมิน|ผู้ดูแล|ทีมงาน|เจ้าหน้าที่|สต็อกคอมมิค|สต๊อกคอมมิค)';
$$;

create or replace function public.tg_profiles_harden()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  avatar_prefix constant text := 'https://shimkosdlzrbcodmdrur.supabase.co/storage/v1/object/public/avatars/';
  staff boolean := public.is_admin();
begin
  -- With a known birth date the age flag follows it (an under-18 birth date cannot be
  -- overridden by the self-confirm 18+ button); without one the self-confirm stays as designed.
  if new.birth_date is not null and not staff then
    new.is_adult := new.birth_date <= (current_date - interval '18 years')::date;
  end if;

  if staff then
    return new;
  end if;

  if (tg_op = 'INSERT' or new.avatar_url is distinct from old.avatar_url)
     and coalesce(new.avatar_url, '') <> ''
     and (left(new.avatar_url, length(avatar_prefix)) <> avatar_prefix or new.avatar_url ~ '\.\.') then
    raise exception 'INVALID_AVATAR_URL';
  end if;

  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name)
     and public.is_reserved_public_name(new.display_name) then
    raise exception 'RESERVED_DISPLAY_NAME';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_harden on public.profiles;
create trigger profiles_harden
  before insert or update on public.profiles
  for each row execute function public.tg_profiles_harden();

-- Pen names: same staff-word / markup rule (admins exempt), on top of the existing checks.
create or replace function public.tg_author_pen_name_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.display_name is not distinct from old.display_name then
    return new;
  end if;
  new.display_name := btrim(regexp_replace(coalesce(new.display_name, ''), '\s+', ' ', 'g'));
  if char_length(new.display_name) < 1 or char_length(new.display_name) > 80 then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  if new.display_name ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  if public.is_reserved_public_name(new.display_name) and not public.is_admin() then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;
  return new;
end;
$$;

-- Disposable e-mail domains cannot sign up.
create or replace function public.tg_auth_block_disposable_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(split_part(coalesce(new.email, ''), '@', 2)) in (
    'mailinator.com', 'mailinator.net', 'mailinator.org', 'guerrillamail.com', 'guerrillamail.net',
    'sharklasers.com', 'grr.la', '10minutemail.com', '10minutemail.net', 'tempmail.com', 'temp-mail.org',
    'temp-mail.io', 'tempmail.dev', 'tempmailo.com', 'throwawaymail.com', 'yopmail.com', 'yopmail.net',
    'getnada.com', 'nada.email', 'dispostable.com', 'maildrop.cc', 'mailnesia.com', 'trashmail.com',
    'fakeinbox.com', 'mintemail.com', 'mohmal.com', 'emailondeck.com', 'spamgourmet.com',
    'mailcatch.com', 'moakt.com', 'tmail.ws', 'tmpmail.org', 'tmpmail.net', 'burnermail.io',
    'inboxkitten.com', 'mail.tm', 'mailpoof.com', 'linshiyouxiang.net', 'emailfake.com', 'example.com'
  ) then
    raise exception 'DISPOSABLE_EMAIL';
  end if;
  return new;
end;
$$;

revoke all on function public.tg_auth_block_disposable_email() from public, anon, authenticated;

drop trigger if exists block_disposable_email on auth.users;
create trigger block_disposable_email
  before insert on auth.users
  for each row execute function public.tg_auth_block_disposable_email();
