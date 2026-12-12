-- Configure email_worker_cron_secret in Vault to match Vercel CRON_SECRET.
-- Missing credentials disable invocation; no credentials are committed in this migration.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'stockcomic-email-worker',
  '* * * * *',
  $job$
  select net.http_post(
    url := 'https://stockcomic.com/api/email-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || s.decrypted_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from vault.decrypted_secrets s
  where s.name = 'email_worker_cron_secret'
    and length(s.decrypted_secret) >= 32;
  $job$
);