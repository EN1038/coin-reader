// Anonymous notice-and-takedown (Copyright Act No. 5 B.E. 2565).
// Anon may call submit_takedown. Anon cannot read, update, or delete the queue.
// Authenticated notices keep requester_id. RLS hides other people's rows.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const sql = read('../migrations/0102_copyright_safe_harbor_takedown.sql');

const userA = '30000000-0000-4000-8000-0000000000a1';
const userB = '30000000-0000-4000-8000-0000000000b2';

let passed = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  console.log(`PASS ${++passed}: ${label}`);
};

function asObj(v) {
  return typeof v === 'string' ? JSON.parse(v) : v;
}

async function fails(db, sqlText, pattern, label, params = []) {
  try {
    await db.query(sqlText, params);
    assert.fail(`expected rejection: ${label}`);
  } catch (e) {
    if (e.code === 'ERR_ASSERTION') throw e;
    assert.match(String(e.message), pattern, `${label}: ${e.message}`);
    ok(true, label);
  }
}

const noticeArgs = (email, n = 1) => [
  'https://stockcomic.example/works/cafe-ton-tee-sam',
  `งานต้นฉบับของข้าพเจ้าถูกคัดลอกทั้งตอนที่ ${n} โดยไม่ได้รับอนุญาต`,
  'https://rights.example/original',
  'สมชาย ใจดี',
  email,
  '0812345678',
  true,
];

const db = new PGlite();
try {
  ok(sql.includes('grant execute on function public.submit_takedown'), '0102 grants submit_takedown');
  ok(sql.includes('to anon, authenticated'), '0102 allows anon and authenticated execute');
  ok(sql.includes('revoke all on table public.takedown_requests from anon'), '0102 revokes anon table access');
  ok(sql.includes('GOOD_FAITH_REQUIRED'), '0102 requires a good-faith declaration');
  ok(sql.includes('RATE_LIMIT'), '0102 rate-limits by reporter email');
  ok(sql.includes('[กรอกก่อนเปิดตัว]'), '0102 ships obvious placeholder contact details');
  ok(sql.includes("replace(body_html, 'Stock Manga', 'Stock Comic')"), '0102 rewrites leftover Stock Manga in legal HTML');
  ok(/^begin;$/m.test(sql) && /^commit;$/m.test(sql), '0102 is a transactional additive migration');

  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, email text);
    create or replace function auth.uid() returns uuid
    language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create or replace function public.is_admin(text default null) returns boolean
    language sql stable as $$ select false $$;

    create table public.works (
      id uuid primary key default gen_random_uuid(),
      slug text unique
    );
    insert into public.works(id, slug)
    values ('40000000-0000-4000-8000-0000000000c1', 'cafe-ton-tee-sam');

    create table public.takedown_requests (
      id uuid primary key default gen_random_uuid(),
      requester_id uuid not null,
      work_id uuid,
      work_url text,
      claim text not null,
      evidence_path text not null,
      status text not null default 'open',
      admin_notes text,
      created_at timestamptz not null default now()
    );
    alter table public.takedown_requests enable row level security;
    grant select on public.takedown_requests to authenticated;
    create policy takedown_self on public.takedown_requests
      for select to authenticated
      using (requester_id = auth.uid());

    create table public.legal_pages (
      id text primary key,
      title text not null,
      body_html text not null
    );
    insert into public.legal_pages(id, title, body_html)
    values ('tos', 'ข้อกำหนด Stock Manga', '<p>Stock Manga</p>');

    create table public.audit_log (
      id bigint generated always as identity primary key,
      actor_id uuid,
      action text,
      target_table text,
      target_id text,
      after_data jsonb,
      created_at timestamptz not null default now()
    );
  `);

  await db.exec(sql);

  await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  const anonRow = asObj((await db.query(
    `select public.submit_takedown($1,$2,$3,$4,$5,$6,$7) as row`,
    noticeArgs('guest@rights.example'),
  )).rows[0].row);
  ok(anonRow.status === 'open', 'anon submit returns open');
  const stored = (await db.query(
    `select requester_id, reporter_email, good_faith, work_id from public.takedown_requests where id = $1`,
    [anonRow.id],
  )).rows[0];
  ok(stored.requester_id === null, 'anon notice has no requester_id');
  ok(stored.reporter_email === 'guest@rights.example', 'anon email is stored');
  ok(stored.good_faith === true, 'good faith is recorded');
  ok(stored.work_id === '40000000-0000-4000-8000-0000000000c1', 'slug in the URL links the work');

  await fails(
    db,
    `select public.submit_takedown($1,$2,$3,$4,$5,$6,false)`,
    /GOOD_FAITH_REQUIRED/,
    'missing good-faith declaration is rejected',
    noticeArgs('other@rights.example').slice(0, 6),
  );

  await db.query(`select set_config('request.jwt.claim.sub', '${userA}', false)`);
  const authRow = asObj((await db.query(
    `select public.submit_takedown($1,$2,$3,$4,$5,$6,$7) as row`,
    noticeArgs('member@rights.example', 2),
  )).rows[0].row);
  const authStored = (await db.query(
    `select requester_id::text as requester_id from public.takedown_requests where id = $1`,
    [authRow.id],
  )).rows[0];
  ok(authStored.requester_id === userA, 'signed-in notice keeps requester_id');

  await db.query(`set role anon`);
  await fails(db, `select * from public.takedown_requests`, /permission denied/i, 'anon cannot select takedown rows');
  await fails(db, `delete from public.takedown_requests`, /permission denied/i, 'anon cannot delete takedown rows');
  await fails(db, `update public.takedown_requests set status = 'resolved'`, /permission denied/i, 'anon cannot update takedown rows');
  await db.query(`reset role`);

  await db.query(`set role authenticated`);
  await db.query(`select set_config('request.jwt.claim.sub', '${userB}', false)`);
  const hidden = await db.query(`select id from public.takedown_requests`);
  ok(hidden.rows.length === 0, 'another signed-in user cannot see notices');
  await db.query(`select set_config('request.jwt.claim.sub', '${userA}', false)`);
  const own = await db.query(`select id::text as id from public.takedown_requests`);
  ok(own.rows.length === 1 && own.rows[0].id === authRow.id, 'signed-in reporter can read only their own row');
  await db.query(`reset role`);

  await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  for (let i = 0; i < 5; i += 1) {
    await db.query(
      `select public.submit_takedown($1,$2,$3,$4,$5,$6,$7)`,
      noticeArgs('burst@rights.example', i + 3),
    );
  }
  await fails(
    db,
    `select public.submit_takedown($1,$2,$3,$4,$5,$6,$7)`,
    /RATE_LIMIT/,
    'sixth notice from the same email within 24h is rejected',
    noticeArgs('burst@rights.example', 9),
  );

  const contact = asObj((await db.query(`select public.get_copyright_contact() as row`)).rows[0].row);
  ok(String(contact.agent_name).includes('[กรอกก่อนเปิดตัว]'), 'public contact name is still a placeholder');
  ok(contact.email.includes('example.com'), 'public contact email is still a placeholder');
  ok(contact.address && contact.phone, 'public contact includes address and phone');
  const legal = (await db.query(`select title, body_html from public.legal_pages where id = 'tos'`)).rows[0];
  ok(!String(legal.title).includes('Stock Manga') && !String(legal.body_html).includes('Stock Manga'), 'seeded legal HTML no longer says Stock Manga');
  ok(String(legal.body_html).includes('Stock Comic'), 'seeded legal HTML says Stock Comic');

  console.log(`copyright takedown tests passed: ${passed}`);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await db.close();
}
