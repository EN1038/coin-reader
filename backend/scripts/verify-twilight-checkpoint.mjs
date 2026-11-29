import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const checkpoint = process.argv[2];
const repo = process.argv[3];
if (!checkpoint || !repo) {
  console.error('usage: node verify-twilight-checkpoint.mjs <checkpointDir> <repoRoot>');
  process.exit(1);
}

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readList(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

const trackedList = readList(path.join(checkpoint, 'tracked-files.txt'));
const untrackedList = readList(path.join(checkpoint, 'untracked-files.txt'));
const results = [];
let mismatch = 0;
let missingBackup = 0;
let missingOriginal = 0;

function relFromTrackedBackup(p) {
  const marker = `${path.sep}tracked${path.sep}`;
  const idx = p.toLowerCase().lastIndexOf(marker.toLowerCase());
  return idx >= 0 ? p.slice(idx + marker.length) : p;
}

for (const rel of trackedList) {
  const original = path.join(repo, rel);
  const backup = path.join(checkpoint, 'tracked', rel);
  if (!fs.existsSync(backup)) {
    missingBackup += 1;
    results.push({ kind: 'tracked', rel, status: 'BACKUP_MISSING' });
    continue;
  }
  if (!fs.existsSync(original)) {
    missingOriginal += 1;
    results.push({ kind: 'tracked', rel, status: 'ORIGINAL_MISSING' });
    continue;
  }
  const match = sha(original) === sha(backup);
  if (!match) mismatch += 1;
  results.push({ kind: 'tracked', rel, status: match ? 'SHA_MATCH' : 'SHA_DIFF' });
}

for (const rel of untrackedList) {
  const original = path.join(repo, rel);
  const backup = path.join(checkpoint, 'untracked', rel);
  if (!fs.existsSync(backup)) {
    missingBackup += 1;
    results.push({ kind: 'untracked', rel, status: 'BACKUP_MISSING' });
    continue;
  }
  if (!fs.existsSync(original)) {
    missingOriginal += 1;
    results.push({ kind: 'untracked', rel, status: 'ORIGINAL_MISSING' });
    continue;
  }
  const match = sha(original) === sha(backup);
  // untracked originals may have changed after checkpoint; report but do not fail restore drill
  results.push({ kind: 'untracked', rel, status: match ? 'SHA_MATCH' : 'SHA_DIFF_SINCE_CHECKPOINT' });
}

const restoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twilight-restore-'));
let restoreOk = 0;
let restoreFail = 0;
const restoreSamples = results.filter((r) => r.status === 'SHA_MATCH' || r.status === 'SHA_DIFF' || r.status === 'SHA_DIFF_SINCE_CHECKPOINT').slice(0, 12);
for (const row of restoreSamples) {
  const backup = path.join(checkpoint, row.kind, row.rel);
  const dest = path.join(restoreDir, row.rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(backup, dest);
  if (sha(backup) === sha(dest)) restoreOk += 1;
  else restoreFail += 1;
}

const patches = ['tracked-working-tree.patch', 'staged.patch'].map((name) => {
  const p = path.join(checkpoint, name);
  return {
    name,
    exists: fs.existsSync(p),
    bytes: fs.existsSync(p) ? fs.statSync(p).size : 0,
  };
});

fs.rmSync(restoreDir, { recursive: true, force: true });

const summary = {
  tracked: trackedList.length,
  untracked: untrackedList.length,
  missingBackup,
  missingOriginal,
  trackedShaMismatch: mismatch,
  restoreDrillOk: restoreOk,
  restoreDrillFail: restoreFail,
  patches,
  statuses: results.reduce((acc, row) => {
    acc[row.status] = (acc[row.status] || 0) + 1;
    return acc;
  }, {}),
};
console.log(JSON.stringify(summary, null, 2));
if (missingBackup || restoreFail) process.exit(1);
