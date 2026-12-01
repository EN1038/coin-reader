/**
 * Probe prod for Omise / birth_date / device-slot / wallet-ledger readiness.
 * Usage: DATABASE_URL=... node backend/scripts/_probe-omise-gap.mjs
 */
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
});
await client.connect();

async function q(sql) {
  try {
    const r = await client.query(sql);
    return r.rows[0] ?? r.rows;
  } catch (e) {
    return { err: e.message };
  }
}

const checks = {
  '0069/0111 birth_date': await q(`
    select exists(
      select 1 from information_schema.columns
      where table_schema='public' and table_name='profiles' and column_name='birth_date'
    ) as ok`),
  '0105 gateway_payments': await q(`select to_regclass('public.gateway_payments') is not null as ok`),
  '0105 omise_complete_topup': await q(`select to_regprocedure('public.omise_complete_topup(text,text,bigint,text)') is not null as ok`),
  '0106 omise_get_payment_admin': await q(`select exists(select 1 from pg_proc where proname='omise_get_payment_admin') as ok`),
  '0107 omise_get_my_payment': await q(`select exists(select 1 from pg_proc where proname='omise_get_my_payment') as ok`),
  '0108 omise_payment_by_charge': await q(`select exists(select 1 from pg_proc where proname='omise_payment_by_charge') as ok`),
  '0109 omise_complete_my_topup': await q(`select exists(select 1 from pg_proc where proname='omise_complete_my_topup') as ok`),
  '0110 complete_my service_only': await q(`
    select not has_function_privilege('authenticated', 'public.omise_complete_my_topup(uuid,text,bigint,text)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.omise_complete_my_topup(uuid,text,bigint,text)', 'EXECUTE') as ok`),
  '0112 replace_user_device_slot': await q(`select exists(select 1 from pg_proc where proname='replace_user_device_slot') as ok`),
  '0112 touch soft DEVICE_LIMIT': await q(`
    select pg_get_functiondef(p.oid) like '%DEVICE_LIMIT%'
      and pg_get_functiondef(p.oid) like '%ok%, false%'
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='touch_user_device'
    limit 1`),
  '0113 my_wallet_ledger': await q(`select exists(select 1 from pg_proc where proname='my_wallet_ledger') as ok`),
};

const out = {};
for (const [k, v] of Object.entries(checks)) {
  if (v?.err) out[k] = `ERR:${v.err}`;
  else if (typeof v?.ok === 'boolean') out[k] = v.ok;
  else if (typeof v?.['?column?'] === 'boolean') out[k] = v['?column?'];
  else out[k] = v;
}

console.log(JSON.stringify(out, null, 2));
await client.end();
