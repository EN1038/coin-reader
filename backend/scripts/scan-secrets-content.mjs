import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) {
  console.error('usage: node scan-secrets-content.mjs <repoRoot>');
  process.exit(1);
}

const skipDir = new Set(['node_modules', 'dist', '.git', 'coverage']);
const allowName = (name) => /\.(sql|ts|tsx|js|mjs|md|css)$/i.test(name);
const hits = [];

function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipDir.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else if (ent.isFile() && allowName(ent.name)) {
      const text = fs.readFileSync(full, 'utf8');
      const rel = path.relative(root, full).replaceAll('\\', '/');
      const checks = [
        { id: 'pem_private', re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
        { id: 'jwt', re: /\beyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\b/ },
        { id: 'supabase_service_key', re: /service_role['":=\s]+eyJ/i },
        { id: 'aws_key', re: /\bAKIA[0-9A-Z]{16}\b/ },
        { id: 'generic_secret_assign', re: /(api[_-]?secret|private[_-]?key|service[_-]?role_key)\s*[:=]\s*['"][^'"]{16,}/i },
      ];
      for (const check of checks) {
        if (check.re.test(text)) hits.push({ file: rel, kind: check.id });
      }
    }
  }
}

walk(path.join(root, 'backend', 'migrations'));
walk(path.join(root, 'backend', 'scripts'));
walk(path.join(root, 'backend', 'tests'));
walk(path.join(root, 'web', 'src'));
walk(path.join(root, 'web', 'scripts'));
for (const name of fs.readdirSync(root)) {
  if (name.startsWith('TWILIGHT_') && name.endsWith('.md')) {
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    if (/-----BEGIN .*PRIVATE KEY-----/.test(text) || /\beyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\b/.test(text)) {
      hits.push({ file: name, kind: 'doc_secret' });
    }
  }
}

console.log(JSON.stringify({ scanned_ok: hits.length === 0, hits }, null, 2));
if (hits.length) process.exit(1);
