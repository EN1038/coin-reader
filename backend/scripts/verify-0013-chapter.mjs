import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

await client.connect();

const checks = [];

const cols = await client.query(
  `select column_name from information_schema.columns
   where table_schema='public' and table_name='chapters'
     and column_name in ('description','reading_format','page_count','views')
   order by 1`,
);
checks.push(['chapter_cols', cols.rows.map((r) => r.column_name).join(',') === 'description,page_count,reading_format,views']);

const table = await client.query(
  `select to_regclass('public.chapter_edit_log') as reg`,
);
checks.push(['chapter_edit_log', table.rows[0].reg === 'chapter_edit_log']);

const fns = await client.query(
  `select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public'
     and proname in (
       'publish_chapter','hide_chapter','writer_set_chapter_pages',
       'writer_update_chapter','writer_set_chapter_content','log_chapter_edit',
       'record_chapter_view'
     )
   order by 1`,
);
const want = [
  'hide_chapter',
  'log_chapter_edit',
  'publish_chapter',
  'record_chapter_view',
  'writer_set_chapter_content',
  'writer_set_chapter_pages',
  'writer_update_chapter',
];
const have = fns.rows.map((r) => r.proname);
checks.push(['rpcs', want.every((n) => have.includes(n))]);

const policies = await client.query(
  `select policyname from pg_policies
   where schemaname='storage' and tablename='objects'
     and policyname in ('author_read_own_pages','author_upload_page','author_update_own_pages','author_delete_own_pages')
   order by 1`,
);
checks.push(['storage_policies', policies.rows.length >= 4]);

// Promote path present in publish_chapter source
const src = await client.query(
  `select pg_get_functiondef(p.oid) as def
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and proname='publish_chapter' limit 1`,
);
const def = src.rows[0]?.def || '';
checks.push(['publish_promotes_work', def.includes("status = 'published'") && def.includes('public.works')]);
checks.push(['hide_sets_suspended', (await client.query(
  `select pg_get_functiondef(p.oid) as def
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and proname='hide_chapter' limit 1`,
)).rows[0]?.def.includes("'suspended'")]);

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? 'OK' : 'FAIL'} ${name}`);
  if (!ok) failed += 1;
}
console.log(failed ? `verify-0013 FAILED (${failed})` : 'verify-0013 PASSED');
await client.end();
process.exit(failed ? 1 : 0);
