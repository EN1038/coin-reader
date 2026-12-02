// Apply pending SQL migrations in supabase/migrations/ to the Supabase Postgres database.
//
// Usage:
//   node supabase/db-migrate.mjs --check      ตรวจชื่อไฟล์/ลำดับ/ข้อห้าม (ไม่ต่อ DB)
//   node supabase/db-migrate.mjs --dry-run    แสดงไฟล์ที่ยังไม่ได้รัน (ต่อ DB แบบอ่านอย่างเดียว)
//   SUPABASE_DB_URL=... node supabase/db-migrate.mjs   รันไฟล์ที่ค้างทั้งหมดตามลำดับ
//
// กติกา:
// - ชื่อไฟล์ต้องเป็น YYYYMMDDHHMMSS_snake_case.sql (รูปแบบเดียวกับ Supabase CLI)
// - ห้ามใส่ BEGIN/COMMIT ในไฟล์ — runner ครอบแต่ละไฟล์ด้วย transaction ให้เอง
// - ทุกไฟล์รันใน transaction เดียวกับการบันทึกว่ารันแล้ว: ล้มเหลวจะ rollback ทั้งไฟล์
// - บันทึกสถานะลง supabase_migrations.schema_migrations (ตารางเดียวกับ Supabase CLI
//   และ integration) จึงไม่รันซ้ำและไม่ชนกับเครื่องมือของ Supabase
// - ไฟล์เก่าใน backend/migrations/ รันด้วยมือไปแล้ว ไม่ต้องย้ายเข้ามาที่นี่

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, 'migrations');

const NAME_RE = /^(\d{14})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;
// เฉพาะบรรทัดที่เป็น `begin;` / `commit;` ระดับบนสุด (plpgsql `begin` ไม่มี ; จึงไม่ชน)
const TX_CONTROL_RE = /^\s*(begin|commit|rollback|start\s+transaction)\s*;/im;

export function listMigrations(dir = migrationsDir) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const problems = [];
  const migrations = [];
  const seen = new Set();

  for (const file of files) {
    const m = NAME_RE.exec(file);
    if (!m) {
      problems.push(`${file}: ชื่อไฟล์ต้องเป็น YYYYMMDDHHMMSS_snake_case.sql`);
      continue;
    }
    const version = m[1];
    if (seen.has(version)) problems.push(`${file}: version ${version} ซ้ำกับไฟล์อื่น`);
    seen.add(version);

    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    if (TX_CONTROL_RE.test(sql)) {
      problems.push(`${file}: ห้ามมี BEGIN/COMMIT ในไฟล์ (runner ครอบ transaction ให้เอง)`);
    }
    migrations.push({ version, name: file, sql });
  }

  return { migrations, problems };
}

const ENSURE_HISTORY_SQL = `
  create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (
    version text not null primary key,
    statements text[],
    name text
  );
`;

export async function pendingMigrations(client, migrations) {
  await client.query(ENSURE_HISTORY_SQL);
  const { rows } = await client.query('select version from supabase_migrations.schema_migrations');
  const done = new Set(rows.map((r) => r.version));
  return migrations.filter((m) => !done.has(m.version));
}

export async function applyPending(client, migrations, { log = console.log } = {}) {
  const pending = await pendingMigrations(client, migrations);
  const applied = [];
  for (const m of pending) {
    await client.query('begin');
    try {
      // ไม่ส่ง params เพื่อให้ pg ใช้ simple query protocol (รองรับหลาย statement)
      await client.query(m.sql);
      await client.query(
        'insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)',
        [m.version, m.name],
      );
      await client.query('commit');
    } catch (err) {
      await client.query('rollback').catch(() => {});
      throw new Error(`${m.name} ล้มเหลว: ${err.message}`);
    }
    log(`applied ${m.name}`);
    applied.push(m.name);
  }
  return applied;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const { migrations, problems } = listMigrations();

  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }

  if (args.has('--check')) {
    console.log(`OK: ${migrations.length} migration file(s) ผ่านการตรวจ`);
    return;
  }

  const url = process.env.SUPABASE_DB_URL;
  if (!url) {
    console.error('SUPABASE_DB_URL ไม่ได้ตั้งค่า');
    process.exit(1);
  }

  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    if (args.has('--dry-run')) {
      const pending = await pendingMigrations(client, migrations);
      console.log(
        pending.length ? `จะรัน ${pending.length} ไฟล์:\n${pending.map((m) => m.name).join('\n')}` : 'ไม่มีไฟล์ค้าง',
      );
      return;
    }
    const applied = await applyPending(client, migrations);
    console.log(applied.length ? `เสร็จ: รัน ${applied.length} ไฟล์` : 'ไม่มีไฟล์ค้าง');
  } finally {
    await client.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
