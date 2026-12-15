import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['scripts/omise-security.vitest.ts', 'scripts/ffp-verify.vitest.ts'],
  },
  resolve: {
    alias: {
      // api/ uses extensionless imports (Vercel edge); resolve from repo root
      '@api': path.resolve(import.meta.dirname, '../api'),
    },
  },
});
