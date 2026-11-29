import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let passed = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  console.log(`PASS ${++passed}: ${label}`);
};

const sql83 = read('migrations/0083_twilight_collection_foundation.sql');
const sql84 = read('migrations/0084_twilight_collection_qualified_reads.sql');
const sql85 = read('migrations/0085_twilight_collection_legacy_bridge.sql');
const forbidden = [
  'gold_ledger',
  'diamond_ledger',
  'writer_tier',
  'revenue_share',
  'request_payout',
  'mock_topup',
  'unlock_chapter',
  'rank_defs',
  'bonus_percent',
];
for (const token of forbidden) {
  ok(!sql83.toLowerCase().includes(token) && !sql84.toLowerCase().includes(token) && !sql85.toLowerCase().includes(token), `migrations do not touch ${token}`);
}
ok(sql83.includes('on conflict (idempotency_key) do nothing'), '0083 grant is idempotent');
ok(sql83.includes("'replayed', true"), '0083 grant replay returns replayed=true');
ok(sql83.includes("create table if not exists public.collection_items"), '0083 catalog table');
ok(sql83.includes('collection-assets'), '0083 storage bucket');
ok(sql83.includes('enable row level security'), '0083 enables RLS');
ok(sql84.includes('reader_qualified_read_periods'), '0084 monthly/yearly period table');
ok(sql84.includes('qualification_rule_version'), '0084 rule version');
ok(sql84.includes('collection_resolve_work_category_snapshot'), '0084 category snapshot');
ok(sql84.includes('collection_normalize_tags'), '0084 tag snapshot');
ok(sql84.includes('work_origin'), '0084 translation/canvas origin snapshot');
ok(sql85.includes('private_legacy'), '0085 private legacy templates');
ok(sql85.includes('on conflict (idempotency_key) do nothing'), '0085 legacy grant is idempotent');
ok(sql85.includes("information_schema.columns"), '0085 tolerates missing profile_frame');

const files = fs.readdirSync(path.join(root, 'migrations')).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
ok(files.includes('0085_twilight_collection_legacy_bridge.sql'), '0085 legacy bridge present');
ok(files.includes('0086_twilight_collection_table_grants.sql'), '0086 table grants present');
ok(files[files.length - 1] === '0086_twilight_collection_table_grants.sql', `latest migration is 0086 (found ${files[files.length - 1]})`);
console.log(`twilight collection SQL tests passed: ${passed}`);
