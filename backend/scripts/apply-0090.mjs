import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sqlPath = path.join(root, 'backend/migrations/0090_twilight_collection_phase2_final_hardening.sql');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query(fs.readFileSync(sqlPath, 'utf8'));
  console.log('applied 0090_twilight_collection_phase2_final_hardening.sql');
} catch (e) {
  console.error('APPLY_FAILED', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
